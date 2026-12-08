import type { InventoryItem } from '../types';

/** Tombstone for a deleted stock record; retained so offline devices cannot resurrect it. */
export interface InventoryTombstone {
  id: string;
  deletedAt: string;
}

export type CloudInventoryItem = Omit<InventoryItem, 'imageDataUrl'> & { updatedAt: string };

export const MAX_CLOUD_INVENTORY_ITEMS = 5_000;
export const MAX_CLOUD_INVENTORY_TOMBSTONES = 100_000;
export const INVENTORY_TOMBSTONES_STORAGE_KEY = 'motorboy:inventory_tombstones_v1';
export const INVENTORY_LAST_SYNCED_AT_KEY = 'motorboy:inventory_last_synced_at_v1';

const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60_000;

/** Match SQLite's default BINARY text collation so client tie-breaks equal D1 upserts. */
function compareUtf8(left: string, right: string): number {
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    let leftCodePoint = left.codePointAt(leftIndex) || 0;
    let rightCodePoint = right.codePointAt(rightIndex) || 0;
    const leftWidth = leftCodePoint > 0xffff ? 2 : 1;
    const rightWidth = rightCodePoint > 0xffff ? 2 : 1;
    // TextEncoder/SQLite replace unpaired UTF-16 surrogates with U+FFFD.
    if (leftCodePoint >= 0xd800 && leftCodePoint <= 0xdfff) leftCodePoint = 0xfffd;
    if (rightCodePoint >= 0xd800 && rightCodePoint <= 0xdfff) rightCodePoint = 0xfffd;
    if (leftCodePoint !== rightCodePoint) return leftCodePoint - rightCodePoint;
    leftIndex += leftWidth;
    rightIndex += rightWidth;
  }
  return (left.length - leftIndex) - (right.length - rightIndex);
}

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizeTimestamp(value: unknown, fallback = ''): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return fallback;
  const safeTime = parsed > Date.now() + MAX_FUTURE_CLOCK_SKEW_MS ? Date.now() : parsed;
  return new Date(safeTime).toISOString();
}

function safeNumber(value: unknown, max: number, integer = false): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  const nonNegative = Math.max(0, Math.min(max, parsed));
  return integer ? Math.floor(nonNegative) : nonNegative;
}

/** Allowlist the fields shared between shop devices. Photos are intentionally local-only. */
export function normalizeCloudInventoryItem(
  value: unknown,
  fallbackUpdatedAt = '',
): CloudInventoryItem | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const id = cleanString(source.id, 160);
  const name = cleanString(source.name, 240);
  if (!id || !name) return null;

  const costSource = ['purchase_invoice', 'supplier_receipt', 'owner_confirmed'].includes(String(source.costSource))
    ? source.costSource as InventoryItem['costSource']
    : undefined;
  const costReference = cleanString(source.costReference, 160) || undefined;
  const costPriceKnown = source.costPriceKnown === true && Boolean(costSource) && Boolean(costReference);

  return {
    id,
    name,
    partNo: cleanString(source.partNo, 120),
    category: cleanString(source.category, 120),
    stock: safeNumber(source.stock, 1_000_000, true),
    minThreshold: safeNumber(source.minThreshold, 1_000_000, true),
    costPrice: safeNumber(source.costPrice, 1_000_000_000),
    costPriceKnown,
    costSource: costPriceKnown ? costSource : undefined,
    costReference: costPriceKnown ? costReference : undefined,
    compatibleModels: Array.isArray(source.compatibleModels)
      ? Array.from(new Set(source.compatibleModels
          .map((model) => cleanString(model, 80))
          .filter(Boolean))).slice(0, 50)
      : undefined,
    sellPrice: safeNumber(source.sellPrice, 1_000_000_000),
    ...(source.servicePrice !== undefined && source.servicePrice !== null && source.servicePrice !== ''
      ? { servicePrice: safeNumber(source.servicePrice, 1_000_000_000) }
      : {}),
    location: cleanString(source.location, 200) || undefined,
    supplier: cleanString(source.supplier, 200) || undefined,
    updatedAt: normalizeTimestamp(source.updatedAt, fallbackUpdatedAt),
  };
}

