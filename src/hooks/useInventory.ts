import { applyStockAdjustments, type StockDeltaRequest, type StockAdjustmentResult } from '../services/invoiceMath';
import { useLocalStorage } from './useLocalStorage';
import { InventoryItem } from '../types';
import { shopPartsForSeed } from '../services/shopPriceList';

const VEHICLE_PREFIX: Record<string, string> = { motorcycle: 'M', bicycle: 'B', ebike: 'E' };
const VEHICLE_LABEL: Record<string, string> = { motorcycle: 'มอเตอร์ไซค์', bicycle: 'จักรยาน', ebike: 'อีไบค์' };

/**
 * สต็อกตั้งต้นจากตารางราคาร้าน — อะไหล่ทุกชิ้น stock 0 (ยังไม่รับของเข้าร้าน)
 * ราคาขาย = defaultPrice, ทุน = minPrice (ถ้ามี) ไม่งั้น 70% ของราคาขาย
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
      costPrice: p.minPrice ?? Math.round(p.defaultPrice * 0.7),
      sellPrice: p.defaultPrice,
      location: 'รอรับเข้า',
    };
  });
}

export const INITIAL_INVENTORY: InventoryItem[] = buildInitialInventory();

export function useInventory() {
  // v3: รีเซ็ตสต็อกร้านใหม่หมด — อะไหล่ 0 ชิ้นทุกชิ้น ช่างเติมเองทีหลัง
  // (เปลี่ยน key เพื่อทิ้งค่าตัวอย่าง/ค่าค้างเก่าในเครื่องที่เคยเปิดแล้ว)
  const [items, setItems] = useLocalStorage<InventoryItem[]>('motorboy:inventory:v3', INITIAL_INVENTORY);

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
    const newItem: InventoryItem = {
      ...item,
      id: `inv-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setItems((prev) => [newItem, ...prev]);
  };

  const deleteItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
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
    adjustStockBatch,
  };
}
