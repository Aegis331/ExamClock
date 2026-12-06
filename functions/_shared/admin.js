const encoder = new TextEncoder();
export const COOKIE = '__Host-examclock_admin';
const DAY = 86400;

export const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

export function response(status, data, extra = {}) {
  const body = data === undefined ? null : JSON.stringify(data);
  return new Response(body, { status, headers: { ...securityHeaders, ...(body === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...extra } });
}

export function checkHost(request, env) {
  try {
    const allowed = env?.ANALYTICS_ALLOWED_ORIGIN;
    const origin = new URL(allowed);
    const host = origin.hostname.toLowerCase();
    if (origin.protocol !== 'https:' || origin.origin !== allowed || origin.username || origin.password ||
        host === 'pages.dev' || host.endsWith('.pages.dev') || host === 'workers.dev' || host.endsWith('.workers.dev')) return false;
    return new URL(request.url).origin === allowed;
  } catch { return false; }
}

export function configured(env) {
  return typeof env?.ADMIN_PASSWORD === 'string' && encoder.encode(env.ADMIN_PASSWORD).length > 0 &&
    typeof env?.ADMIN_SESSION_SECRET === 'string' && encoder.encode(env.ADMIN_SESSION_SECRET).length >= 32 && !!env?.VISITOR_DB;
}

const bytes = s => encoder.encode(s);
const hex = a => Array.from(new Uint8Array(a), n => n.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
async function hmacKey(value) { return crypto.subtle.importKey('raw', value, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
async function signingKey(env) {
  const key = await hmacKey(bytes(env.ADMIN_SESSION_SECRET));
  const derived = await crypto.subtle.sign('HMAC', key, bytes(`ExamClock session v1\0${env.ADMIN_PASSWORD}`));
  return hmacKey(derived);
}

export async function credentialGeneration(env) {
  const key = await hmacKey(bytes(env.ADMIN_SESSION_SECRET));
  const fingerprint = hex(await crypto.subtle.sign('HMAC', key, bytes(`ExamClock credentials v1\0${env.ADMIN_PASSWORD}`)));
  let row = await env.VISITOR_DB.prepare(`INSERT INTO admin_credentials (id, fingerprint, generation) VALUES (1, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      generation = generation + 1,
      fingerprint = excluded.fingerprint
    WHERE fingerprint <> excluded.fingerprint
    RETURNING generation`).bind(fingerprint).first();
  if (!row) row = await env.VISITOR_DB.prepare('SELECT generation FROM admin_credentials WHERE id = 1 AND fingerprint = ?').bind(fingerprint).first();
  if (!row || !Number.isSafeInteger(row.generation)) throw new Error('credential state unavailable');
  return { generation: row.generation, fingerprint };
}

export async function passwordMatches(env, password) {
  const key = await hmacKey(bytes(env.ADMIN_SESSION_SECRET));
  const expected = await crypto.subtle.sign('HMAC', key, bytes(env.ADMIN_PASSWORD));
  return crypto.subtle.verify('HMAC', key, expected, bytes(password));
}

async function sessionHash(id) { return hex(await crypto.subtle.digest('SHA-256', bytes(id))); }
export async function issueSession(env, generation) {
  const id = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Math.floor(Date.now() / 1000) + DAY;
  const payload = `${id}.${expires}`;
  const signature = hex(await crypto.subtle.sign('HMAC', await signingKey(env), bytes(payload)));
  const hash = await sessionHash(id);
  const cleanup = await env.VISITOR_DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(Math.floor(Date.now() / 1000)).run();
  if (!cleanup.success) throw new Error('cleanup failed');
  const inserted = await env.VISITOR_DB.prepare('INSERT INTO admin_sessions (session_hash, expires_at, credential_generation) VALUES (?, ?, ?)').bind(hash, expires, generation).run();
  if (!inserted.success) throw new Error('session insert failed');
  return `${COOKIE}=${payload}.${signature}; Path=/; Max-Age=${DAY}; HttpOnly; Secure; SameSite=Strict`;
}

export async function signedSession(request, env) {
  const matches = (request.headers.get('Cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(`${COOKIE}=`));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(COOKIE.length + 1);
  const match = /^([a-f0-9]{64})\.(\d{10})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return null;
  const [, id, exp, signature] = match;
  const expires = Number(exp);
  if (expires <= Math.floor(Date.now() / 1000)) return null;
  if (!await crypto.subtle.verify('HMAC', await signingKey(env), unhex(signature), bytes(`${id}.${exp}`))) return null;
  return { hash: await sessionHash(id), expires };
}

export async function authenticated(env, session, credentials) {
  const row = await env.VISITOR_DB.prepare(`SELECT s.expires_at FROM admin_sessions s JOIN admin_credentials c ON c.id = 1
    AND c.generation = s.credential_generation AND c.fingerprint = ?
    WHERE s.session_hash = ? AND s.expires_at = ? AND s.expires_at > ? AND s.credential_generation = ?`)
    .bind(credentials.fingerprint, session.hash, session.expires, Math.floor(Date.now() / 1000), credentials.generation).first();
  return row ? session.hash : null;
}

export async function reserveAttempt(db) {
  const now = Math.floor(Date.now() / 1000);
  // One guarded SQLite statement serializes concurrent attempts, including distributed requests.
  return db.prepare(`INSERT INTO admin_login_limit (id, window_start, attempts) VALUES (1, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      attempts = CASE WHEN window_start <= ? THEN 1 ELSE attempts + 1 END,
      window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END
    WHERE window_start <= ? OR attempts < 5 RETURNING attempts`)
    .bind(now, now - 900, now - 900, now - 900).first();
}
