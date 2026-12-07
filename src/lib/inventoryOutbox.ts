import { getDb, type InventoryOutboxRecord } from './db';

export type InventoryOutboxOperation = 'upsert' | 'deactivate';
export type InventoryOutboxStatus = InventoryOutboxRecord['status'];

export interface EnqueueInventoryOperation {
  entityId: string;
  operation: InventoryOutboxOperation;
  payload: Record<string, unknown>;
  expectedVersion: number | null;
}

function createOperationId(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable; operation was not queued.');
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

function serializeSafePayload(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  if (!json || /"imageDataUrl"\s*:|data:image\//i.test(json)) {
    throw new Error('Local image data cannot be placed in the inventory cloud outbox.');
  }
  return json;
}

export async function enqueueInventoryOperation(input: EnqueueInventoryOperation): Promise<InventoryOutboxRecord> {
  if (!input.entityId.trim()) throw new Error('Inventory entity ID is required.');
  if (input.expectedVersion !== null && (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)) {
    throw new Error('Expected version must be a positive integer or null for a new item.');
  }
  if (input.operation === 'deactivate' && input.expectedVersion === null) {
    throw new Error('Deactivation requires the version observed during reconciliation.');
  }

  const now = new Date().toISOString();
  const id = createOperationId();
  const record: InventoryOutboxRecord = {
    id,
    idempotencyKey: id,
    entityId: input.entityId,
    operation: input.operation,
    payloadJson: serializeSafePayload(input.payload),
    expectedVersion: input.expectedVersion,
    status: 'queued',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  const database = getDb();
  await database.transaction('rw', database.inventoryOutbox, async () => {
    const pending = await database.inventoryOutbox
      .where('entityId')
      .equals(input.entityId)
      .filter((entry) => entry.status === 'queued' || entry.status === 'sending' ||
        entry.status === 'failed' || entry.status === 'conflict')
      .first();
    if (pending) {
      throw new Error('This inventory item already has an unresolved cloud operation. Review or retry it before creating another.');
    }
    await database.inventoryOutbox.add(record);
  });
  return record;
}

export async function listInventoryOutbox(status?: InventoryOutboxStatus): Promise<InventoryOutboxRecord[]> {
  const table = getDb().inventoryOutbox;
  return status
    ? table.where('status').equals(status).sortBy('createdAt')
    : table.orderBy('createdAt').toArray();
}

async function transition(
  id: string,
  allowed: InventoryOutboxStatus[],
  next: InventoryOutboxStatus,
  error?: string
): Promise<InventoryOutboxRecord> {
  const database = getDb();
  return database.transaction('rw', database.inventoryOutbox, async () => {
    const current = await database.inventoryOutbox.get(id);
    if (!current) throw new Error('Inventory outbox operation was not found.');
    if (!allowed.includes(current.status)) {
      throw new Error(`Invalid outbox transition: ${current.status} -> ${next}`);
    }
    const updated: InventoryOutboxRecord = {
      ...current,
      status: next,
      attempts: next === 'sending' ? current.attempts + 1 : current.attempts,
      updatedAt: new Date().toISOString(),
      lastError: error,
    };
    await database.inventoryOutbox.put(updated);
    return updated;
  });
}

/**
 * A tab/app can close after marking an operation as sending.
 * On the next startup, move queued or interrupted sending operations to failed for explicit review.
 * Keep the same idempotency key; never replay them automatically.
 */
export async function recoverInterruptedInventoryOperations(): Promise<number> {
  const database = getDb();
  return database.transaction('rw', database.inventoryOutbox, async () => {
    const interrupted = await database.inventoryOutbox
      .where('status')
      .anyOf('queued', 'sending')
      .toArray();
    if (interrupted.length === 0) return 0;
    const recoveredAt = new Date().toISOString();
    await database.inventoryOutbox.bulkPut(interrupted.map((entry) => ({
      ...entry,
      status: 'failed' as const,
      updatedAt: recoveredAt,
      lastError: entry.status === 'queued'
        ? 'แอปปิดก่อนเริ่มส่งรายการ กรุณาตรวจสอบแล้วกดส่งด้วยตนเอง'
        : 'การส่งหยุดกลางคันจากการปิดแอปหรือรีเฟรช กรุณาตรวจสอบสถานะบนคลาวด์ก่อนกดส่งซ้ำ',
    })));
    return interrupted.length;
  });
}

export function markInventoryOperationSending(id: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['queued', 'failed'], 'sending');
}

export function markInventoryOperationFailed(id: string, reason: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['sending'], 'failed', reason.slice(0, 500));
}

export function markInventoryOperationConflict(id: string, reason: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['sending', 'failed'], 'conflict', reason.slice(0, 500));
}

export function markInventoryOperationCompleted(id: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['sending'], 'completed');
}

/** Mark an explicitly reviewed conflict as resolved without replaying its payload. */
export function markInventoryOperationResolved(id: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['conflict'], 'resolved');
}

/**
 * Atomically close the conflicted attempt and queue a freshly keyed replacement
 * against the latest cloud version selected by the owner.
 */
export async function enqueueInventoryConflictReplacement(
  id: string,
  input: EnqueueInventoryOperation
): Promise<InventoryOutboxRecord> {
  if (!input.entityId.trim()) throw new Error('Inventory entity ID is required.');
  if (input.expectedVersion === null || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
    throw new Error('Conflict replacement requires the latest positive cloud version.');
  }
  if (input.operation !== 'upsert') throw new Error('Only reviewed upsert conflicts can be rebased.');
  const record: InventoryOutboxRecord = {
    id: createOperationId(),
    idempotencyKey: '',
    entityId: input.entityId,
    operation: input.operation,
    payloadJson: serializeSafePayload(input.payload),
    expectedVersion: input.expectedVersion,
    status: 'queued',
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  record.idempotencyKey = record.id;
  const database = getDb();
  return database.transaction('rw', database.inventoryOutbox, async () => {
    const previous = await database.inventoryOutbox.get(id);
    if (!previous || previous.status !== 'conflict' || previous.entityId !== input.entityId) {
      throw new Error('Conflict operation changed; refresh and review it again.');
    }
    const pending = await database.inventoryOutbox
      .where('entityId')
      .equals(input.entityId)
      .filter((entry) => entry.id !== id && entry.status !== 'completed' && entry.status !== 'resolved')
      .first();
    if (pending) throw new Error('Another unresolved operation exists for this item.');
    await database.inventoryOutbox.put({
      ...previous,
      status: 'resolved',
      updatedAt: new Date().toISOString(),
      lastError: 'เจ้าของร้านตรวจสอบแล้ว และสร้างรายการใหม่ด้วยเวอร์ชันล่าสุด',
    });
    await database.inventoryOutbox.add(record);
    return record;
  });
}

export function retryInventoryOperation(id: string): Promise<InventoryOutboxRecord> {
  return transition(id, ['failed'], 'queued');
}
