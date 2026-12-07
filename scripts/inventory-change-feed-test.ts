import { onRequestGet } from '../functions/api/inventory/changes';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const secret = 'test-only-secret-with-at-least-thirty-two-characters';
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token).split(';')[0];
const rows = [
  { id: 'audit-1', itemId: 'part-1', action: 'create', requestId: 'req-1', before: null, after: '{"version":1}', createdAt: '2026-12-01T10:00:00.000Z' },
  { id: 'audit-2', itemId: 'part-1', action: 'update', requestId: 'req-2', before: '{"version":1}', after: '{"version":2}', createdAt: '2026-12-01T10:01:00.000Z' },
];

function makeEnv(resultRows = rows) {
  return {
    SHOP_INVENTORY_SESSION_SECRET: secret,
    DB: {
      prepare: () => ({
        bind: (...args: unknown[]) => ({
          all: async () => ({ results: resultRows.slice(0, Number(args[4]) || 100) }),
        }),
      }),
    },
  } as unknown as InventoryEnv;
}

const unauthorized = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes'),
  env: makeEnv(),
  params: {},
  next: async () => new Response(),
  waitUntil: () => undefined,
});
assert(unauthorized.status === 401, 'unauthenticated change feed rejected');

const invalidCursor = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes?cursor=broken'),
  env: makeEnv(),
  params: {},
  next: async () => new Response(),
  waitUntil: () => undefined,
});
assert(invalidCursor.status === 400, 'malformed cursor rejected');

const response = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes?limit=10', { headers: { Cookie: cookie } }),
  env: makeEnv(),
  params: {},
  next: async () => new Response(),
  waitUntil: () => undefined,
});
assert(response.status === 200, 'authenticated change feed succeeds');
assert(response.headers.get('Cache-Control')?.includes('no-store'), 'change feed is not cached');
const body = await response.json() as { events: Array<{ id: string; after: unknown }>; nextCursor: string; hasMore: boolean };
assert(body.events.length === 2, 'returns audit events');
assert(body.events[0].id === 'audit-1' && body.events[1].id === 'audit-2', 'preserves stable event ordering');
assert((body.events[0].after as { version: number }).version === 1, 'parses audit JSON payload');
assert(body.nextCursor === '2026-12-01T10:01:00.000Z|audit-2', 'returns timestamp and id cursor');
assert(body.hasMore === false, 'marks completed page');

console.log('inventory change feed contract: 9 passed, 0 failed');
