import type { InventoryItem } from '../types';

export interface CloudInventoryRow {
  id: string;
  name: string;
  partNo: string;
  category: string;
  stock: number;
  minThreshold: number;
  costPrice: number | null;
  costSource: 'purchase_invoice' | 'supplier_receipt' | 'owner_confirmed' | null;
  costReference: string | null;
  sellPrice: number;
  currency: 'THB';
  location: string | null;
  supplier: string | null;
  compatibleModels?: string[];
  version: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Inventory API ${response.status}`);
  return body;
}

export async function loginInventoryCloud(pin: string): Promise<void> {
  await readJson(await fetch('/api/inventory/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  }));
}

export async function logoutInventoryCloud(): Promise<void> {
  await readJson(await fetch('/api/inventory/login', {
    method: 'DELETE',
    credentials: 'same-origin',
  }));
}

export async function fetchInventoryCloud(): Promise<CloudInventoryRow[]> {
  const all: CloudInventoryRow[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: '200' });
    if (cursor) query.set('cursor', cursor);
    const result = await readJson<{
      ok: boolean;
      items: CloudInventoryRow[];
      nextCursor: string | null;
    }>(await fetch(`/api/inventory?${query.toString()}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    }));
    all.push(...result.items);
    cursor = result.nextCursor;
  } while (cursor);
  return all;
}

