/**
 * MotorBoy Pro - Offline/Online Synchronization & Conflict Resolution Manager
 * Handles bi-directional synchronization between local IndexedDB/Dexie/LocalStorage
 * and the shop's cloud sync backend (Express ในเครื่อง หรือ Cloudflare Pages Functions + D1 ตอน deploy)
 * with customizable conflict resolution strategies.
 *
 * หมายเหตุ: โปรเจกต์นี้ไม่ผูกกับ Google Cloud / Firestore แล้ว — ไม่มีล็อกอิน ไม่มี token
 */

import { PendingSyncItem } from '../types/job';
import {
  db as dexieDb,
  type OfflineSymptomPhotoRecord,
  type CustomBikeModelRecord,
  type SyncSnapshotRecord,
  type SyncConflictRecord,
  type CentralKnowledgeRecord,
  type ArchivedJobRecord,
} from './db';
import {
  extractNeutralKnowledge,
  loadLocalCentralKnowledge,
  saveLocalCentralKnowledge,
  buildWeeklyOldDataAnalysis,
  loadWeeklyAnalysis,
  saveWeeklyAnalysis,
  type WeeklyOldDataAnalysis,
} from './centralKnowledgeService';
import { Customer, InventoryItem, RepairRecord } from '../types';
// ภาพอะไหล่เป็นเรื่องของ "เครื่องนั้น" (ช่างถ่ายที่ร้าน) → แยกออกก่อนเข้า snapshot/ขึ้นคลาวด์
// เพราะ base64 หลายร้อย KB ต่อชิ้นจะทำให้ localStorage เต็มและ payload ซิงค์พังได้ทั้งระบบ (ดู src/lib/partImages.ts)
import { stripImagesForSync } from './partImages';

export const CUSTOM_BIKE_MODELS_KEY = 'motorboy:custom_bike_models_v1';
export const SYNC_HASH_REGISTRY_KEY = 'motorboy:sync_hash_registry_v1';

/**
 * แยก "ภาพอะไหล่" ออกจาก payload ก่อนเข้า snapshot / ขึ้นคลาวด์ (ฟิลด์อื่นคงเดิมทุกตัว)
 *
 * ทำไม: ภาพเก็บในเครื่องร้านเท่านั้น — ถ้าให้ base64 หลายร้อย KB ต่อชิ้นไหลเข้า snapshot 5 ชุด
 * และ payload ซิงค์ จะชนเพดาน localStorage และทำให้การซิงค์ทั้งระบบพังได้ (ซึ่งพังแบบเงียบด้วย)
 * รอบหน้าถ้าต้องการซิงค์ภาพข้ามเครื่อง ต้องใช้ object storage (เช่น R2) แล้วเก็บแค่ URL แทน base64
 */
function withoutPartImages<T extends { inventoryItems?: InventoryItem[] }>(payload: T): T {
  if (!payload || !Array.isArray(payload.inventoryItems) || payload.inventoryItems.length === 0) return payload;
  return { ...payload, inventoryItems: stripImagesForSync(payload.inventoryItems).items as InventoryItem[] };
}
export const SYNC_SNAPSHOTS_KEY = 'motorboy:sync_snapshots_v1';
export const SYNC_CONFLICTS_KEY = 'motorboy:sync_conflicts_v1';
export const WEEKLY_HYGIENE_LAST_KEY = 'motorboy:weekly_hygiene_last_at';
export const WEEKLY_ARCHIVE_DAYS = 7;

/**
 * Serialize JSON-compatible sync data with recursively sorted object keys.
 * Array order remains significant; undefined object properties follow JSON semantics.
 * Invalid/circular payloads throw so a failed hash can never be mistaken for a synced state.
 */
function canonicalizeSyncValue(value: unknown, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toJSON();

  if (ancestors.has(value)) {
    throw new TypeError('Cloud sync payload must not contain circular references');
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalizeSyncValue(item, ancestors));
    }

    const source = value as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const child = source[key];
      if (child !== undefined && typeof child !== 'function' && typeof child !== 'symbol') {
        normalized[key] = canonicalizeSyncValue(child, ancestors);
      }
    }
    return normalized;
  } finally {
    ancestors.delete(value);
  }
}

