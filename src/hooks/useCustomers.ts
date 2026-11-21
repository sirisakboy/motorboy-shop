import { useEffect, useRef } from 'react';
import { useLocalStorage } from './useLocalStorage';
import { Customer } from '../types';

/** ฐานลูกค้าเริ่มว่าง — ไม่ seed ข้อมูลปลอมแล้ว (ร้านจริงต้องเห็นแต่ลูกค้าจริง) */
export const INITIAL_CUSTOMERS: Customer[] = [];

/**
 * ลายเซ็นลูกค้าตัวอย่างยุคเก่า (ลบครั้งเดียวแล้วจบ)
 * ตรงทั้ง id+ชื่อเท่านั้นถึงลบ — ถ้าช่างแก้ชื่อแล้วถือว่าเป็นของร้าน เก็บไว้
 */
const LEGACY_SEED_NAMES: Record<string, string> = {
  'cust-1': 'คุณสมชาย ใจดี',
  'cust-2': 'พี่วิเชียร ส่งของด่วน',
  'cust-3': 'น้องแนน นักศึกษา',
  'cust-4': 'ลุงปรีชา บ้านสวน',
  'cust-5': 'ช่างต้อม มอเตอร์ไซค์',
};

export function isSeedCustomer(c: Customer): boolean {
  return LEGACY_SEED_NAMES[c.id] === c.name;
}

/** ตัดลูกค้าตัวอย่างทิ้ง (pure — เทสได้) */
export function stripSeedCustomers(list: Customer[]): Customer[] {
  return list.filter((c) => !isSeedCustomer(c));
}

export function useCustomers() {
  const [customers, setCustomers] = useLocalStorage<Customer[]>('motorboy:customers', INITIAL_CUSTOMERS);

  // migration ครั้งเดียว: ล้างลูกค้าตัวอย่างยุคเก่าออกจากเครื่องที่เคยเปิดแล้ว
  const migratedRef = useRef(false);
  useEffect(() => {
    if (migratedRef.current) return;
    migratedRef.current = true;
    setCustomers((prev) => {
      const cleaned = stripSeedCustomers(prev);
      return cleaned.length === prev.length ? prev : cleaned;
    });
  }, [setCustomers]);

  const addCustomer = (customerData: Omit<Customer, 'id' | 'totalSpent' | 'repairCount' | 'lastVisit'> & { initialSpent?: number }) => {
    const now = new Date().toISOString();
    const newCust: Customer = {
      id: `cust-${Date.now()}`,
      name: customerData.name.trim(),
      phone: customerData.phone.trim(),
      licensePlate: customerData.licensePlate.trim(),
      bikeModel: customerData.bikeModel.trim(),
      totalSpent: customerData.initialSpent || 0,
      repairCount: customerData.initialSpent ? 1 : 0,
      lastVisit: now.split('T')[0],
      notes: customerData.notes?.trim() || '',
      updatedAt: now,
    };
    setCustomers((prev) => [newCust, ...prev]);
    return newCust;
  };

  const updateCustomer = (id: string, updates: Partial<Customer>) => {
    const now = new Date().toISOString();
    setCustomers((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...updates, updatedAt: now } : c))
    );
  };

  const deleteCustomer = (id: string) => {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  };

  /**
   * Automatically record or update customer when a bill / invoice is finalized
   */
  const recordCustomerTransaction = (
    name: string,
    amount: number,
    licensePlate?: string,
    bikeModel?: string,
    phone?: string,
    notes?: string
  ) => {
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const now = new Date().toISOString();
    const today = now.split('T')[0];

    setCustomers((prev) => {
      // Find matching customer by exact name or license plate
      const index = prev.findIndex((c) => {
        if (licensePlate && c.licensePlate && c.licensePlate.trim().toLowerCase() === licensePlate.trim().toLowerCase()) {
          return true;
        }
        return c.name.trim().toLowerCase() === trimmedName.toLowerCase();
      });

      if (index >= 0) {
        const existing = prev[index];
        const updated: Customer = {
          ...existing,
          name: existing.name || trimmedName,
          phone: phone?.trim() || existing.phone,
          licensePlate: licensePlate?.trim() || existing.licensePlate,
          bikeModel: bikeModel?.trim() || existing.bikeModel,
          totalSpent: (existing.totalSpent || 0) + (amount || 0),
          repairCount: (existing.repairCount || 0) + 1,
          lastVisit: today,
          // กันโน้ตยาวไม่จบ (ออกบิลทีต่อท้ายที) — เก็บ 500 ตัวอักษรท้ายสุด
          notes: (notes ? (existing.notes ? `${existing.notes}; ${notes}` : notes) : existing.notes)?.slice(-500),
          updatedAt: now,
        };
        const next = [...prev];
        next[index] = updated;
        return next;
      } else {
        // Create new customer record
        const newCust: Customer = {
          id: `cust-${Date.now()}`,
          name: trimmedName,
          phone: phone?.trim() || '',
          licensePlate: licensePlate?.trim() || '',
          bikeModel: bikeModel?.trim() || '',
          totalSpent: amount || 0,
          repairCount: 1,
          lastVisit: today,
          notes: notes?.trim() || '',
          updatedAt: now,
        };
        return [newCust, ...prev];
      }
    });
  };

  return {
    customers,
    setCustomers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    recordCustomerTransaction,
  };
}
