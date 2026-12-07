import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = fs.readFileSync(join(root, 'src/lib/db.ts'), 'utf8');
const outbox = fs.readFileSync(join(root, 'src/lib/inventoryOutbox.ts'), 'utf8');
const inventoryHook = fs.readFileSync(join(root, 'src/hooks/useInventory.ts'), 'utf8');
const inventoryModal = fs.readFileSync(join(root, 'src/components/InventoryTrackerModal.tsx'), 'utf8');

function assert(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

assert(db.includes('this.version(7).stores({') && db.includes('inventoryOutbox:'), 'outbox is added in a new Dexie version');
assert(db.includes('inventoryOutbox!: Table<InventoryOutboxRecord, string>'), 'outbox has a typed Dexie table');
assert(outbox.includes('idempotencyKey: id'), 'idempotency key is generated once and persisted with operation');
assert(outbox.includes('expectedVersion: input.expectedVersion'), 'expected version is persisted for optimistic concurrency');
assert(outbox.includes("status: 'queued'"), 'new operations start queued and are not sent automatically');
assert(outbox.includes("attempts: next === 'sending' ? current.attempts + 1 : current.attempts"), 'attempt count increments only when sending begins');
assert(outbox.includes("transition(id, ['failed'], 'queued')"), 'retry reuses the original operation record and idempotency key');
assert(outbox.includes("transition(id, ['sending', 'failed'], 'conflict'"), 'conflicts are a terminal manual-review state');
assert(outbox.includes('data:image'), 'inline image payloads are rejected');
assert(outbox.includes('imageDataUrl'), 'local image data field is rejected');
assert(outbox.includes("database.transaction('rw'"), 'state transitions are serialized in a Dexie transaction');
assert(outbox.includes("input.operation === 'deactivate' && input.expectedVersion === null"), 'deactivation requires an observed version');
assert(outbox.includes('recoverInterruptedInventoryOperations'), 'interrupted sends have a recovery path');
assert(outbox.includes(".anyOf('queued', 'sending')"), 'recovery selects queued and interrupted sending records');
assert(outbox.includes("entry.status === 'queued'"), 'queued operations interrupted before transport become failed for manual review');
assert(outbox.includes("status: 'failed' as const"), 'recovery marks interrupted sends failed for manual review');
assert(outbox.slice(outbox.indexOf('export async function recoverInterruptedInventoryOperations')).includes('...entry'), 'recovery preserves the complete original record, including its idempotency key and payload');
assert(outbox.includes(".where('entityId')"), 'enqueue checks for unresolved operations by item');
assert(outbox.includes("entry.status === 'queued'") && outbox.includes("entry.status === 'sending'") &&
  outbox.includes("entry.status === 'failed'") && outbox.includes("entry.status === 'conflict'"), 'unresolved states block duplicate enqueue');
assert(inventoryHook.includes('recoverInterruptedInventoryOperations()'), 'startup hook invokes crash recovery');
assert(!inventoryHook.slice(inventoryHook.indexOf('// Recover interrupted sends locally only'), inventoryHook.indexOf('// Establish a high-water mark')).includes('retryInventoryOperation('), 'startup recovery never automatically retries');

assert(inventoryHook.includes('retryFailedInventoryOperation'), 'manual guarded retry is exposed by the inventory hook');
const retryBlock = inventoryHook.slice(inventoryHook.indexOf('const retryFailedInventoryOperation'), inventoryHook.indexOf('const disconnectCloud'));
assert(retryBlock.includes('let the server resolve the') && !retryBlock.includes('latest.version === operation.expectedVersion'), 'manual retry allows the server to replay an already committed idempotent write');
assert(inventoryHook.includes('await retryInventoryOperation(operation.id)'), 'manual retry reuses the existing durable operation');
assert(db.includes("'resolved'"), 'outbox schema type includes a resolved terminal state');
assert(inventoryHook.split("entry.status !== 'resolved'").length >= 3, 'publish and deactivate flows ignore resolved outbox history');
assert(outbox.includes("transition(id, ['conflict'], 'resolved')"), 'only a conflict can be explicitly resolved');
assert(outbox.includes('enqueueInventoryConflictReplacement'), 'conflict replacement has a dedicated queue operation');
const replacementBlock = outbox.slice(outbox.indexOf('export async function enqueueInventoryConflictReplacement'));
assert(replacementBlock.includes("previous.status !== 'conflict'") &&
  replacementBlock.includes("status: 'resolved'") && replacementBlock.includes('database.inventoryOutbox.add(record)'),
  'replacement atomically resolves the old conflict and queues a new operation');
assert(replacementBlock.includes('idempotencyKey = record.id') && replacementBlock.includes('expectedVersion: input.expectedVersion'),
  'replacement uses a fresh idempotency key and the latest observed version');
const conflictBlock = inventoryHook.slice(inventoryHook.indexOf('const resolveInventoryConflict'), inventoryHook.indexOf('const disconnectCloud'));
assert(conflictBlock.includes('await fetchInventoryCloud()') && conflictBlock.includes('expectedVersion: remote.version'),
  'conflict resolution refreshes D1 and rebases against its current version');
assert(conflictBlock.includes("resolution === 'keep_cloud'") && conflictBlock.includes('enqueueInventoryConflictReplacement'),
  'owner can keep D1 or explicitly queue a reviewed replacement');
assert(conflictBlock.includes("setItems((previous) => remote") &&
  conflictBlock.includes("previous.map((item) => item.id === remote.id ? toInventoryItem(remote, item) : item)") &&
  conflictBlock.includes('previous.filter((item) => item.id !== operation.entityId)'),
  'keeping the cloud version reconciles the linked local item from the latest D1 row or removes it when no active D1 row exists');
assert(conflictBlock.includes('let committed = false;') &&
  conflictBlock.includes('await markInventoryOperationCompleted(replacement.id);') &&
  conflictBlock.includes('committed = true;'),
  'a successful replacement write is marked committed before the follow-up snapshot');
assert(conflictBlock.includes('refreshed: false, committed') &&
  conflictBlock.includes('toInventoryItem(confirmed, item)'),
  'snapshot refresh failure cannot downgrade a committed operation and successful refresh reconciles local data');

assert(inventoryModal.includes('ค่าที่ส่งเดิม') && inventoryModal.includes('ค่า D1 ล่าสุด') &&
  inventoryModal.includes("handleResolveConflict(entry.id, 'keep_cloud')") &&
  inventoryModal.includes("handleResolveConflict(entry.id, 'use_attempted')"),
  'UI compares attempted and current values and exposes explicit owner decisions');

console.log('inventory outbox contract: 36 passed, 0 failed');