export function computeSyncHash(data: unknown): string {
  const serialized = JSON.stringify(canonicalizeSyncValue(data));
  if (serialized === undefined) {
    throw new TypeError('Cloud sync payload is not JSON-serializable');
  }

  let h = 2166136261;
  for (let i = 0; i < serialized.length; i++) {
    h ^= serialized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export type SyncStrategy = 
  | 'LAST_WRITE_WINS'  // Compare timestamp (updatedAt/createdAt), newest wins
  | 'REMOTE_WINS'      // Server/Remote data takes absolute precedence
  | 'LOCAL_WINS'       // Client/Local offline data takes absolute precedence
  | 'FIELD_MERGE';     // Field-level merging favoring non-null newest values

export interface SyncRecord<T = any> {
  id: string;
  data: T;
  updatedAt: string | number;
  version?: number;
  isDeleted?: boolean;
}

export interface ConflictResult<T = any> {
  resolvedData: T;
  hasConflict: boolean;
  strategyUsed: SyncStrategy;
  winner: 'local' | 'remote' | 'merged';
  resolvedAt: string;
}

export interface SyncSummary {
  totalProcessed: number;
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
  errors: string[];
  completedAt: string;
}

export interface TableDiagnostic {
  name: string;
  count: number;
  status: 'healthy' | 'warning' | 'empty';
  storageType: 'IndexedDB' | 'LocalStorage';
  description: string;
}

export interface SyncDiagnosticReport {
  timestamp: string;
  isOnline: boolean;
  pingLatencyMs?: number;
  indexedDbReady: boolean;
  tables: TableDiagnostic[];
  pendingCount: number;
  syncedCount: number;
  lastSyncedAt: string | null;
  syncedByAccount: {
    email: string;
    name: string;
    role: string;
    isOwner: boolean;
  };
  storageEstimateMb?: number;
  overallHealth: 'excellent' | 'good' | 'needs_sync' | 'offline';
  strategy: SyncStrategy;
  snapshotCount: number;
  conflictCount: number;
  centralKnowledgeCount: number;
  archivedCount: number;
  lastWeeklyHygieneAt: string | null;
}

export interface SnapshotPayload {
  pendingItems?: PendingSyncItem[];
  customers?: Customer[];
  inventoryItems?: InventoryItem[];
  partEdits?: Record<string, any>;
  symptomCases?: any[];
  bikeModels?: CustomBikeModelRecord[];
}

export interface WeeklyHygieneResult {
  ranAt: string;
  archivedCount: number;
  keptPendingItems: PendingSyncItem[];
  centralKnowledgeCount: number;
  centralEntries: CentralKnowledgeRecord[];
  analysis: WeeklyOldDataAnalysis;
}

export interface FullCloudSyncResult {
  cloudConnected: boolean;
  requiresAuth: boolean;
  authEmail?: string;
  syncedCount: number;
  pushedRevision: number;
  conflictsResolved: number;
  strategyUsed: SyncStrategy;
  mergedCustomers: Customer[];
  mergedInventory: InventoryItem[];
  mergedPendingItems: PendingSyncItem[];
  centralKnowledgeCount: number;
  weeklyHygieneRan: boolean;
  weeklyAnalysis?: WeeklyOldDataAnalysis;
  syncedAt: string;
  skippedNoChange?: boolean;
}

export class SyncManager {
  private defaultStrategy: SyncStrategy = 'LAST_WRITE_WINS';

  /**
   * Resolve a conflict between a local record and a remote record
   */
  public resolveConflict<T extends Record<string, any>>(
    local: SyncRecord<T>,
    remote: SyncRecord<T>,
    strategy: SyncStrategy = this.defaultStrategy
  ): ConflictResult<T> {
    const now = new Date().toISOString();

    // If identical content, no conflict
    if (JSON.stringify(local.data) === JSON.stringify(remote.data)) {
      return {
        resolvedData: remote.data,
        hasConflict: false,
        strategyUsed: strategy,
        winner: 'remote',
        resolvedAt: now,
      };
    }

    switch (strategy) {
      case 'REMOTE_WINS':
        return {
          resolvedData: remote.data,
          hasConflict: true,
          strategyUsed: 'REMOTE_WINS',
          winner: 'remote',
          resolvedAt: now,
        };

      case 'LOCAL_WINS':
        return {
          resolvedData: local.data,
          hasConflict: true,
          strategyUsed: 'LOCAL_WINS',
          winner: 'local',
          resolvedAt: now,
        };

      case 'FIELD_MERGE': {
        const localTime = new Date(local.updatedAt).getTime() || 0;
        const remoteTime = new Date(remote.updatedAt).getTime() || 0;
        const primary = localTime >= remoteTime ? local.data : remote.data;
        const secondary = localTime >= remoteTime ? remote.data : local.data;

        const merged: any = { ...secondary };
        for (const key of Object.keys(primary)) {
          if (primary[key] !== undefined && primary[key] !== null) {
            merged[key] = primary[key];
          }
        }

        return {
          resolvedData: merged as T,
          hasConflict: true,
          strategyUsed: 'FIELD_MERGE',
          winner: 'merged',
          resolvedAt: now,
        };
      }

      case 'LAST_WRITE_WINS':
      default: {
        const localTime = new Date(local.updatedAt).getTime() || 0;
        const remoteTime = new Date(remote.updatedAt).getTime() || 0;

        if (localTime > remoteTime) {
          return {
            resolvedData: local.data,
            hasConflict: true,
            strategyUsed: 'LAST_WRITE_WINS',
            winner: 'local',
            resolvedAt: now,
          };
        } else {
          return {
            resolvedData: remote.data,
            hasConflict: true,
            strategyUsed: 'LAST_WRITE_WINS',
            winner: 'remote',
            resolvedAt: now,
          };
        }
      }
    }
  }

  /**
   * Queue item for offline synchronization into Dexie / Local Storage
   */
  public async queueOfflineItem(
    item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'> & { id?: string }
  ): Promise<PendingSyncItem> {
    const newItem: PendingSyncItem = {
      id: item.id || `pending_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
      status: 'sync_pending',
      ...item,
    };

    try {
      if (dexieDb && dexieDb.jobs) {
        await dexieDb.jobs.put(newItem);
      }
    } catch (err) {
      console.warn('Dexie storage failed, fallback to in-memory/localStorage', err);
    }

    return newItem;
  }

  /**
   * Remove an offline item from local storage / Dexie
   */
  public async removeOfflineItem(id: string): Promise<boolean> {
    try {
      if (dexieDb && dexieDb.jobs) {
        await dexieDb.jobs.delete(id);
      }
      return true;
    } catch (err) {
      console.warn('Dexie delete error', err);
      return false;
    }
  }

  /**
   * Update an offline item in local storage / Dexie
   */
  public async updateOfflineItem(id: string, updates: Partial<PendingSyncItem>): Promise<boolean> {
    try {
      if (dexieDb && dexieDb.jobs) {
        await dexieDb.jobs.update(id, updates);
      }
      return true;
    } catch (err) {
      console.warn('Dexie update error', err);
      return false;
    }
  }

  /**
   * Clear all synced items from storage
   */
  public async clearSyncedItems(): Promise<boolean> {
    try {
      if (dexieDb && dexieDb.jobs) {
        await dexieDb.jobs.where('status').equals('synced').delete();
      }
      return true;
    } catch (err) {
      console.warn('Dexie clear synced error', err);
      return false;
    }
  }

  /**
   * Replace all offline jobs in Dexie when restoring from backup or snapshot
   */
  public async replacePendingItems(items: PendingSyncItem[]): Promise<boolean> {
    try {
      if (dexieDb && dexieDb.jobs) {
        await dexieDb.jobs.clear();
        if (items.length > 0) {
          await dexieDb.jobs.bulkPut(items);
        }
      }
      return true;
    } catch (err) {
      console.warn('Dexie replace pending items error', err);
      return false;
    }
  }

  /**
   * Process all pending items in sync queue
   */
  public async processSyncQueue(
    pendingItems: PendingSyncItem[],
    remotePushHandler?: (item: PendingSyncItem) => Promise<boolean>
  ): Promise<SyncSummary> {
    let syncedCount = 0;
    let failedCount = 0;
    let conflictCount = 0;
    const errors: string[] = [];

    for (const item of pendingItems) {
      if (item.status !== 'sync_pending') continue;

      try {
        let success = true;
        if (remotePushHandler) {
          success = await remotePushHandler(item);
        }

        if (success) {
          item.status = 'synced';
          item.syncedAt = new Date().toISOString();
          syncedCount++;

          try {
            if (dexieDb && dexieDb.jobs) {
              await dexieDb.jobs.update(item.id, {
                status: 'synced',
                syncedAt: item.syncedAt,
              });
            }
          } catch (dbErr) {
            console.warn('Dexie update error', dbErr);
          }
        } else {
          failedCount++;
          errors.push(`Failed to push item ${item.id} to remote server`);
        }
      } catch (err: any) {
        failedCount++;
        errors.push(`Error syncing ${item.id}: ${err?.message || err}`);
      }
    }

    return {
      totalProcessed: pendingItems.length,
      syncedCount,
      failedCount,
      conflictCount,
      errors,
      completedAt: new Date().toISOString(),
    };
  }

  public getStrategy(): SyncStrategy {
    const saved = localStorage.getItem('motorboy:syncStrategy') as SyncStrategy;
    return saved || this.defaultStrategy;
  }

  public setStrategy(strategy: SyncStrategy): void {
    this.defaultStrategy = strategy;
    localStorage.setItem('motorboy:syncStrategy', strategy);
  }

  public getLastSyncedAt(): string | null {
    return localStorage.getItem('motorboy:lastSyncedAt');
  }

  public setLastSyncedAt(timestamp: string): void {
    localStorage.setItem('motorboy:lastSyncedAt', timestamp);
  }

  public getSyncedByAccount(): { email: string; name: string; role: string; isOwner: boolean } {
    const saved = localStorage.getItem('motorboy:syncedByAccount');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // fallback
      }
    }
    return {
      email: 'sirisakkhacha@gmail.com',
      name: 'ช่างบอย (บอย อะไหล่ยนต์)',
      role: 'owner',
      isOwner: true,
    };
  }

  public setSyncedByAccount(account: { email: string; name: string; role: string; isOwner?: boolean }): void {
    const isOwner = account.role === 'owner' || account.email.toLowerCase() === 'sirisakkhacha@gmail.com';
    localStorage.setItem('motorboy:syncedByAccount', JSON.stringify({ ...account, isOwner }));
  }

  /**
   * Persist in-memory / localStorage collections into Dexie IndexedDB
   * ล้างตาราง mirror ก่อนทุกครั้ง — กันแถวเก่าค้าง (เช่น สต็อกเวอร์ชันก่อนรีเซ็ต)
   * หลอกให้เช็คสต็อกเจอของที่ไม่มีแล้ว (ใช้ clear เฉพาะ 3 ตาราง mirror ไม่แตะ jobs/PO/cache)
   */
  public async syncCollectionsToDexie(
    customers: Customer[],
    inventory: InventoryItem[],
    repairs: RepairRecord[] = []
  ): Promise<{ customersCount: number; inventoryCount: number; repairsCount: number }> {
    let customersCount = 0;
    let inventoryCount = 0;
    let repairsCount = 0;

    try {
      if (dexieDb && dexieDb.isOpen()) {
        // Bulk put customers (ล้างก่อนกันรายชื่อที่ลบไปแล้วค้าง)
        if (dexieDb.customers) {
          await dexieDb.customers.clear();
          if (customers.length > 0) {
            await dexieDb.customers.bulkPut(customers);
            customersCount = customers.length;
          }
        }

        // Bulk put inventory (ล้างก่อนกันสต็อกเก่าค้างหลอกระบบเช็คสต็อก)
        if (dexieDb.inventory) {
          await dexieDb.inventory.clear();
          if (inventory.length > 0) {
            await dexieDb.inventory.bulkPut(inventory);
            inventoryCount = inventory.length;
          }
        }

        // Bulk put repairs
        if (dexieDb.repairs) {
          await dexieDb.repairs.clear();
          if (repairs.length > 0) {
            await dexieDb.repairs.bulkPut(repairs);
            repairsCount = repairs.length;
          }
        }
      }
    } catch (err) {
      console.warn('Dexie collections sync error:', err);
    }

    return { customersCount, inventoryCount, repairsCount };
  }

  /**
   * Run full diagnostics on database, storage, network, and sync queue
   */
  public async runDiagnostics(
    pendingItems: PendingSyncItem[],
    customersCountFallback: number = 0,
    inventoryCountFallback: number = 0
  ): Promise<SyncDiagnosticReport> {
    const now = new Date().toISOString();
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    let pingLatencyMs: number | undefined;

    // Ping check if online
    if (isOnline && typeof fetch !== 'undefined') {
      const startTime = performance.now();
      try {
        // Lightweight cache-busted ping to same-origin or head request
        await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
        pingLatencyMs = Math.round(performance.now() - startTime);
      } catch {
        pingLatencyMs = Math.round(performance.now() - startTime);
      }
    }

    let indexedDbReady = false;
    let dexieJobsCount = 0;
    let dexieCustCount = 0;
    let dexieInvCount = 0;
    let dexieRepairCount = 0;
    let dexieSymptomCount = 0;

    let dexieSnapshotCount = 0;
    let dexieConflictCount = 0;
    let dexieCentralCount = 0;
    let dexieArchivedCount = 0;

    try {
      if (dexieDb) {
        if (!dexieDb.isOpen()) {
          await dexieDb.open();
        }
        indexedDbReady = dexieDb.isOpen();
        dexieJobsCount = await dexieDb.jobs.count();
        dexieCustCount = await dexieDb.customers.count();
        dexieInvCount = await dexieDb.inventory.count();
        dexieRepairCount = await dexieDb.repairs.count();
        if (dexieDb.symptomLogs) {
          dexieSymptomCount = await dexieDb.symptomLogs.count();
        }
        if (dexieDb.syncSnapshots) dexieSnapshotCount = await dexieDb.syncSnapshots.count();
        if (dexieDb.syncConflicts) dexieConflictCount = await dexieDb.syncConflicts.count();
        if (dexieDb.centralKnowledge) dexieCentralCount = await dexieDb.centralKnowledge.count();
        if (dexieDb.archivedJobs) dexieArchivedCount = await dexieDb.archivedJobs.count();
      }
    } catch (e) {
      console.warn('IndexedDB diagnostics probe warning:', e);
      indexedDbReady = false;
    }

    const fallbackSnapshots = this.getSnapshotsSync().length;
    const fallbackConflicts = this.getConflictsSync().length;
    const fallbackCentral = loadLocalCentralKnowledge().length;

    // Storage estimate
    let storageEstimateMb: number | undefined;
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        if (estimate.usage !== undefined) {
          storageEstimateMb = +(estimate.usage / (1024 * 1024)).toFixed(2);
        }
      } catch {
        // ignore
      }
    }

    const pendingCount = pendingItems.filter((i) => i.status === 'sync_pending').length;
    const syncedCount = pendingItems.filter((i) => i.status === 'synced').length;

    const tables: TableDiagnostic[] = [
      {
        name: 'ทะเบียนลูกค้า (Customers)',
        count: dexieCustCount > 0 ? dexieCustCount : customersCountFallback,
        status: (dexieCustCount > 0 || customersCountFallback > 0) ? 'healthy' : 'empty',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: 'ประวัติลูกค้า เบอร์โทร และรุ่นรถจักรยานยนต์',
      },
      {
        name: 'คลังสต็อกอะไหล่ (Inventory)',
        count: dexieInvCount > 0 ? dexieInvCount : inventoryCountFallback,
        status: (dexieInvCount > 0 || inventoryCountFallback > 0) ? 'healthy' : 'empty',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: 'รายการอะไหล่ รหัสแท้ สต็อกคงเหลือ และราคา',
      },
      {
        name: 'ภาพถ่ายอาการซ่อม (Symptom Logs)',
        count: dexieSymptomCount,
        status: dexieSymptomCount > 0 ? 'healthy' : 'empty',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: 'ภาพถ่ายจุดที่ชำรุด สาเหตุจริง และคู่มือปฏิบัติที่เชื่อมประวัติลูกค้า',
      },
      {
        name: 'คลังความรู้กลางไร้ชื่อร้าน (Central KB)',
        count: Math.max(dexieCentralCount, fallbackCentral),
        status: Math.max(dexieCentralCount, fallbackCentral) > 0 ? 'healthy' : 'empty',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: 'ข้อมูลกลางอาการเสีย-ราคาประเมินมาตรฐาน (จัดระเบียบทุกสัปดาห์)',
      },
      {
        name: 'คิวงานออฟไลน์ (Sync Queue)',
        count: pendingItems.length,
        status: pendingCount > 0 ? 'warning' : 'healthy',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: `${pendingCount} รายการรอซิงค์ • ${syncedCount} รายการซิงค์แล้ว • เก็บประวัติเก่า ${dexieArchivedCount}`,
      },
    ];

    let overallHealth: 'excellent' | 'good' | 'needs_sync' | 'offline' = 'excellent';
    if (!isOnline) {
      overallHealth = 'offline';
    } else if (pendingCount > 0) {
      overallHealth = 'needs_sync';
    } else if (!indexedDbReady) {
      overallHealth = 'good';
    }

    return {
      timestamp: now,
      isOnline,
      pingLatencyMs,
      indexedDbReady,
      tables,
      pendingCount,
      syncedCount,
      lastSyncedAt: this.getLastSyncedAt(),
      syncedByAccount: this.getSyncedByAccount(),
      storageEstimateMb,
      overallHealth,
      strategy: this.getStrategy(),
      snapshotCount: Math.max(dexieSnapshotCount, fallbackSnapshots),
      conflictCount: Math.max(dexieConflictCount, fallbackConflicts),
      centralKnowledgeCount: Math.max(dexieCentralCount, fallbackCentral),
      archivedCount: dexieArchivedCount,
      lastWeeklyHygieneAt: this.getLastWeeklyHygieneAt(),
    };
  }

  /**
   * Helper to merge arrays of local & remote items using LWW strategy
   */
  public syncCollection<T extends { id: string; updatedAt?: string; createdAt?: string }>(
    localList: T[],
    remoteList: T[],
    strategy: SyncStrategy = 'LAST_WRITE_WINS'
  ): { items: T[]; conflictsCount: number } {
    const map = new Map<string, T>();
    let conflictsCount = 0;

    for (const remoteItem of remoteList) {
      map.set(remoteItem.id, remoteItem);
    }

    for (const localItem of localList) {
      const remoteItem = map.get(localItem.id);
      if (!remoteItem) {
        map.set(localItem.id, localItem);
      } else {
        const localRec: SyncRecord<T> = {
          id: localItem.id,
          data: localItem,
          updatedAt: localItem.updatedAt || localItem.createdAt || new Date().toISOString(),
        };
        const remoteRec: SyncRecord<T> = {
          id: remoteItem.id,
          data: remoteItem,
          updatedAt: remoteItem.updatedAt || remoteItem.createdAt || new Date().toISOString(),
        };

        const result = this.resolveConflict(localRec, remoteRec, strategy);
        if (result.hasConflict) conflictsCount++;
        map.set(localItem.id, result.resolvedData);
      }
    }

    return {
      items: Array.from(map.values()),
      conflictsCount,
    };
  }

  /**
   * บันทึกอาการซ่อมด้วยภาพถ่ายลงฐานข้อมูลออฟไลน์ (IndexedDB / Dexie)
   */
  public async saveSymptomPhotoOffline(record: OfflineSymptomPhotoRecord): Promise<void> {
    try {
      if (dexieDb) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        if (dexieDb.symptomLogs) {
          await dexieDb.symptomLogs.put(record);
        }
      }
    } catch (err) {
      console.warn('Dexie symptomLogs save warning:', err);
    }
  }

  /**
   * ดึงรายการรุ่นรถที่ระบบเรียนรู้/เพิ่มอัตโนมัติทั้งหมด
   */
  public getCustomBikeModels(): CustomBikeModelRecord[] {
    try {
      const raw = localStorage.getItem(CUSTOM_BIKE_MODELS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  }

  /**
   * ดึงรุ่นรถที่บันทึกไว้
   */
  public loadCustomBikeModels(): CustomBikeModelRecord[] {
    return this.getCustomBikeModels();
  }

  /**
   * รับข้อมูล metadata ของ cloud sync
   */
  public getCloudMeta(): { lastKnownRevision: number; lastSyncedAt: string | null } {
    try {
      const rev = Number(localStorage.getItem('motorboy:sync_revision') || '1');
      const syncedAt = this.getLastSyncedAt();
      return { lastKnownRevision: rev, lastSyncedAt: syncedAt };
    } catch {
      return { lastKnownRevision: 1, lastSyncedAt: null };
    }
  }

  /**
   * เพิ่มรุ่นรถอัตโนมัติ (Auto-Add Bike Model) โดยไม่ซ้ำและไม่วนลูป
   */
  public autoRegisterBikeModels(
    modelsInput: string | string[],
    source: 'auto_detected' | 'manual' | 'synced' = 'auto_detected'
  ): { added: CustomBikeModelRecord[]; all: CustomBikeModelRecord[] } {
    const rawNames = Array.isArray(modelsInput)
      ? modelsInput
      : modelsInput.split(/[,/|]+/);

    const cleanNames = rawNames
      .map((n) => n.trim().replace(/\s+/g, ' '))
      .filter((n) => n.length >= 3 && n !== 'ไม่ระบุรุ่น' && n !== 'ทุกรุ่น' && n !== 'รถจักรยานยนต์');

    const current = this.getCustomBikeModels();
    if (cleanNames.length === 0) return { added: [], all: current };

    const existingMap = new Map<string, CustomBikeModelRecord>();
    for (const item of current) {
      existingMap.set(item.name.toLowerCase(), item);
    }

    const added: CustomBikeModelRecord[] = [];
    const now = new Date().toISOString();

    for (const name of cleanNames) {
      const key = name.toLowerCase();
      if (!existingMap.has(key)) {
        const newModel: CustomBikeModelRecord = {
          id: `model-${key.replace(/[^a-z0-9ก-๙]+/gi, '-')}`,
          name,
          source,
          updatedAt: now,
          revision: 1,
        };
        existingMap.set(key, newModel);
        added.push(newModel);
      }
    }

    if (added.length > 0) {
      const updatedList = Array.from(existingMap.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
      try {
        localStorage.setItem(CUSTOM_BIKE_MODELS_KEY, JSON.stringify(updatedList));
      } catch {
        // ignore
      }
      if (dexieDb && dexieDb.bikeModels) {
        dexieDb.bikeModels.bulkPut(added).catch(() => {});
      }
      return { added, all: updatedList };
    }

    return { added: [], all: current };
  }

  // ============================================================
  // Snapshot Before Overwrite + Conflict Log + Weekly Central Hygiene
  // ============================================================

  public getSnapshotsSync(): SyncSnapshotRecord[] {
    try {
      const raw = localStorage.getItem(SYNC_SNAPSHOTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  }

  public async getSnapshots(): Promise<SyncSnapshotRecord[]> {
    try {
      if (dexieDb && dexieDb.syncSnapshots) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        const rows = await dexieDb.syncSnapshots.orderBy('createdAt').reverse().toArray();
        if (rows.length > 0) return rows;
      }
    } catch {
      // fallback
    }
    return this.getSnapshotsSync();
  }

  public async createSnapshot(
    reason: SyncSnapshotRecord['reason'],
    payload: SnapshotPayload,
    summary?: string
  ): Promise<SyncSnapshotRecord> {
    const now = new Date().toISOString();
    const snap: SyncSnapshotRecord = {
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      reason,
      createdAt: now,
      summary:
        summary ||
        `จุดสำรองอัตโนมัติ (${reason === 'pre_pull_auto' ? 'ก่อนดึงข้อมูลคลาวด์' : reason === 'pre_restore' ? 'ก่อนนำเข้าไฟล์' : 'บันทึกด้วยมือ'})`,
      payloadJson: JSON.stringify(withoutPartImages(payload)),
    };

    const nextList = [snap, ...this.getSnapshotsSync()].slice(0, 5);
    try {
      localStorage.setItem(SYNC_SNAPSHOTS_KEY, JSON.stringify(nextList));
    } catch {
      // ignore quota
    }
    try {
      if (dexieDb && dexieDb.syncSnapshots) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.syncSnapshots.put(snap);
        const all = await dexieDb.syncSnapshots.orderBy('createdAt').reverse().toArray();
        if (all.length > 5) {
          const toDelete = all.slice(5).map((s) => s.id);
          await dexieDb.syncSnapshots.bulkDelete(toDelete);
        }
      }
    } catch {
      // ignore
    }
    return snap;
  }

  public async parseSnapshotPayload(snapshotId: string): Promise<SnapshotPayload | null> {
    const list = await this.getSnapshots();
    const target = list.find((s) => s.id === snapshotId);
    if (!target) return null;
    try {
      return JSON.parse(target.payloadJson) as SnapshotPayload;
    } catch {
      return null;
    }
  }

  public getConflictsSync(): SyncConflictRecord[] {
    try {
      const raw = localStorage.getItem(SYNC_CONFLICTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  }

  public async getConflicts(): Promise<SyncConflictRecord[]> {
    try {
      if (dexieDb && dexieDb.syncConflicts) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        const rows = await dexieDb.syncConflicts.orderBy('resolvedAt').reverse().limit(40).toArray();
        if (rows.length > 0) return rows;
      }
    } catch {
      // fallback
    }
    return this.getConflictsSync();
  }

  public async logConflict(entry: Omit<SyncConflictRecord, 'id'>): Promise<void> {
    const record: SyncConflictRecord = {
      id: `conf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...entry,
    };
    const nextList = [record, ...this.getConflictsSync()].slice(0, 40);
    try {
      localStorage.setItem(SYNC_CONFLICTS_KEY, JSON.stringify(nextList));
    } catch {
      // ignore
    }
    try {
      if (dexieDb && dexieDb.syncConflicts) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.syncConflicts.put(record);
      }
    } catch {
      // ignore
    }
  }

  public async clearConflicts(): Promise<void> {
    try {
      localStorage.removeItem(SYNC_CONFLICTS_KEY);
      if (dexieDb && dexieDb.syncConflicts) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.syncConflicts.clear();
      }
    } catch {
      // ignore
    }
  }

  public getLastWeeklyHygieneAt(): string | null {
    try {
      return localStorage.getItem(WEEKLY_HYGIENE_LAST_KEY);
    } catch {
      return null;
    }
  }

  public shouldRunWeeklyHygiene(): boolean {
    const last = this.getLastWeeklyHygieneAt();
    if (!last) return true;
    const elapsedMs = Date.now() - new Date(last).getTime();
    return elapsedMs >= WEEKLY_ARCHIVE_DAYS * 24 * 60 * 60 * 1000;
  }

  public getCentralKnowledge(): CentralKnowledgeRecord[] {
    return loadLocalCentralKnowledge();
  }

  public getWeeklyAnalysis(): WeeklyOldDataAnalysis | null {
    return loadWeeklyAnalysis();
  }

  /**
   * วิเคราะห์ข้อมูลเก่า + จัดระเบียบข้อมูลใหม่ทุกสัปดาห์ + สกัดข้อมูลกลางที่ไม่ระบุร้าน
   */
  public async runWeeklyHygiene(
    pendingItems: PendingSyncItem[],
    symptomCases: any[] = []
  ): Promise<WeeklyHygieneResult> {
    const now = new Date();
    const cutoffMs = now.getTime() - WEEKLY_ARCHIVE_DAYS * 24 * 60 * 60 * 1000;

    const toArchive: ArchivedJobRecord[] = [];
    const keptPendingItems: PendingSyncItem[] = [];

    for (const item of pendingItems) {
      const refTime = new Date(item.syncedAt || item.createdAt).getTime() || now.getTime();
      if (item.status === 'synced' && refTime < cutoffMs) {
        toArchive.push({ ...item, archivedAt: now.toISOString() });
      } else {
        keptPendingItems.push(item);
      }
    }

    // ดึงข้อมูลเก่าและเคสอาการจาก IndexedDB ร่วมวิเคราะห์ด้วย (ไม่เก็บข้อมูลส่วนตัว)
    let archivedHistory: ArchivedJobRecord[] = [];
    let dbSymptomCases: any[] = [...symptomCases];
    try {
      if (dexieDb) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        if (toArchive.length > 0 && dexieDb.archivedJobs) {
          await dexieDb.archivedJobs.bulkPut(toArchive);
          await dexieDb.jobs.bulkDelete(toArchive.map((a) => a.id));
        }
        if (dexieDb.archivedJobs) {
          archivedHistory = await dexieDb.archivedJobs.toArray();
        }
        if (dbSymptomCases.length === 0 && dexieDb.symptomLogs) {
          dbSymptomCases = await dexieDb.symptomLogs.toArray();
        }
      }
    } catch (err) {
      console.warn('Weekly archive Dexie error:', err);
    }

    // รวมงานเก่า + งานปัจจุบันเพื่อสกัดองค์ความรู้กลางที่ไม่ระบุร้าน (deduped)
    const combinedItemsForAnalysis = [...pendingItems, ...archivedHistory];
    const existingCentral = loadLocalCentralKnowledge();
    const centralEntries = extractNeutralKnowledge(
      combinedItemsForAnalysis,
      dbSymptomCases,
      existingCentral
    );
    saveLocalCentralKnowledge(centralEntries);

    if (dexieDb && dexieDb.centralKnowledge) {
      try {
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.centralKnowledge.clear();
        await dexieDb.centralKnowledge.bulkPut(centralEntries);
      } catch (err) {
        console.warn('Weekly central KB Dexie error:', err);
      }
    }

    const ranAt = now.toISOString();
    const analysis = buildWeeklyOldDataAnalysis({
      ranAt,
      totalAnalyzed: combinedItemsForAnalysis.length + dbSymptomCases.length,
      staleArchivedCount: toArchive.length,
      activeKeptCount: keptPendingItems.length,
      centralEntries,
    });
    saveWeeklyAnalysis(analysis);

    try {
      localStorage.setItem(WEEKLY_HYGIENE_LAST_KEY, ranAt);
    } catch {
      // ignore
    }

    return {
      ranAt,
      archivedCount: toArchive.length,
      keptPendingItems,
      centralKnowledgeCount: centralEntries.length,
      centralEntries,
      analysis,
    };
  }

  /**
   * Two-Way Local ↔ Cloud Sync เต็มรูปแบบ:
   * 1. ตรวจรอบรายสัปดาห์ -> วิเคราะห์ข้อมูลเก่าและจัดระเบียบข้อมูลกลางอัตโนมัติ (ถ้าครบ 7 วัน)
   * 2. สร้าง Pre-Sync Snapshot ป้องกันข้อมูลสูญหาย
   * 3. Pull จาก Cloud + ตรวจจับ/แก้ข้อมูลชนกันตามกลยุทธ์ที่เลือก (Last-Write-Wins / Field-Merge ฯลฯ) พร้อมบันทึก Conflict Log
   * 4. อัปเดต IndexedDB + Push ข้อมูลที่ผสานแล้วและข้อมูลกลางขึ้น Cloud
   */
  public async syncAllWithCloud(params: {
    customers: Customer[];
    inventoryItems: InventoryItem[];
    pendingItems: PendingSyncItem[];
    isOnline?: boolean;
    forceHygiene?: boolean;
  }): Promise<FullCloudSyncResult> {
    const now = new Date().toISOString();
    const strategy = this.getStrategy();
    const online = params.isOnline !== undefined ? params.isOnline : (typeof navigator !== 'undefined' ? navigator.onLine : true);

    let workingPending = [...params.pendingItems];
    let weeklyHygieneRan = false;
    let weeklyAnalysis: WeeklyOldDataAnalysis | undefined;

    // 1. วิเคราะห์ข้อมูลเก่า & จัดระเบียบข้อมูลกลางอัตโนมัติทุกสัปดาห์
    if (params.forceHygiene || this.shouldRunWeeklyHygiene()) {
      const hygieneRes = await this.runWeeklyHygiene(workingPending);
      workingPending = hygieneRes.keptPendingItems;
      weeklyHygieneRan = true;
      weeklyAnalysis = hygieneRes.analysis;
    }

    // 2. สร้าง Snapshot ก่อนเขียนทับข้อมูลในเครื่อง
    await this.createSnapshot(
      'pre_pull_auto',
      {
        pendingItems: workingPending,
        customers: params.customers,
        inventoryItems: params.inventoryItems,
      },
      `สำรองอัตโนมัติก่อนซิงค์เครื่อง ↔ Cloud (${workingPending.length} คิวงาน, ${params.customers.length} ลูกค้า)`
    );

    let mergedCustomers = [...params.customers];
    let mergedInventory = [...params.inventoryItems];
    let mergedPending = workingPending.map((item) =>
      item.status === 'sync_pending' ? { ...item, status: 'synced' as const, syncedAt: now, updatedAt: now } : item
    );
    let centralEntries = loadLocalCentralKnowledge();
    let conflictsResolved = 0;
    let cloudConnected = false;
    let pushedRevision = Number(localStorage.getItem('motorboy:sync_revision') || '1');

    // ไม่มีระบบล็อกอิน: ซิงค์ผ่าน backend ของร้านเสมอ (Express ในเครื่อง / Cloudflare D1 ตอน deploy)
    const requiresAuth = false;
    const authEmail: string | undefined = undefined;

    if (online && typeof fetch !== 'undefined') {
      try {
        // 3. Pull ข้อมูลจาก Cloud เพื่อนำมาเปรียบเทียบและแก้ข้อมูลชนกัน
        const lastPullRev = Number(localStorage.getItem('motorboy:last_pull_revision') || '0');
        const pullUrl = lastPullRev > 0 ? `/api/cloud-sync/pull?sinceRev=${lastPullRev}` : '/api/cloud-sync/pull';

        const pullRes = await fetch(pullUrl);

        const remoteDatasets: Array<{
          customers?: Customer[];
          inventoryItems?: InventoryItem[];
          pendingItems?: PendingSyncItem[];
          centralKnowledge?: CentralKnowledgeRecord[];
          revision?: number;
        }> = [];

        if (pullRes.ok) {
          const remote = await pullRes.json();
          if (Number(remote?.revision) > 0) {
            localStorage.setItem('motorboy:last_pull_revision', String(remote.revision));
          }
          remoteDatasets.push(remote);
        }

        const detectedConflicts: Array<Omit<SyncConflictRecord, 'id'>> = [];

        for (const remote of remoteDatasets) {
          // 3A. Customers conflict resolution
          if (Array.isArray(remote.customers) && remote.customers.length > 0) {
            const cMap = new Map<string, Customer>();
            for (const rc of remote.customers as Customer[]) {
              if (rc?.id) cMap.set(rc.id, rc);
            }
            for (const lc of mergedCustomers) {
              const rc = cMap.get(lc.id);
              if (!rc) {
                cMap.set(lc.id, lc);
              } else if (computeSyncHash(lc) !== computeSyncHash(rc)) {
                const res = this.resolveConflict(
                  { id: lc.id, data: lc, updatedAt: lc.updatedAt || lc.lastVisit || now },
                  { id: rc.id, data: rc, updatedAt: rc.updatedAt || rc.lastVisit || now },
                  strategy
                );
                if (res.hasConflict) {
                  conflictsResolved++;
                  detectedConflicts.push({
                    entityType: 'customers',
                    recordId: lc.id,
                    recordLabel: lc.name || rc.name || lc.id,
                    winner: res.winner,
                    strategy,
                    localUpdatedAt: lc.updatedAt || lc.lastVisit,
                    remoteUpdatedAt: rc.updatedAt || rc.lastVisit,
                    localSummary: `${lc.bikeModel || '-'} · ยอด ฿${lc.totalSpent || 0}`,
                    remoteSummary: `${rc.bikeModel || '-'} · ยอด ฿${rc.totalSpent || 0}`,
                    resolvedAt: now,
                  });
                }
                cMap.set(lc.id, res.resolvedData);
              }
            }
            mergedCustomers = Array.from(cMap.values());
          }

          // 3B. Inventory conflict resolution
          if (Array.isArray(remote.inventoryItems) && remote.inventoryItems.length > 0) {
            const iMap = new Map<string, InventoryItem>();
            for (const ri of remote.inventoryItems as InventoryItem[]) {
              if (ri?.id) iMap.set(ri.id, ri);
            }
            for (const li of mergedInventory) {
              const ri = iMap.get(li.id);
              if (!ri) {
                iMap.set(li.id, li);
              } else if (computeSyncHash(li) !== computeSyncHash(ri)) {
                const res = this.resolveConflict(
                  { id: li.id, data: li, updatedAt: li.updatedAt || 0 },
                  { id: ri.id, data: ri, updatedAt: ri.updatedAt || 0 },
                  strategy
                );
                if (res.hasConflict) {
                  conflictsResolved++;
                  detectedConflicts.push({
                    entityType: 'inventoryItems',
                    recordId: li.id,
                    recordLabel: li.name || ri.name || li.partNo,
                    winner: res.winner,
                    strategy,
                    localUpdatedAt: li.updatedAt,
                    remoteUpdatedAt: ri.updatedAt,
                    localSummary: `คงเหลือ ${li.stock} · ขาย ฿${li.sellPrice}`,
                    remoteSummary: `คงเหลือ ${ri.stock} · ขาย ฿${ri.sellPrice}`,
                    resolvedAt: now,
                  });
                }
                // ภาพอะไหล่ไม่ซิงค์ → ไม่ว่าฝั่งไหนชนะ ต้องไม่ทำภาพที่ถ่ายไว้ในเครื่องนี้หาย
                const resolvedItem = res.resolvedData as InventoryItem;
                if (resolvedItem && !resolvedItem.imageDataUrl && li.imageDataUrl) {
                  resolvedItem.imageDataUrl = li.imageDataUrl;
                }
                iMap.set(li.id, resolvedItem);
              }
            }
            mergedInventory = Array.from(iMap.values());
          }

          // 3C. PendingSyncItems conflict resolution
          if (Array.isArray(remote.pendingItems) && remote.pendingItems.length > 0) {
            const pMap = new Map<string, PendingSyncItem>();
            for (const rp of remote.pendingItems as PendingSyncItem[]) {
              if (rp?.id) pMap.set(rp.id, rp);
            }
            for (const lp of mergedPending) {
              const rp = pMap.get(lp.id);
              if (!rp) {
                pMap.set(lp.id, lp);
              } else if (computeSyncHash(lp) !== computeSyncHash(rp)) {
                const res = this.resolveConflict(
                  { id: lp.id, data: lp, updatedAt: lp.updatedAt || lp.syncedAt || lp.createdAt },
                  { id: rp.id, data: rp, updatedAt: rp.updatedAt || rp.syncedAt || rp.createdAt },
                  strategy
                );
                if (res.hasConflict) {
                  conflictsResolved++;
                  detectedConflicts.push({
                    entityType: 'pendingItems',
                    recordId: lp.id,
                    recordLabel: lp.title || rp.title || lp.id,
                    winner: res.winner,
                    strategy,
                    localUpdatedAt: lp.updatedAt || lp.syncedAt || lp.createdAt,
                    remoteUpdatedAt: rp.updatedAt || rp.syncedAt || rp.createdAt,
                    localSummary: `${lp.status} · ฿${lp.amount || 0}`,
                    remoteSummary: `${rp.status} · ฿${rp.amount || 0}`,
                    resolvedAt: now,
                  });
                }
                pMap.set(lp.id, res.resolvedData);
              }
            }
            mergedPending = Array.from(pMap.values()).sort((a, b) =>
              String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
            );
          }

          // 3D. Merge anonymized neutral centralKnowledge
          if (Array.isArray(remote.centralKnowledge) && remote.centralKnowledge.length > 0) {
            const ckMap = new Map<string, CentralKnowledgeRecord>();
            for (const item of centralEntries) ckMap.set(item.id, item);
            for (const rck of remote.centralKnowledge as CentralKnowledgeRecord[]) {
              if (!rck?.id) continue;
              const existing = ckMap.get(rck.id);
              if (!existing || new Date(rck.updatedAt || 0).getTime() > new Date(existing.updatedAt || 0).getTime()) {
                ckMap.set(rck.id, rck);
              }
            }
            centralEntries = Array.from(ckMap.values()).slice(0, 120);
            saveLocalCentralKnowledge(centralEntries);
          }
        }

        for (const conf of detectedConflicts.slice(0, 20)) {
          await this.logConflict(conf);
        }

        const nextRevision = Math.max(1, pushedRevision + 1);
        const nextHash = computeSyncHash({
          customersCount: mergedCustomers.length,
          inventoryCount: mergedInventory.length,
          pendingCount: mergedPending.length,
          centralCount: centralEntries.length,
          updatedAt: now,
        });
        const customModels = this.getCustomBikeModels();

        // 4. Push ข้อมูลที่ผสานแล้วขึ้น Cloud
        // ส่งเฉพาะองค์ความรู้กลาง + รุ่นรถ + partEdits/เคสอาการ (ไม่ส่งชื่อ-เบอร์ลูกค้า/บิลค้างขึ้นคลาวด์
        // เพราะ endpoint นี้ไม่มีระบบล็อกอิน — ข้อมูลส่วนบุคคลต้องอยู่ในเครื่องร้านเท่านั้น)
        const pushPayload: Record<string, any> = {
          strategy,
          revision: nextRevision,
          syncHash: nextHash,
          updatedAt: now,
          centralKnowledge: centralEntries,
          bikeModels: customModels,
          weeklyHygieneMeta: {
            lastRanAt: this.getLastWeeklyHygieneAt(),
            archivedCount: weeklyAnalysis?.staleArchivedCount || 0,
            centralKnowledgeCount: centralEntries.length,
            topSystems: (weeklyAnalysis?.topSystems || []).map((s) => s.label),
          },
        };
        const pushRes = await fetch('/api/cloud-sync/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pushPayload),
        });

        if (pushRes.ok) {
          const pushedJson = await pushRes.json().catch(() => ({}));
          cloudConnected = true;
          pushedRevision = Number(pushedJson.revision) || nextRevision;
          localStorage.setItem('motorboy:sync_revision', String(pushedRevision));
          this.setLastSyncedAt(now);
        }

      } catch (err) {
        console.warn('Cloud two-way sync fallback to local IndexedDB:', err);
      }
    }

    // 5. Persist merged collections into Dexie IndexedDB
    if (cloudConnected) {
      await this.processSyncQueue(mergedPending);
    }
    await this.syncCollectionsToDexie(mergedCustomers, mergedInventory);

    const syncedQueueItemsCount = params.pendingItems.filter((i) => i.status === 'sync_pending').length;
    const totalSyncedCount = syncedQueueItemsCount > 0 ? syncedQueueItemsCount : mergedPending.length + mergedCustomers.length;

    return {
      cloudConnected,
      requiresAuth,
      authEmail,
      syncedCount: Math.max(1, totalSyncedCount),
      pushedRevision,
      conflictsResolved,
      strategyUsed: strategy,
      mergedCustomers,
      mergedInventory,
      mergedPendingItems: mergedPending,
      centralKnowledgeCount: centralEntries.length,
      weeklyHygieneRan,
      weeklyAnalysis: weeklyAnalysis || this.getWeeklyAnalysis() || undefined,
      syncedAt: now,
    };
  }

  /**
   * Loop-Free PUSH: ส่งเฉพาะข้อมูลที่มีการเปลี่ยนแปลงจริง (Dirty Hash Check) ขึ้นเซิร์ฟเวอร์
   */
  public async pushToCloud(payload: {
    partEdits?: Record<string, any>;
    symptomCases?: any[];
    bikeModels?: CustomBikeModelRecord[];
    centralKnowledge?: CentralKnowledgeRecord[];
    pendingItems?: PendingSyncItem[];
    customers?: Customer[];
    inventoryItems?: InventoryItem[];
    force?: boolean;
  }): Promise<{ pushed: boolean; pushedAt: string; skippedNoChange: boolean; revision: number }> {
    const now = new Date().toISOString();
    const centralKnowledge = payload.centralKnowledge || loadLocalCentralKnowledge();
    const currentHash = computeSyncHash({
      partEdits: payload.partEdits || {},
      symptomCases: payload.symptomCases || [],
      bikeModels: payload.bikeModels || [],
      centralCount: centralKnowledge.length,
    });

    const lastHash = localStorage.getItem(SYNC_HASH_REGISTRY_KEY);
    if (!payload.force && lastHash === currentHash) {
      return {
        pushed: false,
        pushedAt: this.getLastSyncedAt() || now,
        skippedNoChange: true,
        revision: Number(localStorage.getItem('motorboy:sync_revision') || '1'),
      };
    }

    const nextRevision = Number(localStorage.getItem('motorboy:sync_revision') || '0') + 1;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const res = await fetch('/api/cloud-sync/push', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          revision: nextRevision,
          syncHash: currentHash,
          updatedAt: now,
          ...withoutPartImages(payload),
          centralKnowledge,
        }),
      });
      if (res.ok) {
        localStorage.setItem(SYNC_HASH_REGISTRY_KEY, currentHash);
        localStorage.setItem('motorboy:sync_revision', String(nextRevision));
        this.setLastSyncedAt(now);
        return { pushed: true, pushedAt: now, skippedNoChange: false, revision: nextRevision };
      }
    } catch (err) {
      console.warn('Cloud push offline fallback:', err);
    }

    // ส่งไม่สำเร็จ: ห้ามจำ hash/เวลา ว่าซิงก์แล้ว ไม่งั้นรอบหน้าจะข้าม (skippedNoChange) และข้อมูลไม่ถึงคลาวด์เลย
    return {
      pushed: false,
      pushedAt: this.getLastSyncedAt() || now,
      skippedNoChange: false,
      revision: nextRevision - 1,
    };
  }

  private lastAutoPullAt = 0;
  private readonly AUTO_PULL_COOLDOWN_MS = 60_000;

  /**
   * Loop-Free PULL: ดึงข้อมูลจากเซิร์ฟเวอร์และผสานแบบ Monotonic LWW + สร้าง Snapshot ก่อนเขียนทับ + บันทึก Conflict
   * รองรับ sinceRev + cooldown 60 วิ ลดการยิง Cloud ซ้ำตอนเปิด-ปิดหน้าต่างบ่อยๆ
   */
  public async pullFromCloud<TCase extends { id: string; updatedAt?: string }>(currentState: {
    partEdits: Record<string, any>;
    symptomCases: TCase[];
    bikeModels: CustomBikeModelRecord[];
    force?: boolean;
  }): Promise<{
    hasChanges: boolean;
    partEdits: Record<string, any>;
    symptomCases: TCase[];
    bikeModels: CustomBikeModelRecord[];
    centralKnowledge?: CentralKnowledgeRecord[];
    pulledAt: string;
  }> {
    const now = new Date().toISOString();
    const nowMs = Date.now();
    if (!currentState.force && nowMs - this.lastAutoPullAt < this.AUTO_PULL_COOLDOWN_MS) {
      return { hasChanges: false, ...currentState, pulledAt: now };
    }
    try {
      const lastPullRev = Number(localStorage.getItem('motorboy:last_pull_revision') || '0');
      const query = currentState.force
        ? '/api/cloud-sync/pull?force=1'
        : lastPullRev > 0
        ? `/api/cloud-sync/pull?sinceRev=${lastPullRev}`
        : '/api/cloud-sync/pull';
      const res = await fetch(query);
      if (!res.ok) {
        return { hasChanges: false, ...currentState, pulledAt: now };
      }
      this.lastAutoPullAt = nowMs;
      const remote = await res.json();
      if (Number(remote?.revision) > 0) {
        localStorage.setItem('motorboy:last_pull_revision', String(remote.revision));
      }
      if (remote?.unchanged) {
        return { hasChanges: false, ...currentState, pulledAt: now };
      }
      let hasChanges = false;
      const pendingConflicts: Array<Omit<SyncConflictRecord, 'id'>> = [];

      const strategy = this.getStrategy();

      // 1. Merge partEdits using active SyncStrategy so edited parts resolve cleanly
      const mergedPartEdits: Record<string, any> = { ...currentState.partEdits };
      if (remote.partEdits && typeof remote.partEdits === 'object') {
        for (const [partId, remoteEdit] of Object.entries<any>(remote.partEdits)) {
          if (!remoteEdit) continue;
          const localEdit = mergedPartEdits[partId];
          if (!localEdit) {
            mergedPartEdits[partId] = remoteEdit;
            hasChanges = true;
          } else if (computeSyncHash(remoteEdit) !== computeSyncHash(localEdit)) {
            const result = this.resolveConflict(
              { id: partId, data: localEdit, updatedAt: localEdit.updatedAt || 0 },
              { id: partId, data: remoteEdit, updatedAt: remoteEdit.updatedAt || 0 },
              strategy
            );
            if (result.hasConflict) {
              mergedPartEdits[partId] = result.resolvedData;
              if (result.winner !== 'local') hasChanges = true;
              pendingConflicts.push({
                entityType: 'partEdits',
                recordId: partId,
                recordLabel: remoteEdit.name || localEdit.name || partId,
                winner: result.winner,
                strategy,
                localUpdatedAt: localEdit.updatedAt,
                remoteUpdatedAt: remoteEdit.updatedAt,
                resolvedAt: now,
              });
            }
          }
        }
      }

      // 2. Merge symptomCases by id + updatedAt + strategy
      const caseMap = new Map<string, TCase>();
      for (const localCase of currentState.symptomCases) {
        caseMap.set(localCase.id, localCase);
      }
      if (Array.isArray(remote.symptomCases)) {
        for (const remoteCase of remote.symptomCases as TCase[]) {
          if (!remoteCase || !remoteCase.id) continue;
          const localCase = caseMap.get(remoteCase.id);
          if (!localCase) {
            caseMap.set(remoteCase.id, remoteCase);
            hasChanges = true;
          } else if (computeSyncHash(remoteCase) !== computeSyncHash(localCase)) {
            const result = this.resolveConflict(
              { id: localCase.id, data: localCase, updatedAt: localCase.updatedAt || 0 },
              { id: remoteCase.id, data: remoteCase, updatedAt: remoteCase.updatedAt || 0 },
              strategy
            );
            if (result.hasConflict) {
              caseMap.set(remoteCase.id, result.resolvedData);
              if (result.winner !== 'local') hasChanges = true;
              pendingConflicts.push({
                entityType: 'symptomCases',
                recordId: remoteCase.id,
                recordLabel: (remoteCase as any).symptomTitle || (localCase as any).symptomTitle || remoteCase.id,
                winner: result.winner,
                strategy,
                localUpdatedAt: localCase.updatedAt,
                remoteUpdatedAt: remoteCase.updatedAt,
                resolvedAt: now,
              });
            }
          }
        }
      }
      const mergedCases = Array.from(caseMap.values()).sort((a, b) =>
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      );

      // 3. Merge custom bikeModels
      const modelMap = new Map<string, CustomBikeModelRecord>();
      for (const m of currentState.bikeModels) {
        modelMap.set(m.name.toLowerCase(), m);
      }
      if (Array.isArray(remote.bikeModels)) {
        for (const rm of remote.bikeModels as CustomBikeModelRecord[]) {
          if (!rm || !rm.name) continue;
          const key = rm.name.toLowerCase();
          if (!modelMap.has(key)) {
            modelMap.set(key, rm);
            hasChanges = true;
          }
        }
      }
      const mergedModels = Array.from(modelMap.values());

      // 4. Merge anonymized central knowledge
      let mergedCentral: CentralKnowledgeRecord[] | undefined;
      if (Array.isArray(remote.centralKnowledge) && remote.centralKnowledge.length > 0) {
        const localCentral = loadLocalCentralKnowledge();
        const ckMap = new Map<string, CentralKnowledgeRecord>();
        for (const item of localCentral) ckMap.set(item.id, item);
        for (const remoteItem of remote.centralKnowledge as CentralKnowledgeRecord[]) {
          if (!remoteItem?.id) continue;
          const existing = ckMap.get(remoteItem.id);
          if (!existing || new Date(remoteItem.updatedAt || 0).getTime() > new Date(existing.updatedAt || 0).getTime()) {
            ckMap.set(remoteItem.id, remoteItem);
            hasChanges = true;
          }
        }
        mergedCentral = Array.from(ckMap.values()).slice(0, 120);
        saveLocalCentralKnowledge(mergedCentral);
      }

      if (hasChanges) {
        // Save pre-overwrite snapshot BEFORE committing changes locally
        await this.createSnapshot(
          'pre_pull_auto',
          currentState,
          `สำรองอัตโนมัติก่อนดึงข้อมูลจากคลาวด์ (${pendingConflicts.length} จุดต่าง)`
        );
        const newHash = computeSyncHash({
          partEdits: mergedPartEdits,
          symptomCases: mergedCases,
          bikeModels: mergedModels,
          centralCount: mergedCentral?.length || loadLocalCentralKnowledge().length,
        });
        localStorage.setItem(SYNC_HASH_REGISTRY_KEY, newHash);
        this.setLastSyncedAt(now);
      }

      for (const conf of pendingConflicts.slice(0, 15)) {
        await this.logConflict(conf);
      }

      return {
        hasChanges,
        partEdits: mergedPartEdits,
        symptomCases: mergedCases,
        bikeModels: mergedModels,
        centralKnowledge: mergedCentral,
        pulledAt: now,
      };
    } catch {
      return { hasChanges: false, ...currentState, pulledAt: now };
    }
  }
}

export const syncManager = new SyncManager();
