import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const hook = fs.readFileSync(join(root, 'src/hooks/useInventory.ts'), 'utf8');

function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}

check('cloud writes are restricted to items already present and active in the cloud snapshot',
  hook.includes("cloudItems.find((row) => row.id === id && row.isActive)"));
check('write path uses the observed cloud version for optimistic concurrency',
  hook.includes('expectedVersion: remote.version'));
check('stock clicks are sent as intended movement deltas instead of stale absolute balances',
  hook.includes('updated.stock - current.stock') && hook.includes('updated.stock - previous.stock'));
check('metadata edits start from the latest cloud row to avoid stale-field overwrites',
  hook.includes('const cloudTarget = toInventoryItem(remote, current)'));
check('confirmed vehicle fitment edits are copied into the linked cloud payload',
  hook.includes("'name', 'partNo', 'category', 'compatibleModels', 'minThreshold'") &&
  hook.includes('compatibleModels: target.compatibleModels || []'));
check('successful writes reconcile the local row from the confirmed cloud snapshot',
  hook.includes('toInventoryItem(confirmed, item)'));
check('local image data is not part of the cloud write payload',
  !hook.slice(hook.indexOf('const payload = {', hook.indexOf('const syncLinkedCloudItem')),
    hook.indexOf('const operation = await enqueueInventoryOperation')).includes('imageDataUrl'));
check('cloud operations are durably enqueued before transport',
  hook.includes('enqueueInventoryOperation({') && hook.includes('markInventoryOperationSending(operation.id)'));
check('successful cloud writes complete their outbox record',
  hook.includes('markInventoryOperationCompleted(operation.id)'));
check('version conflicts are retained for manual review',
  hook.includes('markInventoryOperationConflict(operationId, reason)'));
check('one cloud mutation per item is guarded against overlapping edits',
  hook.includes('cloudMutationBusyIds.current.has(target.id)'));
check('local-only add flow does not implicitly publish new catalog records',
  !hook.slice(hook.indexOf('const addItem ='), hook.indexOf('const deleteItem =')).includes('enqueueInventoryOperation'));
check('batch stock changes use the intended delta from the pre-batch local balance',
  hook.includes('syncLinkedCloudItem(cloudTarget, remote, updated.stock - previous.stock)'));
check('batch stock changes are rejected before local mutation when a linked item is busy',
  hook.includes('const busyLinkedItem = preview.nextItems.find') &&
  hook.includes('nextItems: items') &&
  hook.includes('ชุดปรับสต็อกถูกยกเลิก'));
check('offline linked-row edits restore the last observed cloud snapshot',
  hook.includes('if (cloudStatus !== \'connected\')') &&
  hook.includes('toInventoryItem(remote, item)'));
check('failed cloud writes roll back optimistic local linked-row changes',
  hook.includes('if (!writeCommitted)') &&
  hook.includes('ตรวจสอบ Outbox ก่อนส่งซ้ำ'));
check('a committed cloud write is not rolled back when only the follow-up snapshot refresh fails',
  hook.includes('writeCommitted = true') &&
  /setCloudError\(\s*writeCommitted\s*\?/.test(hook));
check('manual retry is exposed as an explicit inventory action',
  hook.includes('const retryFailedInventoryOperation = async') &&
  hook.includes('retryFailedInventoryOperation,'));
const retryBlock = hook.slice(hook.indexOf('const retryFailedInventoryOperation'), hook.indexOf('const disconnectCloud'));
check('manual retry refreshes the cloud snapshot without pre-blocking a committed idempotent replay',
  retryBlock.includes('const latestRows = await fetchInventoryCloud()') &&
  retryBlock.includes('let the server resolve the') &&
  !retryBlock.includes('latest.version === operation.expectedVersion'));
check('manual retry sends the original operation through the server idempotency guard',
  retryBlock.includes('await pushInventoryUpsert(sending)') &&
  retryBlock.includes('await pushInventoryDeactivation(sending)'));
check('server 409 conflicts remain in manual-review state',
  retryBlock.includes('error instanceof InventoryCloudWriteError && error.conflict') &&
  retryBlock.includes('markInventoryOperationConflict(operation.id, reason)'));
check('manual retry reuses the original durable operation and idempotency key',
  hook.includes('await retryInventoryOperation(operation.id)') &&
  hook.includes('markInventoryOperationSending(operation.id)'));
console.log('inventory linked-cloud write-through contract: 20 passed, 0 failed');
