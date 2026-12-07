import { onRequestDelete } from '../functions/api/inventory/items/[id]';
import { createInventorySession, inventoryCookie, type InventoryEnv } from '../functions/_inventory-auth';

type AnyRow = Record<string, any>;
class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, args, this.db); }
  async first(): Promise<AnyRow | null> {
    if (this.sql.includes('request_hash AS requestHash')) {
      const row = this.db.keys.get(this.args[0]);
      return row ? { requestHash: row.requestHash, itemId: row.itemId, operation: row.operation, resultJson: row.resultJson } : null;
    }
    if (this.sql.includes('SELECT * FROM inventory_items')) return this.db.current ? { ...this.db.current } : null;
    if (this.sql.includes('is_active AS isActive')) return this.db.current ? { id: this.db.current.id, version: this.db.current.version, isActive: this.db.current.isActive } : null;
    return null;
  }
}
class FakeD1 {
  current: AnyRow | null = { id: 'part-1', version: 2, isActive: 1, stock_quantity: 4 };
  keys = new Map<string, AnyRow>();
  audits = new Set<string>();
  batches: Array<Array<{sql:string;args:any[]}>> = [];
  prepare(sql: string) { return new FakeStatement(sql, [], this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((s: any) => ({ sql: s.sql, args: s.args })));
    const changes: number[] = [];
    const claim = (statements[0] as any).args;
    const [key, token, requestHash, itemId, createdAt] = claim;
    if (this.keys.has(key)) changes.push(0);
    else { this.keys.set(key, { claimToken: token, requestHash, itemId, operation: 'deactivate', resultJson: null, createdAt }); changes.push(1); }
    const update = (statements[1] as any).args;
    const expectedVersion = update[5];
    const owner = this.keys.get(key);
    const updated = !!owner && owner.claimToken === token && !!this.current && this.current.id === itemId &&
      this.current.version === expectedVersion && this.current.isActive === 1;
    if (updated) this.current = { ...this.current, isActive: 0, version: update[1], last_operation_id: token, deleted_at: update[0] };
    changes.push(updated ? 1 : 0);
    const auditId = (statements[2] as any).args[0];
    const audited = updated && !!this.current && this.current.last_operation_id === token;
    if (audited) this.audits.add(auditId);
    changes.push(audited ? 1 : 0);
    const resultArgs = (statements[3] as any).args;
    const saved = audited && this.keys.get(key)?.claimToken === token && this.audits.has(resultArgs[1]);
    if (saved) this.keys.get(key)!.resultJson = resultArgs[0];
    changes.push(saved ? 1 : 0);
    const cleanup = (statements[4] as any).args;
    const row = this.keys.get(cleanup[0]);
    const deleted = !!row && row.claimToken === cleanup[1] && row.resultJson === null;
    if (deleted) this.keys.delete(cleanup[0]);
    changes.push(deleted ? 1 : 0);
    return changes.map((count) => ({ meta: { changes: count } }));
  }
}
function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
const secret = 'inventory-deactivate-test-secret-with-over-thirty-two-characters';
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token).split(';')[0];
function context(db: FakeD1, body: unknown, authenticated = true, id = 'part-1', key = 'deactivate-key-001') {
  const env = { DB: db, SHOP_INVENTORY_SESSION_SECRET: secret } as unknown as InventoryEnv;
  const headers = new Headers({ 'Content-Type': 'application/json', 'X-Request-ID': key });
  if (authenticated) headers.set('Cookie', cookie);
  return { request: new Request('https://shop.test/api/inventory/items/' + id, { method: 'DELETE', headers, body: JSON.stringify(body) }),
    env, params: { id }, next: async () => new Response('next'), waitUntil: () => {} } as any;
}

const unauthDb = new FakeD1();
const unauth = await onRequestDelete(context(unauthDb, { expectedVersion: 2 }, false));
check('unauthenticated deactivation is rejected', unauth.status === 401 && unauthDb.batches.length === 0);
const noVersion = await onRequestDelete(context(new FakeD1(), {}));
check('expected version is required', noVersion.status === 400);
const noKey = await onRequestDelete(context(new FakeD1(), { expectedVersion: 2 }, true, 'part-1', 'short'));
check('stable idempotency key is required', noKey.status === 400);

const staleDb = new FakeD1();
const stale = await onRequestDelete(context(staleDb, { expectedVersion: 1 }));
check('stale version is rejected without leaving a key claim', stale.status === 409 && staleDb.keys.size === 0);
const missingDb = new FakeD1(); missingDb.current = null;
const missing = await onRequestDelete(context(missingDb, { expectedVersion: 2 }));
check('unknown item returns 404', missing.status === 404 && missingDb.keys.size === 0);
const inactiveDb = new FakeD1(); inactiveDb.current = { id: 'part-1', version: 2, isActive: 0 };
const inactive = await onRequestDelete(context(inactiveDb, { expectedVersion: 2 }));
check('already inactive item returns 404', inactive.status === 404 && inactiveDb.keys.size === 0);

const validDb = new FakeD1();
const valid = await onRequestDelete(context(validDb, { expectedVersion: 2 }));
const validBody = await valid.json() as any;
check('valid deactivation succeeds and increments version', valid.status === 200 && validBody.isActive === false && validBody.version === 3);
check('deactivation, audit and result key are committed in one batch', validDb.batches[0]?.length === 5 && validDb.keys.size === 1 && typeof [...validDb.keys.values()][0].resultJson === 'string');
check('result-key update has a CHECK-guarded audit assertion that rolls back incomplete deactivation batches',
  validDb.batches[0]?.[3]?.sql.includes("ELSE 'invalid' END") && validDb.batches[0]?.[3]?.sql.includes('inventory_audit_log'));
check('deactivation uses soft-delete, never physical DELETE', validDb.batches[0]?.[1]?.sql.includes('SET is_active=0') && !validDb.batches[0]?.[1]?.sql.trimStart().startsWith('DELETE'));
check('audit action is deactivate', validDb.batches[0]?.[2]?.sql.includes("'deactivate'"));

const retry = await onRequestDelete(context(validDb, { expectedVersion: 2 }));
const retryBody = await retry.json() as any;
check('same key and payload replays original success', retry.status === 200 && retryBody.replayed === true && retryBody.version === 3 && validDb.current?.version === 3);
const changedPayload = await onRequestDelete(context(validDb, { expectedVersion: 3 }));
check('same key with a different expected version returns 409', changedPayload.status === 409);
const otherItem = await onRequestDelete(context(validDb, { expectedVersion: 2 }, true, 'part-2'));
check('same key cannot be reused for another item', otherItem.status === 409);

const raceDb = new FakeD1(); raceDb.current.version = 3;
const race = await onRequestDelete(context(raceDb, { expectedVersion: 2 }));
check('concurrent version change returns conflict and releases claim', race.status === 409 && raceDb.keys.size === 0);

console.log('inventory deactivation API: 14 passed, 0 failed');
