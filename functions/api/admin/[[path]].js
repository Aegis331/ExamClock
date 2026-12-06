import { COOKIE, authenticated, checkHost, configured, credentialGeneration, issueSession, passwordMatches, reserveAttempt, response, securityHeaders, signedSession } from '../../_shared/admin.js';

const methods = { login: 'POST', logout: 'POST', session: 'GET', stats: 'GET', visitors: 'GET', export: 'GET' };
const sorts = new Set(['last_visit', 'first_visit', 'visit_count']);

async function readJson(request) {
  const length = request.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > 1024)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024) { void reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(all));
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; } finally { reader.releaseLock(); }
}

function parseQuery(url, paginated) {
  const allowed = new Set(paginated ? ['q', 'sort', 'order', 'page', 'pageSize'] : ['q', 'sort', 'order']);
  for (const key of url.searchParams.keys()) if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) return null;
  const q = url.searchParams.get('q') ?? '';
  const sort = url.searchParams.get('sort') ?? 'last_visit';
  const order = url.searchParams.get('order') ?? 'desc';
  const pageString = url.searchParams.get('page') ?? '1';
  const sizeString = url.searchParams.get('pageSize') ?? '20';
  if (!/^[0-9a-f-]{0,36}$/i.test(q) || !sorts.has(sort) || !['asc', 'desc'].includes(order) ||
      !/^[1-9]\d{0,5}$/.test(pageString) || !/^[1-9]\d{0,2}$/.test(sizeString)) return null;
  const page = Number(pageString), pageSize = Number(sizeString);
  if (pageSize > 100) return null;
  return { q: q.toLowerCase(), sort, order, page, pageSize };
}

function csvField(value) {
  let s = String(value ?? '');
  if (/^[\t\r\n ]*[=+@-]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

async function rows(db, query, limit, offset) {
  const result = await db.prepare(`SELECT visitor_id, first_visit, last_visit, visit_count FROM visitors
    WHERE visitor_id LIKE ? ORDER BY ${query.sort} ${query.order.toUpperCase()}, visitor_id ASC LIMIT ? OFFSET ?`)
    .bind(`%${query.q}%`, limit, offset).all();
  if (!result.success) throw new Error('query failed');
  return result.results;
}

function exportCsv(db, query) {
  let lastId = '';
  let started = false;
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        if (!started) { controller.enqueue(new TextEncoder().encode('\ufeffvisitor_id,first_visit,last_visit,visit_count\r\n')); started = true; return; }
        // UUID is immutable: keyset pagination avoids skips and duplicates when visits update.
        const result = await db.prepare(`SELECT visitor_id, first_visit, last_visit, visit_count FROM visitors
          WHERE visitor_id LIKE ? AND visitor_id > ? ORDER BY visitor_id ASC LIMIT 500`)
          .bind(`%${query.q}%`, lastId).all();
        if (!result.success) throw new Error('query failed');
        const data = result.results;
        if (data.length) lastId = data[data.length - 1].visitor_id;
        const text = data.map(r => [r.visitor_id, r.first_visit, r.last_visit, r.visit_count].map(csvField).join(',')).join('\r\n');
        if (text) controller.enqueue(new TextEncoder().encode(`${text}\r\n`));
        if (data.length < 500) controller.close();
      } catch (error) { controller.error(error); }
    },
  });
  return new Response(stream, { headers: { ...securityHeaders, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="examclock-visitors.csv"' } });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const match = /^\/api\/admin\/([a-z]+)$/.exec(url.pathname);
  const action = match?.[1];
  if (!checkHost(request, env)) return response(403);
  if (!action || !Object.hasOwn(methods, action)) return response(404);
  if (request.method !== methods[action]) return response(405, undefined, { Allow: methods[action] });
  if (!configured(env)) return response(503);
  if (request.headers.get('X-Admin-Request') !== '1') return response(403);
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if ((origin && origin !== env.ANALYTICS_ALLOWED_ORIGIN) || (site && site !== 'same-origin' && site !== 'none')) return response(403);
  if (request.method === 'POST' && (origin !== env.ANALYTICS_ALLOWED_ORIGIN ||
      request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')) return response(403);
  try {
    if (action === 'login') {
      if (url.search) return response(400);
      const body = await readJson(request);
      if (!body || Object.keys(body).length !== 1 || typeof body.password !== 'string') return response(400);
      if (!await reserveAttempt(env.VISITOR_DB)) return response(429, undefined, { 'Retry-After': '900' });
      if (!await passwordMatches(env, body.password)) return response(401);
      const credentials = await credentialGeneration(env);
      return response(200, { authenticated: true }, { 'Set-Cookie': await issueSession(env, credentials.generation) });
    }
    const session = await signedSession(request, env);
    if (!session) return response(401);
    const credentials = await credentialGeneration(env);
    const hash = await authenticated(env, session, credentials);
    if (!hash) return response(401);
    if (action === 'logout') {
      if (url.search) return response(400);
      const body = await readJson(request);
      if (!body || Object.keys(body).length) return response(400);
      const result = await env.VISITOR_DB.prepare('DELETE FROM admin_sessions WHERE session_hash = ?').bind(hash).run();
      if (!result.success) throw new Error('revoke failed');
      return response(200, { authenticated: false }, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
    }
    if (action === 'session') return url.search ? response(400) : response(200, { authenticated: true });
    if (action === 'stats') {
      if (url.search) return response(400);
      const now = Date.now();
      const startMs = Math.floor((now + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
      const start = new Date(startMs).toISOString(), end = new Date(startMs + 86400000).toISOString();
      const data = await env.VISITOR_DB.prepare(`SELECT COUNT(*) AS totalVisitors, COALESCE(SUM(visit_count), 0) AS totalVisits,
        COALESCE(SUM(CASE WHEN first_visit >= ? AND first_visit < ? THEN 1 ELSE 0 END), 0) AS todayNewVisitors,
        COALESCE(SUM(CASE WHEN last_visit >= ? AND last_visit < ? THEN 1 ELSE 0 END), 0) AS todayActiveVisitors FROM visitors`)
        .bind(start, end, start, end).first();
      if (!data) throw new Error('query failed');
      return response(200, data);
    }
    const query = parseQuery(url, action === 'visitors');
    if (!query) return response(400);
    if (action === 'export') return exportCsv(env.VISITOR_DB, query);
    const count = await env.VISITOR_DB.prepare('SELECT COUNT(*) AS total FROM visitors WHERE visitor_id LIKE ?').bind(`%${query.q}%`).first();
    if (!count) throw new Error('query failed');
    const data = await rows(env.VISITOR_DB, query, query.pageSize, (query.page - 1) * query.pageSize);
    return response(200, { visitors: data, page: query.page, pageSize: query.pageSize, total: count.total, totalPages: Math.ceil(count.total / query.pageSize) });
  } catch { return response(503); }
}
