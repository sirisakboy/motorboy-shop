import { onRequestPost } from '../functions/api/inventory/items';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';

type AnyRow = Record<string, any>;
class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, args, this.db); }
  async first(): Promise<AnyRow | null> {
    if (this.sql.includes('request_hash AS requestHash')) {
      const row = this.db.operationKeys.get(this.args[0]);
      return row ? { requestHash: row.requestHash, itemId: row.itemId, operation: row.operation, resultJson: row.resultJson } : null;
    }
    if (this.sql.includes('SELECT id, version, is_active')) return this.db.existing;
    if (this.sql.includes('SELECT * FROM inventory_items')) return this.db.existing;
    return null;
  }
  async all() { return { results: [] }; }
  async run() { return { success: true, meta: { changes: 1 } }; }
}
class FakeD1 {
  existing: AnyRow | null = null;
  batchChanges: number[] | null = null;
  batchError: Error | null = null;
  operationKeys = new Map<string, AnyRow>();
  batches: Array<Array<{sql:string;args:any[]}>> = [];
  prepare(sql: string) { return new FakeStatement(sql, [], this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((s: any) => ({ sql: s.sql, args: s.args })));
    if (this.batchError) throw this.batchError;
    const firstArgs = (statements[0] as any).args;
    const [key, token, requestHash, itemId, createdAt] = firstArgs;
    const claimed = !this.operationKeys.has(key);
    if (claimed) this.operationKeys.set(key, { claimToken: token, requestHash, itemId, operation: 'upsert', resultJson: null, createdAt });
    const changes = statements.map((_, i) => this.batchChanges?.[i] ?? 1);
    changes[0] = claimed ? 1 : 0;
    if (!claimed || changes[1] === 0) {
      for (let i = 1; i < changes.length; i++) changes[i] = 0;
    } else if (changes[changes.length - 1] === 1) {
      const resultArgs = (statements[statements.length - 1] as any).args;
      this.operationKeys.get(key)!.resultJson = resultArgs[0];
    }
    return changes.map((count) => ({ success: true, meta: { changes: count } }));
  }
}
function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
const secret = 'inventory-api-test-secret-with-more-than-thirty-two-characters';
const pin = 'test-owner-pin-1234';
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token).split(';')[0];
const base = {
  id: 'item-create-001',
  name: 'หัวเทียนทดสอบ',
  partNo: 'TEST-SPARK-001',
  category: 'ระบบจุดระเบิด',
  sellPrice: 120,
  minThreshold: 2,
};
function context(db: FakeD1, body: unknown, authenticated = true) {
  const env = {
    DB: db,
    SHOP_INVENTORY_PIN: pin,
    SHOP_INVENTORY_SESSION_SECRET: secret,
  } as unknown as InventoryEnv;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (authenticated) headers.set('Cookie', cookie);
  return {
    request: new Request('https://shop.test/api/inventory/items', {
      method: 'POST', headers, body: JSON.stringify(body),
    }),
    env, params: {}, next: async () => new Response('next'), waitUntil: () => {},
  } as any;
}

const unauthDb = new FakeD1();
const unauth = await onRequestPost(context(unauthDb, { ...base, sellPrice: 120 }, false));
check('unauthenticated writes are rejected', unauth.status === 401 && unauthDb.batches.length === 0);

const unknownReceipt = await onRequestPost(context(new FakeD1(), {
  ...base, stockDelta: 3, idempotencyKey: 'receipt-unknown-cost',
}));
check('positive stock receipt without purchase cost is rejected', unknownReceipt.status === 400);

const missingEvidence = await onRequestPost(context(new FakeD1(), {
  ...base, costPrice: 80, stockDelta: 3, idempotencyKey: 'receipt-no-evidence',
}));
check('known cost without source/reference is rejected', missingEvidence.status === 400);

const belowCost = await onRequestPost(context(new FakeD1(), {
  ...base, costPrice: 121, costSource: 'owner_confirmed',
  costReference: 'owner-note-001',
}));
check('sell price below purchase cost is rejected', belowCost.status === 400);

const missingId = await onRequestPost(context(new FakeD1(), {
  ...base, id: '', costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-MISSING-ID', stockDelta: 1, idempotencyKey: 'missing-item-id-001',
}));
check('stable item ID is required for idempotent writes', missingId.status === 400);

const noIdempotency = await onRequestPost(context(new FakeD1(), {
  ...base, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-001', stockDelta: 2,
}));
check('all inventory writes require a stable idempotency key', noIdempotency.status === 400);

const invalidFitment = await onRequestPost(context(new FakeD1(), {
  ...base, compatibleModels: Array.from({ length: 31 }, (_, index) => `Model ${index}`),
  idempotencyKey: 'invalid-fitment-models-001',
}));
check('fitment API rejects more than 30 model labels', invalidFitment.status === 400);

const invalidFitmentLength = await onRequestPost(context(new FakeD1(), {
  ...base, compatibleModels: ['X'.repeat(81)],
  idempotencyKey: 'invalid-fitment-length-001',
}));
check('fitment API rejects model labels longer than 80 characters', invalidFitmentLength.status === 400);