export function normalizeInventoryTombstone(
  value: unknown,
  fallbackDeletedAt = '',
): InventoryTombstone | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const id = cleanString(source.id, 160);
  if (!id) return null;
  const deletedAt = normalizeTimestamp(source.deletedAt, fallbackDeletedAt);
  if (!deletedAt) return null;
  return { id, deletedAt };
}

export function loadInventoryTombstones(): InventoryTombstone[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const parsed = JSON.parse(localStorage.getItem(INVENTORY_TOMBSTONES_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((record) => normalizeInventoryTombstone(record))
      .filter((record): record is InventoryTombstone => Boolean(record))
      .slice(-MAX_CLOUD_INVENTORY_TOMBSTONES);
  } catch {
    return [];
  }
}

export function saveInventoryTombstones(records: InventoryTombstone[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const newestById = new Map<string, InventoryTombstone>();
    for (const raw of records) {
      const record = normalizeInventoryTombstone(raw);
      if (!record) continue;
      const existing = newestById.get(record.id);
      if (!existing || Date.parse(record.deletedAt) >= Date.parse(existing.deletedAt)) {
        newestById.set(record.id, record);
      }
    }
    const normalized = Array.from(newestById.values())
      .sort((a, b) => compareUtf8(a.deletedAt, b.deletedAt))
      .slice(-MAX_CLOUD_INVENTORY_TOMBSTONES);
    localStorage.setItem(INVENTORY_TOMBSTONES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Local inventory must remain usable even if storage is full or unavailable.
  }
}

export function recordInventoryTombstone(id: string, deletedAt = new Date().toISOString()): void {
  const normalized = normalizeInventoryTombstone({ id, deletedAt });
  if (!normalized) return;
  saveInventoryTombstones([...loadInventoryTombstones(), normalized]);
}

export function inventorySyncHash(
  items: InventoryItem[],
  tombstones: InventoryTombstone[] = loadInventoryTombstones(),
): string {
  const normalizedItems = (Array.isArray(items) ? items : [])
    .map((item) => normalizeCloudInventoryItem(item))
    .filter((item): item is CloudInventoryItem => Boolean(item))
    .sort((a, b) => compareUtf8(a.id, b.id));
  const normalizedTombstones = (Array.isArray(tombstones) ? tombstones : [])
    .map((item) => normalizeInventoryTombstone(item))
    .filter((item): item is InventoryTombstone => Boolean(item))
    .sort((a, b) => compareUtf8(a.id, b.id));
  const serialized = JSON.stringify({ items: normalizedItems, tombstones: normalizedTombstones });
  let hash = 2166136261;
  for (let i = 0; i < serialized.length; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

interface InventoryCandidate {
  id: string;
  kind: 'item' | 'deleted';
  updatedAt: string;
  item?: CloudInventoryItem;
  imageDataUrl?: string;
  source: 'local' | 'remote';
}

/**
 * Merge per-record inventory changes with last-write-wins timestamps.
 * Deletions win timestamp ties, and server values win equal-time item ties, so
 * all connected devices converge on the same record set. Local photos survive.
 */
export function mergeCloudInventory(
  localItems: InventoryItem[],
  localTombstones: InventoryTombstone[],
  remoteItems: InventoryItem[] = [],
  remoteTombstones: InventoryTombstone[] = [],
  now = new Date().toISOString(),
): { items: InventoryItem[]; tombstones: InventoryTombstone[]; changed: boolean } {
  const candidates = new Map<string, InventoryCandidate[]>();
  const add = (candidate: InventoryCandidate) => {
    const list = candidates.get(candidate.id) || [];
    list.push(candidate);
    candidates.set(candidate.id, list);
  };

  for (const raw of Array.isArray(localItems) ? localItems : []) {
    const item = normalizeCloudInventoryItem(raw);
    if (!item) continue;
    add({
      id: item.id,
      kind: 'item',
      updatedAt: item.updatedAt,
      item,
      imageDataUrl: typeof raw.imageDataUrl === 'string' ? raw.imageDataUrl : undefined,
      source: 'local',
    });
  }
  for (const raw of Array.isArray(remoteItems) ? remoteItems : []) {
    const item = normalizeCloudInventoryItem(raw);
    if (!item) continue;
    add({ id: item.id, kind: 'item', updatedAt: item.updatedAt, item, source: 'remote' });
  }
  for (const raw of Array.isArray(localTombstones) ? localTombstones : []) {
    const tombstone = normalizeInventoryTombstone(raw);
    if (tombstone) add({ id: tombstone.id, kind: 'deleted', updatedAt: tombstone.deletedAt, source: 'local' });
  }
  for (const raw of Array.isArray(remoteTombstones) ? remoteTombstones : []) {
    const tombstone = normalizeInventoryTombstone(raw);
    if (tombstone) add({ id: tombstone.id, kind: 'deleted', updatedAt: tombstone.deletedAt, source: 'remote' });
  }

  const localImageById = new Map(
    (Array.isArray(localItems) ? localItems : [])
      .filter((item) => item?.id && typeof item.imageDataUrl === 'string' && item.imageDataUrl)
      .map((item) => [String(item.id), item.imageDataUrl as string]),
  );
  const localOrder = (Array.isArray(localItems) ? localItems : []).map((item) => String(item?.id || ''));
  const winners = new Map<string, InventoryCandidate>();
  for (const [id, list] of candidates) {
    list.sort((a, b) => {
      const timeDelta = (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
      if (timeDelta) return timeDelta;
      if (a.kind !== b.kind) return a.kind === 'deleted' ? -1 : 1;
      const contentOrder = compareUtf8(JSON.stringify(b.item || {}), JSON.stringify(a.item || {}));
      if (contentOrder) return contentOrder;
      if (a.source !== b.source) return a.source === 'remote' ? -1 : 1;
      return 0;
    });
    winners.set(id, list[0]);
  }

  const itemsById = new Map<string, InventoryItem>();
  const tombstonesById = new Map<string, InventoryTombstone>();
  for (const [id, winner] of winners) {
    if (winner.kind === 'deleted') {
      tombstonesById.set(id, { id, deletedAt: winner.updatedAt });
      continue;
    }
    if (!winner.item) continue;
    const localImage = localImageById.get(id);
    itemsById.set(id, {
      ...winner.item,
      // Legacy records without timestamps are treated as new only when the server
      // has no competing value for that ID; otherwise the timestamped server wins.
      updatedAt: winner.updatedAt || now,
      ...(localImage ? { imageDataUrl: localImage } : {}),
    });
  }

  // Local UI order first (new items stay near the top), followed by remote-only rows.
  const orderedIds = [...new Set(localOrder.filter(Boolean))];
  for (const id of Array.from(itemsById.keys()).sort((a, b) => {
    const aa = itemsById.get(a)?.updatedAt || '';
    const bb = itemsById.get(b)?.updatedAt || '';
    return compareUtf8(bb, aa) || compareUtf8(a, b);
  })) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }
  const mergedItems = orderedIds.map((id) => itemsById.get(id)).filter((item): item is InventoryItem => Boolean(item));
  const mergedTombstones = Array.from(tombstonesById.values()).sort((a, b) => compareUtf8(a.deletedAt, b.deletedAt));
  const changed = inventorySyncHash(localItems, localTombstones) !== inventorySyncHash(mergedItems, mergedTombstones);
  return { items: mergedItems, tombstones: mergedTombstones, changed };
}