export interface InventoryCloudChange {
  id: string;
  itemId: string | null;
  action: 'create' | 'update' | 'deactivate' | 'reactivate' | 'stock_movement';
  requestId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface InventoryCloudChangePage {
  events: InventoryCloudChange[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Capture a high-water mark before loading the initial snapshot to avoid missing concurrent writes. */
export async function fetchInventoryChangeCheckpoint(): Promise<string | null> {
  const result = await readJson<{
    ok: boolean;
    events: InventoryCloudChange[];
    nextCursor: string | null;
    hasMore: boolean;
  }>(await fetch('/api/inventory/changes?checkpoint=1', {
    credentials: 'same-origin',
    cache: 'no-store',
  }));
  if (!Array.isArray(result.events) || result.events.length !== 0 || result.hasMore !== false) {
    throw new Error('Inventory change-feed checkpoint returned an invalid response.');
  }
  return result.nextCursor;
}

/** Read one incremental page; callers advance the cursor only after applying the page. */
export async function fetchInventoryChanges(
  cursor: string | null,
  limit = 100
): Promise<InventoryCloudChangePage> {
  const query = new URLSearchParams({ limit: String(Math.min(200, Math.max(1, Math.floor(limit)))) });
  if (cursor) query.set('cursor', cursor);
  const result = await readJson<{
    ok: boolean;
    events: InventoryCloudChange[];
    nextCursor: string | null;
    hasMore: boolean;
  }>(await fetch(`/api/inventory/changes?${query.toString()}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  }));
  if (!Array.isArray(result.events) || typeof result.hasMore !== 'boolean') {
    throw new Error('Inventory change feed returned an invalid response.');
  }
  return {
    events: result.events,
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

export interface InventoryCloudWriteResult {
  id: string;
  version: number;
  stock: number;
  updatedAt: string;
}

export class InventoryCloudWriteError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly conflict: boolean,
    readonly duplicate: boolean
  ) {
    super(message);
    this.name = 'InventoryCloudWriteError';
  }
}

/**
 * Sends one already-approved upsert operation.
 * The caller must mark the durable outbox record as sending first.
 * This function is never called by startup recovery or background polling.
 */
export async function pushInventoryUpsert(
  operation: import('../lib/db').InventoryOutboxRecord
): Promise<InventoryCloudWriteResult> {
  if (operation.operation !== 'upsert') {
    throw new Error('Only inventory upsert operations are supported by this transport.');
  }
  if (operation.status !== 'sending') {
    throw new Error('Inventory operation must be explicitly marked sending before transport.');
  }
  if (!operation.id || !operation.idempotencyKey || !operation.entityId) {
    throw new Error('Inventory operation identity is incomplete.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(operation.payloadJson);
  } catch {
    throw new Error('Inventory operation payload is not valid JSON.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Inventory operation payload must be a JSON object.');
  }
  const item = payload as Record<string, unknown>;
  if (typeof item.id === 'string' && item.id !== operation.entityId) {
    throw new Error('Inventory payload ID does not match the queued entity ID.');
  }
  if (/"imageDataUrl"\s*:|data:image\//i.test(JSON.stringify(item))) {
    throw new Error('Local image data cannot be sent to central inventory.');
  }

  if (operation.expectedVersion !== null &&
      (!Number.isSafeInteger(operation.expectedVersion) || operation.expectedVersion < 1)) {
    throw new Error('Inventory expectedVersion must be a positive integer or null for a new item.');
  }
  if (item.stockDelta !== undefined &&
      (typeof item.stockDelta !== 'number' || !Number.isSafeInteger(item.stockDelta))) {
    throw new Error('Inventory stockDelta must be a safe integer.');
  }

  const body: Record<string, unknown> = {
    ...item,
    id: operation.entityId,
    idempotencyKey: operation.idempotencyKey,
  };
  if (operation.expectedVersion === null) {
    delete body.expectedVersion;
  } else {
    body.expectedVersion = operation.expectedVersion;
  }

  const response = await fetch('/api/inventory/items', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Request-ID': operation.idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as {
    ok?: boolean;
    id?: string;
    version?: number;
    stock?: number;
    updatedAt?: string;
    error?: string;
    conflict?: boolean;
    duplicate?: boolean;
  };
  if (!response.ok || result.ok !== true || result.id !== operation.entityId ||
      !Number.isSafeInteger(result.version) || (result.version as number) < 1 ||
      !Number.isSafeInteger(result.stock) || (result.stock as number) < 0 ||
      typeof result.updatedAt !== 'string') {
    throw new InventoryCloudWriteError(
      result.error || `Inventory API ${response.status}`,
      response.status,
      result.conflict === true || response.status === 409,
      result.duplicate === true
    );
  }
  return {
    id: result.id,
    version: result.version as number,
    stock: result.stock as number,
    updatedAt: result.updatedAt,
  };
}

export interface InventoryCloudDeactivateResult {
  id: string;
  isActive: false;
  version: number;
  updatedAt: string;
  replayed: boolean;
}

/** Sends one explicitly approved, durable soft-deactivation operation. */
export async function pushInventoryDeactivation(
  operation: import('../lib/db').InventoryOutboxRecord
): Promise<InventoryCloudDeactivateResult> {
  if (operation.operation !== 'deactivate') throw new Error('Only deactivation operations are supported by this transport.');
  if (operation.status !== 'sending') throw new Error('Inventory operation must be explicitly marked sending before transport.');
  if (!operation.id || !operation.idempotencyKey || !operation.entityId) throw new Error('Inventory operation identity is incomplete.');
  if (!Number.isSafeInteger(operation.expectedVersion) || (operation.expectedVersion as number) < 1) {
    throw new Error('Deactivation requires a positive expectedVersion.');
  }
  let payload: unknown;
  try { payload = JSON.parse(operation.payloadJson); }
  catch { throw new Error('Inventory deactivation payload is not valid JSON.'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Inventory deactivation payload must be a JSON object.');
  }
  const response = await fetch(`/api/inventory/items/${encodeURIComponent(operation.entityId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': operation.idempotencyKey },
    body: JSON.stringify({ expectedVersion: operation.expectedVersion, idempotencyKey: operation.idempotencyKey }),
  });
  const result = await response.json().catch(() => ({})) as {
    ok?: boolean; id?: string; isActive?: boolean; version?: number; updatedAt?: string;
    replayed?: boolean; error?: string; conflict?: boolean; duplicate?: boolean;
  };
  if (!response.ok || result.ok !== true || result.id !== operation.entityId || result.isActive !== false ||
      !Number.isSafeInteger(result.version) || result.version !== (operation.expectedVersion as number) + 1 ||
      typeof result.updatedAt !== 'string') {
    throw new InventoryCloudWriteError(result.error || `Inventory API ${response.status}`, response.status,
      result.conflict === true || response.status === 409, result.duplicate === true);
  }
  return { id: result.id, isActive: false, version: result.version as number, updatedAt: result.updatedAt, replayed: result.replayed === true };
}
export function toInventoryItem(row: CloudInventoryRow, local?: InventoryItem): InventoryItem {
  return {
    id: row.id,
    name: row.name,
    partNo: row.partNo || '',
    category: row.category || 'อะไหล่ทั่วไป',
    stock: row.stock,
    minThreshold: row.minThreshold,
    costPrice: row.costPrice ?? 0,
    costPriceKnown: row.costPrice !== null,
    costSource: row.costSource || undefined,
    costReference: row.costReference || undefined,
    sellPrice: row.sellPrice,
    location: row.location || '',
    supplier: row.supplier || undefined,
    compatibleModels: Array.isArray(row.compatibleModels) ? row.compatibleModels : [],
    updatedAt: row.updatedAt,
    imageDataUrl: local?.imageDataUrl,
  };
}
