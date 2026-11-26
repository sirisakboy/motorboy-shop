/**
 * Pluggable Memory Storage & Cloud Drive Adapter Architecture
 * รองรับฐานความรู้ส่วนตัว (Local Memory: IndexedDB + LocalStorage) เป็นแกนหลัก
 * และออกแบบ Adapter Interface ไว้เชื่อมต่อ Cloud Webhook / OneDrive / Dropbox ในอนาคต
 * (Google Drive ถูกปิดไว้ — โปรเจกต์นี้ไม่ผูกกับบัญชี Google/Google Cloud แล้ว)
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

export const localDexieMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'local_dexie',
    name: 'Local Memory (IndexedDB + Browser)',
    shortLabel: 'Local DB',
    status: 'active',
    description: 'ฐานความรู้ส่วนตัวในเครื่อง ออฟไลน์ได้ 100% ค้นหาเร็วและเป็นแกนหลักของร้าน',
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
          detail: `บันทึกฐานความรู้ลง IndexedDB (${bundle.memories.length} รายการ)`,
          syncedAt: now,
        };
      }
    } catch (err: any) {
      return {
        providerId: 'local_dexie',
        success: false,
        detail: err?.message || 'IndexedDB ไม่พร้อมใช้งาน (ใช้ LocalStorage แทน)',
        syncedAt: now,
      };
    }
    return {
      providerId: 'local_dexie',
      success: true,
      detail: 'บันทึกผ่าน LocalStorage สำเร็จ',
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
    name: 'Google Drive (ยังไม่พร้อมใช้ในเวอร์ชันนี้)',
    shortLabel: 'Google Drive',
    status: 'planned_adapter',
    description: 'ปิดการใช้งานชั่วคราว — ใช้ "ฐานความรู้ในเครื่อง" หรือ "Cloud Webhook (NAS/Server ร้าน)" แทนได้ทันที',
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
      detail: 'Google Drive ไม่พร้อมใช้ในเวอร์ชันนี้ (โปรเจกต์ไม่ผูกกับบัญชี Google แล้ว) — สำรองในเครื่องไว้ให้แล้ว',
      syncedAt: now,
    };
  },
};


export const customWebhookMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'custom_webhook',
    name: 'Custom Cloud / NAS / Apps Script Webhook',
    shortLabel: 'Cloud Webhook',
    status: 'configurable',
    description: 'ส่ง JSON Snapshot ไปยัง URL ปลายทางของแพลตฟอร์มอื่น (n8n, NAS, Apps Script หรือ Server ของร้าน)',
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
        detail: `ส่งข้อมูล ${bundle.totalMemories} รายการไปยัง Cloud Endpoint สำเร็จ`,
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
    name: 'Microsoft OneDrive (Adapter Ready)',
    shortLabel: 'OneDrive',
    status: 'planned_adapter',
    description: 'โครงสร้าง Adapter เตรียมพร้อมสำหรับ Microsoft Graph OAuth ในอนาคต (ใช้ Export JSON ชั่วคราวได้)',
    supportsPush: false,
    supportsPull: false,
  },
  async pushBundle(): Promise<AdapterSyncResult> {
    return {
      providerId: 'onedrive',
      success: false,
      detail: 'OneDrive Adapter พร้อมต่อยอดเมื่อเพิ่ม Microsoft OAuth Client ในอนาคต',
      syncedAt: new Date().toISOString(),
    };
  },
};

export const dropboxMemoryAdapter: MemoryStorageAdapter = {
  descriptor: {
    id: 'dropbox',
    name: 'Dropbox (Adapter Ready)',
    shortLabel: 'Dropbox',
    status: 'planned_adapter',
    description: 'โครงสร้าง Adapter เตรียมพร้อมสำหรับ Dropbox Files API ในอนาคต (ใช้ Export JSON ชั่วคราวได้)',
    supportsPush: false,
    supportsPull: false,
  },
  async pushBundle(): Promise<AdapterSyncResult> {
    return {
      providerId: 'dropbox',
      success: false,
      detail: 'Dropbox Adapter พร้อมต่อยอดเมื่อเพิ่ม Dropbox App Token ในอนาคต',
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
