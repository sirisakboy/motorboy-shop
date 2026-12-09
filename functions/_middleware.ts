// Capacitor's bundled Android WebView runs at https://localhost and calls the same public
// Cloudflare Pages APIs as the website. Keep CORS locked to that exact, credential-free origin;
// the regular website stays same-origin and gets no CORS headers.
const CAPACITOR_ANDROID_ORIGIN = 'https://localhost';
const API_PREFIX = '/api/';
const ALLOWED_REQUEST_HEADERS = 'authorization,content-type,x-gemini-key,x-shop-inventory-pin';
const ALLOWED_METHODS = 'GET,HEAD,POST,OPTIONS';

type PagesMiddlewareContext = {
  request: Request;
  next: () => Promise<Response>;
};

function capacitorCorsHeaders(request: Request): Headers | null {
  if (request.headers.get('Origin') !== CAPACITOR_ANDROID_ORIGIN) return null;
  return new Headers({
    'Access-Control-Allow-Origin': CAPACITOR_ANDROID_ORIGIN,
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Allow-Headers': ALLOWED_REQUEST_HEADERS,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  });
}

export async function onRequest({ request, next }: PagesMiddlewareContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(API_PREFIX)) return next();

  const cors = capacitorCorsHeaders(request);
  if (request.method === 'OPTIONS') {
    // Only the bundled Capacitor app gets a successful preflight response.
    return new Response(null, { status: cors ? 204 : 403, headers: cors || undefined });
  }

  const response = await next();
  if (!cors) return response;

  const headers = new Headers(response.headers);
  for (const [name, value] of cors) {
    if (name.toLowerCase() === 'vary') {
      const currentVary = headers.get('Vary') || '';
      const hasOrigin = currentVary.split(',').some((item) => item.trim().toLowerCase() === 'origin');
      if (!hasOrigin) headers.set('Vary', currentVary ? `${currentVary}, Origin` : 'Origin');
    } else {
      headers.set(name, value);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
