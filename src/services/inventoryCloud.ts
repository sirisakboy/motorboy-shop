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
    updatedAt: row.updatedAt,
    imageDataUrl: local?.imageDataUrl,
  };
}
