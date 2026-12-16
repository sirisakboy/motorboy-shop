import { useEffect, useRef } from 'react';
import { useLocalStorage } from './useLocalStorage';
import { Customer } from '../types';

/** ฐานลูกค้าเริ่มว่าง — ไม่ seed ข้อมูลปลอมแล้ว (ร้านจริงต้องเห็นแต่ลูกค้าจริง) */
export const INITIAL_CUSTOMERS: Customer[] = [];
const CUSTOMERS_STORAGE_KEY = 'motorboy:customers';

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


export interface CustomerTransactionOptions {
  incrementCount?: boolean;
  customerId?: string;
}

export interface CustomerRevertParams {
  customerId?: string;
  customerName?: string;
  licensePlate?: string;
  amount: number;
  decrementCount?: boolean;
  note?: string;
}

export function findMatchingCustomerIndex(
  list: Customer[],
  criteria: { customerId?: string; name?: string; licensePlate?: string },
): number {
  if (criteria.customerId) {
    const byId = list.findIndex((c) => c.id === criteria.customerId);
    if (byId >= 0) return byId;
  }
  const plate = (criteria.licensePlate || '').trim().toLowerCase();
  if (plate) {
    const byPlate = list.findIndex((c) => (c.licensePlate || '').trim().toLowerCase() === plate);
    if (byPlate >= 0) return byPlate;
  }
  const name = (criteria.name || '').trim().toLowerCase();
  if (name) {
    return list.findIndex((c) => (c.name || '').trim().toLowerCase() === name);
  }
  return -1;
}

export function applyCustomerTransaction(
  prev: Customer[],
  params: {
    name: string;
    amount: number;
    licensePlate?: string;
    bikeModel?: string;
    phone?: string;
    notes?: string;
    incrementCount?: boolean;
    customerId?: string;
    now?: string;
  },
): Customer[] {
  const trimmedName = params.name.trim();
  if (!trimmedName) return prev;

  const now = params.now || new Date().toISOString();
  const today = now.split('T')[0];
  const shouldIncrement = params.incrementCount !== false;
  const safeAmount = Number(params.amount) || 0;
  const trimmedNotes = params.notes?.trim() || '';

  const index = findMatchingCustomerIndex(prev, {
    customerId: params.customerId,
    name: trimmedName,
    licensePlate: params.licensePlate,
  });

  if (index >= 0) {
    const existing = prev[index];
    const existingNotes = existing.notes || '';
    const mergedNotes = !trimmedNotes
      ? existingNotes
      : existingNotes.endsWith(trimmedNotes)
        ? existingNotes
        : (existingNotes ? `${existingNotes}; ${trimmedNotes}` : trimmedNotes).slice(-500);

    const updated: Customer = {
      ...existing,
      name: existing.name || trimmedName,
      phone: params.phone?.trim() || existing.phone,
      licensePlate: params.licensePlate?.trim() || existing.licensePlate,
      bikeModel: params.bikeModel?.trim() || existing.bikeModel,
      totalSpent: Math.max(0, (existing.totalSpent || 0) + safeAmount),
      repairCount: Math.max(0, (existing.repairCount || 0) + (shouldIncrement ? 1 : 0)),
      lastVisit: today,
      notes: mergedNotes,
      updatedAt: now,
    };
    const next = [...prev];
    next[index] = updated;
    return next;
  }

  const newCust: Customer = {
    id: `cust-${Date.now()}`,
    name: trimmedName,
    phone: params.phone?.trim() || '',
    licensePlate: params.licensePlate?.trim() || '',
    bikeModel: params.bikeModel?.trim() || '',
    totalSpent: Math.max(0, safeAmount),
    repairCount: shouldIncrement ? 1 : 0,
    lastVisit: today,
    notes: trimmedNotes.slice(-500),
    updatedAt: now,
  };
  return [newCust, ...prev];
}

export function applyCustomerRevert(
  prev: Customer[],
  params: CustomerRevertParams,
  now: string = new Date().toISOString(),
): Customer[] {
  const index = findMatchingCustomerIndex(prev, {
    customerId: params.customerId,
    name: params.customerName,
    licensePlate: params.licensePlate,
  });
  if (index < 0) return prev;

  const existing = prev[index];
  const amountToSubtract = Math.max(0, Number(params.amount) || 0);
  const decCount = params.decrementCount !== false ? 1 : 0;
  const noteText = params.note?.trim();
  const existingNotes = existing.notes || '';
  const mergedNotes = noteText
    ? (existingNotes ? `${existingNotes}; ${noteText}` : noteText).slice(-500)
    : existingNotes;

  const updated: Customer = {
    ...existing,
    totalSpent: Math.max(0, (existing.totalSpent || 0) - amountToSubtract),
    repairCount: Math.max(0, (existing.repairCount || 0) - decCount),
    notes: mergedNotes,
    updatedAt: now,
  };
  const next = [...prev];
  next[index] = updated;
  return next;
}

export function useCustomers() {
  const [customers, setCustomers] = useLocalStorage<Customer[]>(CUSTOMERS_STORAGE_KEY, INITIAL_CUSTOMERS);

  /** Persist a validated backup before changing React state so quota/security failures are reported. */
  const restoreCustomers = (restored: Customer[]): boolean => {
    if (!Array.isArray(restored) || typeof window === 'undefined') return false;
    try {
      const serialized = JSON.stringify(restored);
      window.localStorage.setItem(CUSTOMERS_STORAGE_KEY, serialized);
      if (window.localStorage.getItem(CUSTOMERS_STORAGE_KEY) !== serialized) return false;
      setCustomers(restored);
      return true;
    } catch {
      return false;
    }
  };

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
   * (or register customer profile on intake without incrementing repairCount when incrementCount === false)
   */
  const recordCustomerTransaction = (
    name: string,
    amount: number,
    licensePlate?: string,
    bikeModel?: string,
    phone?: string,
    notes?: string,
    options?: CustomerTransactionOptions,
  ) => {
    setCustomers((prev) =>
      applyCustomerTransaction(prev, {
        name,
        amount,
        licensePlate,
        bikeModel,
        phone,
        notes,
        incrementCount: options?.incrementCount,
        customerId: options?.customerId,
      })
    );
  };

  /** Reverse customer spent total & repair count when a saved invoice is voided or deleted */
  const revertCustomerTransaction = (params: CustomerRevertParams) => {
    setCustomers((prev) => applyCustomerRevert(prev, params));
  };

  return {
    customers,
    setCustomers,
    restoreCustomers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    recordCustomerTransaction,
    revertCustomerTransaction,
  };
}
