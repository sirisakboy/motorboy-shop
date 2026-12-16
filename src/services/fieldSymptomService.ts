import type { OfflineSymptomPhotoRecord } from '../lib/db';
import type { PendingSyncItem } from '../types/job';

export const FIELD_SYMPTOM_STORAGE_KEY = 'motorboy:visual_symptom_cases_v1';
export const PENDING_SYNC_ITEMS_STORAGE_KEY = 'motorboy:pendingItems';

export interface VisualSymptomRecord {
  id: string;
  symptomTitle: string;
  visualObservation: string;
  realCause: string;
  practicalSolution: string;
  antiForgetNote: string;
  bikeModel: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  partName?: string;
  partNo?: string;
  diagramTitle?: string;
  marker?: string;
  imageDataUrl: string;
  severity: 'high' | 'medium' | 'tip';
  syncedToCustomerHistory?: boolean;
  revision?: number;
  createdAt: string;
  updatedAt: string;
}

export interface FieldSymptomTombstone {
  id: string;
  deletedAt: string;
  updatedAt: string;
}

export interface FieldSymptomStore {
  records: VisualSymptomRecord[];
  tombstones: FieldSymptomTombstone[];
  migratedLegacySamples: boolean;
}

export type FieldSymptomSyncRecord = VisualSymptomRecord | FieldSymptomTombstone;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const LEGACY_SAMPLE_FINGERPRINTS: Record<string, string> = {
  'field-case-1': '2690118c912e0156',
  'field-case-2': '9838b8346d260a58',
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const record = asRecord(value);
  if (record) {
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function legacyFingerprint(value: Record<string, unknown>): string {
  const normalized = Object.fromEntries(
    Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => [key, value[key]])
  );
  const serialized = stableJson(normalized);
  let first = 2166136261;
  let second = 2246822507;
  for (let i = 0; i < serialized.length; i++) {
    const code = serialized.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489909);
  }
  return (first >>> 0).toString(16).padStart(8, '0') + (second >>> 0).toString(16).padStart(8, '0');
}

/** Exact fingerprints are used so an old starter example edited by a shop is never discarded. */
export function isLegacyFieldSymptomSample(value: unknown): boolean {
  const record = asRecord(value);
  if (!record || typeof record.id !== 'string') return false;
  const expected = LEGACY_SAMPLE_FINGERPRINTS[record.id];
  return Boolean(expected && legacyFingerprint(record) === expected);
}

export function isFieldSymptomTombstone(value: unknown): value is FieldSymptomTombstone {
  const record = asRecord(value);
  return Boolean(
    record &&
      typeof record.id === 'string' &&
      typeof record.deletedAt === 'string' &&
      typeof record.updatedAt === 'string'
  );
}

function validSeverity(value: unknown): VisualSymptomRecord['severity'] {
  return value === 'high' || value === 'medium' || value === 'tip' ? value : 'medium';
}

function normalizeVisualSymptomRecord(value: unknown): VisualSymptomRecord | null {
  const record = asRecord(value);
  if (!record || typeof record.id !== 'string' || !record.id.trim()) return null;
  if (typeof record.deletedAt === 'string') return null;

  const createdAt = typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString();
  return {
    id: record.id,
    symptomTitle: typeof record.symptomTitle === 'string' ? record.symptomTitle : '',
    visualObservation: typeof record.visualObservation === 'string' ? record.visualObservation : '',
    realCause: typeof record.realCause === 'string' ? record.realCause : '',
    practicalSolution: typeof record.practicalSolution === 'string' ? record.practicalSolution : '',
    antiForgetNote: typeof record.antiForgetNote === 'string' ? record.antiForgetNote : '',
    bikeModel: typeof record.bikeModel === 'string' ? record.bikeModel : '',
    customerName: typeof record.customerName === 'string' && record.customerName.trim() ? record.customerName : undefined,
    phone: typeof record.phone === 'string' && record.phone.trim() ? record.phone : undefined,
    licensePlate: typeof record.licensePlate === 'string' && record.licensePlate.trim() ? record.licensePlate : undefined,
    partName: typeof record.partName === 'string' && record.partName.trim() ? record.partName : undefined,
    partNo: typeof record.partNo === 'string' && record.partNo.trim() ? record.partNo : undefined,
    diagramTitle: typeof record.diagramTitle === 'string' && record.diagramTitle.trim() ? record.diagramTitle : undefined,
    marker: typeof record.marker === 'string' && record.marker.trim() ? record.marker : undefined,
    imageDataUrl: typeof record.imageDataUrl === 'string' && record.imageDataUrl.startsWith('data:image/')
      ? record.imageDataUrl
      : '',
    severity: validSeverity(record.severity),
    syncedToCustomerHistory: record.syncedToCustomerHistory === true,
    revision: typeof record.revision === 'number' && Number.isFinite(record.revision) ? record.revision : 1,
    createdAt,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : createdAt,
  };
}

