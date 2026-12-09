/**
 * Resolve MotorBoy Pages API URLs.
 *
 * The web/PWA build keeps `/api/...` same-origin. The separately bundled Capacitor app uses
 * `VITE_MOTORBOY_API_BASE=https://motorboy-shop.pages.dev`, because its secure local WebView
 * origin is `https://localhost`. Static assets and all unrelated URLs remain local/unchanged.
 */
const configuredApiBase = import.meta.env?.VITE_MOTORBOY_API_BASE?.trim().replace(/\/+$/, '') || '';

export function apiUrl(path: string, apiBase = configuredApiBase): string {
  if (!path || typeof path !== 'string') return path;
  if (/^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(path)) return path;
  if (!/^\/api(?:\/|\?|$)/.test(path)) return path;
  const base = apiBase.trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}
