import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import initSqlJs from 'sql.js';
import { onRequest } from '../functions/api/admin/[[path]].js';
import { onRequest as adminPage } from '../functions/admin/[[path]].js';

const SQL = await initSqlJs();

const origin = 'https://exam.example';
const password = 'a long test password';

function database() {
  const sql = new SQL.Database();
  sql.exec(readFileSync('migrations/0001_visitors.sql', 'utf8'));
  sql.exec(readFileSync('migrations/0002_admin_security.sql', 'utf8'));
  return {
    sql,
    prepare(query) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { const s = sql.prepare(query, args); try { return s.step() ? s.getAsObject() : null; } finally { s.free(); } },
        async all() { const s = sql.prepare(query, args); const results = []; try { while (s.step()) results.push(s.getAsObject()); } finally { s.free(); } return { success: true, results }; },
        async run() { sql.run(query, args); return { success: true }; },
      };
    },
  };
}

let env;
beforeEach(() => {
  env = { ANALYTICS_ALLOWED_ORIGIN: origin, ADMIN_PASSWORD: password,
    ADMIN_SESSION_SECRET: '0123456789abcdef0123456789abcdef', VISITOR_DB: database() };
});
afterEach(() => vi.useRealTimers());

function call(path, { method = 'GET', cookie, body, headers = {}, urlOrigin = origin } = {}) {
  const h = { 'X-Admin-Request': '1', ...headers };
  if (cookie) h.Cookie = cookie;
  if (method === 'POST') { h.Origin ??= origin; h['Content-Type'] ??= 'application/json'; }
  return onRequest({ request: new Request(`${urlOrigin}/api/admin/${path}`, {
    method, headers: h, ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
  }), env });
}

async function login(value = password) {
  const result = await call('login', { method: 'POST', body: { password: value } });
  return { result, cookie: result.headers.get('Set-Cookie')?.split(';')[0] };
}

