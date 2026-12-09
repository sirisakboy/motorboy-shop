import assert from 'node:assert/strict';
import { apiUrl } from '../src/lib/apiUrl';
import { onRequest } from '../functions/_middleware';

assert.equal(
  apiUrl('/api/chat', 'https://motorboy-shop.pages.dev'),
  'https://motorboy-shop.pages.dev/api/chat',
  'Capacitor API calls should target the live Pages API',
);
assert.equal(
  apiUrl('/api/cloud-sync/pull?inventory=1', 'https://motorboy-shop.pages.dev'),
  'https://motorboy-shop.pages.dev/api/cloud-sync/pull?inventory=1',
);
assert.equal(apiUrl('/api/health', ''), '/api/health', 'the web build remains same-origin');
assert.equal(apiUrl('/icons/icon-512.png', 'https://motorboy-shop.pages.dev'), '/icons/icon-512.png');
assert.equal(apiUrl('https://example.com/api/health', 'https://motorboy-shop.pages.dev'), 'https://example.com/api/health');

let nextCalls = 0;
const allowed = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/health', {
    headers: { Origin: 'https://localhost' },
  }),
  next: async () => {
    nextCalls++;
    return new Response('{"status":"ok"}', { headers: { 'Content-Type': 'application/json', Vary: 'Accept-Encoding' } });
  },
});
assert.equal(allowed.status, 200);
assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://localhost');
assert.equal(allowed.headers.get('Vary'), 'Accept-Encoding, Origin');
assert.equal(nextCalls, 1);

const preflight = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/chat', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-gemini-key',
    },
  }),
  next: async () => {
    throw new Error('Allowed preflight should not reach an API handler');
  },
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'authorization,content-type,x-gemini-key,x-shop-inventory-pin');

const untrustedPreflight = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/chat', {
    method: 'OPTIONS',
    headers: { Origin: 'https://attacker.example', 'Access-Control-Request-Method': 'POST' },
  }),
  next: async () => {
    throw new Error('Untrusted preflight should not reach an API handler');
  },
});
assert.equal(untrustedPreflight.status, 403);
assert.equal(untrustedPreflight.headers.get('Access-Control-Allow-Origin'), null);

console.log('Capacitor API routing and locked CORS tests passed.');
