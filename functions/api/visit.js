const MAX_BODY_BYTES = 256;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// A single statement serializes concurrent visits for the same ID at D1.
const UPSERT_VISITOR = `
  INSERT INTO visitors (visitor_id, first_visit, last_visit, visit_count)
  VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1)
  ON CONFLICT(visitor_id) DO UPDATE SET
    last_visit = excluded.last_visit,
    visit_count = visitors.visit_count + 1
  WHERE visitors.last_visit <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 minutes')
`;

function reply(status, headers = {}) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return reply(405, { Allow: 'POST' });
  const url = new URL(request.url);
  if (url.pathname !== '/api/visit') return reply(404);
  const allowedOrigin = env?.ANALYTICS_ALLOWED_ORIGIN;
  if (!allowedOrigin || !env?.VISITOR_DB) return reply(503);
  if (request.headers.get('Origin') !== allowedOrigin || url.origin !== allowedOrigin) return reply(403);
  if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') return reply(415);

  const length = request.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) return reply(413);
  const body = await readBody(request);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 ||
      typeof body.visitor_id !== 'string' || !UUID_V4.test(body.visitor_id)) return reply(400);

  try {
    const result = await env.VISITOR_DB.prepare(UPSERT_VISITOR).bind(body.visitor_id.toLowerCase()).run();
    return reply(result.success ? 204 : 503);
  } catch {
    return reply(503);
  }
}
