import { db } from '../../lib/db';
import type { ObdScanRecord } from '../../types/obd';

/** Minimal Dexie boundary makes the local-only OBD store straightforward to exercise in tests. */
export interface ObdScanDatabasePort {
  obdScans: {
    toArray: () => Promise<ObdScanRecord[]>;
    get: (id: string) => Promise<ObdScanRecord | undefined>;
    put: (record: ObdScanRecord) => Promise<unknown>;
    delete: (id: string) => Promise<unknown>;
  };
}

function requireDatabase(database: ObdScanDatabasePort | null): ObdScanDatabasePort {
  if (!database) throw new Error('ฐานข้อมูล OBD-II ในเครื่องไม่พร้อม');
  return database;
}

/** Shared clear eligibility rule for both the UI and the persisted-report recheck. */
export function getObdScanClearBlockReason(record: ObdScanRecord | null | undefined): string | null {
  if (!record) return 'ไม่พบรายงานสแกนที่บันทึกไว้';
  if (record.clearResult) return 'รายงานนี้มีประวัติการส่งคำสั่งลบแล้ว; สแกนใหม่ก่อนพิจารณาลบอีกครั้ง';
  const snapshot = record.snapshot;
  const codeCount = (snapshot?.stored?.codes?.length || 0)
    + (snapshot?.pending?.codes?.length || 0)
    + (snapshot?.permanent?.codes?.length || 0);
  if (codeCount === 0) return 'รายงานที่บันทึกไว้ไม่มี DTC; ไม่ส่งคำสั่งลบรหัส';
  return null;
}

export function isObdScanClearable(record: ObdScanRecord | null | undefined): boolean {
  return getObdScanClearBlockReason(record) === null;
}

/** List newest local reports first. These records are deliberately not part of cloud sync. */
export async function listObdScans(database: ObdScanDatabasePort | null = db): Promise<ObdScanRecord[]> {
  const records = await requireDatabase(database).obdScans.toArray();
  return records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function getObdScan(id: string, database: ObdScanDatabasePort | null = db): Promise<ObdScanRecord | undefined> {
  if (!id.trim()) return undefined;
  return requireDatabase(database).obdScans.get(id);
}

export async function saveObdScan(record: ObdScanRecord, database: ObdScanDatabasePort | null = db): Promise<void> {
  if (!record.id.trim() || !record.createdAt || !record.snapshot) {
    throw new Error('รายงาน OBD-II ไม่ครบข้อมูลที่จำเป็น จึงยังบันทึกไม่ได้');
  }
  await requireDatabase(database).obdScans.put(record);
}

export async function deleteObdScan(id: string, database: ObdScanDatabasePort | null = db): Promise<boolean> {
  const target = requireDatabase(database);
  if (!id.trim() || !(await target.obdScans.get(id))) return false;
  await target.obdScans.delete(id);
  return true;
}