function timestamp(value: FieldSymptomSyncRecord): number {
  const date = Date.parse(value.updatedAt || ('createdAt' in value ? value.createdAt : value.deletedAt));
  return Number.isFinite(date) ? date : 0;
}

export function preferFieldSymptomIncoming(current: FieldSymptomSyncRecord, incoming: FieldSymptomSyncRecord): boolean {
  const currentTime = timestamp(current);
  const incomingTime = timestamp(incoming);
  if (incomingTime !== currentTime) return incomingTime > currentTime;
  return isFieldSymptomTombstone(incoming) && !isFieldSymptomTombstone(current);
}

function partitionAndMerge(values: unknown[], now: string): FieldSymptomStore {
  const byId = new Map<string, FieldSymptomSyncRecord>();
  let migratedLegacySamples = false;

  for (const value of values) {
    const raw = asRecord(value);
    if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) continue;

    let candidate: FieldSymptomSyncRecord | null = null;
    if (isFieldSymptomTombstone(raw)) {
      candidate = { id: raw.id, deletedAt: raw.deletedAt, updatedAt: raw.updatedAt };
    } else if (isLegacyFieldSymptomSample(raw)) {
      // Keep the seed record's original timestamp so a real edit on another device wins migration.
      const legacyUpdatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : now;
      candidate = { id: raw.id, deletedAt: legacyUpdatedAt, updatedAt: legacyUpdatedAt };
      migratedLegacySamples = true;
    } else {
      candidate = normalizeVisualSymptomRecord(raw);
    }

    if (!candidate) continue;
    const existing = byId.get(candidate.id);
    if (!existing || preferFieldSymptomIncoming(existing, candidate)) byId.set(candidate.id, candidate);
  }

  const records: VisualSymptomRecord[] = [];
  const tombstones: FieldSymptomTombstone[] = [];
  for (const entry of byId.values()) {
    if (isFieldSymptomTombstone(entry)) tombstones.push(entry);
    else records.push(entry);
  }

  records.sort((a, b) => timestamp(b) - timestamp(a));
  tombstones.sort((a, b) => timestamp(b) - timestamp(a));
  return { records, tombstones, migratedLegacySamples };
}

export function mergeFieldSymptomStores(...stores: Array<Pick<FieldSymptomStore, 'records' | 'tombstones'>>): FieldSymptomStore {
  const values = stores.flatMap((store) => [...store.records, ...store.tombstones]);
  const merged = partitionAndMerge(values, new Date().toISOString());
  return {
    ...merged,
    migratedLegacySamples: stores.some((store) => 'migratedLegacySamples' in store && store.migratedLegacySamples),
  };
}

