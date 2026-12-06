import { onRequestDelete } from '../functions/api/inventory/items/[id]';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';

type AnyRow = Record<string, any>;
class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, args, this.db); }
  async first(): Promise<AnyRow | null> {
    if (this.sql.includes('is_active AS isActive')) return this.db.current;
    if (this.sql.includes('SELECT * FROM inventory_items')) return this.db.current;
    return null;
  }
}
class FakeD1 {
  current: AnyRow | null = { id: 'part-1', version: 2, isActive: 1, stock_quantity: 4 };
  changes = [1, 1];
  batches: Array<Array<{sql:string;args:any[]}>> = [];
  prepare(sql: string) { return new FakeStatement(sql, [], this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((s: any) => ({ sql: s.sql, args: s.args })));
    return statements.map((_, i) => ({ meta: { changes: this.changes[i] ?? 1 } }));
  }
}
function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
const secret = 'inventory-deactivate-test-secret-with-over-thirty-two-characters';
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token).split(';')[0];
function context(db: FakeD1, body: unknown, authenticated = true, expectedId = 'part-1') {
  const env = { DB: db, SHOP_INVENTORY_SESSION_SECRET: secret } as unknown as InventoryEnv;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (authenticated) headers.set('Cookie', cookie);
  return {
    request: new Request('https://shop.test/api/inventory/items/' + expectedId, {
      method: 'DELETE', headers, body: JSON.stringify(body),
    }),
    env, params: { id: expectedId }, next: async () => new Response('next'), waitUntil: () => {},
  } as any;
}

const unauthDb = new FakeD1();
const unauth = await onRequestDelete(context(unauthDb, { expectedVersion: 2 }, false));
check('unauthenticated deactivation is rejected', unauth.status === 401 && unauthDb.batches.length === 0);

const noVersion = await onRequestDelete(context(new FakeD1(), {}));
check('expected version is required', noVersion.status === 400);

const staleDb = new FakeD1();
const stale = await onRequestDelete(context(staleDb, { expectedVersion: 1 }));
check('stale version is rejected before write', stale.status === 409 && staleDb.batches.length === 0);

const missingDb = new FakeD1();
missingDb.current = null;
const missing = await onRequestDelete(context(missingDb, { expectedVersion: 2 }));
check('unknown item returns 404', missing.status === 404);

const inactiveDb = new FakeD1();
inactiveDb.current = { id: 'part-1', version: 2, isActive: 0 };
const inactive = await onRequestDelete(context(inactiveDb, { expectedVersion: 2 }));
check('already inactive item returns 404', inactive.status === 404);

const validDb = new FakeD1();
const valid = await onRequestDelete(context(validDb, { expectedVersion: 2 }));
const validBody = await valid.json() as any;
check('valid deactivation succeeds and increments version', valid.status === 200 && validBody.isActive === false && validBody.version === 3);
check('deactivation and audit are batched together', validDb.batches[0]?.length === 2);
check('deactivation uses soft-delete, never physical DELETE', validDb.batches[0]?.[0]?.sql.includes('SET is_active=0') && !validDb.batches[0]?.[0]?.sql.trimStart().startsWith('DELETE'));
check('audit action is deactivate', validDb.batches[0]?.[1]?.sql.includes("'deactivate'"));

const raceDb = new FakeD1();
raceDb.changes = [0, 0];
const race = await onRequestDelete(context(raceDb, { expectedVersion: 2 }));
check('concurrent deactivation conflict is returned', race.status === 409);

console.log('inventory deactivation API: 9 passed, 0 failed');
