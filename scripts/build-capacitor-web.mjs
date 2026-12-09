#!/usr/bin/env node
// Bundle the app locally for Capacitor and point its same-origin Pages API calls at production.
// The normal `npm run build` stays same-origin for Cloudflare Pages/PWA deployment.
import { build } from 'vite';

const apiBase = (process.env.MOTORBOY_CAPACITOR_API_BASE || 'https://motorboy-shop.pages.dev').trim();
let parsed;
try {
  parsed = new URL(apiBase);
} catch {
  throw new Error(`Invalid MOTORBOY_CAPACITOR_API_BASE: ${apiBase}`);
}
if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
  throw new Error('The Capacitor API base must be a plain HTTPS origin without credentials, path, query, or hash.');
}

process.env.VITE_MOTORBOY_API_BASE = parsed.origin;
console.log(`[capacitor] Bundling web assets with API origin ${parsed.origin}`);
await build({ mode: 'production' });
