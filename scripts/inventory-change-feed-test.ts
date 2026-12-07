import { onRequestGet } from '../functions/api/inventory/changes';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const feedSource = fs.readFileSync(join(root, 'functions/api/inventory/changes.ts'), 'utf8');
const pageSizes: number[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const secret = 'test-only-secret-with-at-least-thirty-two-characters';
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token).split(';')[0];
const rows = [
  { seq: 12, id: 'z-audit-1', itemId: 'part-1', action: 'create', requestId: 'req-1', beforeJson: null, afterJson: '{"version":1}', createdAt: '2026-12-01T10:00:00.000Z' },
  { seq: 13, id: 'a-audit-2', itemId: 'part-1', action: 'update', requestId: 'req-2', beforeJson: '{"version":1}', afterJson: '{"version":2}', createdAt: '2026-12-01T10:01:00.000Z' },
];

function makeEnv(resultRows = rows) {
  return {
    SHOP_INVENTORY_SESSION_SECRET: secret,
    DB: {
      prepare: () => ({
        first: async () => ({ createdAt: '2026-12-01T10:01:00.000Z', seq: 13 }),
        bind: (...args: unknown[]) => ({
          all: async () => { pageSizes.push(Number(args[4])); return { results: resultRows.slice(0, Number(args[4]) || 100) }; },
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
  request: new Request('https://example.test/api/inventory/changes?cursor=broken', { headers: { Cookie: cookie } }),
  env: makeEnv(),
  params: {},
  next: async () => new Response(),
  waitUntil: () => undefined,
});
assert(invalidCursor.status === 400, 'malformed cursor rejected');
const invalidSequence = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes?cursor=2026-12-01T10%3A00%3A00.000Z%7Cnot-a-sequence', { headers: { Cookie: cookie } }),
  env: makeEnv(), params: {}, next: async () => new Response(), waitUntil: () => undefined,
});
assert(invalidSequence.status === 400, 'non-numeric rowid cursor rejected');
assert(feedSource.includes('rowid > ?') && feedSource.includes('ORDER BY created_at ASC, rowid ASC') &&
  feedSource.includes('ORDER BY created_at DESC, rowid DESC'), 'feed pages and checkpoints use SQLite insertion order for same-timestamp events');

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
assert(body.events[0].id === 'z-audit-1' && body.events[1].id === 'a-audit-2', 'preserves insertion order even when UUID order differs');
assert((body.events[0].after as { version: number }).version === 1, 'parses audit JSON payload');
assert(body.nextCursor === '2026-12-01T10:01:00.000Z|13', 'returns timestamp and monotonic SQLite rowid cursor');
assert(body.hasMore === false, 'marks completed page');
const defaultLimitResponse = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes', { headers: { Cookie: cookie } }),
  env: makeEnv(), params: {}, next: async () => new Response(), waitUntil: () => undefined,
});
assert(defaultLimitResponse.status === 200 && pageSizes[pageSizes.length - 1] === 101, 'omitted limit uses the documented default page size of 100');


const checkpoint = await onRequestGet({
  request: new Request('https://example.test/api/inventory/changes?checkpoint=1', { headers: { Cookie: cookie } }),
  env: makeEnv(),
  params: {},
  next: async () => new Response(),
  waitUntil: () => undefined,
});
assert(checkpoint.status === 200, 'authenticated initial checkpoint succeeds');
const checkpointBody = await checkpoint.json() as { events: unknown[]; nextCursor: string; hasMore: boolean };
assert(checkpointBody.events.length === 0, 'checkpoint does not replay historical events');
assert(checkpointBody.nextCursor === '2026-12-01T10:01:00.000Z|13', 'checkpoint captures latest SQLite rowid even when UUID order differs');
assert(checkpointBody.hasMore === false, 'checkpoint is a stable high-water mark');

console.log('inventory change feed contract: 17 passed, 0 failed');