const createDb = new FakeD1();
const created = await onRequestPost(context(createDb, {
  ...base, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-2026-001', stockDelta: 3,
  compatibleModels: ['Wave 110i', 'Wave 125i'],
  idempotencyKey: 'motorboy-test-receipt-001',
}));
const createdBody = await created.json() as any;
check('valid item and receipt are created', created.status === 201 && createdBody.ok && createdBody.stock === 3);
check('idempotency claim, create, movement, audit and result are batched together', createDb.batches[0]?.length === 5);
check('confirmed vehicle fitment labels are persisted as JSON', createDb.batches[0]?.[1]?.args.includes('["Wave 110i","Wave 125i"]'));
check('movement carries stable idempotency key', createDb.batches[0]?.[2]?.args.includes('motorboy-test-receipt-001'));

const existing = {
  id: 'item-existing', version: 4, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
  stock_quantity: 5, name: 'หัวเทียนเดิม',
};
const inactiveDb = new FakeD1();
inactiveDb.existing = { ...existing, isActive: 0 };
const inactiveWrite = await onRequestPost(context(inactiveDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD', idempotencyKey: 'inactive-item-write-001',
}));
check('deactivated inventory rows cannot be edited through the upsert endpoint', inactiveWrite.status === 409 && inactiveDb.batches.length === 0);

const staleDb = new FakeD1();
staleDb.existing = existing;
const stale = await onRequestPost(context(staleDb, {
  ...base, id: 'item-existing', expectedVersion: 3, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
  idempotencyKey: 'stale-version-write-001',
}));
check('stale client version is rejected before write', stale.status === 409 && staleDb.batches.length === 0);

const clearCostDb = new FakeD1();
clearCostDb.existing = existing;
const clearCost = await onRequestPost(context(clearCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: null,
  idempotencyKey: 'clear-cost-write-001',
}));
check('verified purchase cost cannot be cleared', clearCost.status === 400);

const changedCostDb = new FakeD1();
changedCostDb.existing = existing;
const changedCost = await onRequestPost(context(changedCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: 90,
  costSource: 'purchase_invoice', idempotencyKey: 'change-cost-write-001',
}));
check('changing cost requires new reference evidence', changedCost.status === 400);

const preserveCostDb = new FakeD1();
preserveCostDb.existing = existing;
const preserved = await onRequestPost(context(preserveCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4, idempotencyKey: 'preserve-cost-write-001',
}));
check('ordinary edit preserves existing verified cost', preserved.status === 200);
check('preserved cost and provenance are written unchanged', preserveCostDb.batches[0]?.[1]?.args.includes(80)
  && preserveCostDb.batches[0]?.[1]?.args.includes('INV-2026-OLD'));

const insufficientDb = new FakeD1();
insufficientDb.existing = existing;
const insufficient = await onRequestPost(context(insufficientDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
  stockDelta: -6, idempotencyKey: 'issue-too-many',
}));
check('stock cannot be reduced below zero', insufficient.status === 400);

const concurrentDb = new FakeD1();
concurrentDb.existing = existing;
concurrentDb.batchChanges = [0, 0, 0];
const concurrent = await onRequestPost(context(concurrentDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
  stockDelta: -1, idempotencyKey: 'concurrent-stale-op',
}));
check('concurrent stale operation is reported as conflict', concurrent.status === 409);

const duplicateDb = new FakeD1();
duplicateDb.batchError = new Error('UNIQUE constraint failed: inventory_stock_movements.idempotency_key');
const duplicate = await onRequestPost(context(duplicateDb, {
  ...base, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-2026-002', stockDelta: 1,
  idempotencyKey: 'motorboy-test-receipt-001',
}));
const duplicateBody = await duplicate.json() as any;
check('duplicate idempotency key is returned as conflict', duplicate.status === 409 && duplicateBody.duplicate === true);

const replayDb = new FakeD1();
const firstWrite = await onRequestPost(context(replayDb, {
  ...base, costPrice: 80, costSource: 'purchase_invoice', costReference: 'INV-REPLAY-001',
  stockDelta: 2, idempotencyKey: 'stable-replay-write-001',
}));
const firstWriteBody = await firstWrite.json() as any;
const replayWrite = await onRequestPost(context(replayDb, {
  ...base, costPrice: 80, costSource: 'purchase_invoice', costReference: 'INV-REPLAY-001',
  stockDelta: 2, idempotencyKey: 'stable-replay-write-001',
}));
const replayWriteBody = await replayWrite.json() as any;
check('same key and exact payload replays the original committed result', replayWrite.status === 200
  && replayWriteBody.replayed === true && replayWriteBody.version === firstWriteBody.version);
check('replayed write does not execute a second D1 batch', replayDb.batches.length === 1);

const mismatchedReplay = await onRequestPost(context(replayDb, {
  ...base, sellPrice: 121, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-REPLAY-001', stockDelta: 2, idempotencyKey: 'stable-replay-write-001',
}));
const mismatchedReplayBody = await mismatchedReplay.json() as any;
check('same key with a changed payload is rejected as conflict', mismatchedReplay.status === 409
  && mismatchedReplayBody.duplicate === true);

console.log('inventory write API: 20 passed, 0 failed');
