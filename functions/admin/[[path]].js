import { checkHost, configured, response, securityHeaders } from '../_shared/admin.js';

export async function onRequest({ request, env }) {
  if (!checkHost(request, env)) return response(403);
  if (!configured(env)) return response(503);
  if (request.method !== 'GET') return response(405, undefined, { Allow: 'GET' });
  const url = new URL(request.url);
  if (url.pathname === '/admin/') return response(308, undefined, { Location: '/admin' });
  if (url.pathname !== '/admin') return response(404);
  try {
    const asset = await env.ASSETS.fetch(new Request(new URL('/', url), { method: 'GET' }));
    if (!asset.ok) return response(503);
    const headers = new Headers(asset.headers);
    for (const name of [...headers.keys()]) if (name.toLowerCase().startsWith('access-control-')) headers.delete(name);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    headers.delete('ETag');
    headers.delete('Last-Modified');
    return new Response(asset.body, { status: 200, headers });
  } catch { return response(503); }
}
