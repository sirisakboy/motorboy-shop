import { InventoryCloudWriteError, pushInventoryDeactivation } from '../src/services/inventoryCloud';
import type { InventoryOutboxRecord } from '../src/lib/db';

function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
async function rejects(run: () => Promise<unknown>, predicate: (error: unknown) => boolean) {
  try { await run(); return false; } catch (error) { return predicate(error); }
}
function operation(overrides: Partial<InventoryOutboxRecord> = {}): InventoryOutboxRecord {
  return { id: 'op-deactivate-01', idempotencyKey: 'idem-deactivate-01', entityId: 'item/001',
    operation: 'deactivate', payloadJson: '{}', expectedVersion: 7, status: 'sending', attempts: 1,
    createdAt: '2026-12-06T00:00:00.000Z', updatedAt: '2026-12-06T00:00:01.000Z', ...overrides };
}
const originalFetch = globalThis.fetch;
let captured: { url: string; init?: RequestInit } = { url: '' };
try {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured = { url: String(input), init };
    return new Response(JSON.stringify({ ok: true, id: 'item/001', isActive: false, version: 8,
      updatedAt: '2026-12-06T00:00:02.000Z', replayed: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  const result = await pushInventoryDeactivation(operation());
  const sent = JSON.parse(String(captured.init?.body));
  const headers = new Headers(captured.init?.headers);
  check('deactivation calls encoded item endpoint with DELETE and same-origin credentials',
    captured.url === '/api/inventory/items/item%2F001' && captured.init?.method === 'DELETE' && captured.init?.credentials === 'same-origin');
  check('expectedVersion and stable idempotency key are forwarded', sent.expectedVersion === 7 &&
    sent.idempotencyKey === 'idem-deactivate-01' && headers.get('X-Request-ID') === 'idem-deactivate-01');
  check('successful replay response is validated and returned', result.id === 'item/001' &&
    result.isActive === false && result.version === 8 && result.replayed === true);
  check('queued record cannot send before explicit sending transition',
    await rejects(() => pushInventoryDeactivation(operation({ status: 'queued' })),
      (error) => error instanceof Error && error.message.includes('marked sending')));
  check('upsert operation cannot use deactivation transport',
    await rejects(() => pushInventoryDeactivation(operation({ operation: 'upsert' })),
      (error) => error instanceof Error && error.message.includes('Only deactivation')));
  check('deactivation requires a positive expectedVersion',
    await rejects(() => pushInventoryDeactivation(operation({ expectedVersion: null })),
      (error) => error instanceof Error && error.message.includes('positive expectedVersion')));
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, error: 'version conflict', conflict: true }), { status: 409 })) as typeof fetch;
  check('409 remains a typed conflict and is never treated as success',
    await rejects(() => pushInventoryDeactivation(operation()),
      (error) => error instanceof InventoryCloudWriteError && error.status === 409 && error.conflict));
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, id: 'item/001', isActive: false, version: 9,
    updatedAt: '2026-12-06T00:00:02.000Z' }), { status: 200 })) as typeof fetch;
  check('unexpected version response is rejected',
    await rejects(() => pushInventoryDeactivation(operation()),
      (error) => error instanceof InventoryCloudWriteError));
} finally { globalThis.fetch = originalFetch; }
console.log('inventory cloud deactivation transport: 8 passed, 0 failed');