export function normalizeFieldSymptomSyncRecords(values: unknown[], now = new Date().toISOString()): FieldSymptomStore {
  return partitionAndMerge(values, now);
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadFieldSymptomStore(storage: StorageLike | null = browserStorage(), now = new Date().toISOString()): FieldSymptomStore {
  if (!storage) return { records: [], tombstones: [], migratedLegacySamples: false };
  try {
    const raw = storage.getItem(FIELD_SYMPTOM_STORAGE_KEY);
    if (!raw) return { records: [], tombstones: [], migratedLegacySamples: false };
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return partitionAndMerge(parsed, now);
    const object = asRecord(parsed);
    if (object && Array.isArray(object.records)) {
      return partitionAndMerge([
        ...object.records,
        ...(Array.isArray(object.tombstones) ? object.tombstones : []),
      ], now);
    }
  } catch {
    // Corrupt/blocked storage should not make the app invent or display sample cases.
  }
  return { records: [], tombstones: [], migratedLegacySamples: false };
}

export function saveFieldSymptomStore(
  store: Pick<FieldSymptomStore, 'records' | 'tombstones'>,
  storage: StorageLike | null = browserStorage()
): boolean {
  if (!storage) return false;
  try {
    const canonical = mergeFieldSymptomStores(store);
    const serialized = JSON.stringify([...canonical.records, ...canonical.tombstones]);
    storage.setItem(FIELD_SYMPTOM_STORAGE_KEY, serialized);
    return storage.getItem(FIELD_SYMPTOM_STORAGE_KEY) === serialized;
  } catch {
    return false;
  }
}

export function loadFieldSymptomCases(storage?: StorageLike | null): VisualSymptomRecord[] {
  return loadFieldSymptomStore(storage).records;
}

export function saveFieldSymptomCases(cases: VisualSymptomRecord[], storage?: StorageLike | null): boolean {
  const targetStorage = storage === undefined ? browserStorage() : storage;
  const existing = loadFieldSymptomStore(targetStorage);
  return saveFieldSymptomStore({ records: cases, tombstones: existing.tombstones }, targetStorage);
}

export function createFieldSymptomRecordId(): string {
  const randomId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `field-${randomId}`;
}

export function createFieldSymptomTombstone(id: string, deletedAt = new Date().toISOString()): FieldSymptomTombstone {
  return { id, deletedAt, updatedAt: deletedAt };
}

export function toOfflineSymptomPhotoRecord(record: FieldSymptomSyncRecord): OfflineSymptomPhotoRecord {
  if (isFieldSymptomTombstone(record)) {
    return { id: record.id, deletedAt: record.deletedAt, updatedAt: record.updatedAt };
  }
  return {
    id: record.id,
    customerName: record.customerName,
    phone: record.phone,
    licensePlate: record.licensePlate,
    bikeModel: record.bikeModel,
    symptomTitle: record.symptomTitle,
    visualObservation: record.visualObservation,
    realCause: record.realCause,
    practicalSolution: record.practicalSolution,
    antiForgetNote: record.antiForgetNote,
    partName: record.partName,
    partNo: record.partNo,
    diagramTitle: record.diagramTitle,
    marker: record.marker,
    imageDataUrl: record.imageDataUrl,
    severity: record.severity,
    syncedToCustomerHistory: record.syncedToCustomerHistory === true,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function fieldSymptomHistoryItemId(recordId: string): string {
  return `visual-symptom:${encodeURIComponent(recordId)}`;
}

const REDACTED_CUSTOMER_DATA = '[ข้อมูลลูกค้าถูกปกปิด]';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Remove explicit identity values and recognizable phone/plate/name text before technical memory sharing. */
export function redactFieldSymptomPersonalData(
  text: string,
  identity: Pick<VisualSymptomRecord, 'customerName' | 'phone' | 'licensePlate'> = {},
): string {
  let redacted = text;
  const explicitValues = [identity.customerName, identity.phone, identity.licensePlate]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .sort((a, b) => b.length - a.length);
  for (const value of explicitValues) {
    const pattern = value.trim().split(/\s+/).map(escapeRegExp).join('\\s+');
    redacted = redacted.replace(new RegExp(pattern, 'giu'), REDACTED_CUSTOMER_DATA);
  }
  return redacted
    .replace(/(?<!\d)(?:\+?66|0)[\s().-]*(?:\d[\s().-]*){8,10}(?!\d)/g, REDACTED_CUSTOMER_DATA)
    .replace(/(?:ทะเบียน(?:รถ)?|ป้ายทะเบียน)\s*[:：]?\s*(?:\d{1,2}\s*)?[\u0E01-\u0E2E]{1,3}\s*[- ]?\s*\d{1,4}/gu, REDACTED_CUSTOMER_DATA)
    .replace(/(?:ชื่อลูกค้า|ชื่อเจ้าของรถ|ชื่อ)\s*[:：]\s*[\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+){0,2}/giu, REDACTED_CUSTOMER_DATA)
    .replace(/(?:คุณ|นาย|นางสาว|นาง)\s*[\u0E00-\u0E7F]{2,}(?:\s+[\u0E00-\u0E7F]{2,})?/gu, REDACTED_CUSTOMER_DATA);
}

export function createFieldSymptomAIMemoryPayload(record: VisualSymptomRecord) {
  const redact = (value?: string) => redactFieldSymptomPersonalData(value || '', record).trim();
  const symptomTitle = redact(record.symptomTitle);
  const visualObservation = redact(record.visualObservation);
  const realCause = redact(record.realCause);
  const practicalSolution = redact(record.practicalSolution);
  const antiForgetNote = redact(record.antiForgetNote);
  const partName = redact(record.partName);
  const partNo = redact(record.partNo);
  const diagramTitle = redact(record.diagramTitle);
  const marker = redact(record.marker);
  const bikeModel = redact(record.bikeModel) || 'ทุกรุ่น';
  const content = [
    `[คู่มือปฏิบัติจริง & กันลืม] อาการที่พบ: ${symptomTitle}`,
    visualObservation ? `สภาพจุดที่ชำรุดจากหลักฐาน: ${visualObservation}` : '',
    realCause ? `สาเหตุจริง (เป็นเพราะอะไร): ${realCause}` : '',
    practicalSolution ? `วิธีแก้จบหน้างาน: ${practicalSolution}` : '',
    antiForgetNote ? `จุดกันลืม (สำหรับช่างนานๆ ทำที): ${antiForgetNote}` : '',
    partName ? `อะไหล่ที่เกี่ยวข้อง: ${partName}${partNo ? ` (${partNo})` : ''}` : '',
    diagramTitle ? `อ้างอิงผัง OEM: ${diagramTitle}${marker ? ` ชิ้นที่ #${marker}` : ''}` : '',
  ].filter(Boolean).join(' | ');

  return {
    category: 'learned_solution' as const,
    title: `📸 คู่มือปฏิบัติจริง: ${symptomTitle}`,
    content,
    bikeModel,
    partNo: partNo || undefined,
    realCause: realCause || undefined,
    isFieldManual: true,
    source: 'owner_taught' as const,
  };
}

function normalizeVisualHistoryPendingItem(item: PendingSyncItem): PendingSyncItem {
  if (item.source !== 'visual-library') return item;
  const localOnly = { ...item, status: 'local_only' as const };
  delete localOnly.syncedAt;
  delete localOnly.error;
  return localOnly;
}

function parsePendingItems(raw: string | null): PendingSyncItem[] {
  if (raw === null || raw === '') return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((item) => !item || typeof item !== 'object' || typeof item.id !== 'string')) {
    throw new Error('ข้อมูลคิวในเครื่องอ่านไม่ได้ จึงไม่เขียนทับเพื่อป้องกันข้อมูลหาย');
  }
  return parsed as PendingSyncItem[];
}

function mergePendingItems(
  storedItems: PendingSyncItem[],
  currentItems: PendingSyncItem[],
): PendingSyncItem[] {
  const byId = new Map<string, PendingSyncItem>();
  for (const item of [...storedItems, ...currentItems]) {
    if (!item?.id) continue;
    byId.set(item.id, normalizeVisualHistoryPendingItem(item));
  }
  return [...byId.values()];
}

function saveAndVerifyPendingItems(items: PendingSyncItem[], storage: StorageLike | null): PendingSyncItem[] {
  if (!storage) throw new Error('LocalStorage ของเครื่องนี้ไม่พร้อม จึงยังยืนยันการบันทึกประวัติไม่ได้');
  const serialized = JSON.stringify(items);
  storage.setItem(PENDING_SYNC_ITEMS_STORAGE_KEY, serialized);
  const savedRaw = storage.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY);
  if (savedRaw !== serialized) throw new Error('ตรวจยืนยันประวัติหลังบันทึกในเครื่องไม่สำเร็จ');
  return parsePendingItems(savedRaw);
}

/** Migrate older visual-library rows to the non-queue, local-only state before reuse. */
export function normalizeLocalOnlyVisualHistoryItems(items: PendingSyncItem[]): PendingSyncItem[] {
  return items.map(normalizeVisualHistoryPendingItem);
}

/** Persist one visual customer-history item in the device-local pending-items collection and read it back. */
export function saveLocalOnlyVisualHistoryItem(
  item: PendingSyncItem,
  currentItems: PendingSyncItem[],
  storage: StorageLike | null,
): PendingSyncItem[] {
  if (item.source !== 'visual-library') throw new Error('บันทึกได้เฉพาะประวัติ visual symptom');
  const localItem = normalizeVisualHistoryPendingItem(item);
  const storedItems = parsePendingItems(storage?.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY) ?? null);
  const merged = mergePendingItems(storedItems, currentItems);
  const next = mergePendingItems(merged, [localItem]);
  const persisted = saveAndVerifyPendingItems(next, storage);
  const savedItem = persisted.find((candidate) => candidate.id === localItem.id);
  if (!savedItem || savedItem.status !== 'local_only' || savedItem.source !== 'visual-library'
    || JSON.stringify(savedItem) !== JSON.stringify(localItem)) {
    throw new Error('ประวัติ visual symptom ไม่ตรงกับข้อมูลที่บันทึก จึงไม่ยืนยันการผูกกับลูกค้า');
  }
  return persisted;
}

