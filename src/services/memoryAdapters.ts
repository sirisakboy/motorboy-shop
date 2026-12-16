/**
 * Pluggable Memory Storage & Cloud Drive Adapter Architecture
 * เก็บความจำในเครื่อง (IndexedDB + LocalStorage) เป็นหลัก และรองรับสำเนาสำรองผ่าน Cloud Webhook ที่ตั้งค่าเอง
 * Google Drive, OneDrive และ Dropbox ยังไม่มีการเชื่อมต่อในเวอร์ชันนี้
 */

import { db as dexieDb, type AIMemoryDbRecord } from '../lib/db';

export type CloudStorageProviderId =
  | 'local_dexie'
  | 'google_drive'
  | 'custom_webhook'
  | 'onedrive'
  | 'dropbox';

export interface MemoryExportBundle {
  schemaVersion: string;
  app: string;
  fileType: 'ai_memory_mapping_db';
  shopName: string;
  ownerAccount: string;
  exportedAt: string;
  totalMemories: number;
  categoryCounts: Record<string, number>;
  memories: AIMemoryDbRecord[];
}

export interface AdapterSyncResult {
  providerId: CloudStorageProviderId;
  success: boolean;
  detail: string;
  syncedAt: string;
}

export interface AdapterDescriptor {
  id: CloudStorageProviderId;
  name: string;
  shortLabel: string;
  status: 'active' | 'ready' | 'configurable' | 'planned_adapter';
  description: string;
  supportsPush: boolean;
  supportsPull: boolean;
}

export interface MemoryStorageAdapter {
  descriptor: AdapterDescriptor;
  pushBundle(bundle: MemoryExportBundle): Promise<AdapterSyncResult>;
  pullBundle?(): Promise<MemoryExportBundle | null>;
}

export const MEMORY_LOCAL_STORAGE_KEY = 'motorboy:ai_google_drive_memory';
export const MEMORY_WEBHOOK_URL_KEY = 'motorboy:ai_memory_webhook_url';
export const MEMORY_ACTIVE_CLOUD_KEY = 'motorboy:ai_memory_cloud_provider';
const GOOGLE_DRIVE_FILE_ID_KEY = 'motorboy:ai_memory_drive_file_id';
const GOOGLE_DRIVE_HASH_KEY = 'motorboy:ai_memory_drive_hash';

function computeMemoriesHash(memories: AIMemoryDbRecord[]): string {
  const str = JSON.stringify(
    memories.map((m) => ({
      id: m.id,
      c: m.category,
      t: m.title,
      v: m.content,
      u: m.updatedAt || m.createdAt,
    }))
  );
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function isMemoryBundleSavedLocally(bundle: MemoryExportBundle): boolean {
  try {
    const raw = localStorage.getItem(MEMORY_LOCAL_STORAGE_KEY);
    if (!raw) return false;

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== bundle.memories.length) return false;

    const savedById = new Map<string, Record<string, unknown>>();
    for (const value of parsed) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      if (typeof record.id === 'string') savedById.set(record.id, record);
    }
    if (savedById.size !== bundle.memories.length) return false;

    return bundle.memories.every((memory) => {
      const saved = savedById.get(memory.id);
      return Boolean(
        saved &&
          Object.entries(memory).every(([key, value]) => JSON.stringify(saved[key]) === JSON.stringify(value))
      );
    });
  } catch {
    return false;
  }
}

export const localDexieMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'local_dexie',
    name: 'เก็บข้อมูลในเครื่อง',
    shortLabel: 'ในเครื่อง',
    status: 'active',
    description: 'บันทึกในเครื่อง ใช้งานออฟไลน์ได้ และเป็นแหล่งหลักของร้าน',
    supportsPush: true,
    supportsPull: true,
  },
  async pushBundle(bundle: MemoryExportBundle): Promise<AdapterSyncResult> {
    const now = new Date().toISOString();
    try {
      if (dexieDb && dexieDb.aiMemories) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        await dexieDb.aiMemories.clear();
        if (bundle.memories.length > 0) {
          await dexieDb.aiMemories.bulkPut(bundle.memories);
        }
        return {
          providerId: 'local_dexie',
          success: true,
          detail: `บันทึกความจำ ${bundle.memories.length} รายการในเครื่องแล้ว`,
          syncedAt: now,
        };
      }
    } catch (err: any) {
      const localStorageSaved = isMemoryBundleSavedLocally(bundle);
      return {
        providerId: 'local_dexie',
        success: localStorageSaved,
        detail: localStorageSaved
          ? 'IndexedDB ไม่พร้อมใช้งาน แต่ข้อมูลยังบันทึกใน LocalStorage แล้ว'
          : err?.message || 'บันทึกไม่สำเร็จทั้งใน IndexedDB และ LocalStorage',
        syncedAt: now,
      };
    }
    const localStorageSaved = isMemoryBundleSavedLocally(bundle);
    return {
      providerId: 'local_dexie',
      success: localStorageSaved,
      detail: localStorageSaved ? 'บันทึกความจำใน LocalStorage แล้ว' : 'ไม่พบสำเนาความจำใน LocalStorage',
      syncedAt: now,
    };
  },
  async pullBundle(): Promise<MemoryExportBundle | null> {
    try {
      if (dexieDb && dexieDb.aiMemories) {
        if (!dexieDb.isOpen()) await dexieDb.open();
        const memories = await dexieDb.aiMemories.toArray();
        if (memories.length === 0) return null;
        return {
          schemaVersion: '2.0',
          app: 'MotorBoy Smart Mechanic Garage',
          fileType: 'ai_memory_mapping_db',
          shopName: 'บอย อะไหล่ยนต์',
          ownerAccount: 'sirisakkhacha@gmail.com',
          exportedAt: new Date().toISOString(),
          totalMemories: memories.length,
          categoryCounts: {},
          memories,
        };
      }
    } catch {
      return null;
    }
    return null;
  },
};

