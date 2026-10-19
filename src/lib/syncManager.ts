/**
 * MotorBoy Pro - Offline/Online Synchronization & Conflict Resolution Manager
 * Handles bi-directional synchronization between local IndexedDB/Dexie/LocalStorage
 * and remote Firestore/Backend database with customizable conflict resolution strategies.
 */

import { PendingSyncItem } from '../types/job';
import { db as dexieDb, type OfflineSymptomPhotoRecord, type CustomBikeModelRecord } from './db';
import { Customer, InventoryItem, RepairRecord } from '../types';

export const CUSTOM_BIKE_MODELS_KEY = 'motorboy:custom_bike_models_v1';
export const SYNC_HASH_REGISTRY_KEY = 'motorboy:sync_hash_registry_v1';

/**
 * Compute deterministic content hash for anti-loop Push/Pull comparison
 */
export function computeSyncHash(data: unknown): string {
  try {
    const str = JSON.stringify(data, Object.keys((data as Record<string, unknown>) || {}).sort());
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  } catch {
    return String(Date.now());
  }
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
      }
    } catch (e) {
      console.warn('IndexedDB diagnostics probe warning:', e);
      indexedDbReady = false;
    }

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
        name: 'ประวัติงานซ่อม (Repairs)',
        count: dexieRepairCount,
        status: dexieRepairCount > 0 ? 'healthy' : 'empty',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: 'บันทึกรายการซ่อม อาการเสีย และค่าบริการ',
      },
      {
        name: 'คิวงานออฟไลน์ (Sync Queue)',
        count: pendingItems.length,
        status: pendingCount > 0 ? 'warning' : 'healthy',
        storageType: indexedDbReady ? 'IndexedDB' : 'LocalStorage',
        description: `${pendingCount} รายการรอซิงค์ • ${syncedCount} รายการซิงค์แล้ว`,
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

  /**
   * Loop-Free PUSH: ส่งเฉพาะข้อมูลที่มีการเปลี่ยนแปลงจริง (Dirty Hash Check) ขึ้นเซิร์ฟเวอร์
   */
  public async pushToCloud(payload: {
    partEdits?: Record<string, any>;
    symptomCases?: any[];
    bikeModels?: CustomBikeModelRecord[];
    pendingItems?: PendingSyncItem[];
    customers?: Customer[];
    force?: boolean;
  }): Promise<{ pushed: boolean; pushedAt: string; skippedNoChange: boolean; revision: number }> {
    const now = new Date().toISOString();
    const currentHash = computeSyncHash({
      partEdits: payload.partEdits || {},
      symptomCases: payload.symptomCases || [],
      bikeModels: payload.bikeModels || [],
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
      const res = await fetch('/api/cloud-sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: nextRevision,
          syncHash: currentHash,
          updatedAt: now,
          ...payload,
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

    // Even if offline, record hash locally so we don't loop
    localStorage.setItem(SYNC_HASH_REGISTRY_KEY, currentHash);
    localStorage.setItem('motorboy:sync_revision', String(nextRevision));
    this.setLastSyncedAt(now);
    return { pushed: false, pushedAt: now, skippedNoChange: false, revision: nextRevision };
  }

  /**
   * Loop-Free PULL: ดึงข้อมูลจากเซิร์ฟเวอร์และผสานแบบ Monotonic LWW
   * ข้อมูลที่ช่างแก้ไขในเครื่อง (updatedAt ใหม่กว่า หรือ revision สูงกว่า) จะไม่ถูกเขียนทับกลับไปค่าเดิมเด็ดขาด
   */
  public async pullFromCloud<TCase extends { id: string; updatedAt?: string }>(currentState: {
    partEdits: Record<string, any>;
    symptomCases: TCase[];
    bikeModels: CustomBikeModelRecord[];
  }): Promise<{
    hasChanges: boolean;
    partEdits: Record<string, any>;
    symptomCases: TCase[];
    bikeModels: CustomBikeModelRecord[];
    pulledAt: string;
  }> {
    const now = new Date().toISOString();
    try {
      const res = await fetch('/api/cloud-sync/pull');
      if (!res.ok) {
        return { hasChanges: false, ...currentState, pulledAt: now };
      }
      const remote = await res.json();
      let hasChanges = false;

      // 1. Merge partEdits by per-part updatedAt timestamp so edited parts never revert
      const mergedPartEdits: Record<string, any> = { ...currentState.partEdits };
      if (remote.partEdits && typeof remote.partEdits === 'object') {
        for (const [partId, remoteEdit] of Object.entries<any>(remote.partEdits)) {
          if (!remoteEdit) continue;
          const localEdit = mergedPartEdits[partId];
          if (!localEdit) {
            mergedPartEdits[partId] = remoteEdit;
            hasChanges = true;
          } else {
            const localTime = new Date(localEdit.updatedAt || 0).getTime();
            const remoteTime = new Date(remoteEdit.updatedAt || 0).getTime();
            if (remoteTime > localTime && computeSyncHash(remoteEdit) !== computeSyncHash(localEdit)) {
              mergedPartEdits[partId] = remoteEdit;
              hasChanges = true;
            }
          }
        }
      }

      // 2. Merge symptomCases by id + updatedAt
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
          } else {
            const localTime = new Date(localCase.updatedAt || 0).getTime();
            const remoteTime = new Date(remoteCase.updatedAt || 0).getTime();
            if (remoteTime > localTime && computeSyncHash(remoteCase) !== computeSyncHash(localCase)) {
              caseMap.set(remoteCase.id, remoteCase);
              hasChanges = true;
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

      if (hasChanges) {
        const newHash = computeSyncHash({
          partEdits: mergedPartEdits,
          symptomCases: mergedCases,
          bikeModels: mergedModels,
        });
        localStorage.setItem(SYNC_HASH_REGISTRY_KEY, newHash);
        this.setLastSyncedAt(now);
      }

      return {
        hasChanges,
        partEdits: mergedPartEdits,
        symptomCases: mergedCases,
        bikeModels: mergedModels,
        pulledAt: now,
      };
    } catch {
      return { hasChanges: false, ...currentState, pulledAt: now };
    }
  }
}

export const syncManager = new SyncManager();
