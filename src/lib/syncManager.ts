/**
 * MotorBoy Pro - Offline/Online Synchronization & Conflict Resolution Manager
 * Handles bi-directional synchronization between local IndexedDB/Dexie/LocalStorage
 * and the shop's cloud sync backend (Express ในเครื่อง หรือ Cloudflare Pages Functions + D1 ตอน deploy)
 * with customizable conflict resolution strategies.
 *
 * หมายเหตุ: โปรเจกต์นี้ไม่ผูกกับ Google Cloud / Firestore แล้ว — ไม่มีบัญชีผู้ใช้;
 * การอ่าน/เขียนข้อมูลกลางบน Cloud Sync ต้องใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN
 */

import { apiUrl } from './apiUrl';
import {
  fieldSymptomSyncRecords,
  normalizeFieldSymptomSyncRecords,
  preferFieldSymptomIncoming,
  retainLocalSymptomIdentity,
  toCloudFieldSymptomRecord,
} from '../services/fieldSymptomService';
import type { FieldSymptomSyncRecord } from '../services/fieldSymptomService';
import { INVENTORY_SALES_HISTORY_MAX_DAYS, inventoryInvoiceTimestamp } from '../services/inventoryPlanning';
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
import {
  INVENTORY_LAST_SYNCED_AT_KEY,
  inventorySyncHash,
  loadInventoryTombstones,
  mergeCloudInventory,
  normalizeCloudInventoryItem,
  normalizeInventoryTombstone,
  saveInventoryTombstones,
  type InventoryTombstone,
} from './inventorySync';
import {
  clearShopInventoryPinFromSession,
  loadShopInventoryPinFromSession,
  saveShopInventoryPinToSession,
  SHOP_INVENTORY_PIN_HEADER,
} from './shopInventoryPin';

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