/** Remove only a visual-library history row; this cannot delete invoices or ordinary repair notes. */
export function removeLocalOnlyVisualHistoryItem(
  id: string,
  currentItems: PendingSyncItem[],
  storage: StorageLike | null,
): PendingSyncItem[] {
  const storedItems = parsePendingItems(storage?.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY) ?? null);
  const merged = mergePendingItems(storedItems, currentItems);
  const existing = merged.find((item) => item.id === id);
  if (existing && existing.source !== 'visual-library') {
    throw new Error('ปฏิเสธการลบ: รายการนี้ไม่ใช่ visual symptom history');
  }
  const next = merged.filter((item) => item.id !== id);
  const persisted = saveAndVerifyPendingItems(next, storage);
  if (persisted.some((item) => item.id === id)) throw new Error('ตรวจยืนยันการถอดประวัติ visual symptom ไม่สำเร็จ');
  return persisted;
}

export function fieldSymptomSyncRecords(store: Pick<FieldSymptomStore, 'records' | 'tombstones'>): FieldSymptomSyncRecord[] {
  return [...store.records, ...store.tombstones].sort((a, b) => timestamp(b) - timestamp(a));
}

/** Cloud carries shared diagnostic knowledge, never customer identity or local-history flags. */
export function toCloudFieldSymptomRecord(record: FieldSymptomSyncRecord): FieldSymptomSyncRecord {
  if (isFieldSymptomTombstone(record)) {
    return { id: record.id, deletedAt: record.deletedAt, updatedAt: record.updatedAt };
  }
  const {
    customerName: _customerName,
    phone: _phone,
    licensePlate: _licensePlate,
    syncedToCustomerHistory: _syncedToCustomerHistory,
    ...technicalRecord
  } = record;
  const safeText = (value?: string) => typeof value === 'string'
    ? redactFieldSymptomPersonalData(value, record)
    : value;
  return {
    ...technicalRecord,
    symptomTitle: safeText(record.symptomTitle) || '',
    visualObservation: safeText(record.visualObservation) || '',
    realCause: safeText(record.realCause) || '',
    practicalSolution: safeText(record.practicalSolution) || '',
    antiForgetNote: safeText(record.antiForgetNote) || '',
    bikeModel: safeText(record.bikeModel) || '',
    partName: safeText(record.partName),
    partNo: safeText(record.partNo),
    diagramTitle: safeText(record.diagramTitle),
    marker: safeText(record.marker),
  };
}

