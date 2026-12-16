import { applyStockAdjustments, type StockDeltaRequest, type StockAdjustmentResult } from '../services/invoiceMath';
import { useLocalStorage } from './useLocalStorage';
import { InventoryItem } from '../types';
import { shopPartsForSeed } from '../services/shopPriceList';
import { loadInventoryTombstones, recordInventoryTombstone, saveInventoryTombstones } from '../lib/inventorySync';

const VEHICLE_PREFIX: Record<string, string> = { motorcycle: 'M', bicycle: 'B', ebike: 'E' };
const VEHICLE_LABEL: Record<string, string> = { motorcycle: 'มอเตอร์ไซค์', bicycle: 'จักรยาน', ebike: 'อีไบค์' };

/**
 * สต็อกตั้งต้นจากตารางราคาร้าน — อะไหล่ทุกชิ้น stock 0 (ยังไม่รับของเข้าร้าน)
 * ราคาขาย = defaultPrice; ต้นทุนยังไม่ทราบจนกว่าจะยืนยันจากใบซื้อจริง
 */
function buildInitialInventory(): InventoryItem[] {
  const counters: Record<string, number> = {};
  return shopPartsForSeed().map((p) => {
    const prefix = VEHICLE_PREFIX[p.vehicleType] || 'X';
    counters[prefix] = (counters[prefix] || 0) + 1;
    const num = String(counters[prefix]).padStart(2, '0');
    return {
      id: `shop-${p.vehicleType}-${num}`,
      name: `${p.name}${p.unit ? ` (${p.unit})` : ''}`,
      partNo: `SHOP-${prefix}${num}`,
      category: `${VEHICLE_LABEL[p.vehicleType] || p.vehicleType} · ${p.category}`,
      stock: 0,
      minThreshold: 2,
      costPrice: 0,
      costPriceKnown: false,
      sellPrice: p.defaultPrice,
      location: 'รอรับเข้า',
    };
  });
}

export const INITIAL_INVENTORY: InventoryItem[] = buildInitialInventory();
const INVENTORY_STORAGE_KEY = 'motorboy:inventory:v3';

export function useInventory() {
  // v3: preserve local inventory; never replace shop data automatically with a seed or cloud snapshot.
  const [items, setItems] = useLocalStorage<InventoryItem[]>(INVENTORY_STORAGE_KEY, INITIAL_INVENTORY);

  const updateStock = (id: string, newStock: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, stock: Math.max(0, newStock), updatedAt: new Date().toISOString() } : item
      )
    );
  };

  const updateItem = (id: string, updates: Partial<InventoryItem>) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, ...updates, updatedAt: new Date().toISOString() } : item
      )
    );
  };

  const addItem = (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const uniqueId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `inv-${crypto.randomUUID()}`
      : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const newItem: InventoryItem = {
      ...item,
      id: uniqueId,
      updatedAt: now,
    };
    setItems((prev) => [newItem, ...prev]);
  };

  const deleteItem = (id: string) => {
    const deletedAt = new Date().toISOString();
    recordInventoryTombstone(id, deletedAt);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  /** Restore is an intentional write: persist first, timestamp restored items, and reconcile tombstones. */
  const restoreItems = (restored: InventoryItem[]): boolean => {
    if (!Array.isArray(restored) || typeof window === 'undefined') return false;
    const now = new Date().toISOString();
    const restoredItems = restored.map((item) => ({ ...item, updatedAt: now }));
    try {
      const serialized = JSON.stringify(restoredItems);
      window.localStorage.setItem(INVENTORY_STORAGE_KEY, serialized);
      if (window.localStorage.getItem(INVENTORY_STORAGE_KEY) !== serialized) return false;
    } catch {
      return false;
    }

    const restoredIds = new Set(restoredItems.map((item) => item.id));
    const nextTombstones = loadInventoryTombstones().filter((record) => !restoredIds.has(record.id));
    for (const current of items) {
      if (!restoredIds.has(current.id)) nextTombstones.push({ id: current.id, deletedAt: now });
    }
    saveInventoryTombstones(nextTombstones);
    setItems(restoredItems);
    return true;
  };

  const adjustStockBatch = (requests: StockDeltaRequest[]): StockAdjustmentResult => {
    const preview = applyStockAdjustments(items, requests);
    setItems((prev) => applyStockAdjustments(prev, requests).nextItems);
    return preview;
  };

  return {
    items,
    setItems,
    updateStock,
    updateItem,
    addItem,
    deleteItem,
    restoreItems,
    adjustStockBatch,
  };
}
