import { onRequestPost } from '../functions/api/inventory/items';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';

type AnyRow = Record<string, any>;
class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, args, this.db); }
  async first(): Promise<AnyRow | null> {
    if (this.sql.includes('SELECT id, version, cost_price')) return this.db.existing;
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
  batches: Array<Array<{sql:string;args:any[]}>> = [];
  prepare(sql: string) { return new FakeStatement(sql, [], this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((s: any) => ({ sql: s.sql, args: s.args })));
    if (this.batchError) throw this.batchError;
    return statements.map((_, i) => ({ success: true, meta: { changes: this.batchChanges?.[i] ?? 1 } }));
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

const noIdempotency = await onRequestPost(context(new FakeD1(), {
  ...base, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-001', stockDelta: 2,
}));
check('stock movements require an idempotency key', noIdempotency.status === 400);

const createDb = new FakeD1();
const created = await onRequestPost(context(createDb, {
  ...base, costPrice: 80, costSource: 'purchase_invoice',
  costReference: 'INV-2026-001', stockDelta: 3,
  idempotencyKey: 'motorboy-test-receipt-001',
}));
const createdBody = await created.json() as any;
check('valid item and receipt are created', created.status === 201 && createdBody.ok && createdBody.stock === 3);
check('create, movement and audit are batched together', createDb.batches[0]?.length === 3);
check('movement carries stable idempotency key', createDb.batches[0]?.[1]?.args.includes('motorboy-test-receipt-001'));

const existing = {
  id: 'item-existing', version: 4, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
  stock_quantity: 5, name: 'หัวเทียนเดิม',
};
const staleDb = new FakeD1();
staleDb.existing = existing;
const stale = await onRequestPost(context(staleDb, {
  ...base, id: 'item-existing', expectedVersion: 3, costPrice: 80,
  costSource: 'purchase_invoice', costReference: 'INV-2026-OLD',
}));
check('stale client version is rejected before write', stale.status === 409 && staleDb.batches.length === 0);

const clearCostDb = new FakeD1();
clearCostDb.existing = existing;
const clearCost = await onRequestPost(context(clearCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: null,
}));
check('verified purchase cost cannot be cleared', clearCost.status === 400);

const changedCostDb = new FakeD1();
changedCostDb.existing = existing;
const changedCost = await onRequestPost(context(changedCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4, costPrice: 90,
  costSource: 'purchase_invoice',
}));
check('changing cost requires new reference evidence', changedCost.status === 400);

const preserveCostDb = new FakeD1();
preserveCostDb.existing = existing;
const preserved = await onRequestPost(context(preserveCostDb, {
  ...base, id: 'item-existing', expectedVersion: 4,
}));
check('ordinary edit preserves existing verified cost', preserved.status === 200);
check('preserved cost and provenance are written unchanged', preserveCostDb.batches[0]?.[0]?.args.includes(80)
  && preserveCostDb.batches[0]?.[0]?.args.includes('INV-2026-OLD'));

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

console.log('inventory write API: 14 passed, 0 failed');