// Google Drive adapter — "ไม่พร้อมใช้ในเวอร์ชันนี้"
// เหตุผล: การอัปโหลดขึ้น Drive ต้องใช้ OAuth token จาก Firebase Auth ซึ่งผูกกับโครงการ Google Cloud
// ที่ถูกลบ/หมดอายุไปแล้ว โปรเจกต์นี้จึงเลิกผูกกับ Google Cloud ทั้งหมด (ดู docs/DEPLOY_CLOUDFLARE.md)
// ตัวสำรองความจำยังคงทำงานครบในเครื่อง (IndexedDB) และส่งออกไป Cloud Webhook / NAS ได้เหมือนเดิม
export const googleDriveMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'google_drive',
    name: 'Google Drive',
    shortLabel: 'Google Drive',
    status: 'planned_adapter',
    description: 'ยังไม่เชื่อมต่อในเวอร์ชันนี้ — ใช้ไฟล์ JSON หรือกำหนด Webhook ที่รองรับแทน',
    supportsPush: false,
    supportsPull: false,
  },
  async pushBundle(bundle: MemoryExportBundle): Promise<AdapterSyncResult> {
    const now = new Date().toISOString();
    // ยังบันทึกก้อนสำรองไว้ในเครื่องเสมอ เผื่อเปิดใช้ Drive อีกครั้งในอนาคตจะได้ไม่เสียข้อมูล
    try {
      localStorage.setItem('motorboy:google_drive_ai_memory_backup', JSON.stringify(bundle));
    } catch {
      // ignore local cache quota
    }
    return {
      providerId: 'google_drive',
      success: false,
      detail: 'ยังไม่ได้เชื่อมต่อ Google Drive — สำเนาความจำเก็บอยู่ในเครื่องเท่านั้น',
      syncedAt: now,
    };
  },
};


export const customWebhookMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'custom_webhook',
    name: 'Webhook / NAS / Server ร้าน',
    shortLabel: 'Webhook',
    status: 'configurable',
    description: 'ส่งสำเนาความจำแบบ JSON ไปยัง URL ที่ตั้งค่าไว้ (ปลายทางต้องรับ POST จากเว็บแอปนี้)',
    supportsPush: true,
    supportsPull: false,
  },
  async pushBundle(bundle: MemoryExportBundle): Promise<AdapterSyncResult> {
    const now = new Date().toISOString();
    const url = (localStorage.getItem(MEMORY_WEBHOOK_URL_KEY) || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      return {
        providerId: 'custom_webhook',
        success: false,
        detail: 'ยังไม่ได้ตั้งค่า Cloud Webhook URL',
        syncedAt: now,
      };
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bundle),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return {
        providerId: 'custom_webhook',
        success: true,
        detail: `ส่งสำเนาความจำ ${bundle.totalMemories} รายการไปยัง Webhook แล้ว`,
        syncedAt: now,
      };
    } catch (err: any) {
      return {
        providerId: 'custom_webhook',
        success: false,
        detail: err?.message || 'เชื่อมต่อ Cloud Webhook ไม่สำเร็จ',
        syncedAt: now,
      };
    }
  },
};

export const oneDriveMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'onedrive',
    name: 'Microsoft OneDrive',
    shortLabel: 'OneDrive',
    status: 'planned_adapter',
    description: 'ยังไม่มีการเชื่อมต่อ OneDrive ในเวอร์ชันนี้',
    supportsPush: false,
    supportsPull: false,
  },
  async pushBundle(): Promise<AdapterSyncResult> {
    return {
      providerId: 'onedrive',
      success: false,
      detail: 'ยังไม่มีการเชื่อมต่อ OneDrive ในเวอร์ชันนี้',
      syncedAt: new Date().toISOString(),
    };
  },
};

export const dropboxMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'dropbox',
    name: 'Dropbox',
    shortLabel: 'Dropbox',
    status: 'planned_adapter',
    description: 'ยังไม่มีการเชื่อมต่อ Dropbox ในเวอร์ชันนี้',
    supportsPush: false,
    supportsPull: false,
  },
  async pushBundle(): Promise<AdapterSyncResult> {
    return {
      providerId: 'dropbox',
      success: false,
      detail: 'ยังไม่มีการเชื่อมต่อ Dropbox ในเวอร์ชันนี้',
      syncedAt: new Date().toISOString(),
    };
  },
};

export const MEMORY_STORAGE_ADAPTERS: Record<CloudStorageProviderId, MemoryStorageAdapter> = {
  local_dexie: localDexieMemoryAdapter,
  google_drive: googleDriveMemoryAdapter,
  custom_webhook: customWebhookMemoryAdapter,
  onedrive: oneDriveMemoryAdapter,
  dropbox: dropboxMemoryAdapter,
};
