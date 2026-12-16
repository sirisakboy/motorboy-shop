import Dexie, { type Table } from 'dexie';
import type { PendingSyncItem, OnlinePartsCache, PurchaseOrder } from '../types/job';
import type { InventoryItem, Customer, RepairRecord } from '../types';
import type { ObdScanRecord } from '../types/obd';

export interface OfflineSymptomPhotoRecord {
  id: string;
  /** A lightweight deletedAt row is retained as a sync tombstone; active rows contain the full record. */
  deletedAt?: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
  symptomTitle?: string;
  visualObservation?: string;
  realCause?: string;
  practicalSolution?: string;
  antiForgetNote?: string;
  partName?: string;
  partNo?: string;
  diagramTitle?: string;
  marker?: string;
  imageDataUrl?: string;
  severity?: 'high' | 'medium' | 'tip';
  syncedToCustomerHistory?: boolean;
  revision?: number;
  syncHash?: string;
  createdAt?: string;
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

// Legacy local record shape retained only so Dexie v7 databases created by the former main-branch
// outbox can still open without dropping pending local records. The active Cloud Sync path never reads,
// writes, or drains this table; remove it only in a separately approved data-migration release.
export interface InventoryOutboxRecord {
  id: string;
  idempotencyKey: string;
  entityId: string;
  operation: 'upsert' | 'deactivate';
  payloadJson: string;
  expectedVersion: number | null;
  status: 'queued' | 'sending' | 'failed' | 'conflict' | 'completed' | 'resolved';
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

export interface SyncSnapshotRecord {
  id: string;
  reason: 'pre_pull_auto' | 'pre_restore' | 'manual_checkpoint';
  createdAt: string;
  summary: string;
  payloadJson: string;
}

export interface SyncConflictRecord {
  id: string;
  entityType:
    | 'partEdits'
    | 'symptomCases'
    | 'bikeModels'
    | 'pendingItems'
    | 'customers'
    | 'inventoryItems'
    | 'centralKnowledge';
  recordId: string;
  recordLabel: string;
  winner: 'local' | 'remote' | 'merged';
  strategy: string;
  localUpdatedAt?: string;
  remoteUpdatedAt?: string;
  localSummary?: string;
  remoteSummary?: string;
  resolvedAt: string;
}

export interface CentralKnowledgeRecord {
  id: string;
  bikeModel: string;
  system: string;
  symptomPattern: string;
  recommendedParts: string[];
  estimatedPartsMin: number;
  estimatedPartsMax: number;
  estimatedLaborMin: number;
  estimatedLaborMax: number;
  frequency: number;
  source: 'baseline' | 'weekly_distilled';
  updatedAt: string;
}

export interface ArchivedJobRecord extends PendingSyncItem {
  archivedAt: string;
}

export interface AIMemoryDbRecord {
  id: string;
  category: string;
  title: string;
  content: string;
  bikeModel?: string;
  customerName?: string;
  partNo?: string;
  realCause?: string;
  tags?: string[];
  styleSignature?: string;
  source: string;
  createdAt: string;
  updatedAt?: string;
  usageCount?: number;
  syncedToGoogleDrive: boolean;
}

/**
 * คิวนัดหมายงานซ่อมของร้าน (Local เท่านั้น — ไม่ซิงค์ขึ้นคลาวด์ เพราะมีชื่อ/เบอร์ลูกค้า)
 * ใช้แทน Google Calendar ที่ถอดออกไป: เก็บใน IndexedDB ของเครื่องร้าน เปิดดูออฟไลน์ได้เสมอ
 */
export interface RepairAppointmentRecord {
  id: string;
  /** วันที่นัด YYYY-MM-DD (ตามเวลาไทย) */
  date: string;
  /** เวลานัด HH:mm ('' = ยังไม่ระบุเวลา) */
  time: string;
  customerName: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
  /** ประเภทนัด */
  kind: 'drop_off' | 'pick_up' | 'service' | 'follow_up' | 'warranty' | 'other';
  note?: string;
  status: 'scheduled' | 'done' | 'cancelled';
  /** ใครสร้าง: ช่างกดเอง หรือ AI เสนอมาแล้วช่างยืนยัน */
  source: 'manual' | 'ai_confirmed';
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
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
  syncSnapshots!: Table<SyncSnapshotRecord, string>;
  syncConflicts!: Table<SyncConflictRecord, string>;
  centralKnowledge!: Table<CentralKnowledgeRecord, string>;
  archivedJobs!: Table<ArchivedJobRecord, string>;
  aiMemories!: Table<AIMemoryDbRecord, string>;
  repairAppointments!: Table<RepairAppointmentRecord, string>;
  inventoryOutbox!: Table<InventoryOutboxRecord, string>;
  /** Local-only OBD-II reports; intentionally excluded from cloud sync and shared knowledge. */
  obdScans!: Table<ObdScanRecord, string>;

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
    // v4: Snapshot ย้อนกลับก่อนซิงค์ + ประวัติข้อมูลชนกัน + คลังความรู้กลางไร้ชื่อร้าน + คลังเก็บประวัติเก่า
    this.version(4).stores({
      jobs: 'id, type, status, customerName, licensePlate, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
      symptomLogs: 'id, customerName, licensePlate, bikeModel, partNo, createdAt, updatedAt',
      bikeModels: 'id, name, updatedAt',
      syncSnapshots: 'id, reason, createdAt',
      syncConflicts: 'id, entityType, recordId, winner, resolvedAt',
      centralKnowledge: 'id, bikeModel, system, updatedAt',
      archivedJobs: 'id, type, status, archivedAt, createdAt',
    });
    // v5: ตารางฐานความรู้ส่วนตัว AI Memory Mapping (Local Memory IndexedDB)
    this.version(5).stores({
      jobs: 'id, type, status, customerName, licensePlate, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
      symptomLogs: 'id, customerName, licensePlate, bikeModel, partNo, createdAt, updatedAt',
      bikeModels: 'id, name, updatedAt',
      syncSnapshots: 'id, reason, createdAt',
      syncConflicts: 'id, entityType, recordId, winner, resolvedAt',
      centralKnowledge: 'id, bikeModel, system, updatedAt',
      archivedJobs: 'id, type, status, archivedAt, createdAt',
      aiMemories: 'id, category, bikeModel, customerName, updatedAt, createdAt',
    });
    // v6: คิวนัดหมายงานซ่อมในเครื่องร้าน (แทน Google Calendar ที่ถอดออก — ไม่ผูกกับบัญชีภายนอก)
    this.version(6).stores({
      jobs: 'id, type, status, customerName, licensePlate, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
      symptomLogs: 'id, customerName, licensePlate, bikeModel, partNo, createdAt, updatedAt',
      bikeModels: 'id, name, updatedAt',
      syncSnapshots: 'id, reason, createdAt',
      syncConflicts: 'id, entityType, recordId, winner, resolvedAt',
      centralKnowledge: 'id, bikeModel, system, updatedAt',
      archivedJobs: 'id, type, status, archivedAt, createdAt',
      aiMemories: 'id, category, bikeModel, customerName, updatedAt, createdAt',
      repairAppointments: 'id, date, time, customerName, status, kind, createdAt',
    });
    // v7 is retained for backward compatibility with existing local databases.
    // inventoryOutbox is a dormant legacy store; active inventory sync uses the shared Cloud Sync flow.
    this.version(7).stores({
      inventoryOutbox: 'id, idempotencyKey, entityId, operation, status, createdAt, updatedAt, [status+createdAt]',
    });
    // v8: OBD scan reports stay in the browser's IndexedDB on this device; never cloud-synced.
    this.version(8).stores({
      jobs: 'id, type, status, customerName, licensePlate, createdAt',
      inventory: 'id, name, partNo, category, stock',
      customers: 'id, name, phone, licensePlate',
      repairs: 'id, customerName, bikeModel, status, createdAt',
      onlineCache: 'query, updatedAt',
      purchaseOrders: '++id, billId, status, createdAt',
      symptomLogs: 'id, customerName, licensePlate, bikeModel, partNo, createdAt, updatedAt',
      bikeModels: 'id, name, updatedAt',
      syncSnapshots: 'id, reason, createdAt',
      syncConflicts: 'id, entityType, recordId, winner, resolvedAt',
      centralKnowledge: 'id, bikeModel, system, updatedAt',
      archivedJobs: 'id, type, status, archivedAt, createdAt',
      aiMemories: 'id, category, bikeModel, customerName, updatedAt, createdAt',
      repairAppointments: 'id, date, time, customerName, status, kind, createdAt',
      inventoryOutbox: 'id, idempotencyKey, entityId, operation, status, createdAt, updatedAt, [status+createdAt]',
      obdScans: 'id, customerId, customerName, licensePlate, bikeModel, createdAt',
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