export function retainLocalSymptomIdentity(
  local: FieldSymptomSyncRecord,
  incoming: FieldSymptomSyncRecord
): FieldSymptomSyncRecord {
  if (isFieldSymptomTombstone(local) || isFieldSymptomTombstone(incoming)) return incoming;
  return {
    ...incoming,
    customerName: incoming.customerName || local.customerName,
    phone: incoming.phone || local.phone,
    licensePlate: incoming.licensePlate || local.licensePlate,
    syncedToCustomerHistory: local.syncedToCustomerHistory === true,
  };
}

export function toFieldSymptomHistoryItem(record: VisualSymptomRecord): PendingSyncItem {
  const details = [
    record.practicalSolution ? `การแก้ไข/ขั้นตอนตรวจ: ${record.practicalSolution}` : '',
    record.antiForgetNote ? `ข้อควรระวัง: ${record.antiForgetNote}` : '',
  ].filter(Boolean).join('\n');

  return {
    id: fieldSymptomHistoryItemId(record.id),
    type: 'repair_note',
    title: `บันทึกอาการ: ${record.symptomTitle}`,
    customerName: record.customerName?.trim() || undefined,
    phone: record.phone?.trim() || undefined,
    licensePlate: record.licensePlate?.trim() || undefined,
    bikeModel: record.bikeModel?.trim() || undefined,
    details: details || record.symptomTitle,
    symptoms: record.symptomTitle,
    imageUrl: record.imageDataUrl.startsWith('data:image/') ? record.imageDataUrl : undefined,
    realCause: record.realCause || undefined,
    visualObservation: record.visualObservation || undefined,
    partName: record.partName || undefined,
    partNo: record.partNo || undefined,
    diagramTitle: record.diagramTitle || undefined,
    marker: record.marker || undefined,
    sourceRecordId: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    status: 'local_only',
    source: 'visual-library',
  };
}
