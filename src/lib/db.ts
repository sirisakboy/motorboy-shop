import Dexie, { type Table } from 'dexie';
import type { PendingSyncItem, OnlinePartsCache, PurchaseOrder } from '../types/job';
import type { InventoryItem, Customer, RepairRecord } from '../types';

export interface OfflineSymptomPhotoRecord {
  id: string;
  customerName: string;
  phone?: string;
  licensePlate?: string;
  bikeModel: string;
  symptomTitle: string;
  visualObservation: string;
  realCause: string;
  practicalSolution: string;
  antiForgetNote?: string;
  partName?: string;
  partNo?: string;
  diagramTitle?: string;
  marker?: string;
  imageDataUrl: string;
  severity: 'high' | 'medium' | 'tip';
  syncedToCustomerHistory: boolean;
  revision?: number;
  syncHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomBikeModelRecord {
  id: string;
  name: string;
  brand?: string;
  year?: string;
  source: 'auto_detected' | 'manual' | 'synced';
  updatedAt: string;
  revision: number;
}

export class MotorBoyDatabase extends Dexie {
  jobs!: Table<PendingSyncItem, string>;
  inventory!: Table<InventoryItem, string>;
  customers!: Table<Customer, string>;
  repairs!: Table<RepairRecord, string>;
  onlineCache!: Table<OnlinePartsCache, string>;
  purchaseOrders!: Table<PurchaseOrder, number>;
  symptomLogs!: Table<OfflineSymptomPhotoRecord, string>;
  bikeModels!: Table<CustomBikeModelRecord, string>;

  constructor() {
    super('MotorBoyDB');
    this.version(1).stores({
      jobs: 'id, type, status, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
    });
    // v2: แคชราคาออนไลน์ 3 ร้านถูกสุด + ใบสั่งซื้ออะไหล่อัตโนมัติ
    this.version(2).stores({
      jobs: 'id, type, status, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
    });
    // v3: ตารางบันทึกอาการซ่อมด้วยภาพถ่ายเชื่อมประวัติลูกค้า + ตารางรุ่นรถอัตโนมัติ
    this.version(3).stores({
      jobs: 'id, type, status, customerName, licensePlate, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
      symptomLogs: 'id, customerName, licensePlate, bikeModel, partNo, createdAt, updatedAt',
      bikeModels: 'id, name, updatedAt',
    });
  }
}

export let db: MotorBoyDatabase | null = null;
if (typeof indexedDB !== 'undefined') {
  try {
    db = new MotorBoyDatabase();
  } catch (e) {
    console.error('Dexie DB initialization failed:', e);
  }
}

// Safe getter that throws descriptive error if DB unavailable
export function getDb(): MotorBoyDatabase {
  if (!db) {
    throw new Error('MotorBoy Database is not available. Data operations will fail.');
  }
  return db;
}
