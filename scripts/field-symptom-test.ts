import fs from 'node:fs';
import { getCustomerRepairSummary } from '../src/components/CustomerRepairHistoryModal';
import { SyncManager } from '../src/lib/syncManager';
import {
  FIELD_SYMPTOM_STORAGE_KEY,
  PENDING_SYNC_ITEMS_STORAGE_KEY,
  createFieldSymptomAIMemoryPayload,
  createFieldSymptomTombstone,
  fieldSymptomHistoryItemId,
  fieldSymptomSyncRecords,
  isLegacyFieldSymptomSample,
  loadFieldSymptomStore,
  normalizeFieldSymptomSyncRecords,
  normalizeLocalOnlyVisualHistoryItems,
  preferFieldSymptomIncoming,
  removeLocalOnlyVisualHistoryItem,
  saveFieldSymptomStore,
  saveLocalOnlyVisualHistoryItem,
  toCloudFieldSymptomRecord,
  toFieldSymptomHistoryItem,
} from '../src/services/fieldSymptomService';
import { legacyFieldSymptomSample, legacyFieldSymptomSamples } from './fixtures/legacy-field-symptom-samples';

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = '') {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

const originalStorage = globalThis.localStorage;
const originalFetch = globalThis.fetch;
const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

try {
  const legacyFieldMemory = {
    id: 'legacy-field-memory',
    category: 'learned_solution' as const,
    title: '📸 คู่มือปฏิบัติจริง: ปัญหารถของคุณอร',
    content: 'คุณอร โทร 0891234567 ทะเบียน 1กข 4567 data:image/png;base64,AAAA=',
    customerName: 'คุณอร',
    phone: '0891234567',
    licensePlate: '1กข 4567',
    imageUrl: 'data:image/png;base64,BBBB=',
    imageDataUrl: 'data:image/png;base64,CCCC=',
    isFieldManual: true,
    tags: ['คุณอร', '0891234567', '1กข 4567'],
    source: 'repair_case' as const,
    createdAt: '2026-11-12T00:00:00.000Z',
    confidence: 1,
    syncedToGoogleDrive: false,
  };
  const aiMemoryStorageKey = 'motorboy:ai_google_drive_memory';
  storage.setItem(aiMemoryStorageKey, JSON.stringify([legacyFieldMemory]));
  const { aiMemoryService } = await import('../src/services/aiMemoryService');
  const safeFieldMemory = aiMemoryService.getMemories().find((memory) => memory.id === legacyFieldMemory.id);
  const persistedFieldMemory = (JSON.parse(storage.getItem(aiMemoryStorageKey) || '[]') as Array<Record<string, unknown>>)
    .find((memory) => memory.id === legacyFieldMemory.id);
  const projectedFieldMemory = aiMemoryService.buildBundle().memories.find((memory) => memory.id === legacyFieldMemory.id);
  const safeMemoryRecords = [safeFieldMemory, persistedFieldMemory, projectedFieldMemory].filter((memory) => Boolean(memory));
  const safeFieldMemoryText = JSON.stringify(safeMemoryRecords);
  check('legacy AI field-manual memories are sanitized before persistence or adapter projection',
    safeMemoryRecords.length === 3 && safeMemoryRecords.every((memory) => memory != null
      && !['customerName', 'phone', 'licensePlate', 'imageUrl', 'imageDataUrl'].some((key) => key in memory))
      && !safeFieldMemoryText.includes('คุณอร') && !safeFieldMemoryText.includes('0891234567')
      && !safeFieldMemoryText.includes('1กข 4567') && !safeFieldMemoryText.includes('data:image/'));

  const empty = loadFieldSymptomStore(storage, '2026-11-12T00:00:00.000Z');
  check('empty install has no production starter cases', empty.records.length === 0 && empty.tombstones.length === 0);

  check('migration fixtures match both exact legacy starter samples',
    legacyFieldSymptomSamples.length === 2
      && legacyFieldSymptomSamples.every((sample) => isLegacyFieldSymptomSample(sample)));
  const editedSample = { ...legacyFieldSymptomSample, visualObservation: 'ช่างบันทึกสิ่งที่พบจริง', updatedAt: '2026-11-11T12:00:00.000Z' };
  check('an edited legacy record is preserved as real user data', !isLegacyFieldSymptomSample(editedSample));

  storage.setItem(FIELD_SYMPTOM_STORAGE_KEY, JSON.stringify(legacyFieldSymptomSamples));
  const migrated = loadFieldSymptomStore(storage, '2026-11-12T00:00:00.000Z');
  check(
    'both exact old samples are hidden and replaced by their baseline-timestamp tombstones',
    migrated.records.length === 0 && migrated.tombstones.length === 2
      && legacyFieldSymptomSamples.every((sample) => migrated.tombstones.some((entry) =>
        entry.id === sample.id && entry.deletedAt === sample.updatedAt))
      && migrated.migratedLegacySamples,
  );
  check('saving migration does not resurrect or display either old sample', saveFieldSymptomStore(migrated, storage)
    && loadFieldSymptomStore(storage).records.length === 0
    && legacyFieldSymptomSamples.every((sample) => loadFieldSymptomStore(storage).tombstones.some((entry) => entry.id === sample.id)));

  const realRecord = {
    ...legacyFieldSymptomSample,
    id: 'field-real-test',
    symptomTitle: 'เสียงดังจากลูกปืนล้อหลังที่ช่างตรวจพบ',
    visualObservation: 'มีระยะคลอนเมื่อหมุนและตรวจด้วยมือ',
    realCause: '',
    customerName: 'ชื่อลูกค้าส่วนตัว',
    phone: '0890000000',
    licensePlate: 'กข 9876',
    imageDataUrl: 'data:image/jpeg;base64,/9j/TEST',
    updatedAt: '2026-11-12T01:00:00.000Z',
  };
  const cloudProjection = toCloudFieldSymptomRecord(realRecord);
  const cloudProjectionWithInlineIdentity = toCloudFieldSymptomRecord({
    ...realRecord,
    symptomTitle: 'คุณสมชายโทร 0890000000 ทะเบียน 1กข 1234 เสียงลูกปืนดัง',
  });
  check(
    'cloud projection keeps technical fields but strips customer identity/history flag',
    cloudProjection.id === realRecord.id && !('customerName' in cloudProjection)
      && !('phone' in cloudProjection) && !('licensePlate' in cloudProjection)
      && !('syncedToCustomerHistory' in cloudProjection)
      && 'visualObservation' in cloudProjection,
  );
  const cloudSafeTitle = (cloudProjectionWithInlineIdentity as any).symptomTitle as string;
  check('cloud technical projection redacts customer identity repeated inside symptom text',
    !cloudSafeTitle.includes('คุณสมชาย')
      && !cloudSafeTitle.includes('0890000000')
      && !cloudSafeTitle.includes('1กข 1234'));
  const historyItem = toFieldSymptomHistoryItem(realRecord);
  check(
    'customer repair-history mapping preserves the visual case and uses a stable local-only ID',
    historyItem.id === fieldSymptomHistoryItemId(realRecord.id)
      && historyItem.source === 'visual-library'
      && historyItem.sourceRecordId === realRecord.id
      && historyItem.status === 'local_only'
      && historyItem.imageUrl === realRecord.imageDataUrl
      && historyItem.visualObservation === realRecord.visualObservation
      && historyItem.customerName === realRecord.customerName,
  );
  const phoneOnlySummary = getCustomerRepairSummary([historyItem], null, null, 5, realRecord.phone);
  check('phone-only customer identity finds the linked visual repair history', phoneOnlySummary?.recentItems[0]?.id === historyItem.id);
  const identityInTextRecord = {
    ...realRecord,
    symptomTitle: 'คุณสมชาย ใจดีโทร 0890000000 ทะเบียน 1กข 1234 เสียงดังจากลูกปืนล้อหลัง',
    visualObservation: 'ชื่อ: คุณสมชาย ใจดี เบอร์ 0890000000 ป้ายทะเบียน 1กข 1234 พบลูกปืนคลอน',
  };
  const memoryPayload = createFieldSymptomAIMemoryPayload(identityInTextRecord);
  const memoryPayloadJson = JSON.stringify(memoryPayload);
  const freeTextWithoutIdentityFields = createFieldSymptomAIMemoryPayload({
    ...identityInTextRecord,
    customerName: undefined,
    phone: undefined,
    licensePlate: undefined,
  });
  check('technical AI-memory projection redacts recognizable PII even when identity fields were left blank',
    !JSON.stringify(freeTextWithoutIdentityFields).includes('คุณสมชาย')
      && !JSON.stringify(freeTextWithoutIdentityFields).includes('0890000000')
      && !JSON.stringify(freeTextWithoutIdentityFields).includes('1กข 1234'));
  check('technical AI-memory projection redacts identity from free text and omits image/customer properties',
    !memoryPayloadJson.includes('คุณสมชาย') && !memoryPayloadJson.includes('0890000000')
      && !memoryPayloadJson.includes('1กข 1234')
      && !('customerName' in memoryPayload) && !('phone' in memoryPayload)
      && !('licensePlate' in memoryPayload) && !('imageUrl' in memoryPayload)
      && !memoryPayloadJson.includes('data:image/'));
  const oldQueuedVisualItem = { ...historyItem, status: 'sync_pending' as const, syncedAt: '2026-11-12T00:00:00.000Z', error: 'old queue state' };
  const normalizedVisualItems = normalizeLocalOnlyVisualHistoryItems([oldQueuedVisualItem]);
  check('legacy visual-library queue rows migrate to local_only and clear stale sync metadata',
    normalizedVisualItems[0]?.status === 'local_only'
      && !normalizedVisualItems[0]?.syncedAt && !normalizedVisualItems[0]?.error);
  let historyPushAttempts = 0;
  const localHistoryQueueResult = await new SyncManager().processSyncQueue(
    [historyItem, oldQueuedVisualItem],
    async () => { historyPushAttempts += 1; return true; },
  );
  check('generic offline sync queue never sends local-only or legacy visual-library items',
    historyPushAttempts === 0 && localHistoryQueueResult.syncedCount === 0 && localHistoryQueueResult.failedCount === 0);
  const forcedLocalOnly = await new SyncManager().queueOfflineItem({ ...historyItem, status: 'sync_pending' });
  check('queue adapter cannot mark visual-library items sync_pending even if a caller requests it', forcedLocalOnly.status === 'local_only');

  const historyStorage = new MemoryStorage();
  const unrelatedLocalItem = {
    id: 'unrelated-local-case', type: 'repair_note' as const, title: 'งานซ่อมอื่น', details: 'รายการที่ไม่เกี่ยวกับ visual symptom',
    createdAt: '2026-11-12T00:00:00.000Z', status: 'sync_pending' as const, source: 'manual' as const,
  };
  historyStorage.setItem(PENDING_SYNC_ITEMS_STORAGE_KEY, JSON.stringify([unrelatedLocalItem]));
  const savedHistoryItems = saveLocalOnlyVisualHistoryItem(oldQueuedVisualItem, [oldQueuedVisualItem], historyStorage);
  const savedHistory = savedHistoryItems.find((item) => item.id === historyItem.id);
  check('visual history persistence writes and reads back local_only data while preserving other local items',
    savedHistory?.status === 'local_only' && savedHistory?.source === 'visual-library'
      && !savedHistory.syncedAt && !savedHistory.error
      && savedHistoryItems.some((item) => item.id === unrelatedLocalItem.id)
      && JSON.parse(historyStorage.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY) || '[]').some((item: any) => item.id === historyItem.id));
  const afterHistoryRemoval = removeLocalOnlyVisualHistoryItem(historyItem.id, savedHistoryItems, historyStorage);
  check('visual-only history removal is persisted and leaves unrelated repair/invoice items intact',
    !afterHistoryRemoval.some((item) => item.id === historyItem.id)
      && afterHistoryRemoval.some((item) => item.id === unrelatedLocalItem.id)
      && !JSON.parse(historyStorage.getItem(PENDING_SYNC_ITEMS_STORAGE_KEY) || '[]').some((item: any) => item.id === historyItem.id));
  let nonVisualDeleteRejected = false;
  try { removeLocalOnlyVisualHistoryItem(unrelatedLocalItem.id, afterHistoryRemoval, historyStorage); }
  catch { nonVisualDeleteRejected = true; }
  check('visual history deletion helper refuses to delete ordinary repair/invoice rows', nonVisualDeleteRejected);
  const rejectingStorage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  let failedPersistenceRejected = false;
  try { saveLocalOnlyVisualHistoryItem(historyItem, [], rejectingStorage); }
  catch { failedPersistenceRejected = true; }
  check('visual history save fails closed when local storage cannot be verified', failedPersistenceRejected);

  let capturedBody: any;
  globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({ ok: true, revision: 3 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  storage.clear();
  const manager = new SyncManager();
  await manager.pushToCloud({ symptomCases: [legacyFieldSymptomSample], force: true });
  const uploadedLegacy = capturedBody?.symptomCases?.find((entry: any) => entry.id === legacyFieldSymptomSample.id);
  check(
    'network push cannot upload exact legacy sample content',
    Boolean(uploadedLegacy?.deletedAt) && !uploadedLegacy?.symptomTitle && !uploadedLegacy?.customerName,
    JSON.stringify(uploadedLegacy),
  );

  await manager.pushToCloud({ symptomCases: [realRecord], force: true });
  const uploadedReal = capturedBody?.symptomCases?.find((entry: any) => entry.id === realRecord.id);
  check(
    'network push shares only the technical case, never customer name/phone/plate',
    uploadedReal?.symptomTitle === realRecord.symptomTitle
      && !uploadedReal?.customerName && !uploadedReal?.phone && !uploadedReal?.licensePlate
      && !uploadedReal?.syncedToCustomerHistory,
    JSON.stringify(uploadedReal),
  );

  const localLinkedRecord = {
    ...realRecord,
    id: 'field-local-linked',
    customerName: 'Local Customer',
    phone: '0811111111',
    licensePlate: 'ขค 1234',
    updatedAt: '2026-11-10T00:00:00.000Z',
  };
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true,
    revision: 4,
    partEdits: {},
    bikeModels: [],
    symptomCases: [
      legacyFieldSymptomSample,
      { ...localLinkedRecord, updatedAt: '2026-11-11T00:00:00.000Z', customerName: 'Cloud must not overwrite local identity' },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  storage.clear();
  const pulled = await manager.pullFromCloud({
    partEdits: {},
    symptomCases: [localLinkedRecord],
    bikeModels: [],
    force: true,
  });
  const pulledLegacy = pulled.symptomCases.find((entry: any) => entry.id === legacyFieldSymptomSample.id) as any;
  const pulledLinked = pulled.symptomCases.find((entry: any) => entry.id === localLinkedRecord.id) as any;
  check(
    'pull converts an old seed instead of surfacing it as a repair case',
    Boolean(pulledLegacy?.deletedAt) && !pulledLegacy?.symptomTitle,
  );
  check(
    'pull preserves local customer identity while merging anonymized shared technical updates',
    pulledLinked?.customerName === 'Local Customer'
      && pulledLinked?.phone === '0811111111'
      && pulledLinked?.licensePlate === 'ขค 1234'
      && pulledLinked?.updatedAt === '2026-11-11T00:00:00.000Z',
    JSON.stringify(pulledLinked),
  );

  const tieTimestamp = '2026-11-12T02:00:00.000Z';
  const activeAtTie = { ...realRecord, id: 'field-delete-tie', updatedAt: tieTimestamp };
  const tombstoneAtTie = createFieldSymptomTombstone(activeAtTie.id, tieTimestamp);
  const tieMerge = normalizeFieldSymptomSyncRecords([activeAtTie, tombstoneAtTie]);
  check('tombstone wins a same-timestamp conflict against an active case',
    preferFieldSymptomIncoming(activeAtTie, tombstoneAtTie)
      && tieMerge.tombstones.some((entry) => entry.id === activeAtTie.id)
      && !tieMerge.records.some((entry) => entry.id === activeAtTie.id));
  const laterActive = { ...activeAtTie, updatedAt: '2026-11-12T02:00:01.000Z' };
  const newerEditMerge = normalizeFieldSymptomSyncRecords([tombstoneAtTie, laterActive]);
  check('a strictly newer real edit wins over an older tombstone under timestamp LWW',
    newerEditMerge.records.some((entry) => entry.id === activeAtTie.id)
      && !newerEditMerge.tombstones.some((entry) => entry.id === activeAtTie.id));

  const normalized = normalizeFieldSymptomSyncRecords([legacyFieldSymptomSample, editedSample]);
  check(
    'id collision chooses the real, newer edit over the stale starter sample',
    normalized.records.some((entry) => entry.id === legacyFieldSymptomSample.id && entry.visualObservation === editedSample.visualObservation)
      && !normalized.tombstones.some((entry) => entry.id === legacyFieldSymptomSample.id),
  );
  check('canonical sync records retain both migrated legacy tombstones', fieldSymptomSyncRecords(migrated).length === 2);

  const fieldUi = fs.readFileSync(new URL('../src/components/FieldSymptomManual.tsx', import.meta.url), 'utf8');
  const historyUi = fs.readFileSync(new URL('../src/components/CustomerRepairHistoryModal.tsx', import.meta.url), 'utf8');
  const partsUi = fs.readFileSync(new URL('../src/components/PartsVisualLibrary.tsx', import.meta.url), 'utf8');
  const offlineSyncUi = fs.readFileSync(new URL('../src/components/OfflineSyncModal.tsx', import.meta.url), 'utf8');
  const appUi = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  check('production field manual no longer seeds sample cases or a fake fallback photo',
    !fieldUi.includes('DEFAULT_FIELD_CASES') && !fieldUi.includes('images.unsplash.com'));
  check('history modal renders image, observation, cause, part number, and diagram metadata',
    ['item.imageUrl', 'item.visualObservation', 'item.realCause', 'item.partNo', 'item.diagramTitle']
      .every((field) => historyUi.includes(field)));
  check('customer-history lookup supports phone-only identity in both summary and search results',
    historyUi.includes('itemPhone') && historyUi.includes('const matchPhone')
      && historyUi.includes('queryPhoneDigits.length >= 6'));
  check('App connects save/history callbacks and opens repair history with a customer filter',
    appUi.includes('onSyncSymptomToCustomerHistory={handleSyncSymptomToCustomerHistory}')
      && appUi.includes('onOpenCustomerHistory={(customerFilter) =>')
      && appUi.includes('setHistoryFilterCustomer(customerFilter?.trim() || null)'));
  const historySaveStart = appUi.indexOf('const handleSyncSymptomToCustomerHistory');
  const historyDeleteStart = appUi.indexOf('const handleRemoveSymptomFromCustomerHistory', historySaveStart);
  const historyCallbackCode = appUi.slice(historySaveStart, historyDeleteStart);
  const historyDeleteCode = appUi.slice(historyDeleteStart, appUi.indexOf('// Inventory Hook', historyDeleteStart));
  check('App verifies localStorage read-back for visual history and never relies on generic queue return',
    historyCallbackCode.includes('saveLocalOnlyVisualHistoryItem')
      && historyCallbackCode.includes('window.localStorage')
      && !historyCallbackCode.includes('queueOfflineItem'));
  check('App visual history unlink uses an ID-specific local-only remover, not invoice/stock deletion handler',
    historyDeleteCode.includes('removeLocalOnlyVisualHistoryItem')
      && !historyDeleteCode.includes('handleDeleteHistoryItem'));
  check('visual-library history is explicitly local-only, not labelled Cloud-synced',
    historyUi.includes('ประวัตินี้บันทึกในเครื่องนี้ ไม่ได้ซิงค์ไป Cloud')
      && !fieldUi.includes('ซิงค์เข้าประวัติลูกค้าอัตโนมัติ'));
  const submitGuardAt = fieldUi.indexOf('if (aiDraftNeedsConfirmation && !aiDraftConfirmed)');
  const submitSaveAt = fieldUi.indexOf('await onSave(record)');
  check('AI-generated draft cannot be saved until the mechanic confirms it',
    fieldUi.includes('checked={aiDraftConfirmed}') && submitGuardAt >= 0 && submitSaveAt > submitGuardAt);
  check('photo-assisted draft fails closed unless backend explicitly confirms media analysis',
    fieldUi.includes('aiResult.mediaAnalyzed !== true')
      && fieldUi.includes('aiResult.aiSource === \'offline_isan\''));
  const aiDraftCode = fieldUi.slice(fieldUi.indexOf('const handleAiAutoDraft'), fieldUi.indexOf('const handleSubmit'));
  check('AI symptom draft request omits customer name, phone, and plate',
    !aiDraftCode.includes('customerName') && !aiDraftCode.includes('licensePlate') && !aiDraftCode.includes('phone'));
  const memoryStart = fieldUi.indexOf('export function syncSymptomRecordToAIMemory');
  const memoryEnd = fieldUi.indexOf('/* ================= LIVE WEBRTC', memoryStart);
  const memoryCode = fieldUi.slice(memoryStart, memoryEnd);
  check('technical AI memory omits customer identifiers and attached customer photo',
    memoryStart >= 0 && !memoryCode.includes('record.customerName')
      && !memoryCode.includes('record.phone') && !memoryCode.includes('record.licensePlate')
      && !memoryCode.includes('imageUrl:'));
  check('customer history is linked only when a customer identity is entered, and is unlinked when removed',
    partsUi.includes('if (hasCustomerIdentity && onSyncSymptomToCustomerHistory)')
      && partsUi.includes('else if (!hasCustomerIdentity && wasLinkedToHistory)'));
  check('local-only customer history is kept out of cloud-sync queue rows and counts',
    offlineSyncUi.includes("item.status !== 'local_only' && item.source !== 'visual-library'")
      && offlineSyncUi.includes('const filteredItems = cloudQueueItems.filter'));
} catch (error) {
  failures.push(error instanceof Error ? `unexpected error: ${error.stack || error.message}` : `unexpected error: ${String(error)}`);
} finally {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalStorage });
}

console.log(`\n🧰 Field symptom flow: ${passed} passed, ${failures.length} failed\n`);
if (failures.length) {
  failures.forEach((failure) => console.error(`❌ ${failure}`));
  process.exitCode = 1;
}
