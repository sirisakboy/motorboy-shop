import {
  InventoryCloudWriteError,
  pushInventoryUpsert,
} from '../src/services/inventoryCloud';
import type { InventoryOutboxRecord } from '../src/lib/db';

function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
async function rejects(run: () => Promise<unknown>, predicate: (error: unknown) => boolean) {
  try {
    await run();
    return false;
  } catch (error) {
    return predicate(error);
  }
}
function operation(overrides: Partial<InventoryOutboxRecord> = {}): InventoryOutboxRecord {
  return {
    id: 'op-0001',
    idempotencyKey: 'idem-0001',
    entityId: 'item-001',
    operation: 'upsert',
    payloadJson: JSON.stringify({
      id: 'item-001',
      name: 'หัวเทียนทดสอบ',
      partNo: 'SP-001',
      category: 'ระบบจุดระเบิด',
      stockDelta: 2,
      sellPrice: 120,
      costPrice: 80,
      costSource: 'purchase_invoice',
      costReference: 'INV-001',
    }),
    expectedVersion: 4,
    status: 'sending',
    attempts: 1,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:01.000Z',
    ...overrides,
  };
}

const originalFetch = globalThis.fetch;
let captured: { url: string; init?: RequestInit } = { url: '' };
try {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured = { url: String(input), init };
    return new Response(JSON.stringify({
      ok: true, id: 'item-001', version: 5, stock: 7,
      updatedAt: '2026-12-06T00:00:02.000Z',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const result = await pushInventoryUpsert(operation());
  const sent = JSON.parse(String(captured.init?.body));
  const headers = new Headers(captured.init?.headers);
  check('upsert calls the authenticated same-origin inventory API', captured.url === '/api/inventory/items'
    && captured.init?.method === 'POST' && captured.init?.credentials === 'same-origin');
  check('optimistic expectedVersion is forwarded unchanged', sent.expectedVersion === 4);
  check('stable idempotency key is forwarded in body and request ID', sent.idempotencyKey === 'idem-0001'
    && headers.get('X-Request-ID') === 'idem-0001');
  check('successful API response is validated and returned', result.id === 'item-001'
    && result.version === 5 && result.stock === 7);

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    captured = { url: '/api/inventory/items', init };
    return new Response(JSON.stringify({
      ok: true, id: 'item-001', version: 1, stock: 0,
      updatedAt: '2026-12-06T00:00:02.000Z',
    }), { status: 201 });
  }) as typeof fetch;
  await pushInventoryUpsert(operation({ expectedVersion: null }));
  const createBody = JSON.parse(String(captured?.init?.body));
  check('new item omits expectedVersion rather than sending null', !('expectedVersion' in createBody));

  check('queued record cannot be sent before explicit sending transition',
    await rejects(() => pushInventoryUpsert(operation({ status: 'queued' })),
      (error) => error instanceof Error && error.message.includes('marked sending')));

  check('deactivation cannot use the upsert transport',
    await rejects(() => pushInventoryUpsert(operation({ operation: 'deactivate' })),
      (error) => error instanceof Error && error.message.includes('Only inventory upsert')));

  check('payload entity mismatch is rejected before network request',
    await rejects(() => pushInventoryUpsert(operation({
      payloadJson: JSON.stringify({ id: 'another-item', name: 'bad' }),
    })), (error) => error instanceof Error && error.message.includes('does not match')));

  check('local image data is rejected before network request',
    await rejects(() => pushInventoryUpsert(operation({
      payloadJson: JSON.stringify({ id: 'item-001', imageDataUrl: 'data:image/png;base64,AAAA' }),
    })), (error) => error instanceof Error && error.message.includes('Local image data')));

  check('nested local image data is rejected before network request',
    await rejects(() => pushInventoryUpsert(operation({
      payloadJson: JSON.stringify({ id: 'item-001', metadata: { imageDataUrl: 'private-local-image' } }),
    })), (error) => error instanceof Error && error.message.includes('Local image data')));

  check('non-integer stock delta is rejected before network request',
    await rejects(() => pushInventoryUpsert(operation({
      payloadJson: JSON.stringify({ id: 'item-001', stockDelta: 1.5 }),
    })), (error) => error instanceof Error && error.message.includes('stockDelta')));

  globalThis.fetch = (async () => new Response(JSON.stringify({
    ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขจากอุปกรณ์อื่นแล้ว', conflict: true,
  }), { status: 409 })) as typeof fetch;
  check('409 is surfaced as a typed conflict and is not treated as success',
    await rejects(() => pushInventoryUpsert(operation()),
      (error) => error instanceof InventoryCloudWriteError && error.status === 409 && error.conflict));
} finally {
  globalThis.fetch = originalFetch;
}

console.log('inventory cloud write transport: 10 passed, 0 failed');