describe('private admin API', () => {
  it('serves the admin shell only on the configured host, with private response headers', async () => {
    env.ASSETS = { fetch: async () => new Response('<html>shell</html>', { headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' } }) };
    const page = await adminPage({ request: new Request(`${origin}/admin`), env });
    expect(page.status).toBe(200);
    expect(await page.text()).toBe('<html>shell</html>');
    expect(page.headers.get('Cache-Control')).toBe('no-store');
    expect(page.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(page.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect((await adminPage({ request: new Request('https://other.example/admin'), env })).status).toBe(403);
  });
  it('authenticates a correct password with a secure cookie and denies wrong passwords', async () => {
    expect((await login('wrong')).result.status).toBe(401);
    const { result, cookie } = await login();
    expect(result.status).toBe(200);
    expect(result.headers.get('Set-Cookie')).toMatch(/HttpOnly.*Secure.*SameSite=Strict/i);
    expect((await call('session', { cookie })).status).toBe(200);
  });

  it('does not return visitor data without authentication, including export', async () => {
    for (const path of ['stats', 'visitors', 'export']) expect((await call(path)).status).toBe(401);
  });

  it('rejects absent or forged cookies before touching D1', async () => {
    const prepare = vi.spyOn(env.VISITOR_DB, 'prepare');
    expect((await call('stats')).status).toBe(401);
    expect((await call('stats', { cookie: '__Host-examclock_admin=fake' })).status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('rejects forged and tampered cookies and sessions after password or secret rotation', async () => {
    const { cookie } = await login();
    expect((await call('stats', { cookie: `${cookie}x` })).status).toBe(401);
    expect((await call('stats', { cookie: '__Host-examclock_admin=fake' })).status).toBe(401);
    env.ADMIN_PASSWORD = 'new password';
    expect((await call('stats', { cookie })).status).toBe(401);
    expect((await login('new password')).result.status).toBe(200);
    env.ADMIN_PASSWORD = password;
    expect((await call('stats', { cookie })).status).toBe(401);
    const current = await login();
    env.ADMIN_SESSION_SECRET = 'a different secret with 32 bytes at least';
    expect((await call('stats', { cookie: current.cookie })).status).toBe(401);
    expect((await login()).result.status).toBe(200);
    env.ADMIN_SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    expect((await call('stats', { cookie: current.cookie })).status).toBe(401);
  });

  it('revokes a copied cookie on logout and rejects expired sessions', async () => {
    const { cookie } = await login();
    expect((await call('logout', { method: 'POST', cookie })).status).toBe(200);
    expect((await call('stats', { cookie })).status).toBe(401);
    const next = await login();
    env.VISITOR_DB.sql.exec('UPDATE admin_sessions SET expires_at = 1');
    expect((await call('stats', { cookie: next.cookie })).status).toBe(401);
  });

  it('atomically permits only five concurrent login attempts per 15-minute window', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => login('wrong')));
    expect(results.filter(x => x.result.status === 401)).toHaveLength(5);
    expect(results.filter(x => x.result.status === 429)).toHaveLength(7);
    env.VISITOR_DB.sql.exec('UPDATE admin_login_limit SET window_start = 1');
    expect((await login()).result.status).toBe(200);
  });

  it('fails closed on missing configuration, foreign hosts, origins and missing CSRF header', async () => {
    expect((await call('login', { method: 'POST', body: { password }, urlOrigin: 'https://other.example' })).status).toBe(403);
    expect((await call('login', { method: 'POST', body: { password }, headers: { Origin: 'https://other.example' } })).status).toBe(403);
    expect((await call('session', { headers: { 'X-Admin-Request': '' } })).status).toBe(403);
    delete env.ADMIN_SESSION_SECRET;
    expect((await login()).result.status).toBe(503);
  });

  it('rejects deployment aliases even if misconfigured as the allowed origin', async () => {
    for (const alias of ['https://example.pages.dev', 'https://preview.example.workers.dev']) {
      env.ANALYTICS_ALLOWED_ORIGIN = alias;
      expect((await call('login', { method: 'POST', body: { password }, urlOrigin: alias, headers: { Origin: alias } })).status).toBe(403);
    }
  });

  it('rejects wrong methods, cross-site fetches and invalid content types', async () => {
    expect((await call('login')).status).toBe(405);
    expect((await call('login', { method: 'POST', body: { password }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await call('login', { method: 'POST', body: { password }, headers: { 'Content-Type': 'text/plain' } })).status).toBe(403);
    expect((await call('not-a-route')).status).toBe(404);
  });

  it('computes today against the UTC+8 midnight boundary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T00:30:00Z'));
    const { cookie } = await login();
    const db = env.VISITOR_DB.sql;
    db.run('INSERT INTO visitors VALUES (?, ?, ?, ?)', ['a', '2026-12-06T15:59:59.999Z', '2026-12-06T16:00:00.000Z', 2]);
    db.run('INSERT INTO visitors VALUES (?, ?, ?, ?)', ['b', '2026-12-06T16:00:00.000Z', '2026-12-06T15:59:59.999Z', 4]);
    expect(await (await call('stats', { cookie })).json()).toEqual({ totalVisitors: 2, totalVisits: 6, todayNewVisitors: 1, todayActiveVisitors: 1 });
  });

  it('paginates, sorts and exports only matching rows after authentication', async () => {
    const { cookie } = await login();
    for (let i = 0; i < 23; i++) {
      env.VISITOR_DB.sql.run('INSERT INTO visitors VALUES (?, ?, ?, ?)', [`aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', i + 1]);
    }
    const result = await (await call('visitors?sort=visit_count&order=desc&page=2', { cookie })).json();
    expect(result.total).toBe(23);
    expect(result.visitors.map(r => r.visit_count)).toEqual([3, 2, 1]);
    const csv = await call('export?q=000000000022', { cookie });
    expect(csv.headers.get('Content-Type')).toContain('text/csv');
    expect(await csv.text()).toContain('aaaaaaaa-aaaa-4aaa-8aaa-000000000022');
    expect((await call('export?q=000000000022')).status).toBe(401);
  });

  it('does not skip or duplicate records when visit counts change during CSV export', async () => {
    const { cookie } = await login();
    const db = env.VISITOR_DB.sql;
    for (let i = 0; i < 501; i++) {
      db.run('INSERT INTO visitors VALUES (?, ?, ?, ?)', [`aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', i + 1]);
    }
    const stream = (await call('export?sort=visit_count&order=desc', { cookie })).body.getReader();
    const decoder = new TextDecoder();
    let csv = decoder.decode((await stream.read()).value);
    csv += decoder.decode((await stream.read()).value);
    db.run('UPDATE visitors SET visit_count = 10000 WHERE visitor_id = ?', ['aaaaaaaa-aaaa-4aaa-8aaa-000000000000']);
    while (true) { const next = await stream.read(); if (next.done) break; csv += decoder.decode(next.value); }
    const ids = [...csv.matchAll(/aaaaaaaa-aaaa-4aaa-8aaa-\d{12}/g)].map(x => x[0]);
    expect(ids).toHaveLength(501);
    expect(new Set(ids).size).toBe(501);
  });

  it('returns accurate UTC+8 summaries and validates query parameters', async () => {
    const { cookie } = await login();
    env.VISITOR_DB.sql.run(`INSERT INTO visitors VALUES (?, ?, ?, ?)`, ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', new Date().toISOString(), new Date().toISOString(), 3]);
    const response = await call('stats', { cookie });
    expect(await response.json()).toEqual({ totalVisitors: 1, totalVisits: 3, todayNewVisitors: 1, todayActiveVisitors: 1 });
    for (const query of ['?sort=visitor_id%20DESC', '?page=0', '?pageSize=1000', '?order=bad']) {
      expect((await call(`visitors${query}`, { cookie })).status).toBe(400);
    }
    expect((await call('visitors?q=aaaaaaaa', { cookie })).status).toBe(200);
  });
});
