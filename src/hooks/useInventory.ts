import { applyStockAdjustments, type StockDeltaRequest, type StockAdjustmentResult } from '../services/invoiceMath';
import { useLocalStorage } from './useLocalStorage';
import { InventoryItem } from '../types';
import { shopPartsForSeed } from '../services/shopPriceList';
import { useEffect, useRef, useState } from 'react';
import { fetchInventoryCloud, loginInventoryCloud, logoutInventoryCloud, toInventoryItem } from '../services/inventoryCloud';

const VEHICLE_PREFIX: Record<string, string> = { motorcycle: 'M', bicycle: 'B', ebike: 'E' };
const VEHICLE_LABEL: Record<string, string> = { motorcycle: 'มอเตอร์ไซค์', bicycle: 'จักรยาน', ebike: 'อีไบค์' };

/**
 * สต็อกตั้งต้นจากตารางราคาร้าน — อะไหล่ทุกชิ้น stock 0 (ยังไม่รับของเข้าร้าน)
 * ราคาขาย = defaultPrice; ต้นทุนไม่ทราบจนกว่าจะยืนยันจากใบซื้อจริง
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

export function useInventory() {
  // v3: รีเซ็ตสต็อกร้านใหม่หมด — อะไหล่ 0 ชิ้นทุกชิ้น ช่างเติมเองทีหลัง
  // (เปลี่ยน key เพื่อทิ้งค่าตัวอย่าง/ค่าค้างเก่าในเครื่องที่เคยเปิดแล้ว)
  const [items, setItems] = useLocalStorage<InventoryItem[]>('motorboy:inventory:v3', INITIAL_INVENTORY);

  const [cloudStatus, setCloudStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [cloudError, setCloudError] = useState('');
  const [cloudItemCount, setCloudItemCount] = useState(0);
  const cloudIds = useRef<Set<string>>(new Set());

  const refreshCloud = async () => {
    setCloudStatus('connecting');
    setCloudError('');
    try {
      const rows = await fetchInventoryCloud();
      const ids = new Set(rows.map((row) => row.id));
      cloudIds.current = ids;
      setItems((previous) => {
        const localById = new Map(previous.map((item) => [item.id, item]));
        const remote = rows.map((row) => toInventoryItem(row, localById.get(row.id)));
        // เก็บรายการเฉพาะเครื่องไว้ทั้งหมด — ยังไม่ import/ลบ/เขียนทับจนกว่าจะมีขั้นตอนเทียบข้อมูล
        const localOnly = previous.filter((item) => !ids.has(item.id));
        return [...remote, ...localOnly];
      });
      setCloudItemCount(rows.length);
      setCloudStatus('connected');
    } catch (error) {
      setCloudStatus('error');
      setCloudError(error instanceof Error ? error.message : 'เชื่อมต่อคลังกลางไม่สำเร็จ');
      throw error;
    }
  };

  const connectCloud = async (pin: string) => {
    setCloudStatus('connecting');
    setCloudError('');
    try {
      await loginInventoryCloud(pin);
      await refreshCloud();
    } catch (error) {
      setCloudStatus('error');
      setCloudError(error instanceof Error ? error.message : 'เข้าสู่ระบบคลังกลางไม่สำเร็จ');
      throw error;
    }
  };

  const disconnectCloud = async () => {
    try {
      await logoutInventoryCloud();
    } finally {
      cloudIds.current = new Set();
      setCloudItemCount(0);
      setCloudStatus('disconnected');
      setCloudError('');
    }
  };

  // Cookie เป็น HttpOnly จึงตรวจ session ด้วย API แทนการเก็บ token ใน localStorage
  useEffect(() => {
    let active = true;
    fetchInventoryCloud()
      .then((rows) => {
        if (!active) return;
        const ids = new Set(rows.map((row) => row.id));
        cloudIds.current = ids;
        setItems((previous) => {
          const localById = new Map(previous.map((item) => [item.id, item]));
          const remote = rows.map((row) => toInventoryItem(row, localById.get(row.id)));
          return [...remote, ...previous.filter((item) => !ids.has(item.id))];
        });
        setCloudItemCount(rows.length);
        setCloudStatus('connected');
      })
      .catch(() => {
        // 401 คือยังไม่ได้เข้าสู่ระบบ — ไม่รบกวนโหมด local เดิม
        if (active) setCloudStatus('disconnected');
      });
    return () => { active = false; };
  }, [setItems]);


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
    cloudStatus,
    cloudError,
    cloudItemCount,
    localOnlyCount: items.filter((item) => !cloudIds.current.has(item.id)).length,
    connectCloud,
    disconnectCloud,
    refreshCloud,
    setItems,
    updateStock,
    updateItem,
    addItem,
    deleteItem,
    adjustStockBatch,
  };
}
