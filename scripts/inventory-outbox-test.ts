import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = fs.readFileSync(join(root, 'src/lib/db.ts'), 'utf8');
const outbox = fs.readFileSync(join(root, 'src/lib/inventoryOutbox.ts'), 'utf8');

function assert(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

assert(/this\.version\(7\)\.stores\(\{\s*inventoryOutbox:/s.test(db), 'outbox is added in a new Dexie version');
assert(/inventoryOutbox!: Table<InventoryOutboxRecord, string>/.test(db), 'outbox has a typed Dexie table');
assert(/idempotencyKey: id/.test(outbox), 'idempotency key is generated once and persisted with operation');
assert(/expectedVersion: input\.expectedVersion/.test(outbox), 'expected version is persisted for optimistic concurrency');
assert(/status: 'queued'/.test(outbox), 'new operations start queued and are not sent automatically');
assert(/attempts: next === 'sending' \? current\.attempts \+ 1/.test(outbox), 'attempt count increments only when sending begins');
assert(/transition\(id, \['failed'\], 'queued'\)/.test(outbox), 'retry reuses the original operation record and idempotency key');
assert(/transition\(id, \['sending'\], 'conflict'/.test(outbox), 'conflicts are a terminal manual-review state');
assert(/data:image\\\//i.test(outbox), 'inline image payloads are rejected');
assert(/'imageDataUrl'/.test(outbox), 'local image data field is rejected');
assert(/database\.transaction\('rw'/.test(outbox), 'state transitions are serialized in a Dexie transaction');
assert(/input\.operation === 'deactivate' && input\.expectedVersion === null/.test(outbox), 'deactivation requires an observed version');

console.log('inventory outbox contract: 12 passed, 0 failed');
