import { describe, expect, it, vi } from 'vitest';
import { onRequest } from '../functions/api/visit.js';

const origin = 'https://exam.example';
const id = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';

function setup() {
  const run = vi.fn().mockResolvedValue({ success: true });
  const bind = vi.fn().mockReturnValue({ run });
  const prepare = vi.fn().mockReturnValue({ bind });
  return { env: { ANALYTICS_ALLOWED_ORIGIN: origin, VISITOR_DB: { prepare } }, prepare, bind, run };
}

function request(options = {}) {
  const { method = 'POST', headers = {}, body = JSON.stringify({ visitor_id: id }), url = `${origin}/api/visit` } = options;
  return new Request(url, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, ...(method === 'GET' || method === 'HEAD' ? {} : { body }) });
}

describe('POST /api/visit', () => {
  it('accepts a valid UUID and binds it as a parameter without returning data', async () => {
    const db = setup();
    const result = await onRequest({ request: request(), env: db.env });
    expect(result.status).toBe(204);
    expect(await result.text()).toBe('');
    expect(db.bind).toHaveBeenCalledWith(id);
    expect(db.run).toHaveBeenCalledOnce();
  });

  it.each(['GET', 'PUT', 'DELETE', 'OPTIONS'])('rejects %s without database writes', async method => {
    const db = setup();
    const result = await onRequest({ request: request({ method }), env: db.env });
    expect(result.status).toBe(405);
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'cross-origin', options: { headers: { Origin: 'https://evil.example' } } },
    { name: 'missing origin', options: { headers: { Origin: '' } } },
    { name: 'wrong request host', options: { url: 'https://other.example/api/visit' } },
  ])('rejects $name before a database write', async ({ options }) => {
    const db = setup();
    const result = await onRequest({ request: request(options), env: db.env });
    expect(result.status).toBe(403);
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it('fails closed when the allowed origin is not configured', async () => {
    const db = setup();
    delete db.env.ANALYTICS_ALLOWED_ORIGIN;
    const result = await onRequest({ request: request(), env: db.env });
    expect(result.status).toBe(503);
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it('rejects alternate paths that could bypass a path-specific edge limit', async () => {
    const db = setup();
    const result = await onRequest({ request: request({ url: `${origin}/api/visit/` }), env: db.env });
    expect(result.status).toBe(404);
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'non JSON', options: { headers: { 'Content-Type': 'text/plain' } } },
    { name: 'malformed JSON', options: { body: '{' } },
    { name: 'non-v4 UUID', options: { body: JSON.stringify({ visitor_id: '6ba7b810-9dad-11d1-80b4-00c04fd430c8' }) } },
    { name: 'extra data', options: { body: JSON.stringify({ visitor_id: id, ip: 'x' }) } },
    { name: 'oversized body', options: { body: ' '.repeat(257) } },
  ])('rejects $name without a database write', async ({ options }) => {
    const db = setup();
    const result = await onRequest({ request: request(options), env: db.env });
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.status).toBeLessThan(500);
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it('returns an empty failure response when D1 is unavailable', async () => {
    const db = setup();
    db.run.mockRejectedValue(new Error('database credentials'));
    const result = await onRequest({ request: request(), env: db.env });
    expect(result.status).toBe(503);
    expect(await result.text()).toBe('');
  });

  it('treats an unsuccessful D1 result as a failure', async () => {
    const db = setup();
    db.run.mockResolvedValue({ success: false });
    const result = await onRequest({ request: request(), env: db.env });
    expect(result.status).toBe(503);
    expect(await result.text()).toBe('');
  });

  it('limits actual bytes even when the declared length is smaller', async () => {
    const db = setup();
    const result = await onRequest({ request: request({ headers: { 'Content-Length': '1' }, body: '测'.repeat(100) }), env: db.env });
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.status).toBeLessThan(500);
    expect(db.prepare).not.toHaveBeenCalled();
  });
});