export type ShopInventoryPinVerification =
  | 'connected'
  | 'invalid'
  | 'not_configured'
  | 'rate_limited'
  | 'offline'
  | 'unavailable';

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
    item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'> & {
      id?: string;
      status?: PendingSyncItem['status'];
    }
  ): Promise<PendingSyncItem> {
    const newItem: PendingSyncItem = {
      id: item.id || `pending_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
      ...item,
      status: item.source === 'visual-library' ? 'local_only' : (item.status || 'sync_pending'),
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
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.transaction('rw', dexieDb.jobs, async () => {
          await dexieDb.jobs.clear();
          if (items.length > 0) {
            await dexieDb.jobs.bulkPut(items);
          }
        });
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
      // Defense-in-depth: legacy visual-library rows may still say sync_pending after an upgrade.
      if (item.status === 'local_only' || item.source === 'visual-library') continue;
      if (item.status !== 'sync_pending') continue;

      if (!remotePushHandler) {
        failedCount++;
        errors.push(`No remote sync handler configured for item ${item.id}; item remains local and pending`);
        continue;
      }

      try {
        const success = await remotePushHandler(item);
        if (success) {
          item.status = 'synced';
          item.syncedAt = new Date().toISOString();
          delete item.error;
          syncedCount++;

          try {
            if (dexieDb && dexieDb.jobs) {
              await dexieDb.jobs.update(item.id, {
                status: 'synced',
                syncedAt: item.syncedAt,
                error: undefined,
              });
            }
          } catch (dbErr) {
            console.warn('Dexie update error', dbErr);
          }
        } else {
          failedCount++;
          item.status = 'failed';
          item.error = 'ส่งข้อมูลไม่สำเร็จ';
          errors.push(`Failed to push item ${item.id} to remote server`);
          try {
            if (dexieDb && dexieDb.jobs) {
              await dexieDb.jobs.update(item.id, { status: 'failed', error: item.error });
            }
          } catch (dbErr) {
            console.warn('Dexie update error', dbErr);
          }
        }
      } catch (err: any) {
        failedCount++;
        item.status = 'failed';
        item.error = 'ส่งข้อมูลไม่สำเร็จ';
        errors.push(`Error syncing ${item.id}: ${err?.message || err}`);
        try {
          if (dexieDb && dexieDb.jobs) {
            await dexieDb.jobs.update(item.id, { status: 'failed', error: item.error });
          }
        } catch (dbErr) {
          console.warn('Dexie update error', dbErr);
        }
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

  /** PIN is held only in sessionStorage and sent only to the cloud-sync API. */
  public getShopInventoryPin(): string {
    return loadShopInventoryPinFromSession();
  }

  public saveShopInventoryPin(pin: string): boolean {
    return saveShopInventoryPinToSession(pin);
  }

  public clearShopInventoryPin(): void {
    clearShopInventoryPinFromSession();
  }

  public async verifyShopInventoryPin(pin: string): Promise<ShopInventoryPinVerification> {
    const normalizedPin = typeof pin === 'string' ? pin.trim() : '';
    if (!normalizedPin || normalizedPin.length > 256) return 'invalid';

    try {
      // Use a high revision to perform an auth-only read without downloading shared data.
      const response = await fetch(apiUrl('/api/cloud-sync/pull?sinceRev=9007199254740991'), {
        headers: { [SHOP_INVENTORY_PIN_HEADER]: normalizedPin },
        cache: 'no-store',
      });
      if (response.ok) return 'connected';
      if (response.status === 401) return 'invalid';
      if (response.status === 503) return 'not_configured';
      if (response.status === 429) return 'rate_limited';
      return 'unavailable';
    } catch {
      return 'offline';
    }
  }

  private shopInventoryPinHeaders(): Record<string, string> {
    const pin = this.getShopInventoryPin();
    return pin ? { [SHOP_INVENTORY_PIN_HEADER]: pin } : {};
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

  public getInventoryLastSyncedAt(): string | null {
    return localStorage.getItem(INVENTORY_LAST_SYNCED_AT_KEY);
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
        // Only report latency when the health endpoint actually answered successfully.
        const response = await fetch(apiUrl('/api/health'), { method: 'HEAD', cache: 'no-store' });
        if (response.ok) pingLatencyMs = Math.round(performance.now() - startTime);
      } catch {
        // No successful response means no latency value to show.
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
          dexieSymptomCount = (await dexieDb.symptomLogs.toArray()).filter((record) => !record.deletedAt).length;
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
    const failedCount = pendingItems.filter((i) => i.status === 'failed').length;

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
        status: pendingCount > 0 || failedCount > 0 ? 'warning' : 'healthy',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: `${pendingCount} รายการมีสถานะรอซิงค์ • ${syncedCount} รายการมีสถานะซิงค์แล้ว • ${failedCount} รายการล้มเหลว • เก็บประวัติเก่า ${dexieArchivedCount}`,
      },
    ];

    let overallHealth: 'excellent' | 'good' | 'needs_sync' | 'offline' = 'excellent';
    if (!isOnline) {
      overallHealth = 'offline';
    } else if (pendingCount > 0 || failedCount > 0) {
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

  /** Read active symptom records and sync tombstones from the local IndexedDB store. */
  public async loadSymptomPhotosOffline(): Promise<OfflineSymptomPhotoRecord[]> {
    try {
      if (!dexieDb?.symptomLogs) return [];
      if (!dexieDb.isOpen()) await dexieDb.open();
      return await dexieDb.symptomLogs.toArray();
    } catch (err) {
      console.warn('Dexie symptomLogs read warning:', err);
      return [];
    }
  }

  /**
   * Persist a symptom record or deletion tombstone to IndexedDB. Returns false when the table is
   * unavailable so the caller can rely on its verified LocalStorage fallback instead.
   */
  public async saveSymptomPhotoOffline(record: OfflineSymptomPhotoRecord): Promise<boolean> {
    try {
      if (!dexieDb?.symptomLogs) return false;
      if (!dexieDb.isOpen()) await dexieDb.open();
      await dexieDb.symptomLogs.put(record);
      return true;
    } catch (err) {
      console.warn('Dexie symptomLogs save warning:', err);
      return false;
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
    const snapshotsById = new Map<string, SyncSnapshotRecord>();
    for (const snapshot of this.getSnapshotsSync()) snapshotsById.set(snapshot.id, snapshot);
    try {
      if (dexieDb && dexieDb.syncSnapshots) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        const rows = await dexieDb.syncSnapshots.orderBy('createdAt').reverse().toArray();
        for (const snapshot of rows) snapshotsById.set(snapshot.id, snapshot);
      }
    } catch {
      // Keep any snapshots readable from LocalStorage.
    }
    return Array.from(snapshotsById.values())
      .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
      .slice(0, 5);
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
   * Read locally archived invoices for offline stock-demand analysis. This does not purge archive
   * rows; it returns only invoices inside the maximum 90-day demand horizon. The planner then applies
   * the selected window to invoice.createdAt (falling back to updatedAt), never to archivedAt.
   */
  public async getArchivedInvoiceHistory(): Promise<PendingSyncItem[]> {
    try {
      if (!dexieDb) return [];
      if (!dexieDb.isOpen()) await dexieDb.open();
      const archived = await dexieDb.archivedJobs.where('type').equals('invoice').toArray();
      const asOfMs = Date.now();
      const cutoffMs = asOfMs - INVENTORY_SALES_HISTORY_MAX_DAYS * 24 * 60 * 60 * 1000;
      return archived.filter((item) => {
        if (item.type !== 'invoice') return false;
        const invoiceAt = inventoryInvoiceTimestamp(item);
        return Number.isFinite(invoiceAt) && invoiceAt >= cutoffMs && invoiceAt <= asOfMs;
      });
    } catch (err) {
      console.warn('Could not read archived invoice history for local inventory analysis:', err);
      return [];
    }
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
          dbSymptomCases = (await dexieDb.symptomLogs.toArray()).filter((record) => !record.deletedAt);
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
    let mergedInventoryTombstones = loadInventoryTombstones();
    let remoteInventoryItems: InventoryItem[] = [];
    let remoteInventoryTombstones: InventoryTombstone[] = [];
    // Bills and customer-linked work stay local-only; a successful inventory sync must not mark them cloud-synced.
    let mergedPending = [...workingPending];
    let centralEntries = loadLocalCentralKnowledge();
    let conflictsResolved = 0;
    let cloudConnected = false;
    let pushedRevision = Number(localStorage.getItem('motorboy:sync_revision') || '1');

    // ไม่มีบัญชีผู้ใช้ แต่ Cloud Sync ต้องยืนยัน PIN เจ้าของร้านก่อนเข้าถึงข้อมูลกลาง
    const requiresAuth = !this.getShopInventoryPin();
    const authEmail: string | undefined = undefined;

    if (online && typeof fetch !== 'undefined') {
      try {
        // 3. Pull ข้อมูลจาก Cloud เพื่อนำมาเปรียบเทียบและแก้ข้อมูลชนกัน
        const lastPullRev = Number(localStorage.getItem('motorboy:last_pull_revision') || '0');
        const pullUrl = lastPullRev > 0
          ? `/api/cloud-sync/pull?sinceRev=${lastPullRev}&inventory=1`
          : '/api/cloud-sync/pull?inventory=1';

        const pullRes = await fetch(apiUrl(pullUrl), { headers: this.shopInventoryPinHeaders(), cache: 'no-store' });

        const remoteDatasets: Array<{
          inventoryItems?: InventoryItem[];
          inventoryTombstones?: InventoryTombstone[];
          centralKnowledge?: CentralKnowledgeRecord[];
          revision?: number;
        }> = [];

        if (pullRes.ok) {
          const remote = await pullRes.json();
          if (Number(remote?.revision) > 0) {
            localStorage.setItem('motorboy:last_pull_revision', String(remote.revision));
          }
          if (Array.isArray(remote.inventoryItems)) remoteInventoryItems = remote.inventoryItems as InventoryItem[];
          if (Array.isArray(remote.inventoryTombstones)) remoteInventoryTombstones = remote.inventoryTombstones as InventoryTombstone[];
          remoteDatasets.push(remote);
        }

        const detectedConflicts: Array<Omit<SyncConflictRecord, 'id'>> = [];

        for (const remote of remoteDatasets) {
          // 3B. Inventory — per-record LWW merge; tombstones prevent deleted rows returning
          if (Array.isArray(remote.inventoryItems) || Array.isArray(remote.inventoryTombstones)) {
            const localById = new Map(mergedInventory.map((item) => [item.id, item]));
            const remoteById = new Map(
              (Array.isArray(remote.inventoryItems) ? remote.inventoryItems : [])
                .filter((item: InventoryItem) => item?.id)
                .map((item: InventoryItem) => [item.id, item]),
            );
            const inventoryMerge = mergeCloudInventory(
              mergedInventory,
              mergedInventoryTombstones,
              Array.isArray(remote.inventoryItems) ? remote.inventoryItems as InventoryItem[] : [],
              Array.isArray(remote.inventoryTombstones) ? remote.inventoryTombstones as InventoryTombstone[] : [],
              now,
            );
            mergedInventory = inventoryMerge.items;
            mergedInventoryTombstones = inventoryMerge.tombstones;
            saveInventoryTombstones(mergedInventoryTombstones);

            // Keep a concise conflict trail for simultaneous edits to the same stock item.
            for (const [id, localItem] of localById) {
              const remoteItem = remoteById.get(id);
              if (!remoteItem || inventorySyncHash([localItem], []) === inventorySyncHash([remoteItem], [])) continue;
              const resolved = mergedInventory.find((item) => item.id === id);
              const winner = resolved && inventorySyncHash([resolved], []) === inventorySyncHash([localItem], [])
                ? 'local'
                : 'remote';
              conflictsResolved++;
              detectedConflicts.push({
                entityType: 'inventoryItems',
                recordId: id,
                recordLabel: localItem.name || remoteItem.name || localItem.partNo || id,
                winner,
                strategy: 'LAST_WRITE_WINS',
                localUpdatedAt: localItem.updatedAt,
                remoteUpdatedAt: remoteItem.updatedAt,
                localSummary: `คงเหลือ ${localItem.stock} · ขาย ฿${localItem.sellPrice}`,
                remoteSummary: `คงเหลือ ${remoteItem.stock} · ขาย ฿${remoteItem.sellPrice}`,
                resolvedAt: now,
              });
            }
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
        const remoteInventoryById = new Map<string, ReturnType<typeof normalizeCloudInventoryItem>>(
          remoteInventoryItems
            .map((item) => normalizeCloudInventoryItem(item))
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .map((item) => [item.id, item] as const),
        );
        const remoteTombstoneById = new Map<string, InventoryTombstone>(
          remoteInventoryTombstones
            .map((tombstone) => normalizeInventoryTombstone(tombstone))
            .filter((item): item is InventoryTombstone => Boolean(item))
            .map((item) => [item.id, item] as const),
        );
        const inventoryItemsToPush = mergedInventory
          .map((item) => normalizeCloudInventoryItem(item, now))
          .filter((item): item is NonNullable<typeof item> => {
            if (!item) return false;
            const remoteItem = remoteInventoryById.get(item.id);
            return !remoteItem || inventorySyncHash([item], []) !== inventorySyncHash([remoteItem], []);
          });
        const inventoryTombstonesToPush = mergedInventoryTombstones
          .map((item) => normalizeInventoryTombstone(item, now))
          .filter((item): item is InventoryTombstone => {
            if (!item) return false;
            const remoteTombstone = remoteTombstoneById.get(item.id);
            return !remoteTombstone || Date.parse(item.deletedAt) > Date.parse(remoteTombstone.deletedAt);
          });
        const nextHash = computeSyncHash({
          inventoryHash: inventorySyncHash(mergedInventory, mergedInventoryTombstones),
          centralCount: centralEntries.length,
        });
        const customModels = this.getCustomBikeModels();

        // 4. Push changed inventory records/tombstones plus shared knowledge using the owner PIN.
        // Photos, customer records and pending bills remain device-local.
        const pushPayload: Record<string, any> = {
          strategy,
          revision: nextRevision,
          syncHash: nextHash,
          updatedAt: now,
          inventoryItems: inventoryItemsToPush,
          inventoryTombstones: inventoryTombstonesToPush,
          centralKnowledge: centralEntries,
          bikeModels: customModels,
          weeklyHygieneMeta: {
            lastRanAt: this.getLastWeeklyHygieneAt(),
            archivedCount: weeklyAnalysis?.staleArchivedCount || 0,
            centralKnowledgeCount: centralEntries.length,
            topSystems: (weeklyAnalysis?.topSystems || []).map((s) => s.label),
          },
        };
        const pushRes = await fetch(apiUrl('/api/cloud-sync/push'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...this.shopInventoryPinHeaders() },
          body: JSON.stringify(pushPayload),
        });

        if (pushRes.ok) {
          const pushedJson = await pushRes.json().catch(() => ({}));
          cloudConnected = true;
          pushedRevision = Number(pushedJson.revision) || nextRevision;
          localStorage.setItem('motorboy:sync_revision', String(pushedRevision));
          saveInventoryTombstones(mergedInventoryTombstones);
          localStorage.setItem(INVENTORY_LAST_SYNCED_AT_KEY, now);
          this.setLastSyncedAt(now);
        }

      } catch (err) {
        console.warn('Cloud two-way sync fallback to local IndexedDB:', err);
      }
    }

    // 5. Persist local collections into Dexie IndexedDB. Customer records and pending bills never leave this device.
    await this.syncCollectionsToDexie(mergedCustomers, mergedInventory);

    return {
      cloudConnected,
      requiresAuth,
      authEmail,
      syncedCount: cloudConnected ? mergedInventory.length : 0,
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
    force?: boolean;
  }): Promise<{ pushed: boolean; pushedAt: string; skippedNoChange: boolean; revision: number }> {
    const now = new Date().toISOString();
    const centralKnowledge = payload.centralKnowledge || loadLocalCentralKnowledge();
    // Old browser builds may still hand us DEFAULT_FIELD_CASES. Canonicalize at the network boundary
    // so no caller can upload an unedited starter sample; its baseline timestamp becomes a tombstone.
    const symptomCases = fieldSymptomSyncRecords(normalizeFieldSymptomSyncRecords(payload.symptomCases || []))
      .map(toCloudFieldSymptomRecord);
    const currentHash = computeSyncHash({
      partEdits: payload.partEdits || {},
      symptomCases,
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
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...this.shopInventoryPinHeaders(),
      };
      const res = await fetch(apiUrl('/api/cloud-sync/push'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          revision: nextRevision,
          syncHash: currentHash,
          updatedAt: now,
          partEdits: payload.partEdits || {},
          symptomCases,
          bikeModels: payload.bikeModels || [],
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
    const normalizedCurrentCases = fieldSymptomSyncRecords(
      normalizeFieldSymptomSyncRecords(currentState.symptomCases)
    ) as unknown as TCase[];
    const stateWithCanonicalCases = { ...currentState, symptomCases: normalizedCurrentCases };
    const nowMs = Date.now();
    if (!currentState.force && nowMs - this.lastAutoPullAt < this.AUTO_PULL_COOLDOWN_MS) {
      return { hasChanges: false, ...stateWithCanonicalCases, pulledAt: now };
    }
    try {
      const lastPullRev = Number(localStorage.getItem('motorboy:last_pull_revision') || '0');
      const query = currentState.force
        ? '/api/cloud-sync/pull?force=1'
        : lastPullRev > 0
        ? `/api/cloud-sync/pull?sinceRev=${lastPullRev}`
        : '/api/cloud-sync/pull';
      const res = await fetch(apiUrl(query), { headers: this.shopInventoryPinHeaders(), cache: 'no-store' });
      if (!res.ok) {
        return { hasChanges: false, ...stateWithCanonicalCases, pulledAt: now };
      }
      this.lastAutoPullAt = nowMs;
      const remote = await res.json();
      if (Number(remote?.revision) > 0) {
        localStorage.setItem('motorboy:last_pull_revision', String(remote.revision));
      }
      if (remote?.unchanged) {
        return { hasChanges: false, ...stateWithCanonicalCases, pulledAt: now };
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

      // 2. Merge symptom cases deterministically by updatedAt; deletions win timestamp ties.
      // This also migrates any exact legacy starter case into a tombstone before it reaches UI/storage.
      const canonicalRemoteCases = Array.isArray(remote.symptomCases)
        ? fieldSymptomSyncRecords(normalizeFieldSymptomSyncRecords(remote.symptomCases))
            .map(toCloudFieldSymptomRecord) as unknown as TCase[]
        : [];
      const caseMap = new Map<string, TCase>();
      for (const localCase of normalizedCurrentCases) caseMap.set(localCase.id, localCase);
      for (const remoteCase of canonicalRemoteCases) {
        if (!remoteCase || !remoteCase.id) continue;
        const localCase = caseMap.get(remoteCase.id);
        if (!localCase) {
          caseMap.set(remoteCase.id, remoteCase);
          hasChanges = true;
          continue;
        }
        if (computeSyncHash(remoteCase) === computeSyncHash(localCase)) continue;

        const incomingWins = preferFieldSymptomIncoming(
          localCase as unknown as FieldSymptomSyncRecord,
          remoteCase as unknown as FieldSymptomSyncRecord,
        );
        if (incomingWins) {
          caseMap.set(
            remoteCase.id,
            retainLocalSymptomIdentity(
              localCase as unknown as FieldSymptomSyncRecord,
              remoteCase as unknown as FieldSymptomSyncRecord,
            ) as unknown as TCase,
          );
          hasChanges = true;
        }
        pendingConflicts.push({
          entityType: 'symptomCases',
          recordId: remoteCase.id,
          recordLabel: (remoteCase as any).symptomTitle || (localCase as any).symptomTitle || remoteCase.id,
          winner: incomingWins ? 'remote' : 'local',
          strategy: 'LAST_WRITE_WINS_WITH_DELETE_TIEBREAK',
          localUpdatedAt: localCase.updatedAt,
          remoteUpdatedAt: remoteCase.updatedAt,
          resolvedAt: now,
        });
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
      return { hasChanges: false, ...stateWithCanonicalCases, pulledAt: now };
    }
  }
}

export const syncManager = new SyncManager();
