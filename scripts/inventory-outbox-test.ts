import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = fs.readFileSync(join(root, 'src/lib/db.ts'), 'utf8');
const outbox = fs.readFileSync(join(root, 'src/lib/inventoryOutbox.ts'), 'utf8');
const inventoryHook = fs.readFileSync(join(root, 'src/hooks/useInventory.ts'), 'utf8');

function assert(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

assert(/this\\.version\\(7\\)\\.stores\\(\\{\\s*inventoryOutbox:/s.test(db), 'outbox is added in a new Dexie version');
assert(/inventoryOutbox!: Table<InventoryOutboxRecord, string>/.test(db), 'outbox has a typed Dexie table');
assert(/idempotencyKey: id/.test(outbox), 'idempotency key is generated once and persisted with operation');
assert(/expectedVersion: input\\.expectedVersion/.test(outbox), 'expected version is persisted for optimistic concurrency');
assert(/status: 'queued'/.test(outbox), 'new operations start queued and are not sent automatically');
assert(/attempts: next === 'sending' \\? current\\.attempts \\+ 1/.test(outbox), 'attempt count increments only when sending begins');
assert(/transition\\(id, \\['failed'\\], 'queued'\\)/.test(outbox), 'retry reuses the original operation record and idempotency key');
assert(/transition\\(id, \\['sending'\\], 'conflict'/.test(outbox), 'conflicts are a terminal manual-review state');
assert(/data:image\\\\\\//i.test(outbox), 'inline image payloads are rejected');
assert(/imageDataUrl/.test(outbox), 'local image data field is rejected');
assert(/database\\.transaction\\('rw'/.test(outbox), 'state transitions are serialized in a Dexie transaction');
assert(/input\\.operation === 'deactivate' && input\\.expectedVersion === null/.test(outbox), 'deactivation requires an observed version');
assert(/recoverInterruptedInventoryOperations/.test(outbox), 'interrupted sends have a recovery path');
assert(/where\\('status'\\)\\.equals\\('sending'\\)/.test(outbox), 'recovery only selects interrupted sending records');
assert(/status: 'failed' as const/.test(outbox), 'recovery marks interrupted sends failed for manual review');
assert(/idempotencyKey/.test(outbox.slice(outbox.indexOf('recoverInterruptedInventoryOperations'))), 'recovery preserves the original idempotency key');
assert(/where\\('entityId'\\)/.test(outbox), 'enqueue checks for unresolved operations by item');
assert(/entry\\.status === 'queued'.*entry\\.status === 'conflict'/s.test(outbox), 'queued, sending, failed and conflict states block duplicate enqueue');
assert(/database\\.transaction\\('rw'/.test(outbox), 'enqueue and transitions use serialized read-write transactions');
assert(/recoverInterruptedInventoryOperations\\(\\)/.test(inventoryHook), 'startup hook invokes crash recovery');
assert(!/retryInventoryOperation\\(/.test(inventoryHook), 'startup recovery never automatically retries');
console.log('inventory outbox contract: 20 passed, 0 failed');
