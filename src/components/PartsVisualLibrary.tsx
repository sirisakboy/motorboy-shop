import { apiUrl } from '../lib/apiUrl';
import React, { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import { RCMB_MASCOT_AVATAR } from '../assets/logo';
import {
  X,
  Layers,
  Search,
  ShoppingBag,
  Send,
  Wrench,
  ArrowLeft,
  Loader2,
  Map as MapIcon,
  ChevronRight,
  Eye,
  EyeOff,
  Crosshair,
  Bike,
  Sparkles,
  ChevronLeft,
  ChevronRight as ChevronNext,
  ChevronDown,
  CheckCircle2,
  Grid,
  Filter,
  Pencil,
  Save,
  Camera,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  Plus,
  Database,
  Copy,
  ExternalLink,
} from 'lucide-react';
import { POPULAR_PARTS_CATALOG, biggoService, fileToCompressedBase64, type BigGoMarketPart } from '../services/biggoService';
import { aiMemoryService } from '../services/aiMemoryService';
import { loadAIService } from '../services/aiServiceLoader';
import { syncManager } from '../lib/syncManager';
// ผังอะไหล่แท้ = แหล่งชื่อทางการ+รหัสชิ้นส่วนที่จริงที่สุด → จำไว้เป็นฐานความรู้ตอนออฟไลน์
import { rememberFicheItems, rememberFicheDiagramItems, defaultKnowledgeStore } from '../lib/partsKnowledge';
import { DiagramZoomViewer, type DiagramZoomViewerHandle } from './parts/DiagramZoomViewer';
import { ExternalProductImage } from './parts/ExternalProductImage';
import type { CustomBikeModelRecord } from '../lib/db';
import type { BigGoPart } from '../types/chat';
import type { Customer } from '../types';
import type { PendingSyncItem } from '../types/job';
import {
  FieldSymptomManualTab,
  FieldSymptomLoggerModal,
  DiagramFieldSymptomBar,
  compressImageDataUrl,
  syncSymptomRecordToAIMemory,
} from './FieldSymptomManual';
import {
  createFieldSymptomTombstone,
  fieldSymptomSyncRecords,
  loadFieldSymptomStore,
  mergeFieldSymptomStores,
  normalizeFieldSymptomSyncRecords,
  saveFieldSymptomStore,
  toOfflineSymptomPhotoRecord,
  type FieldSymptomStore,
  type FieldSymptomSyncRecord,
  type VisualSymptomRecord,
} from '../services/fieldSymptomService';

const PARTS_EDITS_STORAGE_KEY = 'motorboy:parts_catalog_edits_v1';

interface PartsVisualLibraryProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPartForInvoice: (partName: string, price: number) => void;
  onSendToChat: (prompt: string, imageDataUrl?: string) => void;
  customers?: Customer[];
  activeJob?: any;
  onSyncSymptomToCustomerHistory?: (record: VisualSymptomRecord) => void | Promise<void>;
  onDeleteSymptomFromCustomerHistory?: (recordId: string) => void | Promise<void>;
  onOpenCustomerHistory?: (customerFilter?: string) => void;
}

export const PartsVisualLibrary: React.FC<PartsVisualLibraryProps> = ({
  isOpen,
  onClose,
  onSelectPartForInvoice,
  onSendToChat,
  customers = [],
  activeJob = null,
  onSyncSymptomToCustomerHistory,
  onDeleteSymptomFromCustomerHistory,
  onOpenCustomerHistory,
}) => {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'fiche' | 'field_manual' | 'gallery'>('fiche');
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [fieldSymptomStore, setFieldSymptomStore] = useState<FieldSymptomStore>(() => loadFieldSymptomStore());
  const fieldCases = fieldSymptomStore.records;
  const [isSymptomLoggerOpen, setIsSymptomLoggerOpen] = useState(false);
  const [loggerPreset, setLoggerPreset] = useState<Partial<VisualSymptomRecord> | null>(null);
  const [customBikeModels, setCustomBikeModels] = useState<CustomBikeModelRecord[]>(() =>
    syncManager.loadCustomBikeModels()
  );
  const [syncStatusText, setSyncStatusText] = useState<string>('');
  const [isPushing, setIsPushing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [cloudRevision, setCloudRevision] = useState<number>(() => syncManager.getCloudMeta().lastKnownRevision);
  const partPhotoInputRef = useRef<HTMLInputElement>(null);
  const [partsCatalog, setPartsCatalog] = useState<BigGoPart[]>(() => {
    try {
      const raw = localStorage.getItem(PARTS_EDITS_STORAGE_KEY);
      if (raw) {
        const savedMap = JSON.parse(raw) as Record<string, Partial<BigGoPart>>;
        return POPULAR_PARTS_CATALOG.map((item) => {
          const override = savedMap[item.id];
          if (override) {
            const merged = { ...item, ...override };
            Object.assign(item, merged);
            return merged;
          }
          return item;
        });
      }
    } catch {
      // ignore storage errors
    }
    return [...POPULAR_PARTS_CATALOG];
  });
  const [editingPart, setEditingPart] = useState<BigGoPart | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    partNo: string;
    price: string;
    compatibleModels: string;
    repairSteps: string;
    symptoms: string;
    realCause: string;
    solution: string;
    symptomImageUrl: string;
  }>({
    name: '',
    partNo: '',
    price: '',
    compatibleModels: '',
    repairSteps: '',
    symptoms: '',
    realCause: '',
    solution: '',
    symptomImageUrl: '',
  });
  const [saveSuccessId, setSaveSuccessId] = useState<string | null>(null);
  // ---- ค้นราคาตลาดด้วยรูปถ่าย (BigGo Open API ใบรับรองทางการของร้าน) ----
  const [biggoConfigured, setBiggoConfigured] = useState<boolean | null>(null);
  const [marketItems, setMarketItems] = useState<BigGoMarketPart[]>([]);
  const [marketBusy, setMarketBusy] = useState(false);
  const [marketError, setMarketError] = useState('');
  const marketFileRef = useRef<HTMLInputElement>(null);

  const persistFieldSymptomStore = useCallback(async (
    input: Pick<FieldSymptomStore, 'records' | 'tombstones'>
  ): Promise<FieldSymptomStore> => {
    const canonical = mergeFieldSymptomStores(input);
    const localSaved = saveFieldSymptomStore(canonical);
    const offlineRecords = fieldSymptomSyncRecords(canonical).map(toOfflineSymptomPhotoRecord);
    const indexedSaved = offlineRecords.length === 0
      ? true
      : (await Promise.all(offlineRecords.map((record) => syncManager.saveSymptomPhotoOffline(record)))).every(Boolean);

    if (!localSaved && !indexedSaved) {
      throw new Error('บันทึกลง LocalStorage และ IndexedDB ไม่สำเร็จ');
    }
    setFieldSymptomStore(canonical);
    return canonical;
  }, []);

  // โหลดเคสจริงจาก LocalStorage + IndexedDB ก่อน Pull; ไม่สร้าง/แสดงชุดตัวอย่างเมื่อร้านยังว่าง
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    const loadAndPull = async () => {
      setSyncStatusText('กำลังโหลดบันทึกในเครื่อง...');
      const localStore = loadFieldSymptomStore();
      const indexedRecords = await syncManager.loadSymptomPhotosOffline();
      const indexedStore = normalizeFieldSymptomSyncRecords(indexedRecords);
      const currentStore = mergeFieldSymptomStores(localStore, indexedStore);
      const shouldPushMigration = localStore.migratedLegacySamples || indexedStore.migratedLegacySamples;

      if (!isMounted) return;
      let savedStore: FieldSymptomStore;
      try {
        savedStore = await persistFieldSymptomStore(currentStore);
      } catch (error) {
        setSyncStatusText(error instanceof Error ? error.message : 'อ่าน/บันทึกข้อมูลในเครื่องไม่สำเร็จ');
        return;
      }

      const candidateModels: string[] = [];
      if (activeJob?.bikeModel) candidateModels.push(activeJob.bikeModel);
      customers.forEach((customer) => {
        if (customer.bikeModel) candidateModels.push(customer.bikeModel);
      });
      savedStore.records.forEach((record) => {
        if (record.bikeModel) candidateModels.push(record.bikeModel);
      });
      const regResult = syncManager.autoRegisterBikeModels(candidateModels, 'auto_detected');
      setCustomBikeModels(regResult.all);

      const res = await syncManager.pullFromCloud({
        partEdits: getCurrentSavedPartEdits(),
        symptomCases: fieldSymptomSyncRecords(savedStore),
        bikeModels: regResult.all,
      });
      if (!isMounted) return;

      const remoteStore = normalizeFieldSymptomSyncRecords(res.symptomCases);
      const mergedStore = mergeFieldSymptomStores(savedStore, remoteStore);
      const shouldPushLegacyCleanup = shouldPushMigration || remoteStore.migratedLegacySamples;
      try {
        await persistFieldSymptomStore(mergedStore);
      } catch (error) {
        setSyncStatusText(error instanceof Error ? error.message : 'บันทึกข้อมูลที่ดึงมาไม่สำเร็จ');
        return;
      }

      if (res.bikeModels) setCustomBikeModels(res.bikeModels);
      if (res.partEdits && res.hasChanges) {
        setPartsCatalog(
          POPULAR_PARTS_CATALOG.map((item) => {
            const override = res.partEdits?.[item.id];
            if (!override) return item;
            const merged = { ...item, ...override };
            Object.assign(item, merged);
            return merged;
          })
        );
      }
      setSyncStatusText(res.hasChanges ? 'Pull อัปเดตล่าสุดแล้ว' : 'ข้อมูลในเครื่องพร้อมใช้งาน');

      if (shouldPushLegacyCleanup) {
        // Tombstones are shared with the parts/symptom library only; repair notes remain local-only.
        await handlePushToCloud(undefined, fieldSymptomSyncRecords(mergedStore), regResult.all);
      }
    };

    void loadAndPull().catch((error) => {
      if (isMounted) setSyncStatusText(error instanceof Error ? `โหลดข้อมูลไม่สำเร็จ: ${error.message}` : 'โหลดข้อมูลไม่สำเร็จ');
    });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  const getCurrentSavedPartEdits = (): Record<string, any> => {
    try {
      const raw = localStorage.getItem(PARTS_EDITS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };

  const handlePushToCloud = async (
    overridePartEdits?: Record<string, any>,
    overrideCases?: FieldSymptomSyncRecord[],
    overrideModels?: CustomBikeModelRecord[]
  ) => {
    setIsPushing(true);
    setSyncStatusText('กำลัง Push ขึ้น Cloud...');
    try {
      const res = await syncManager.pushToCloud({
        partEdits: overridePartEdits || getCurrentSavedPartEdits(),
        symptomCases: overrideCases || fieldSymptomSyncRecords(fieldSymptomStore),
        bikeModels: overrideModels || customBikeModels,
      });
      setCloudRevision(res.revision);
      setSyncStatusText(
        res.skippedNoChange
          ? `ข้อมูลเป็นปัจจุบันแล้ว (v${res.revision})`
          : res.pushed
          ? `Push สำเร็จ (v${res.revision})`
          : 'บันทึกในเครื่องแล้ว (ยังส่งขึ้น Cloud ไม่ได้ จะลองใหม่รอบหน้า)'
      );
    } catch {
      setSyncStatusText('บันทึกออฟไลน์แล้ว (รอ Push อัตโนมัติ)');
    } finally {
      setIsPushing(false);
    }
  };

  const handlePullFromCloud = async () => {
    setIsPulling(true);
    setSyncStatusText('กำลัง Pull จาก Cloud...');
    try {
      const res = await syncManager.pullFromCloud({
        partEdits: getCurrentSavedPartEdits(),
        symptomCases: fieldSymptomSyncRecords(fieldSymptomStore),
        bikeModels: customBikeModels,
        force: true,
      });
      const remoteStore = normalizeFieldSymptomSyncRecords(res.symptomCases);
      const mergedStore = mergeFieldSymptomStores(fieldSymptomStore, remoteStore);
      await persistFieldSymptomStore(mergedStore);
      if (res.bikeModels) setCustomBikeModels(res.bikeModels);
      if (res.partEdits && res.hasChanges) {
        setPartsCatalog(
          POPULAR_PARTS_CATALOG.map((item) => {
            const override = res.partEdits?.[item.id];
            if (!override) return item;
            const merged = { ...item, ...override };
            Object.assign(item, merged);
            return merged;
          })
        );
      }
      if (fieldSymptomStore.migratedLegacySamples || remoteStore.migratedLegacySamples) {
        await handlePushToCloud(undefined, fieldSymptomSyncRecords(mergedStore), res.bikeModels || customBikeModels);
      } else {
        setSyncStatusText(res.hasChanges ? 'Pull อัปเดตสำเร็จ' : 'ข้อมูลในเครื่องใหม่ล่าสุดแล้ว');
      }
    } catch (error) {
      setSyncStatusText(error instanceof Error ? `Pull ไม่สำเร็จ: ${error.message}` : 'ใช้ฐานข้อมูลออฟไลน์ในเครื่อง');
    } finally {
      setIsPulling(false);
    }
  };

  const handleRegisterNewBikeModel = async (
    modelName: string,
    source: CustomBikeModelRecord['source'] = 'manual'
  ) => {
    const regRes = syncManager.autoRegisterBikeModels([modelName], source);
    setCustomBikeModels(regRes.all);
    void handlePushToCloud(undefined, undefined, regRes.all);
  };

  const handleOpenLoggerWithPreset = (preset?: Partial<VisualSymptomRecord>) => {
    setLoggerPreset(preset || {});
    setIsSymptomLoggerOpen(true);
  };

  // โหลดสถานะใบรับรอง BigGo ครั้งเดียวตอนเปิดคลังภาพช่าง (configured = ร้านตั้ง secret บนเซิร์ฟเวอร์แล้ว)
  useEffect(() => {
    let alive = true;
    void biggoService.getMarketStatus('').then((st) => {
      if (alive) setBiggoConfigured(st.configured);
    });
    return () => { alive = false; };
  }, []);

  // ถ่ายรูปอะไหล่ใบเดียว → เจอของจริงทั้งตลาด: รูปจริง ราคาจริง ร้านจริง (ไม่แต่งข้อมูล ไม่เดาราคา)
  const handleMarketPhotoSearch = async (file: File | undefined | null) => {
    if (!file) return;
    setMarketBusy(true);
    setMarketError('');
    setMarketItems([]);
    try {
      const { base64, mime } = await fileToCompressedBase64(file, 1024);
      if (!base64) {
        setMarketError('อ่านรูปไม่ได้ ลองถ่ายใหม่จ้า');
        return;
      }
      const res = await biggoService.searchMarketByImage(base64, { mime, limit: 24 });
      if (res.ok === true) {
        const okRes = res as { ok: true; items: BigGoMarketPart[] };
        setMarketItems(okRes.items);
        if (okRes.items.length === 0) setMarketError('ไม่พบสินค้าใกล้เคียงในตลาดจากภาพนี้ — ลองถ่ายให้ติดทั้งชิ้น ใกล้ขึ้น และพื้นหลังเรียบ');
      } else {
        const errRes = res as { ok: false; reason: string; message: string };
        setMarketError(errRes.message);
      }
    } catch (err) {
      setMarketError(`ค้นรูปผิดพลาด: ${String(err)}`);
    } finally {
      setMarketBusy(false);
      if (marketFileRef.current) marketFileRef.current.value = '';
    }
  };

  const handleSaveFieldCase = async (record: VisualSymptomRecord) => {
    const nextRecord = { ...record, syncedToCustomerHistory: false };
    const nextStore = mergeFieldSymptomStores({
      records: [nextRecord, ...fieldSymptomStore.records.filter((item) => item.id !== record.id)],
      tombstones: fieldSymptomStore.tombstones.filter((item) => item.id !== record.id),
    });
    const savedStore = await persistFieldSymptomStore(nextStore);

    // AI memory and customer history receive only a real user-entered/confirmed case, never a sample.
    syncSymptomRecordToAIMemory(nextRecord);
    const hasCustomerIdentity = Boolean(
      nextRecord.customerName?.trim() || nextRecord.phone?.trim() || nextRecord.licensePlate?.trim()
    );
    const wasLinkedToHistory = record.syncedToCustomerHistory === true
      || fieldSymptomStore.records.some((item) => item.id === record.id && item.syncedToCustomerHistory === true);
    let historyStored = false;
    let historyPersistenceError = '';
    try {
      if (hasCustomerIdentity && onSyncSymptomToCustomerHistory) {
        await onSyncSymptomToCustomerHistory(nextRecord);
        historyStored = true;
      } else if (!hasCustomerIdentity && wasLinkedToHistory) {
        await onDeleteSymptomFromCustomerHistory?.(record.id);
      }
    } catch (error) {
      historyPersistenceError = error instanceof Error ? error.message : 'บันทึก/ถอดประวัติลูกค้าไม่สำเร็จ';
    }

    let committedStore = savedStore;
    if (historyStored) {
      const historyLinkedRecord = { ...nextRecord, syncedToCustomerHistory: true };
      committedStore = await persistFieldSymptomStore({
        records: savedStore.records.map((item) => item.id === record.id ? historyLinkedRecord : item),
        tombstones: savedStore.tombstones,
      });
    }

    const candidateModels = record.bikeModel ? [record.bikeModel] : [];
    const regRes = syncManager.autoRegisterBikeModels(candidateModels, 'auto_detected');
    setCustomBikeModels(regRes.all);
    const pushPromise = handlePushToCloud(undefined, fieldSymptomSyncRecords(committedStore), regRes.all);
    if (historyPersistenceError) {
      void pushPromise.then(() => setSyncStatusText(`บันทึกเคสในเครื่องแล้ว แต่ประวัติลูกค้ายังไม่บันทึก/ถอดไม่สำเร็จ: ${historyPersistenceError}`));
    }
  };

  const handleDeleteFieldCase = async (id: string) => {
    const tombstone = createFieldSymptomTombstone(id);
    const nextStore = mergeFieldSymptomStores({
      records: fieldSymptomStore.records.filter((item) => item.id !== id),
      tombstones: [...fieldSymptomStore.tombstones.filter((item) => item.id !== id), tombstone],
    });
    const savedStore = await persistFieldSymptomStore(nextStore);
    let historyPersistenceError = '';
    try {
      await onDeleteSymptomFromCustomerHistory?.(id);
    } catch (error) {
      historyPersistenceError = error instanceof Error ? error.message : 'ถอดประวัติลูกค้าไม่สำเร็จ';
    }
    const pushPromise = handlePushToCloud(undefined, fieldSymptomSyncRecords(savedStore));
    if (historyPersistenceError) {
      void pushPromise.then(() => setSyncStatusText(`ลบเคสอาการแล้ว แต่ประวัติลูกค้ายังไม่ถอดสำเร็จ: ${historyPersistenceError}`));
    }
  };

  const handleOpenEditCard = (item: BigGoPart) => {
    setEditingPart(item);
    setEditForm({
      name: item.name || '',
      partNo: item.partNo || '',
      price: item.price != null ? String(item.price) : '',
      compatibleModels: (item.compatibleModels || []).join(', '),
      repairSteps: item.repairSteps || '',
      symptoms: item.symptoms || '',
      realCause: item.realCause || '',
      solution: item.solution || '',
      symptomImageUrl: item.symptomImageUrl || '',
    });
  };

  const handleAutoSuggestKnowledge = () => {
    if (!editingPart) return;
    const partTitle = editForm.name || editingPart.name;
    const modelsText = editForm.compatibleModels || editingPart.compatibleModels.join(', ');
    const cat = (editingPart.category || '').toLowerCase();

    if (cat.includes('เบรก') || partTitle.includes('เบรก')) {
      setEditForm((prev) => ({
        ...prev,
        symptoms: prev.symptoms || 'เบรกมีเสียงดังเอี๊ยด เบรกไม่อยู่ ระยะกำเบรกลึก หรือจานเบรกร้อนจัด',
        solution: prev.solution || 'ถอดเช็คความหนาผ้าเบรก ทำความสะอาดสลักคาลิปเปอร์และจานเบรก เปลี่ยนผ้าเบรกใหม่ตรงรุ่น',
        repairSteps:
          prev.repairSteps ||
          '1. คลายสลักยึดผ้าเบรกและถอดคาลิปเปอร์ออก\n2. ดันลูกสูบเบรกกลับเข้าสุดและทำความสะอาดคราบฝุ่น\n3. ทาจาระบีสลักเบรก ประกอบผ้าเบรกใหม่และย้ำมือเบรกก่อนส่งมอบ',
      }));
    } else if (cat.includes('ขับเคลื่อน') || partTitle.includes('โซ่') || partTitle.includes('สเตอร์')) {
      setEditForm((prev) => ({
        ...prev,
        symptoms: prev.symptoms || 'โซ่ดังกระพือ โซ่ตายเป็นข้อๆ ฟันสเตอร์แหลมหรือล้ม เร่งแล้วกระตุก',
        solution: prev.solution || 'เปลี่ยนยกชุดโซ่-สเตอร์หน้า-หลัง เพื่อไม่ให้ชิ้นเก่ากัดชิ้นใหม่สึกเร็ว',
        repairSteps:
          prev.repairSteps ||
          '1. ถอดฝาครอบสเตอร์หน้าและล้อหลัง\n2. เปลี่ยนสเตอร์หน้า-หลัง ขันน็อตยึดตามสเปก\n3. ร้อยโซ่ใหม่ ตั้งระยะตึงโซ่ประมาณ 25-35 มม. และหยอดน้ำมันหล่อลื่น',
      }));
    } else if (cat.includes('น้ำมันเชื้อเพลิง') || partTitle.includes('ปั๊มติ๊ก') || partTitle.includes('หัวฉีด')) {
      setEditForm((prev) => ({
        ...prev,
        symptoms: prev.symptoms || 'สตาร์ทติดยาก เร่งสะดุด บิดวอดดับตอนเครื่องร้อน แรงดันปั๊มติ๊กตกต่ำกว่า 2.5 Bar',
        solution: prev.solution || 'วัดแรงดันน้ำมันเชื้อเพลิง (มาตรฐาน ~3.0 Bar) เปลี่ยนมอเตอร์ปั๊มติ๊กและกรองเบนซินพร้อมโอริงกันรั่ว',
        repairSteps:
          prev.repairSteps ||
          '1. ถอดขั้วแบตเตอรี่และปลดสายน้ำมันแรงดันสูง\n2. ถอดชุดปั๊มติ๊กออกจากถังน้ำมัน ระวังลูกลอยวัดระดับงอ\n3. ใส่ปั๊มติ๊กชุดใหม่ เปลี่ยนซีลยางปากถัง และบิดสวิตช์กุญแจไล่ลม 2-3 ครั้ง',
      }));
    } else {
      setEditForm((prev) => ({
        ...prev,
        symptoms: prev.symptoms || `ชิ้นส่วน ${partTitle} เสื่อมสภาพตามอายุงาน มีอาการผิดปกติขณะใช้งานในรุ่น ${modelsText}`,
        solution: prev.solution || `ตรวจสอบสภาพ ${partTitle} เปรียบเทียบค่ามาตรฐานโรงงาน และเปลี่ยนอะไหล่ตรงรุ่น (${editForm.partNo || 'OEM'})`,
        repairSteps:
          prev.repairSteps ||
          `1. ถอดชิ้นส่วนเดิมออกและทำความสะอาดจุดยึด\n2. ตรวจสอบซีล/โอริงหรืออะไหล่ข้างเคียง\n3. ประกอบ ${partTitle} ชิ้นใหม่และทดสอบการทำงานจริงก่อนส่งงาน`,
      }));
    }
  };

  const handleSaveEditCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPart) return;

    const parsedPrice = editForm.price.trim() !== '' ? Number(editForm.price) : null;
    const updatedPart: BigGoPart = {
      ...editingPart,
      name: editForm.name.trim() || editingPart.name,
      partNo: editForm.partNo.trim() || editingPart.partNo,
      price: parsedPrice != null && !Number.isNaN(parsedPrice) ? parsedPrice : editingPart.price,
      compatibleModels: editForm.compatibleModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
      symptoms: editForm.symptoms.trim(),
      realCause: editForm.realCause.trim(),
      solution: editForm.solution.trim(),
      repairSteps: editForm.repairSteps.trim(),
      symptomImageUrl: editForm.symptomImageUrl || undefined,
      cloudStatus: 'synced',
    };

    // Update React state and in-memory catalog
    setPartsCatalog((prev) =>
      prev.map((item) => {
        if (item.id === updatedPart.id) {
          Object.assign(item, updatedPart);
          return updatedPart;
        }
        return item;
      })
    );

    const nowIso = new Date().toISOString();
    // Persist edits to localStorage with monotonic timestamp so Pull never reverts edits
    let latestSavedMap: Record<string, any> = {};
    try {
      const raw = localStorage.getItem(PARTS_EDITS_STORAGE_KEY);
      const savedMap: Record<string, any> = raw ? JSON.parse(raw) : {};
      savedMap[updatedPart.id] = {
        name: updatedPart.name,
        partNo: updatedPart.partNo,
        price: updatedPart.price,
        compatibleModels: updatedPart.compatibleModels,
        symptoms: updatedPart.symptoms,
        realCause: updatedPart.realCause,
        solution: updatedPart.solution,
        repairSteps: updatedPart.repairSteps,
        symptomImageUrl: updatedPart.symptomImageUrl,
        cloudStatus: 'synced',
        updatedAt: nowIso,
      };
      latestSavedMap = savedMap;
      localStorage.setItem(PARTS_EDITS_STORAGE_KEY, JSON.stringify(savedMap));
    } catch {
      // ignore localStorage errors
    }

    // เพิ่มรุ่นรถที่ระบุในช่องรุ่นรถที่ใช้ได้เข้าคลังรุ่นรถอัตโนมัติ และ Push ขึ้น Cloud ทันทีโดยไม่วนลูปกลับค่าเดิม
    const regRes = syncManager.autoRegisterBikeModels(updatedPart.compatibleModels, 'auto_detected');
    setCustomBikeModels(regRes.all);
    void handlePushToCloud(latestSavedMap, undefined, regRes.all);

    // Also save to AI Memory Service so AI assistant learns this part's repair steps & pricing
    if (updatedPart.symptoms || updatedPart.realCause || updatedPart.solution || updatedPart.repairSteps) {
      const memoryDetails = [
        updatedPart.partNo ? `รหัสพาร์ท: ${updatedPart.partNo}` : '',
        updatedPart.price != null ? `ราคา: ฿${updatedPart.price}` : '',
        updatedPart.symptoms ? `อาการที่พบ: ${updatedPart.symptoms}` : '',
        updatedPart.realCause ? `สาเหตุแท้จริง (เป็นเพราะอะไร): ${updatedPart.realCause}` : '',
        updatedPart.solution ? `วิธีแก้: ${updatedPart.solution}` : '',
        updatedPart.repairSteps ? `ขั้นตอนการซ่อม/กันลืม: ${updatedPart.repairSteps}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      aiMemoryService.addMemory({
        category: 'learned_solution',
        title: `ข้อมูลอะไหล่และการซ่อมจริง: ${updatedPart.name}`,
        content: memoryDetails,
        bikeModel: updatedPart.compatibleModels.join(', '),
        partNo: updatedPart.partNo,
        realCause: updatedPart.realCause,
        imageUrl: updatedPart.symptomImageUrl,
        isFieldManual: true,
        source: 'owner_taught',
      });

      // Generic part-card knowledge stays in the parts catalog; it is not a customer repair record.

    }

    setSaveSuccessId(updatedPart.id);
    setTimeout(() => setSaveSuccessId(null), 2500);
    setEditingPart(null);
  };

  const filtered = partsCatalog.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.partNo?.toLowerCase().includes(search.toLowerCase()) ||
      p.compatibleModels.some((m) => m.toLowerCase().includes(search.toLowerCase()))
  );

  // Keep every hook above this visibility guard; the component stays mounted while closed.
  if (!isOpen) return null;

  return (
    <div data-mascot-may-show={showMobileTools ? 'false' : 'true'} className="fixed inset-0 z-90 flex items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-none sm:rounded-2xl w-full h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[92dvh] sm:max-w-5xl flex flex-col shadow-2xl overflow-hidden">
        {/* Compact mobile header: keep the workspace visible; secondary actions live in the tools drawer. */}
        <div className="px-3 py-2 sm:p-4 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/60">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/25 shrink-0">
              <MapIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-xs sm:text-base text-white truncate">คลังผังอะไหล่ OEM</h3>
              <div className="hidden md:flex items-center gap-2 mt-1">
                <span className="whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                  ระบบผังระเบิดตรงรุ่น
                </span>
                <span className="whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono">
                  Cloud Sync v{cloudRevision} · รุ่นรถ +{customBikeModels.length}
                </span>
              </div>
              <p className="hidden md:block text-xs text-slate-400 mt-1">
                ดูผังแยกชิ้นส่วน บันทึกอาการ และซิงค์ข้อมูลร้าน
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onSendToChat && (
              <button
                type="button"
                onClick={() => onSendToChat("ช่วยแนะนำขั้นตอนเลือกผังอะไหล่ OEM ตามรุ่นรถและปีผลิตที่ระบุ พร้อมตรวจสอบ Part Number ก่อนออกบิล")}
                className="hidden sm:inline-flex shrink-0 items-center gap-1.5 min-h-10 px-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 transition cursor-pointer"
                aria-label="ถามผู้ช่วย RCMB เกี่ยวกับผังอะไหล่ OEM"
                title="ถามผู้ช่วย AI RCMB"
              >
                <img src={RCMB_MASCOT_AVATAR} alt="" className="w-7 h-7 rounded-full object-cover border border-amber-300/50" />
                <span className="text-[11px] font-bold">ถาม RCMB</span>
              </button>
            )}
            {syncStatusText && (
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-emerald-300 font-medium">
                <Database className="w-3 h-3 text-emerald-400" />
                {syncStatusText}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handlePushToCloud()}
              disabled={isPushing || isPulling}
              className="hidden md:inline-flex px-2.5 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-[11px] font-bold items-center gap-1 transition cursor-pointer disabled:opacity-50"
              title="Push ข้อมูลที่แก้ไขขึ้น Cloud"
              aria-label="Push ข้อมูลขึ้น Cloud"
            >
              {isPushing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
              Push
            </button>
            <button
              type="button"
              onClick={() => void handlePullFromCloud()}
              disabled={isPushing || isPulling}
              className="hidden md:inline-flex px-2.5 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-[11px] font-bold items-center gap-1 transition cursor-pointer disabled:opacity-50"
              title="Pull ข้อมูลล่าสุดจาก Cloud"
              aria-label="Pull ข้อมูลจาก Cloud"
            >
              {isPulling ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
              Pull
            </button>
            <button
              type="button"
              onClick={() => setShowMobileTools((value) => !value)}
              aria-expanded={showMobileTools}
              aria-controls="oem-mobile-tools"
              className="md:hidden inline-flex items-center gap-1 min-h-10 px-2.5 rounded-lg border border-slate-700 bg-slate-800/80 text-slate-200 text-[11px] font-semibold"
            >
              <span>เครื่องมือ</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMobileTools ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดคลังผัง OEM"
              className="min-w-9 min-h-9 grid place-items-center p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Primary navigation stays compact and horizontally scrollable on narrow screens. */}
        <div className="px-2 py-1.5 sm:p-3 border-b border-slate-800 bg-slate-950/40 flex items-center gap-1.5">
          <div className="flex flex-1 min-w-0 flex-nowrap overflow-x-auto gap-1.5">
            <button
              type="button"
              onClick={() => setTab('fiche')}
              aria-pressed={tab === 'fiche'}
              className={`shrink-0 min-h-10 py-1.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'fiche' ? 'bg-amber-600 text-white' : 'bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>ผัง OEM</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('field_manual')}
              aria-pressed={tab === 'field_manual'}
              className={`shrink-0 min-h-10 py-1.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'field_manual' ? 'bg-emerald-600 text-white' : 'bg-slate-800/80 text-emerald-300 hover:text-white border border-emerald-500/30'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>บันทึกภาพ</span>
              <span className="px-1.5 py-px rounded-full bg-black/30 text-[10px] font-extrabold">{fieldCases.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('gallery')}
              aria-pressed={tab === 'gallery'}
              className={`shrink-0 min-h-10 py-1.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'gallery' ? 'bg-purple-600 text-white' : 'bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>ราคา BigGo</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => handleOpenLoggerWithPreset({})}
            className="hidden sm:inline-flex shrink-0 min-h-10 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs items-center gap-1.5 transition cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>ถ่ายภาพอาการ</span>
          </button>
        </div>

        {showMobileTools && (
          <div id="oem-mobile-tools" className="md:hidden px-3 py-2 border-b border-slate-800 bg-slate-950/80 grid grid-cols-2 gap-2">
            <div className="col-span-2 flex items-center justify-between text-[10px] text-slate-400">
              <span>เครื่องมือเพิ่มเติม</span>
              <span className="font-mono">Cloud v{cloudRevision}</span>
            </div>
            <button
              type="button"
              onClick={() => void handlePushToCloud()}
              disabled={isPushing || isPulling}
              className="min-h-10 rounded-lg border border-cyan-500/30 bg-cyan-600/15 text-cyan-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isPushing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
              Push Cloud
            </button>
            <button
              type="button"
              onClick={() => void handlePullFromCloud()}
              disabled={isPushing || isPulling}
              className="min-h-10 rounded-lg border border-indigo-500/30 bg-indigo-600/15 text-indigo-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isPulling ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
              Pull Cloud
            </button>
            <button
              type="button"
              onClick={() => { setShowMobileTools(false); handleOpenLoggerWithPreset({}); }}
              className="col-span-2 min-h-10 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <Camera className="w-4 h-4" />
              ถ่ายภาพบันทึกอาการหน้างาน
            </button>
            {syncStatusText && <div className="col-span-2 text-[10px] text-emerald-300">{syncStatusText}</div>}
          </div>
        )}

        {tab === 'field_manual' ? (
          <FieldSymptomManualTab
            cases={fieldCases}
            onAddOrUpdateCase={handleSaveFieldCase}
            onDeleteCase={handleDeleteFieldCase}
            onOpenLoggerWithPreset={handleOpenLoggerWithPreset}
            onSendToChat={(prompt, img) => {
              onSendToChat(prompt, img);
              onClose();
            }}
            customers={customers}
            activeJob={activeJob}
            onOpenCustomerHistory={onOpenCustomerHistory}
          />
        ) : tab === 'gallery' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="p-3 border-b border-slate-800/70 bg-slate-900/50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="ค้นหาตามชื่ออะไหล่, รหัสพาร์ทแท้, หรือรุ่นรถ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>
            {/* ---- ค้นราคาตลาดด้วยรูปถ่าย (BigGo Open API ใบรับรองทางการ) ---- */}
            <div className="px-3 pt-3 border-b border-slate-800/70 bg-slate-900/50">
              <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                <input
                  ref={marketFileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => void handleMarketPhotoSearch(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => marketFileRef.current?.click()}
                  disabled={marketBusy}
                  className="px-3 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-60 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/20 transition cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{marketBusy ? 'กำลังค้นตลาดจากรูป…' : '📷 ถ่ายรูปอะไหล่ → ดูราคาจริงทั้งตลาด'}</span>
                </button>
                <div className="text-[10px] text-slate-500 leading-tight">
                  {biggoConfigured === null
                    ? 'ตรวจใบรับรอง BigGo…'
                    : biggoConfigured
                      ? 'ใบรับรอง BigGo พร้อมใช้ — ผลค้นคือสินค้าจริง: รูปจริง ราคาจริง ร้านจริง'
                      : 'ยังไม่ตั้งใบรับรอง BigGo บนเซิร์ฟเวอร์ — ตอนนี้ใช้ได้เฉพาะแคตตาล็อกในเครื่อง (ตั้ง secret ตาม docs/DEPLOY_CLOUDFLARE.md)'}
                </div>
              </div>
              {marketError && (
                <div className="mt-2 px-2.5 py-2 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-300 text-[11px]">
                  {marketError}
                </div>
              )}
              {marketItems.length > 0 && (
                <div className="mt-2 mb-1 text-[11px] font-bold text-purple-300">
                  เจอ {marketItems.length} รายการใกล้เคียงในราคาตลาด (เรียงของถูกสุดขึ้นก่อน · โฆษณา/ของหมดเรียงท้าย)
                </div>
              )}
            </div>
            {marketItems.length > 0 && (
              <div className="max-h-64 overflow-y-auto custom-scrollbar px-3 py-2 border-b border-slate-800/70 bg-slate-950/60 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {marketItems.map((m) => (
                  <div key={`${m.index}-${m.id}-${m.title.slice(0, 12)}`} className="bg-slate-900/80 border border-slate-800 rounded-lg overflow-hidden flex flex-col">
                    <div className="aspect-square bg-slate-950 flex items-center justify-center overflow-hidden">
                      <ExternalProductImage
                        src={m.image}
                        alt={m.title}
                        className="w-full h-full bg-slate-950"
                        imageClassName="object-cover"
                        fallbackLabel={m.image ? 'โหลดรูปสินค้าไม่ได้' : 'BigGo ไม่ส่งรูปสินค้า'}
                      />
                    </div>
                    <div className="p-2 space-y-1 flex-1 flex flex-col">
                      <div className="text-[10px] text-slate-200 line-clamp-2 leading-tight">{m.title}</div>
                      <div className="mt-auto">
                        <div className="font-mono font-black text-purple-300 text-xs">
                          {m.symbol}{m.price.toLocaleString('th-TH')}
                          {m.originalPrice > m.price && (
                            <span className="ml-1 text-[9px] text-slate-500 line-through font-normal">{m.symbol}{m.originalPrice.toLocaleString('th-TH')}</span>
                          )}
                        </div>
                        <div className="text-[9px] text-slate-500 truncate">{m.store}{m.location ? ` · ${m.location}` : ''}</div>
                        {m.discounts.length > 0 && (
                          <div className="text-[9px] text-emerald-400 truncate">{m.discounts.join(' · ')}</div>
                        )}
                        {m.url && (
                          <a
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[9px] text-purple-400 hover:text-purple-300"
                          >
                            <ExternalLink className="w-2.5 h-2.5" /> ดูที่ร้านต้นทาง
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className={`bg-slate-950/70 border rounded-xl p-3.5 flex flex-col justify-between space-y-3 transition ${
                    saveSuccessId === item.id
                      ? 'border-emerald-500 shadow-lg shadow-emerald-500/15'
                      : 'border-slate-800 hover:border-purple-500/40'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-slate-600 gap-1 p-2 text-center">
                          <Wrench className="w-6 h-6 text-purple-400/50" />
                          <span className="text-[10px] text-slate-500 font-mono">{item.partNo || 'OEM PART'}</span>
                        </div>
                      )}
                    </div>
                    <h4 className="font-bold text-xs text-white line-clamp-2 leading-relaxed">{item.name}</h4>
                    {item.partNo && (
                      <div className="text-[11px] font-mono text-amber-300">รหัส: {item.partNo}</div>
                    )}
                    <div className="text-[10px] text-slate-400">
                      รองรับ: {item.compatibleModels.join(', ')}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      ราคา: {item.price != null ? `฿${item.price}` : 'เช็คราคา'}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                      <span>สถานะ:</span>
                      {item.cloudStatus === 'synced' ? (
                        <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> บันทึกแล้ว
                        </span>
                      ) : (
                        <span className="text-amber-300/90">{item.cloudStatus || 'ยังไม่ได้บันทึก'}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenEditCard(item)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[11px] font-bold text-amber-300 hover:text-amber-200 transition cursor-pointer mt-1"
                      title="แก้ไขข้อมูลอะไหล่และขั้นตอนการซ่อม"
                    >
                      <span>✏️</span>
                      <span>{item.cloudStatus === 'synced' ? 'แก้ไขข้อมูลที่บันทึก' : 'แก้ไขข้อมูล / บันทึกวิธีซ่อม'}</span>
                    </button>

                    {(item.symptoms || item.realCause || item.solution || item.repairSteps || item.symptomImageUrl) && (
                      <div className="mt-2 p-2 rounded-lg bg-slate-900/90 border border-slate-800 text-[10px] text-slate-300 space-y-1">
                        {item.symptomImageUrl && (
                          <div className="mb-1.5 rounded-md overflow-hidden border border-emerald-500/30 max-h-24 bg-black flex items-center justify-center">
                            <img
                              src={item.symptomImageUrl}
                              alt={item.name}
                              className="max-h-24 w-auto object-contain"
                            />
                          </div>
                        )}
                        {item.symptoms && (
                          <div>
                            <span className="text-rose-400 font-bold">อาการที่พบ: </span>
                            <span className="line-clamp-2">{item.symptoms}</span>
                          </div>
                        )}
                        {item.realCause && (
                          <div>
                            <span className="text-amber-300 font-bold">เป็นเพราะ (สาเหตุจริง): </span>
                            <span className="line-clamp-2">{item.realCause}</span>
                          </div>
                        )}
                        {item.solution && (
                          <div>
                            <span className="text-emerald-400 font-bold">แนวทางแก้: </span>
                            <span className="line-clamp-2">{item.solution}</span>
                          </div>
                        )}
                        {item.repairSteps && (
                          <div>
                            <span className="text-purple-300 font-bold">ขั้นตอน/กันลืม: </span>
                            <span className="line-clamp-2 whitespace-pre-line">{item.repairSteps}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    <div className="flex items-baseline justify-between">
                      <div className="text-base font-extrabold text-emerald-400">
                        {item.price != null ? `฿${item.price}` : 'เช็คราคา'}
                      </div>
                      {item.originalPrice && item.price != null && (
                        <div className="text-[11px] text-slate-500 line-through">฿{item.originalPrice}</div>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          onSelectPartForInvoice(item.name, item.price ?? 0);
                          onClose();
                        }}
                        className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>ใส่ในบิล</span>
                      </button>

                      <button
                        onClick={() => {
                          const modelsText = item.compatibleModels?.length ? ` (รุ่นรถ: ${item.compatibleModels.join(', ')})` : '';
                          const partNoText = item.partNo ? ` [รหัสพาร์ท: ${item.partNo}]` : '';
                          onSendToChat(
                            `ขอข้อมูลเทคนิคและขั้นตอนบริการสำหรับอะไหล่: "${item.name}"${partNoText}${modelsText}\n- ราคาตลาดอ้างอิง: ${item.price != null ? `฿${item.price.toLocaleString()}` : 'ไม่ระบุ'}\n\nกรุณาช่วยวิเคราะห์:\n1) สเปกมาตรฐาน ขนาด/เบอร์ และจุดสังเกตอะไหล่แท้ศูนย์ vs อะไหล่เทียบเกรด A\n2) ขั้นตอนการถอดเปลี่ยน ลำดับการประกอบ และสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n3) ข้อควรระวังและทริคป้องกันความเสียหายต่อชิ้นส่วนข้างเคียง\n4) แนบ action card \`\`\`garage_action สำหรับ update_stock หรือ create_invoice ให้ด้วยครับ`
                          );
                          onClose();
                        }}
                        className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition cursor-pointer"
                        title="ถาม AI"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <FicheTab
            fieldCases={fieldCases}
            customBikeModels={customBikeModels}
            onRegisterBikeModel={handleRegisterNewBikeModel}
            onOpenLoggerWithPreset={handleOpenLoggerWithPreset}
            onSwitchToManualTab={() => setTab('field_manual')}
            onSelectPartForInvoice={(name, price) => {
              onSelectPartForInvoice(name, price);
              onClose();
            }}
            onSendToChat={(prompt, img) => {
              onSendToChat(prompt, img);
              onClose();
            }}
          />
        )}

        {/* Modal บันทึกอาการที่พบด้วยการถ่ายภาพ (คู่มือปฏิบัติจริง & กันลืม) */}
        <FieldSymptomLoggerModal
          isOpen={isSymptomLoggerOpen}
          onClose={() => setIsSymptomLoggerOpen(false)}
          initialData={loggerPreset}
          onSave={handleSaveFieldCase}
          customers={customers}
          activeJob={activeJob}
        />

        {/* ================= การ์ดหน้าแก้ไขข้อมูลอะไหล่ & บันทึกความรู้ช่าง ================= */}
        {editingPart && (
          <div className="fixed inset-0 z-95 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-fadeIn">
            <div className="bg-slate-900 border border-amber-500/40 rounded-2xl w-full max-w-xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
              {/* Card Header */}
              <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
                    <Pencil className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-bold text-sm sm:text-base text-white truncate">
                      การ์ดแก้ไขข้อมูลอะไหล่ & บันทึกเทคนิคช่าง
                    </h4>
                    <p className="text-[11px] text-slate-400 truncate">
                      แก้ไขราคา รหัสพาร์ท และบันทึกขั้นตอนการซ่อมเข้าสู่ความจำร้าน
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingPart(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
                  title="ปิดหน้าแก้ไข"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Card Form Body */}
              <form onSubmit={handleSaveEditCard} className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3.5">
                {/* Basic Part Info */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      ชื่ออะไหล่
                    </label>
                    <input
                      type="text"
                      value={editForm.name}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                      placeholder="ระบุชื่ออะไหล่..."
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-amber-300 mb-1">
                        รหัสพาร์ท (Part No.)
                      </label>
                      <input
                        type="text"
                        value={editForm.partNo}
                        onChange={(e) => setEditForm((prev) => ({ ...prev, partNo: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                        placeholder="เช่น 06455-KWB-601"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-emerald-400 mb-1">
                        ราคาขายหน้าร้าน (บาท)
                      </label>
                      <input
                        type="number"
                        value={editForm.price}
                        onChange={(e) => setEditForm((prev) => ({ ...prev, price: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-bold text-emerald-400 focus:outline-none focus:border-emerald-500"
                        placeholder="ระบุราคา (บาท)"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      รุ่นรถที่รองรับ (คั่นด้วยเครื่องหมายจุลภาค ,)
                    </label>
                    <input
                      type="text"
                      value={editForm.compatibleModels}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, compatibleModels: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                      placeholder="เช่น Honda Wave 110i, Honda Click 125i"
                    />
                  </div>
                </div>

                {/* Mechanic Repair Knowledge Section */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5" />
                      <span>ข้อมูลวิเคราะห์อาการ & ขั้นตอนการซ่อม</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleAutoSuggestKnowledge}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>ร่างข้อมูลช่างอัตโนมัติ</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-rose-300 mb-1">
                      อาการที่พบหน้างาน (Symptoms)
                    </label>
                    <textarea
                      rows={2}
                      value={editForm.symptoms}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, symptoms: e.target.value }))}
                      placeholder="เช่น สตาร์ทติดยาก เบรกดังเอี๊ยด เร่งสะดุด..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-rose-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-amber-300 mb-1">
                      เป็นเพราะอะไร (สาเหตุแท้จริงจากหน้างาน ไม่ใช่ทฤษฎี)
                    </label>
                    <textarea
                      rows={2}
                      value={editForm.realCause}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, realCause: e.target.value }))}
                      placeholder="เช่น เป็นเพราะโอริงคอปั๊มติ๊กฉีกขาด / สลักคาลิปเปอร์ตายเพราะจาระบีแห้ง..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  {/* Attach Symptom Photo inside Part Edit Card */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-emerald-300">
                        📸 ภาพถ่ายอาการเสีย / สภาพอะไหล่จริง (ถ้ามี)
                      </label>
                      <input
                        ref={partPhotoInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const dataUrl = await compressImageDataUrl(file);
                          setEditForm((prev) => ({ ...prev, symptomImageUrl: dataUrl }));
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => partPhotoInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                        <span>ถ่ายภาพ / แนบรูปอาการ</span>
                      </button>
                    </div>
                    {editForm.symptomImageUrl && (
                      <div className="relative rounded-lg overflow-hidden border border-emerald-500/40 bg-black/60 max-h-36 flex items-center justify-center">
                        <img
                          src={editForm.symptomImageUrl}
                          alt="Symptom preview"
                          className="max-h-32 w-auto object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setEditForm((prev) => ({ ...prev, symptomImageUrl: '' }))}
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-black/70 hover:bg-rose-600 text-white text-[10px] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-emerald-300 mb-1">
                      แนวทางแก้ไข / จุดตรวจเช็ค (Solution)
                    </label>
                    <textarea
                      rows={2}
                      value={editForm.solution}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, solution: e.target.value }))}
                      placeholder="เช่น เปลี่ยนอะไหล่แท้ตรงรุ่น เช็คระยะห่างและทำความสะอาดจุดยึด..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-amber-300 mb-1">
                      ขั้นตอนการถอดประกอบ / ข้อควรระวัง (Repair Steps)
                    </label>
                    <textarea
                      rows={3}
                      value={editForm.repairSteps}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, repairSteps: e.target.value }))}
                      placeholder="1. ถอดน็อตยึด...\n2. ทำความสะอาดและใส่ชิ้นส่วนใหม่...\n3. ขันปอนด์ตามสเปก..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingPart(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-amber-500/20 transition cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>บันทึกข้อมูล & ซิงค์ความจำช่าง</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ================= ผังแท้ OEM & ไดอะแกรมระเบิดชิ้นส่วน ================= */

interface FicheModel {
  id: string;
  name: string;
}

interface FicheVariant {
  productId: string;
  brandId: string;
  modelId: string;
  lineNo: string;
  name: string;
  year: string;
}

interface FichePage {
  pageNo: number;
  pageId: string;
  name: string;
  thumb: string;
}

interface FicheItem {
  productId: string;
  brandId: string;
  partNo: string;
  name: string;
  qty: number;
  price: number;
  retailPrice: number;
  status: string;
}

interface FicheMatch {
  productId: string;
  brandId: string;
  modelId: string;
  lineNo: string;
  modelName: string;
  year: string;
  pageId: string;
  pageNo: number;
  pageName: string;
}

interface FicheDiagram {
  title: string;
  imageDataUrl: string;
  parts: Array<{ marker: string; partNo: string; name: string; qty: number }>;
  regions: Array<{ marker: string; partNo: string; x1: number; y1: number; x2: number; y2: number }>;
}

function fichePriceForPart(priceInfo: { partNo: string; price: number } | null, partNo: string): number {
  if (!priceInfo || !partNo.trim()) return 0;
  return priceInfo.partNo.trim().toUpperCase() === partNo.trim().toUpperCase() ? priceInfo.price : 0;
}

/** error จากเซิร์ฟเวอร์ผังแท้พกเหตุผล+วิธีแก้มาด้วย (reason/hint จาก functions/_fiche.ts) */
class FicheError extends Error {
  reason?: string;
  hint?: string;
  status?: number;
}

async function ficheGet<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { headers: { Accept: 'application/json' } });
  } catch {
    const err = new FicheError('เชื่อมต่อเซิร์ฟเวอร์ผังอะไหล่ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    err.reason = 'client_network';
    err.hint = 'เครื่องยังไม่ได้รับคำตอบจาก API ผังแท้ — ตรวจการเชื่อมต่อแล้วกดลองใหม่';
    throw err;
  }

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // จัดการ HTML/ข้อความที่ได้แทน JSON ด้านล่าง โดยไม่ส่ง TypeError ภาษาอังกฤษขึ้นหน้าร้าน
  }
  if (!res.ok) {
    const err = new FicheError(String(body?.error || `เซิร์ฟเวอร์ผังอะไหล่ตอบ HTTP ${res.status}`));
    err.reason = body?.reason ? String(body.reason) : 'http_error';
    err.hint = body?.hint ? String(body.hint) : !body ? 'เซิร์ฟเวอร์ส่งคำตอบที่ไม่ใช่ JSON — ตรวจเส้นทาง API/การ deploy แล้วลองใหม่' : undefined;
    err.status = res.status;
    throw err;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const err = new FicheError('เซิร์ฟเวอร์ผังอะไหล่ส่งข้อมูลกลับมาไม่อยู่ในรูปแบบที่ใช้ได้');
    err.reason = 'invalid_response';
    err.hint = 'ได้รับคำตอบจากเซิร์ฟเวอร์แล้ว แต่เนื้อหาไม่ใช่ JSON object ที่ Fiche ใช้งานได้ — ตรวจ endpoint ที่ตอบกลับ';
    err.status = res.status;
    throw err;
  }
  return body as T;
}

/**
 * แปลง error → ข้อความที่ขึ้นในกล่องเตือน
 * หลัก: แสดงเหตุผลจริงที่เซิร์ฟเวอร์บอกมาก่อน แล้วค่อยถอยไปใช้ข้อความสำรองของหน้าเว็บ
 * (เดิมทุกความล้มเหลวขึ้น "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ผังอะไหล่ได้" เหมือนกันหมด เดาทางแก้ไม่ได้)
 */
function ficheErrorBox(err: any, fallback: string): { message: string; hint?: string } {
  const message = String(err?.message || '').trim() || fallback;
  const hint = String(err?.hint || '').trim();
  return hint ? { message, hint } : { message };
}

function isFicheRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function ficheArray<T>(value: unknown, label: string, isValid: (item: unknown) => boolean): T[] {
  if (!Array.isArray(value) || !value.every(isValid)) {
    const err = new FicheError(`ข้อมูล${label}จากเซิร์ฟเวอร์มีรูปแบบหรือฟิลด์ที่ใช้ไม่ได้`);
    err.reason = 'invalid_response';
    err.hint = 'API ตอบกลับมาแล้ว แต่โครงสร้างรายการไม่ตรงกับที่หน้า Fiche ใช้งาน — ตรวจ JSON ของ endpoint';
    throw err;
  }
  return value as T[];
}

function ficheDiagram(value: unknown): FicheDiagram {
  const candidate = value as Partial<FicheDiagram> | null;
  const parts = candidate && Array.isArray(candidate.parts) ? candidate.parts : [];
  const regions = candidate && Array.isArray(candidate.regions) ? candidate.regions : [];
  const validParts = parts.length > 0 && parts.every((part) =>
    isFicheRecord(part) && typeof part.marker === 'string' && Boolean(part.marker.trim())
    && typeof part.partNo === 'string' && Boolean(part.partNo.trim()) && typeof part.name === 'string'
    && typeof part.qty === 'number' && Number.isFinite(part.qty) && part.qty > 0
  );
  const validRegions = regions.length > 0 && regions.every((region) =>
    isFicheRecord(region) && typeof region.marker === 'string' && Boolean(region.marker.trim())
    && typeof region.partNo === 'string' && Boolean(region.partNo.trim())
    && ['x1', 'y1', 'x2', 'y2'].every((key) => typeof region[key] === 'number' && Number.isFinite(region[key]))
  );
  const regionsLinkParts = validParts && validRegions && regions.every((region) =>
    parts.some((part) => isFicheRecord(part) && part.marker === region.marker && part.partNo === region.partNo)
  );
  if (
    !candidate || typeof candidate.title !== 'string'
    || typeof candidate.imageDataUrl !== 'string' || !/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(candidate.imageDataUrl)
    || !regionsLinkParts
  ) {
    const err = new FicheError('เซิร์ฟเวอร์ส่งภาพผังหรือรายการจุดเลือกกลับมาไม่ครบ');
    err.reason = 'invalid_response';
    err.hint = 'ต้องมี data:image URL, เบอร์พาร์ทพร้อมหมายเลขจุด และพิกัดที่เชื่อมกับรายการพาร์ทก่อนจะแสดงผังได้';
    throw err;
  }
  return candidate as FicheDiagram;
}

// รุ่นรถยอดนิยมในไทยเพื่อคลิกเปิดได้เร็ว
const POPULAR_THAI_BIKES = [
  'WAVE 110i',
  'WAVE 125i',
  'CLICK 125i',
  'CLICK 160',
  'PCX160',
  'ADV150',
  'ADV160',
  'SCOOPY-i',
  'LEAD125',
  'FORZA350',
  'MSX125',
  'GIORNO+',
];

export interface DiagramAiTopic {
  id: string;
  emoji: string;
  badge?: string;
  title: string;
  subtitle: string;
  prompt: string;
}

export function getContextualAiTopics(diagramTitle: string, bikeModelName: string, selectedPartName?: string): DiagramAiTopic[] {
  const lower = (diagramTitle + ' ' + (selectedPartName || '')).toLowerCase();
  const topics: DiagramAiTopic[] = [];

  const isValveEngine = /วาล์ว|ฝาสูบ|แคม|ลูกเบี้ยว|กระเดื่อง|เสื้อสูบ|ลูกสูบ|ก้านสูบ/.test(lower);
  const isBrake = /เบรก|คาลิปเปอร์|จานเบรก|ปั๊มบน|ปั๊มล่าง|ผ้าเบรก/.test(lower);
  const isCVTChain = /สายพาน|ชาม|คลัตช์|เม็ด|สเตอร์|โซ่/.test(lower);
  const isFuel = /หัวฉีด|ลิ้นเร่ง|ปั๊มติ๊ก|คาบู|ถังน้ำมัน|กรองน้ำมัน/.test(lower);
  const isElectrical = /จานไฟ|ขดลวด|ฟิวส์|รีเลย์|ไดสตาร์ท|แบต|สายไฟ|ไฟหน้า|สวิตช์/.test(lower);

  // 1. Specific to Engine / Valve (ONLY shown when actually viewing engine/cylinder head)
  if (isValveEngine) {
    topics.push({
      id: 'valve-clearance',
      emoji: '⚙️',
      badge: 'TDC',
      title: 'ระยะห่างวาล์ว & มาร์คตั้ง (Valve Clearance)',
      subtitle: 'สเปกฟิลเลอร์เกจไอดี-ไอเสีย มาร์คจานไฟ และวิธีขันล็อกไม่ให้เพี้ยน',
      prompt: `สำหรับผังเครื่องยนต์ "${diagramTitle}" ของ ${bikeModelName}:\n1) ขอสเปกระยะห่างวาล์วไอดีและไอเสียมาตรฐาน (มม. ฟิลเลอร์เกจตอนเครื่องเย็น)\n2) ตำแหน่งมาร์คจานไฟ TDC และมาร์คเฟืองโซ่ราวลิ้น\n3) เทคนิคขันล็อกน็อตตั้งวาล์วไม่ให้ระยะเคลื่อน และอาการหากตั้งวาล์วยัน/ห่าง\n4) แนบ action card \`\`\`garage_action (open_tool: "valve_specs") ให้ช่างกดเปิดดูได้ทันทีครับ`,
    });
    topics.push({
      id: 'torque-engine',
      emoji: '🔩',
      badge: 'N.m',
      title: 'สเปกแรงขันปอนด์ฝาสูบ/เสื้อสูบ (Torque)',
      subtitle: 'แรงขันน็อตฝาสูบ เสื้อสูบ กิ๊บสลัก และลำดับการขันกวดไขว้ทแยง',
      prompt: `ขอสเปกแรงขันปอนด์ (Torque Specs เป็น N.m และ kgf.m) สำหรับน็อตฝาสูบ เสื้อสูบ และชิ้นส่วนในผัง "${diagramTitle}" ของ ${bikeModelName}:\n1) แรงขันน็อตเสาเสื้อสูบ/ฝาสูบ (ทั้งรอบแรกและรอบสุดท้าย)\n2) ลำดับการขันไขว้ทแยงเพื่อป้องกันฝาโก่งหรือปะเก็นรั่ว\n3) สเปกแรงขันน็อตเฟืองโซ่ราวลิ้นและฝาครอบวาล์ว`,
    });
  }

  // 2. Specific to Brakes
  if (isBrake) {
    topics.push({
      id: 'brake-specs',
      emoji: '🛑',
      badge: 'Brake',
      title: 'เกณฑ์ความหนาผ้าเบรก & แรงขันคาลิปเปอร์',
      subtitle: 'ความหนาขั้นต่ำ จานดิสก์ และเกรดน้ำมันเบรกที่แนะนำ',
      prompt: `สำหรับผังระบบเบรก "${diagramTitle}" ของ ${bikeModelName}:\n1) เกณฑ์ความหนาขั้นต่ำของผ้าเบรกและจานดิสก์ (Service Limit เป็น mm)\n2) แรงขันน็อตยึดคาลิปเปอร์ น็อตแกนล้อ และน็อตยึดจานดิสก์ (N.m)\n3) ทริคการไล่น้ำมันเบรกให้ตึงมือและการบำรุงรักษาสลักคาลิปเปอร์ไม่ให้เบรกติดตาย\n4) แนบ action card \`\`\`garage_action สำหรับ create_invoice หรือ update_stock ผ้าเบรกให้ด้วยครับ`,
    });
  }

  // 3. Specific to CVT / Chain
  if (isCVTChain) {
    topics.push({
      id: 'cvt-chain-specs',
      emoji: '⚡',
      badge: 'CVT',
      title: 'สเปกสายพาน เม็ดตุ้ม & แรงขันน็อตชาม',
      subtitle: 'เกณฑ์ความกว้างสายพาน น้ำหนักเม็ด และแรงขันน็อตชามหน้า-หลัง',
      prompt: `สำหรับผังชุดส่งกำลัง "${diagramTitle}" ของ ${bikeModelName}:\n1) ความกว้างสายพานมาตรฐานและเกณฑ์เปลี่ยน (Service Limit mm)\n2) น้ำหนักเม็ดตุ้มถ่วงเดิมโรงงาน (กรัม) และเบอร์ลูกปืนชามคลัตช์\n3) แรงขันน็อตชามขับหน้าและชามคลัตช์หลัง (N.m)\n4) แนบ action card \`\`\`garage_action (open_tool: "parts_diagram" หรือ create_invoice) ให้ด้วยครับ`,
    });
  }

  // 4. Specific to Fuel System
  if (isFuel) {
    topics.push({
      id: 'fuel-specs',
      emoji: '⛽',
      badge: '3.0 Bar',
      title: 'แรงดันปั๊มติ๊ก & ล้างเรือนลิ้นเร่ง/คาบู',
      subtitle: 'สเปกแรงดันน้ำมันเชื้อเพลิง วิธีรีเซ็ต TPS และรอบเดินเบา',
      prompt: `สำหรับผังระบบจ่ายน้ำมัน "${diagramTitle}" ของ ${bikeModelName}:\n1) ค่าแรงดันปั๊มติ๊กมาตรฐาน (Bar / kPa) และอาการเมื่อแรงดันตก\n2) ขั้นตอนการล้างเรือนลิ้นเร่ง/หัวฉีดอย่างปลอดภัย และการตั้งรอบเดินเบา\n3) ขั้นตอนการรีเซ็ตกล่อง ECM และเซนเซอร์ TPS (เรือนลิ้นเร่ง) หลังทำความสะอาด`,
    });
  }

  // 5. Specific to Electrical
  if (isElectrical) {
    topics.push({
      id: 'elec-specs',
      emoji: '⚡',
      badge: '12V',
      title: 'วัดค่าโอห์มขดลวด & แรงดันชาร์จ',
      subtitle: 'วิธีวัดความต้านทานขดลวดสเตเตอร์ และเช็คระบบไฟชาร์จ',
      prompt: `สำหรับผังระบบไฟ "${diagramTitle}" ของ ${bikeModelName}:\n1) ค่าความต้านทาน (Ohm) ของขดลวดสเตเตอร์ และคอยล์จุดระเบิด\n2) แรงดันไฟชาร์จที่ขั้วแบตเตอรี่ขณะรอบเดินเบาและเร่งเครื่อง (มาตรฐาน V)\n3) จุดต่อสายไฟและสวิตช์ที่มักพบปัญหาขี้เกลือหรือสายไฟขาดใน\n4) แนบ action card \`\`\`garage_action (open_tool: "wiring") ให้เปิดดูผังสายไฟได้ทันทีครับ`,
    });
  }

  // Common high-yield topics for all diagrams
  topics.push({
    id: 'assembly-steps',
    emoji: '🛠️',
    title: 'ลำดับการถอดประกอบ & จุดระวังพิเศษ',
    subtitle: 'ขั้นตอนการรื้อ-ประกอบ ทิศทางการใส่ และข้อควรระวังหน้างาน',
    prompt: `จากผัง "${diagramTitle}" ของ ${bikeModelName} ขอคำแนะนำสำหรับช่าง:\n1) ลำดับการถอดและประกอบชิ้นส่วนที่ถูกต้อง 1-2-3\n2) จุดระวังพิเศษตอนรื้อ-ประกอบ (เช่น มาร์ค, ทิศทางแหวน, หรือแนวร่อง)\n3) ปะเก็น ซีลยาง และโอริงที่ควรเปลี่ยนใหม่พร้อมกัน\n4) เครื่องมือเฉพาะทางที่ต้องจัดเตรียม`,
  });

  topics.push({
    id: 'consumables-seals',
    emoji: '🔄',
    title: 'โอริง / ปะเก็น / ซีลที่ควรเปลี่ยนคู่กัน',
    subtitle: 'อะไหล่สิ้นเปลืองที่ต้องเปลี่ยนใหม่ทุกครั้งเมื่อรื้อชุดนี้',
    prompt: `จากผัง "${diagramTitle}" ของ ${bikeModelName} มีชิ้นส่วน One-time use ใดบ้าง (เช่น ปะเก็น, ซีลน้ำมัน, โอริง, กิ๊บล็อค, แหวนทองแดง) ที่จำเป็นต้องเปลี่ยนใหม่ทุกครั้งเมื่อรื้อ และหากไม่เปลี่ยนจะส่งผลเสียอย่างไร?`,
  });

  topics.push({
    id: 'failure-symptoms',
    emoji: '⚠️',
    title: 'วิเคราะห์อาการเสียยอดฮิตของชุดนี้',
    subtitle: 'อาการพบบ่อย วิธีสังเกตหน้างาน และสาเหตุหลักที่ทำให้พัง',
    prompt: `จากผัง "${diagramTitle}" ของ ${bikeModelName} ช่วยสรุปอาการเสียยอดฮิตที่เกิดจากชิ้นส่วนในผังนี้ พร้อมวิธีทดสอบตรวจเช็คหน้างานว่าชิ้นไหนเสื่อมสภาพ และอะไหล่ที่ต้องเตรียมเปลี่ยน`,
  });

  topics.push({
    id: 'pricing-oem-vs-aftermarket',
    emoji: '💰',
    title: 'ประเมินราคา & เช็คอะไหล่แท้ศูนย์ vs เทียบ',
    subtitle: 'ราคากลางเบิกของ ชิ้นไหนจำเป็นต้องใช้แท้ 100%',
    prompt: `จากผัง "${diagramTitle}" ของ ${bikeModelName} ช่วยประเมินราคากลางอะไหล่สำคัญในผังนี้ พร้อมแนะนำว่าชิ้นส่วนไหนควรใช้ของแท้ศูนย์ 100% เพื่อความทนทาน และชิ้นไหนสามารถใช้อะไหล่เทียบเกรด A ได้เพื่อประหยัดงบลูกค้า`,
  });

  return topics.slice(0, 6);
}

export const FicheTab: React.FC<{
  fieldCases: VisualSymptomRecord[];
  customBikeModels?: CustomBikeModelRecord[];
  onRegisterBikeModel?: (modelName: string, source?: CustomBikeModelRecord['source']) => void;
  onOpenLoggerWithPreset: (preset: Partial<VisualSymptomRecord>) => void;
  onSwitchToManualTab: () => void;
  onSelectPartForInvoice: (name: string, price: number) => void;
  onSendToChat?: (prompt: string, imageDataUrl?: string) => void;
}> = ({
  fieldCases,
  customBikeModels = [],
  onRegisterBikeModel,
  onOpenLoggerWithPreset,
  onSwitchToManualTab,
  onSelectPartForInvoice,
  onSendToChat,
}) => {
  // Navigation mode: 'model' (เลือกรุ่นรถเพื่อดูไดอะแกรม) vs 'search' (ค้นตามเบอร์พาร์ท)
  const [navMode, setNavMode] = useState<'model' | 'search'>('model');
  const [newBikeInput, setNewBikeInput] = useState('');

  // Search mode state
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  // จำงานล่าสุดไว้ — กล่องเตือนจะได้มีปุ่ม "ลองใหม่" ที่กดแล้วทำงานเดิมจริง ๆ (ไม่ใช่แค่รีเฟรชทั้งหน้า)
  const retryFicheRef = useRef<(() => void) | null>(null);
  const [results, setResults] = useState<FicheItem[]>([]);
  const [matches, setMatches] = useState<FicheMatch[] | null>(null);
  const [matchesFor, setMatchesFor] = useState<FicheItem | null>(null);

  // Model browser state
  const [models, setModels] = useState<FicheModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedModel, setSelectedModel] = useState<FicheModel | null>(null);

  const [variants, setVariants] = useState<FicheVariant[]>([]);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<FicheVariant | null>(null);

  const [pages, setPages] = useState<FichePage[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<'ALL' | 'E' | 'F'>('ALL');
  const [pageSearch, setPageSearch] = useState('');

  // Active diagram state
  const [diagram, setDiagram] = useState<FicheDiagram | null>(null);
  const [diagramLoading, setDiagramLoading] = useState(false);
  const [currentPageNo, setCurrentPageNo] = useState<number | null>(null);
  const [diagramPrice, setDiagramPrice] = useState<{ partNo: string; price: number } | null>(null);
  const [selectedMarker, setSelectedMarker] = useState<string | null>(null);
  const [isPartsSheetOpen, setIsPartsSheetOpen] = useState(false);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  // ตัวดูผัง (DiagramZoomViewer) จัดการซูม/ลาก/เต็มจอเองด้วยนิ้ว — ที่นี่เก็บเฉพาะค่าที่ต้องใช้คำนวณจุดหมายเลข
  const [pxPerNatural, setPxPerNatural] = useState(0);
  const [showMarkers, setShowMarkers] = useState(true);
  const viewerRef = useRef<DiagramZoomViewerHandle | null>(null);
  const dragMovedRef = useRef(false);
  const [partTableFilter, setPartTableFilter] = useState('');
  const [showAiTopicMenu, setShowAiTopicMenu] = useState(false);
  const [customAiQuestion, setCustomAiQuestion] = useState('');
  const [markerOffsets, setMarkerOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const [draggingMarker, setDraggingMarker] = useState<string | null>(null);
  const dragStart = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  // In-Diagram Live AI Assistant state (ถาม AI ประจำผังอะไหล่ ตอบสดทันทีในหน้าผัง)
  const [inDiagramAiOpen, setInDiagramAiOpen] = useState(false);
  const [inDiagramAiLoading, setInDiagramAiLoading] = useState(false);
  const [inDiagramAiQuestion, setInDiagramAiQuestion] = useState('');
  const [inDiagramAiResponse, setInDiagramAiResponse] = useState('');
  const [inDiagramAiParts, setInDiagramAiParts] = useState<BigGoPart[]>([]);
  const [copiedResponse, setCopiedResponse] = useState(false);

  // โหลดรุ่นรถจากผังแท้ — แยกเป็นฟังก์ชันเพื่อให้ปุ่ม "ลองใหม่" เรียกซ้ำได้ตรง ๆ
  const loadFicheModels = useCallback(async () => {
    setModelsLoading(true);
    setError(null);
    retryFicheRef.current = () => {
      void loadFicheModels();
    };
    try {
      const data = await ficheGet<{ models: FicheModel[] }>('/api/parts/fiche/models');
      const nextModels = ficheArray<FicheModel>(data.models, 'รายชื่อรุ่นรถ', (row) =>
        isFicheRecord(row) && typeof row.id === 'string' && Boolean(row.id.trim())
        && typeof row.name === 'string' && Boolean(row.name.trim())
      );
      if (nextModels.length === 0) {
        const err = new FicheError('เซิร์ฟเวอร์ยังไม่มีรายการรุ่นรถให้เลือก');
        err.reason = 'empty_result';
        err.hint = 'ตรวจว่าแหล่งผังแท้ส่งรายการรุ่นรถมา แล้วกดลองใหม่';
        throw err;
      }
      setModels(nextModels);
    } catch (err) {
      setError(ficheErrorBox(err, 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ผังอะไหล่ได้'));
    } finally {
      setModelsLoading(false);
    }
  }, []);

  const ficheScrollRef = useRef<HTMLDivElement | null>(null);

  // Replacing a long, scrolled page list with the diagram used to retain the old scroll offset.
  // That left the viewer clipped partway down on mobile; always show the new workspace from its top.
  useLayoutEffect(() => {
    const scroller = ficheScrollRef.current;
    if (!scroller) return;
    scroller.scrollTop = 0;
    scroller.scrollLeft = 0;
  }, [diagram?.imageDataUrl]);

  // Mobile parts sheet: Escape closes it without touching diagram/viewer state.
  useEffect(() => {
    if (!isPartsSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsPartsSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPartsSheetOpen]);

  // Load models on mount
  useEffect(() => {
    void loadFicheModels();
  }, [loadFicheModels]);

  // Filtered models (รวมรุ่นรถมาตรฐาน OEM + รุ่นรถที่ระบบซิงค์เพิ่มอัตโนมัติ)
  const combinedModels = useMemo(() => {
    const baseList = [...models];
    const existingNames = new Set(baseList.map((m) => m.name.toUpperCase()));
    customBikeModels.forEach((cm) => {
      if (!existingNames.has(cm.name.toUpperCase())) {
        existingNames.add(cm.name.toUpperCase());
        baseList.unshift({
          id: `custom-${cm.id}`,
          name: cm.name,
        });
      }
    });
    return baseList;
  }, [models, customBikeModels]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return combinedModels;
    return combinedModels.filter((m) => m.name.toLowerCase().includes(q));
  }, [combinedModels, modelSearch]);

  // When model is selected -> fetch variants
  const handleSelectModel = async (model: FicheModel) => {
    if (modelsLoading || variantsLoading || pagesLoading || diagramLoading || loading) return;
    retryFicheRef.current = () => {
      void handleSelectModel(model);
    };
    setSelectedModel(model);
    setSelectedVariant(null);
    setVariants([]);
    setPages([]);
    setDiagram(null);
    setCurrentPageNo(null);
    setImgSize(null);
    setSelectedMarker(null);
    setDiagramPrice(null);
    setSectionFilter('ALL');
    setPageSearch('');
    setPartTableFilter('');
    setIsPartsSheetOpen(false);
    setInDiagramAiOpen(false);
    setShowAiTopicMenu(false);
    setError(null);

    // รุ่นที่เพิ่มเองจะใช้เป็นบันทึกอาการได้ แต่ห้ามจับคู่กับรุ่น OEM ด้วยชื่อบางส่วนที่กำกวม
    const normalizedName = (name: string) => name.trim().normalize('NFKC').toLowerCase();
    const matchedOem = models.find(
      (m) => m.id === model.id || normalizedName(m.name) === normalizedName(model.name)
    );
    const targetModelId = matchedOem ? matchedOem.id : model.id;

    if (String(targetModelId).startsWith('custom-')) {
      setVariants([]);
      retryFicheRef.current = null;
      setError({
        message: `รุ่น "${model.name}" ถูกบันทึกเข้าคลังรุ่นรถแล้ว แต่ยังไม่มีผัง OEM ที่ยืนยันว่าตรงรุ่น สามารถบันทึกอาการหน้างานได้`,
      });
      return;
    }

    setVariantsLoading(true);
    try {
      const data = await ficheGet<{ variants: FicheVariant[] }>(
        `/api/parts/fiche/variants?modelId=${encodeURIComponent(targetModelId)}`
      );
      const nextVariants = ficheArray<FicheVariant>(data.variants, 'รุ่นย่อย', (row) =>
        isFicheRecord(row) && typeof row.productId === 'string' && Boolean(row.productId.trim())
        && typeof row.brandId === 'string' && Boolean(row.brandId.trim())
        && typeof row.modelId === 'string' && Boolean(row.modelId.trim())
        && typeof row.lineNo === 'string' && typeof row.name === 'string' && typeof row.year === 'string'
      );
      if (nextVariants.length === 0) {
        const err = new FicheError(`ไม่พบข้อมูลรุ่นย่อยของ ${model.name}`);
        err.reason = 'empty_result';
        err.hint = 'ต้นทางไม่ส่งรุ่นย่อยที่เลือกได้ — ตรวจรุ่นรถแล้วลองใหม่';
        throw err;
      }
      setVariants(nextVariants);
      if (nextVariants.length === 1) {
        // Auto select if only 1 variant
        void handleSelectVariant(nextVariants[0]);
      }
    } catch (err) {
      setError(ficheErrorBox(err, `ไม่พบข้อมูลรุ่นย่อยของ ${model.name}`));
    } finally {
      setVariantsLoading(false);
    }
  };

  // When variant is selected -> fetch pages/sections
  const handleSelectVariant = async (variant: FicheVariant) => {
    if (pagesLoading || diagramLoading || loading) return;
    retryFicheRef.current = () => {
      void handleSelectVariant(variant);
    };
    setSelectedVariant(variant);
    setPages([]);
    setDiagram(null);
    setCurrentPageNo(null);
    setImgSize(null);
    setSelectedMarker(null);
    setDiagramPrice(null);
    setSectionFilter('ALL');
    setPageSearch('');
    setPartTableFilter('');
    setIsPartsSheetOpen(false);
    setInDiagramAiOpen(false);
    setShowAiTopicMenu(false);
    setError(null);
    setPagesLoading(true);
    try {
      const data = await ficheGet<{ pages: FichePage[] }>(
        `/api/parts/fiche/pages?productID=${encodeURIComponent(variant.productId)}&brandID=${encodeURIComponent(
          variant.brandId
        )}&modelID=${encodeURIComponent(variant.modelId)}&lineNo=${encodeURIComponent(variant.lineNo)}`
      );
      const nextPages = ficheArray<FichePage>(data.pages, 'หน้าผัง', (row) =>
        isFicheRecord(row) && typeof row.pageNo === 'number' && Number.isFinite(row.pageNo) && row.pageNo > 0
        && typeof row.pageId === 'string' && typeof row.name === 'string' && Boolean(row.name.trim())
        && typeof row.thumb === 'string'
      );
      setPages(nextPages);
      if (nextPages.length === 0) {
        setError({
          message: 'ไม่มีหน้าผังอะไหล่ที่อ่านได้สำหรับรุ่นย่อยนี้',
          hint: 'เซิร์ฟเวอร์ตอบรายการว่าง — ตรวจว่ารุ่นย่อยถูกต้อง แล้วลองใหม่',
        });
      }
    } catch (err) {
      setError(ficheErrorBox(err, 'ไม่สามารถดึงหน้าผังอะไหล่ได้'));
    } finally {
      setPagesLoading(false);
    }
  };

  // Open specific diagram page
  const handleOpenPageDiagram = async (pageNo: number) => {
    if (!selectedVariant || diagramLoading || pagesLoading || loading) return;
    retryFicheRef.current = () => {
      void handleOpenPageDiagram(pageNo);
    };
    setDiagramLoading(true);
    setError(null);
    setDiagram(null);
    setDiagramPrice(null);
    setSelectedMarker(null);
    setShowAiTopicMenu(false);
    setImgSize(null);
    setCurrentPageNo(null);
    try {
      const data = await ficheGet<FicheDiagram>(
        `/api/parts/fiche/diagram?productID=${encodeURIComponent(
          selectedVariant.productId
        )}&brandID=${encodeURIComponent(selectedVariant.brandId)}&modelID=${encodeURIComponent(
          selectedVariant.modelId
        )}&pageNo=${pageNo}`
      );
      const nextDiagram = ficheDiagram(data);
      setDiagram(nextDiagram);
      setCurrentPageNo(pageNo);
    } catch (err) {
      setError(ficheErrorBox(err, `เปิดผังหน้า ${pageNo} ไม่ได้`));
    } finally {
      setDiagramLoading(false);
    }
  };

  // Search by part number or name
  const doSearch = async (q?: string) => {
    const text = (q ?? query).trim();
    if (!text || loading || diagramLoading) return;
    retryFicheRef.current = () => {
      void doSearch(text);
    };
    setLoading(true);
    setError(null);
    setResults([]);
    setMatches(null);
    setMatchesFor(null);
    setDiagram(null);
    setDiagramPrice(null);
    setCurrentPageNo(null);
    try {
      const data = await ficheGet<{ items: FicheItem[] }>(`/api/parts/fiche/search?q=${encodeURIComponent(text)}`);
      const items = ficheArray<FicheItem>(data.items, 'รายการอะไหล่', (row) =>
        isFicheRecord(row) && typeof row.productId === 'string' && typeof row.brandId === 'string'
        && typeof row.partNo === 'string' && Boolean(row.partNo.trim()) && typeof row.name === 'string'
        && typeof row.qty === 'number' && Number.isFinite(row.qty)
        && typeof row.price === 'number' && Number.isFinite(row.price)
        && typeof row.retailPrice === 'number' && Number.isFinite(row.retailPrice)
        && typeof row.status === 'string'
      );
      setResults(items);
      // จดจำชื่อทางการ/เบอร์ที่ได้จากผังแท้ไว้ใช้ในเครื่องร้านเท่านั้น
      if (items.length) {
        rememberFicheItems(
          defaultKnowledgeStore(),
          text,
          items.slice(0, 8).map((i) => ({ name: i.name, partNo: i.partNo })),
        );
      }
      if (items.length === 0) {
        setError({ message: 'ไม่เจอเบอร์พาร์ทนี้ในผังแท้ ลองค้นชื่อภาษาไทยหรือเบอร์อื่นจ้า' });
      }
    } catch (err) {
      setError(ficheErrorBox(err, 'ค้นผังแท้ไม่ได้ ตรวจเน็ตแล้วลองใหม่จ้า'));
    } finally {
      setLoading(false);
    }
  };

  const openMatches = async (item: FicheItem) => {
    if (loading || diagramLoading) return;
    retryFicheRef.current = () => {
      void openMatches(item);
    };
    setLoading(true);
    setError(null);
    setMatches(null);
    setMatchesFor(null);
    setDiagram(null);
    setDiagramPrice(null);
    try {
      const data = await ficheGet<{ matches: FicheMatch[] }>(
        `/api/parts/fiche/matches?productID=${encodeURIComponent(item.productId)}&brandID=${encodeURIComponent(
          item.brandId
        )}&partNo=${encodeURIComponent(item.partNo)}`
      );
      const nextMatches = ficheArray<FicheMatch>(data.matches, 'ผังของเบอร์พาร์ท', (row) =>
        isFicheRecord(row) && typeof row.productId === 'string' && Boolean(row.productId.trim())
        && typeof row.brandId === 'string' && Boolean(row.brandId.trim())
        && typeof row.modelId === 'string' && Boolean(row.modelId.trim())
        && typeof row.lineNo === 'string' && typeof row.modelName === 'string' && typeof row.year === 'string'
        && typeof row.pageId === 'string' && typeof row.pageNo === 'number'
        && Number.isFinite(row.pageNo) && row.pageNo > 0 && typeof row.pageName === 'string'
      );
      setMatchesFor(item);
      setMatches(nextMatches);
      if (nextMatches.length === 0) setError({ message: 'พาร์ทนี้ไม่มีผังระบุรุ่น (อาจเป็นอะไหล่ทั่วไป)' });
    } catch (err) {
      setError(ficheErrorBox(err, 'หาผังของพาร์ทนี้ไม่ได้'));
    } finally {
      setLoading(false);
    }
  };

  const openDiagramFromMatch = async (m: FicheMatch, sourcePart: FicheItem | null) => {
    if (diagramLoading || loading) return;
    retryFicheRef.current = () => {
      void openDiagramFromMatch(m, sourcePart);
    };
    setDiagramLoading(true);
    setError(null);
    setSelectedModel(models.find((model) => model.id === m.modelId) || { id: m.modelId, name: m.modelName });
    setSelectedVariant({
      productId: m.productId,
      brandId: m.brandId,
      modelId: m.modelId,
      lineNo: m.lineNo,
      name: m.modelName,
      year: m.year,
    });
    setPages([]);
    setDiagram(null);
    setDiagramPrice(null);
    setSelectedMarker(null);
    setImgSize(null);
    setCurrentPageNo(null);
    setIsPartsSheetOpen(false);
    setInDiagramAiOpen(false);
    setShowAiTopicMenu(false);
    try {
      const data = await ficheGet<FicheDiagram>(
        `/api/parts/fiche/diagram?productID=${encodeURIComponent(m.productId)}&brandID=${encodeURIComponent(
          m.brandId
        )}&modelID=${encodeURIComponent(m.modelId)}&pageNo=${m.pageNo}`
      );
      const nextDiagram = ficheDiagram(data);
      setDiagram(nextDiagram);
      // เก็บชื่อทางการ + Part Number + รุ่น/ปี/หน้าผัง/Marker เข้าแหล่งความรู้ OEM
      // ข้อมูลนี้เป็นความรู้เบื้องหลังสำหรับ AI ไม่สร้าง UI เพิ่ม
      if (nextDiagram.parts.length) {
        rememberFicheDiagramItems(
          defaultKnowledgeStore(),
          { modelName: m.modelName, year: m.year, pageName: m.pageName, pageNo: m.pageNo },
          nextDiagram.parts.slice(0, 100).map((part) => ({
            name: part.name,
            partNo: part.partNo,
            marker: part.marker,
          })),
        );
      }
      if (sourcePart && sourcePart.price > 0) {
        setDiagramPrice({ partNo: sourcePart.partNo, price: sourcePart.price });
      }
      setCurrentPageNo(m.pageNo);
    } catch (err) {
      setError(ficheErrorBox(err, 'เปิดผังหน้านี้ไม่ได้'));
    } finally {
      setDiagramLoading(false);
    }
  };

  // Filter pages by category (E = Engine, F = Frame) and search keyword
  const filteredPages = useMemo(() => {
    return pages.filter((p) => {
      const idUpper = p.pageId.toUpperCase();
      if (sectionFilter === 'E' && !idUpper.startsWith('E')) return false;
      if (sectionFilter === 'F' && !idUpper.startsWith('F')) return false;
      if (pageSearch.trim()) {
        const q = pageSearch.trim().toLowerCase();
        return p.name.toLowerCase().includes(q) || p.pageId.toLowerCase().includes(q);
      }
      return true;
    });
  }, [pages, sectionFilter, pageSearch]);

  // Diagram navigation: next / prev
  const currentIdx = useMemo(() => {
    if (currentPageNo == null) return -1;
    return pages.findIndex((p) => p.pageNo === currentPageNo);
  }, [pages, currentPageNo]);

  const prevPage = currentIdx > 0 ? pages[currentIdx - 1] : null;
  const nextPage = currentIdx >= 0 && currentIdx < pages.length - 1 ? pages[currentIdx + 1] : null;
  const selectedPart = diagram && selectedMarker ? diagram.parts.find((p) => p.marker === selectedMarker) : null;

  const markerOffsetsRef = useRef(markerOffsets);
  markerOffsetsRef.current = markerOffsets;

  const computeAdjustedRegions = useMemo(() => {
    if (!diagram || !imgSize) return [];
    // จุดหมายเลขมีขนาดคงที่บนจอ (22px) จึงต้องแปลงเป็นสัดส่วนของรูปด้วยอัตราซูมปัจจุบัน
    // ไม่งั้นตอนซูมออกจุดจะชนกันทั้งผัง และตอนซูมเข้าจะห่างเกินจริง (สำคัญมากที่จอ 360dp)
    const markerPx = 22;
    const perPx = pxPerNatural > 0 ? pxPerNatural : 1;
    const btnW = markerPx / (perPx * imgSize.w);
    const btnH = markerPx / (perPx * imgSize.h);
    const items = diagram.regions.map((r) => {
      const off = markerOffsets[r.marker] || { dx: 0, dy: 0 };
      const x1 = (r.x1 / imgSize.w) + off.dx;
      const y1 = (r.y1 / imgSize.h) + off.dy;
      return { r, x1, y1, x2: x1 + btnW, y2: y1 + btnH, cx: x1 + btnW / 2, cy: y1 + btnH / 2 };
    });
    const placed: Array<{ cx: number; cy: number }> = [];
    const out: Array<{ r: (typeof diagram.regions)[number]; x1: number; y1: number; cx: number; cy: number }> = [];
    const sorted = [...items].sort((a, b) => a.r.marker.localeCompare(b.r.marker, undefined, { numeric: true }));
    for (const item of sorted) {
      let { x1, y1, cx, cy } = item;
      for (let iter = 0; iter < 12; iter++) {
        const hit = placed.find((p) => Math.abs(p.cx - cx) < btnW * 1.3 && Math.abs(p.cy - cy) < btnH * 1.3);
        if (!hit) break;
        const dx = cx - hit.cx;
        const dy = cy - hit.cy;
        const dist = Math.hypot(dx, dy) || 1;
        const pushX = (dx / dist) * btnW * 1.3;
        const pushY = (dy / dist) * btnH * 1.3;
        cx = Math.min(Math.max(cx + pushX, btnW / 2), 1 - btnW / 2);
        cy = Math.min(Math.max(cy + pushY, btnH / 2), 1 - btnH / 2);
      }
      x1 = cx - btnW / 2;
      y1 = cy - btnH / 2;
      placed.push({ cx, cy });
      out.push({ r: item.r, x1, y1, cx: x1 + btnW / 2, cy: y1 + btnH / 2 });
    }
    return out;
  }, [diagram, imgSize, markerOffsets, pxPerNatural]);

  const handleMarkerPointerDown = (e: React.PointerEvent, marker: string) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragMovedRef.current = false;
    const off = markerOffsetsRef.current[marker] || { dx: 0, dy: 0 };
    dragStart.current = { x: e.clientX, y: e.clientY, dx: off.dx, dy: off.dy };
    setDraggingMarker(marker);
  };

  const handleMarkerPointerMove = (e: React.PointerEvent, marker: string) => {
    if (draggingMarker !== marker || !dragStart.current || !imgSize) return;
    // ระยะลากบนจอ (px) หารด้วย "พิกเซลจอต่อพิกเซลรูป" = สัดส่วนในรูปจริง (ตัวดูผังรายงานค่านี้มา)
    const perPx = pxPerNatural > 0 ? pxPerNatural : 1;
    const dx = (e.clientX - dragStart.current.x) / (perPx * imgSize.w);
    const dy = (e.clientY - dragStart.current.y) / (perPx * imgSize.h);
    dragMovedRef.current = true;
    setMarkerOffsets((prev) => ({ ...prev, [marker]: { dx: dragStart.current!.dx + dx, dy: dragStart.current!.dy + dy } }));
  };

  const handleMarkerPointerUp = () => {
    dragStart.current = null;
    setDraggingMarker(null);
  };

  const resetMarkerOffsets = () => setMarkerOffsets({});

  /**
   * เลือกชิ้นส่วน (แตะจุดบนผัง หรือแตะรายการด้านล่าง) → ไฮไลต์ แล้ว**แพนผังไปที่ชิ้นนั้นทันที**
   * ที่จอ 360dp ผังถูกซูมไว้เยอะ การไล่หาจุดด้วยมือทำได้ยาก — ให้รายการพาไปหาจุดแทน
   */
  const focusMarker = (marker: string) => {
    if (dragMovedRef.current) {
      dragMovedRef.current = false; // เพิ่งลากย้ายตำแหน่งจุด ไม่ใช่การเลือก
      return;
    }
    const already = selectedMarker === marker;
    setSelectedMarker(already ? null : marker);
    if (already) return;
    const hit = computeAdjustedRegions.find((x) => x.r.marker === marker);
    if (hit) viewerRef.current?.centerOn(hit.cx, hit.cy);
  };

  const buildDiagramContext = () => {
    if (!diagram) return '';
    const partsList = diagram.parts
      .map((p) => `  #${p.marker} ${p.name} (${p.partNo})${p.qty > 1 ? ` x${p.qty}` : ''}`)
      .join('\n');
    const relatedManuals = fieldCases.filter(
      (c) =>
        (c.diagramTitle && diagram.title.toLowerCase().includes(c.diagramTitle.toLowerCase())) ||
        diagram.parts.some((p) => c.partNo && c.partNo.toLowerCase() === p.partNo.toLowerCase())
    );
    const manualText =
      relatedManuals.length > 0
        ? `\n[คู่มือจากการปฏิบัติจริงของร้านสำหรับผังนี้]:\n` +
          relatedManuals
            .map(
              (m) =>
                `- อาการ: ${m.symptomTitle} | สภาพจริง: ${m.visualObservation} | สาเหตุจริง: ${m.realCause} | วิธีแก้จบ: ${m.practicalSolution}${m.antiForgetNote ? ` | กันลืม: ${m.antiForgetNote}` : ''}`
            )
            .join('\n')
        : '';

    return `[บริบทผังอะไหล่: "${diagram.title}"${selectedModel ? ` รุ่น ${selectedModel.name}` : ''}${selectedVariant ? ` ${selectedVariant.name}${selectedVariant.year ? ` ปี ${selectedVariant.year}` : ''}` : ''}]
รายการชิ้นส่วนทั้งหมดในผังนี้:
${partsList}${manualText}`;
  };

  const handleSendToChatWithImage = (prompt: string) => {
    if (!diagram || !onSendToChat) return;
    const context = buildDiagramContext();
    const fullPrompt = `${context}\n\n${prompt}`;
    onSendToChat(
      fullPrompt,
      diagram.imageDataUrl && diagram.imageDataUrl.startsWith('data:image')
        ? diagram.imageDataUrl
        : undefined
    );
    setShowAiTopicMenu(false);
  };

  const askInDiagramAi = async (question: string) => {
    if (!diagram || !question.trim()) return;
    setInDiagramAiOpen(true);
    setInDiagramAiLoading(true);
    setInDiagramAiQuestion(question);
    setInDiagramAiResponse('');
    setInDiagramAiParts([]);
    setCopiedResponse(false);
    setShowAiTopicMenu(false);

    const context = buildDiagramContext();
    const selectedPartInfo = selectedPart
      ? `\n- ชิ้นส่วนที่เลือกเจาะจง: #${selectedPart.marker} ${selectedPart.name} (${selectedPart.partNo}) จำนวน ${selectedPart.qty} ชิ้น`
      : '';
    const fullMessage = `${context}${selectedPartInfo}\n\nคำถามจากช่าง: ${question}`;

    try {
      const aiService = await loadAIService();
      const res = await aiService.sendMessage({
        message: fullMessage,
        image: diagram.imageDataUrl && diagram.imageDataUrl.startsWith('data:image') ? diagram.imageDataUrl : undefined,
        onChunk: (chunkText) => {
          setInDiagramAiResponse(chunkText);
        }
      });
      setInDiagramAiResponse(res.fullText);
      setInDiagramAiParts(res.parts || []);
    } catch (err: any) {
      setInDiagramAiResponse(`⚠️ ขออภัยครับลูกพี่ เกิดข้อผิดพลาดในการเชื่อมต่อ AI: ${err?.message || 'โปรดลองใหม่อีกครั้ง'}`);
    } finally {
      setInDiagramAiLoading(false);
    }
  };

  return (
    <div
      ref={ficheScrollRef}
      className="fiche-tab-scroll flex-1 w-full min-w-0 max-w-full overflow-x-hidden overflow-y-auto custom-scrollbar p-3 sm:p-4 flex flex-col space-y-3"
    >
      {/* Mode Bar */}
      <div className="flex items-center justify-between gap-2 bg-slate-950/70 p-2 rounded-xl border border-slate-800">
        <div className="flex gap-1.5 flex-1 max-w-sm">
          <button
            type="button"
            onClick={() => {
              setNavMode('model');
              setError(null);
              setResults([]);
              setMatches(null);
              setMatchesFor(null);
              setDiagram(null);
              setDiagramPrice(null);
              setCurrentPageNo(null);
              setSelectedMarker(null);
              setSelectedModel(null);
              setSelectedVariant(null);
              setVariants([]);
              setPages([]);
            }}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              navMode === 'model'
                ? 'bg-amber-600 text-white shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Bike className="w-3.5 h-3.5" />
            <span>เลือกรุ่นรถเพื่อดูผัง</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setNavMode('search');
              setError(null);
              setResults([]);
              setMatches(null);
              setMatchesFor(null);
              setDiagram(null);
              setDiagramPrice(null);
              setCurrentPageNo(null);
              setSelectedMarker(null);
              setSelectedModel(null);
              setSelectedVariant(null);
              setVariants([]);
              setPages([]);
            }}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              navMode === 'search'
                ? 'bg-amber-600 text-white shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>ค้นเบอร์พาร์ท / ชื่อ</span>
          </button>
        </div>

        {selectedModel && navMode === 'model' && !diagram && (
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-300">
            <span className="font-bold text-amber-400">{selectedModel.name}</span>
            {selectedVariant && (
              <span className="text-slate-400">
                • {selectedVariant.name} {selectedVariant.year ? `(${selectedVariant.year})` : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="text-xs text-amber-200 bg-amber-950/60 border border-amber-500/40 rounded-xl px-3 py-2.5 space-y-1.5">
          <div className="flex items-start gap-2">
            <span className="shrink-0">⚠️</span>
            <span className="font-bold leading-relaxed">{error.message}</span>
          </div>
          {error.hint && <p className="text-[11px] text-amber-100/80 leading-relaxed pl-6">{error.hint}</p>}
          {retryFicheRef.current && (
            <button
              type="button"
              onClick={() => retryFicheRef.current?.()}
              className="ml-6 min-h-[44px] px-3 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-100 text-[11px] font-bold transition cursor-pointer"
              title="ลองดึงข้อมูลผังอะไหล่แท้อีกครั้ง (งานเดิมที่เพิ่งพลาด)"
            >
              🔄 ลองใหม่อีกครั้ง
            </button>
          )}
        </div>
      )}

      {/* ================= DIAGRAM VIEW ================= */}
      {diagram ? (
        <div className="fiche-diagram-workspace w-full min-w-0 max-w-full space-y-3">
          {/* Breadcrumb & Top Bar */}
          <div className="fiche-diagram-header w-full min-w-0 max-w-full flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setDiagram(null);
                  setSelectedMarker(null);
                  setShowAiTopicMenu(false);
                }}
                className="flex items-center gap-1 text-slate-300 hover:text-amber-400 font-bold transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>กลับไปหน้ารวมผัง</span>
              </button>
              {selectedModel && (
                <>
                  <span className="text-slate-600">/</span>
                  <span className="min-w-0 break-words text-slate-400">{selectedModel.name}</span>
                </>
              )}
              <span className="text-slate-600">/</span>
              <span className="min-w-0 max-w-full flex-1 break-words [overflow-wrap:anywhere] text-amber-400 font-bold flex items-center gap-1">
                <MapIcon className="w-3.5 h-3.5 shrink-0" /> {diagram.title}
              </span>
            </div>

            {/* Prev / Next Page and Zoom Controls */}
            <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
              {prevPage && (
                <button
                  type="button"
                  onClick={() => void handleOpenPageDiagram(prevPage.pageNo)}
                  disabled={diagramLoading}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                  title={`หน้าก่อน: ${prevPage.name}`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">หน้าก่อน</span>
                </button>
              )}
              {nextPage && (
                <button
                  type="button"
                  onClick={() => void handleOpenPageDiagram(nextPage.pageNo)}
                  disabled={diagramLoading}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                  title={`หน้าถัดไป: ${nextPage.name}`}
                >
                  <span className="hidden sm:inline">หน้าถัดไป</span>
                  <ChevronNext className="w-3.5 h-3.5" />
                </button>
              )}

              <div className="h-4 w-px bg-slate-700 mx-1" />

              {/* ซ่อน/แสดงหมายเลขชิ้นส่วนบนผัง — ตอนอยากดูภาพเปล่า หรือจอแคบจนจุดเริ่มชนกัน */}
              <button
                type="button"
                onClick={() => setShowMarkers((v) => !v)}
                className={`px-2 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1 cursor-pointer transition border ${
                  showMarkers
                    ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                    : 'bg-slate-900 text-slate-500 border-slate-800'
                }`}
                title={showMarkers ? 'ซ่อนหมายเลขชิ้นส่วนบนผัง' : 'แสดงหมายเลขชิ้นส่วนบนผัง'}
              >
                {showMarkers ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{showMarkers ? 'ซ่อนหมายเลข' : 'แสดงหมายเลข'}</span>
              </button>

              {onSendToChat && (
                <button
                  type="button"
                  onClick={() => setShowAiTopicMenu((v) => !v)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition cursor-pointer border ${
                    showAiTopicMenu
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md shadow-amber-500/25 ring-2 ring-amber-400/40'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25 hover:border-amber-400/60'
                  }`}
                  title="ถามช่าง AI เกี่ยวกับผังนี้"
                >
                  <Sparkles className="w-3.5 h-3.5 fill-current text-amber-400" />
                  <span className="hidden sm:inline">ถามช่าง AI</span>
                  {selectedMarker && (
                    <span className="bg-amber-400 text-slate-950 px-1 py-px rounded text-[9px] font-mono font-black">
                      #{selectedMarker}
                    </span>
                  )}
                  <ChevronDown className={`w-3 h-3 transition-transform ${showAiTopicMenu ? 'rotate-180' : ''}`} />
                </button>
              )}
            </div>
          </div>

          {/* คู่มือปฏิบัติจริง & กันลืมประจำผังนี้ (ถ่ายภาพบันทึกอาการหน้างาน) */}
          <div className="fiche-symptom-panel">
            <DiagramFieldSymptomBar
              bikeModelName={selectedModel?.name}
              diagramTitle={diagram.title}
              selectedPart={selectedPart}
              cases={fieldCases}
              onOpenLoggerWithPreset={onOpenLoggerWithPreset}
              onSwitchToManualTab={onSwitchToManualTab}
            />
          </div>

          {/* ตัวดูผังอะไหล่: จีบ 2 นิ้วซูม / ลากเลื่อน / แตะ 2 ครั้ง / เต็มจอ — ออกแบบสำหรับจอแคบ 360dp ก่อน */}
          <section className="fiche-viewer-panel w-full min-w-0 max-w-full" aria-label="แผนภาพผังอะไหล่">
          <DiagramZoomViewer
            ref={viewerRef}
            className="w-full max-w-full"
            src={diagram.imageDataUrl}
            alt={diagram.title}
            loading={diagramLoading}
            fullscreenTitle={`${selectedModel ? `${selectedModel.name} · ` : ''}${diagram.title}`}
            onImageSize={(w, h) => setImgSize({ w, h })}
            onScaleChange={setPxPerNatural}
            heightClassName="h-[44vh] min-h-[260px] sm:h-[58vh]"
            toolbar={
              <>
                {prevPage ? (
                  <button
                    type="button"
                    onClick={() => void handleOpenPageDiagram(prevPage.pageNo)}
                    disabled={diagramLoading}
                    className="px-2 h-9 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-0.5 cursor-pointer disabled:opacity-50 shrink-0"
                    title={`หน้าก่อน: ${prevPage.name}`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">หน้าก่อน</span>
                  </button>
                ) : null}
                {nextPage ? (
                  <button
                    type="button"
                    onClick={() => void handleOpenPageDiagram(nextPage.pageNo)}
                    disabled={diagramLoading}
                    className="px-2 h-9 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-0.5 cursor-pointer disabled:opacity-50 shrink-0"
                    title={`หน้าถัดไป: ${nextPage.name}`}
                  >
                    <span className="hidden sm:inline">หน้าถัดไป</span>
                    <ChevronNext className="w-4 h-4" />
                  </button>
                ) : null}
                {Object.keys(markerOffsets).length > 0 ? (
                  <button
                    type="button"
                    onClick={resetMarkerOffsets}
                    className="px-2 h-9 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
                    title="รีเซ็ตตำแหน่งหมายเลขทั้งหมด"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">รีเซ็ตตำแหน่งจุด</span>
                  </button>
                ) : null}
              </>
            }
            footer={
              selectedMarker && selectedPart ? (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1 text-[11px] text-slate-200">
                    <span className="font-mono font-black text-amber-400">#{selectedMarker}</span>{' '}
                    <span className="font-bold text-white">{selectedPart.name}</span>{' '}
                    <span className="font-mono text-amber-300">{selectedPart.partNo}</span>
                    {selectedPart.qty > 1 ? <span className="text-slate-400"> · ใช้ {selectedPart.qty} ชิ้น</span> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const priceToUse = fichePriceForPart(diagramPrice, selectedPart.partNo);
                      onSelectPartForInvoice(`${selectedPart.name} (${selectedPart.partNo})`, priceToUse);
                    }}
                    className="px-3 h-9 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition cursor-pointer shadow-sm shrink-0 active:scale-95"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>ใส่ในบิล</span>
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  แตะจุดหมายเลขบนผังเพื่อดูชื่อ-เบอร์อะไหล่ (โชว์ที่แถบนี้ทันที) แล้วกด “ใส่ในบิล” ได้เลย · แตะรายการด้านล่างเพื่อให้ผังแพนไปที่ชิ้นนั้น
                </div>
              )
            }
          >
            {/* จุดหมายเลข: ขนาดคงที่บนจอทุกระดับซูม (counter-scale ด้วย --dz-inv) แตะเลือกและลากย้ายได้ */}
            {showMarkers && imgSize
              ? computeAdjustedRegions.map(({ r, cx, cy }, idx) => {
                  const active = selectedMarker === r.marker;
                  const dragging = draggingMarker === r.marker;
                  return (
                    <button
                      key={`${r.marker}-${idx}`}
                      type="button"
                      onClick={() => focusMarker(r.marker)}
                      onPointerDown={(e) => handleMarkerPointerDown(e, r.marker)}
                      onPointerMove={(e) => handleMarkerPointerMove(e, r.marker)}
                      onPointerUp={handleMarkerPointerUp}
                      onPointerCancel={handleMarkerPointerUp}
                      className={`absolute rounded-full border-2 touch-none select-none flex items-center justify-center font-mono font-black leading-none ${
                        dragging ? 'cursor-grabbing z-30' : 'cursor-grab z-10'
                      } ${
                        active
                          ? 'bg-emerald-500 border-white z-20 shadow-lg shadow-emerald-500/60'
                          : 'bg-red-600/95 border-white/90 shadow-md shadow-black/40'
                      }`}
                      style={{
                        left: `${cx * 100}%`,
                        top: `${cy * 100}%`,
                        width: active ? 30 : 22,
                        height: active ? 30 : 22,
                        fontSize: active ? 12 : 9.5,
                        color: '#ffffff',
                        transform: 'translate(-50%, -50%) scale(var(--dz-inv, 1))',
                      }}
                      title={`ชิ้นที่ ${r.marker} • รหัส ${r.partNo} (ลากเพื่อย้ายตำแหน่งได้)`}
                      aria-label={`ชิ้นส่วนหมายเลข ${r.marker} รหัส ${r.partNo}`}
                    >
                      {r.marker}
                    </button>
                  );
                })
              : null}
          </DiagramZoomViewer>
          </section>

          <div className="fiche-selection-status flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedMarker && selectedPart ? (
                <div className="flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 rounded-lg text-amber-300 font-medium">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                  <span>
                    กำลังเลือกชิ้นที่ <strong className="text-white">#{selectedMarker}</strong>: {selectedPart.name} ({selectedPart.partNo})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedMarker(null)}
                    className="ml-1 text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                  >
                    ยกเลิกเลือก
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>แตะจุดสีบนไดอะแกรมเพื่อไฮไลต์ชิ้นส่วน ลากจุดเพื่อย้ายตำแหน่งได้ หรือคลิก &quot;+ใส่ในบิล&quot; ที่ตารางด้านล่าง</span>
                </div>
              )}
            </div>

            {/* Ask AI buttons in diagram header */}
            <div className="flex items-center gap-2">
              {selectedMarker && selectedPart && (
                <button
                  type="button"
                  onClick={() =>
                    askInDiagramAi(
                      `ขอข้อมูลวิเคราะห์เจาะจงอะไหล่ชิ้นที่ #${selectedPart.marker} "${selectedPart.name}" (รหัส OEM: ${selectedPart.partNo}, จำนวน ${selectedPart.qty} ชิ้น) จากผัง "${diagram.title}":\n1) ราคาประเมินมาตรฐานในไทยและเปรียบเทียบแท้ศูนย์ vs อะไหล่เทียบเกรด A\n2) อาการเสียยอดฮิตเมื่อชิ้นนี้เสื่อมสภาพ และวิธีตรวจเช็คหน้างาน\n3) จุดระวังพิเศษตอนถอดประกอบ-ติดตั้ง และสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) อะไหล่ที่ต้องเปลี่ยนคู่กัน (โอริง/ซีล/ปะเก็น) และแนบ action card \`\`\`garage_action สำหรับ update_stock หรือ create_invoice ให้ด้วยครับ`
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-sm active:scale-95"
                  title={`ถาม AI เจาะจงชิ้นที่ #${selectedMarker} (${selectedPart.name})`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>ถาม AI ชิ้น #{selectedMarker}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowAiTopicMenu((v) => !v)}
                className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer shadow-md active:scale-95 border ${
                  showAiTopicMenu || inDiagramAiOpen
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-amber-500/30'
                    : 'bg-gradient-to-r from-amber-500 via-amber-500 to-orange-500 text-slate-950 hover:from-amber-400 hover:to-orange-400 border-amber-400/50 shadow-amber-500/20'
                }`}
                title="ถามช่าง AI ประจำผังนี้"
              >
                <Sparkles className="w-4 h-4 fill-slate-950 text-slate-950" />
                <span>ถาม AI ประจำผังนี้</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showAiTopicMenu ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* ================= DEDICATED IN-DIAGRAM AI BAR & CONTROLS ================= */}
          <div className="fiche-ai-panel bg-slate-950/70 border border-amber-500/30 rounded-2xl p-3 sm:p-3.5 shadow-lg space-y-2.5">
            {/* Top row: Status & Active Pin Info */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 shrink-0 rounded-xl overflow-hidden border border-amber-500/40 bg-amber-500/10 shadow-inner">
                  <img src={RCMB_MASCOT_AVATAR} alt="RCMB ผู้ช่วย AI" className="w-full h-full object-cover" />
                </div>
                <div>
                  <div className="font-bold text-xs text-white flex items-center gap-1.5">
                    <span>ถาม Racing MotorBoy (RCMB): ผัง {diagram.title}</span>
                    {selectedModel && (
                      <span className="text-[10px] px-1.5 py-px rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                        {selectedModel.name}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    พิมพ์ถามสดได้ทันที AI วิเคราะห์จากภาพผังระเบิด + ข้อมูลคู่มือศูนย์ตรงรุ่น
                  </div>
                </div>
              </div>

              {selectedMarker && selectedPart && (
                <div className="flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/30 px-2 py-1 rounded-xl text-xs">
                  <span className="font-mono font-black text-amber-400">#{selectedPart.marker}</span>
                  <span className="text-white font-bold truncate max-w-[140px] sm:max-w-xs">{selectedPart.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      askInDiagramAi(
                        `ขอข้อมูลวิเคราะห์เจาะจงอะไหล่ชิ้นที่ #${selectedPart.marker} "${selectedPart.name}" (รหัส OEM: ${selectedPart.partNo}, จำนวน ${selectedPart.qty} ชิ้น) ในผัง "${diagram.title}":\n1) ราคาประเมินมาตรฐานในไทยและเปรียบเทียบแท้ศูนย์ vs อะไหล่เทียบเกรด A\n2) อาการเสียยอดฮิตเมื่อชิ้นนี้เสื่อมสภาพ และวิธีตรวจเช็คหน้างาน\n3) จุดระวังพิเศษตอนถอดประกอบ-ติดตั้ง และสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) อะไหล่ที่ต้องเปลี่ยนคู่กัน (โอริง/ซีล/ปะเก็น) และแนบ action card \`\`\`garage_action สำหรับ update_stock หรือ create_invoice ให้ด้วยครับ`
                      )
                    }
                    className="ml-1 px-2 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] transition cursor-pointer"
                  >
                    ถามชิ้นนี้
                  </button>
                </div>
              )}
            </div>

            {/* Custom Question Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customAiQuestion.trim()) return;
                const selectedPartInfo = selectedPart
                  ? ` (เจาะจงชิ้นที่ #${selectedPart.marker} ${selectedPart.name})`
                  : '';
                askInDiagramAi(`${customAiQuestion.trim()}${selectedPartInfo}`);
                setCustomAiQuestion('');
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <input
                  type="text"
                  value={customAiQuestion}
                  onChange={(e) => setCustomAiQuestion(e.target.value)}
                  placeholder={`พิมพ์คำถามเกี่ยวกับผัง "${diagram.title}" เช่น อาการเสีย, สเปกแรงขัน, ลำดับการรื้อประกอบ...`}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 pr-8 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
                {customAiQuestion && (
                  <button
                    type="button"
                    onClick={() => setCustomAiQuestion('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={!customAiQuestion.trim() || inDiagramAiLoading}
                className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-40 text-slate-950 font-black text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0 shadow-md shadow-amber-500/20 active:scale-95"
                title="ถามสดและแสดงคำตอบทันทีในหน้าผังนี้"
              >
                {inDiagramAiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 fill-current" />}
                <span>ถาม AI</span>
              </button>
              {onSendToChat && (
                <button
                  type="button"
                  disabled={!customAiQuestion.trim()}
                  onClick={() => {
                    if (!customAiQuestion.trim()) return;
                    const context = buildDiagramContext();
                    const selectedPartInfo = selectedPart
                      ? ` | ชิ้นส่วนที่เลือก: #${selectedPart.marker} ${selectedPart.name} (${selectedPart.partNo})`
                      : '';
                    const prompt = `${context}${selectedPartInfo}\n\nคำถาม: ${customAiQuestion.trim()}`;
                    handleSendToChatWithImage(prompt);
                    setCustomAiQuestion('');
                  }}
                  className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300 font-bold text-xs rounded-xl flex items-center gap-1 transition cursor-pointer shrink-0 border border-slate-700"
                  title="ส่งคำถามนี้ไปยังห้องแชทหลัก"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">เข้าแชทหลัก</span>
                </button>
              )}
            </form>

            {/* Contextual Suggestion Chips (Intelligently matched to diagram category - No overlapping / No misplaced valve/torque cards!) */}
            {(() => {
              const contextualTopics = getContextualAiTopics(diagram.title, selectedModel?.name || 'รุ่นนี้', selectedPart?.name);
              return (
                <div className="space-y-1.5 pt-1 border-t border-slate-800/60">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="font-bold flex items-center gap-1 text-amber-400/90">
                      <Sparkles className="w-3 h-3" />
                      คำถามด่วนตรงกับหมวดผังนี้:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAiTopicMenu((v) => !v)}
                      className="text-slate-400 hover:text-white transition flex items-center gap-1 cursor-pointer font-medium"
                    >
                      <span>{showAiTopicMenu ? 'ซ่อนการ์ดคำถาม' : 'ดูการ์ดคำถามทั้งหมด'}</span>
                      <ChevronDown className={`w-3 h-3 transition-transform ${showAiTopicMenu ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {/* Horizontal Quick Pill Row (Always Compact & Non-overlapping) */}
                  <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-1">
                    {contextualTopics.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => askInDiagramAi(topic.prompt)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/50 text-[11px] font-medium text-slate-300 hover:text-amber-300 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 shrink-0"
                        title={topic.subtitle}
                      >
                        <span>{topic.emoji}</span>
                        <span>{topic.title}</span>
                        {topic.badge && (
                          <span className="px-1 py-px rounded bg-amber-500/20 text-amber-300 text-[9px] font-mono font-bold">
                            {topic.badge}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Expanded Topic Cards Grid (Only when user explicitly expands, and cleanly structured) */}
                  {showAiTopicMenu && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                      {contextualTopics.map((topic) => (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => {
                            askInDiagramAi(topic.prompt);
                            setShowAiTopicMenu(false);
                          }}
                          className="p-2 rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 hover:border-amber-500/50 text-left transition cursor-pointer group flex items-start gap-2.5"
                        >
                          <span className="text-base group-hover:scale-110 transition-transform shrink-0 mt-0.5">{topic.emoji}</span>
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-xs text-white group-hover:text-amber-400 transition-colors flex items-center gap-1.5">
                              <span className="truncate">{topic.title}</span>
                              {topic.badge && (
                                <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 font-mono shrink-0">
                                  {topic.badge}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                              {topic.subtitle}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* ================= IN-DIAGRAM LIVE AI RESPONSE PANEL ================= */}
          {inDiagramAiOpen && (
            <div className="fiche-ai-response bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/40 border-2 border-amber-500/40 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 shrink-0 rounded-xl overflow-hidden border border-amber-500/40 bg-amber-500/10 shadow-inner">
                    <img src={RCMB_MASCOT_AVATAR} alt="RCMB ผู้ช่วย AI" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="font-black text-xs sm:text-sm text-white flex items-center gap-2 flex-wrap">
                      <span>คำตอบจาก Racing MotorBoy (RCMB) (ผัง {diagram.title})</span>
                      {inDiagramAiLoading && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[10px] text-amber-300 font-mono animate-pulse flex items-center gap-1">
                          <Loader2 className="w-2.5 h-2.5 animate-spin" /> กำลังประมวลผล...
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                      คำถาม: <span className="text-amber-300 font-medium font-sans">"{inDiagramAiQuestion}"</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (!inDiagramAiResponse) return;
                      navigator.clipboard.writeText(inDiagramAiResponse);
                      setCopiedResponse(true);
                      setTimeout(() => setCopiedResponse(false), 2000);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1 transition cursor-pointer border border-slate-700"
                    title="คัดลอกคำตอบ"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedResponse ? 'คัดลอกแล้ว!' : 'คัดลอก'}</span>
                  </button>

                  {onSendToChat && (
                    <button
                      type="button"
                      onClick={() => {
                        const context = buildDiagramContext();
                        const fullPrompt = `${context}\n\nคำถามจากหน้าผังอะไหล่: ${inDiagramAiQuestion}\n\nข้อวินิจฉัยเบื้องต้นจากผัง:\n${inDiagramAiResponse}\n\nช่วยนำข้อมูลนี้ไปดำเนินการต่อในระบบอู่:\n1) แนะนำขั้นตอนบริการจริงหน้างานอย่างปลอดภัย\n2) สรุปราคาอะไหล่และค่าแรงที่เกี่ยวข้อง\n3) แนบ action card \`\`\`garage_action สำหรับ create_invoice หรือ create_job เพื่อให้ช่างกดยืนยันดำเนินการต่อได้ทันทีครับ`;
                        handleSendToChatWithImage(fullPrompt);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                      title="เปิดเพื่อคุยต่อในห้องแชทหลัก"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">คุยต่อในแชท</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setInDiagramAiOpen(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer ml-1"
                    title="ปิดหน้าต่างคำตอบ AI"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Response Body */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 max-h-72 overflow-y-auto custom-scrollbar text-xs leading-relaxed text-slate-200 whitespace-pre-line font-sans">
                {inDiagramAiResponse || (
                  <div className="py-6 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
                    <span>Racing MotorBoy (RCMB) กำลังดึงสเปกและข้อมูลคู่มือมาวิเคราะห์ให้ครับ...</span>
                  </div>
                )}
              </div>

              {/* Recommended Parts with Direct Add to Invoice */}
              {inDiagramAiParts && inDiagramAiParts.length > 0 && (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5 space-y-2">
                  <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>อะไหล่ที่ AI แนะนำสำหรับงานนี้ (กดดึงลงบิลได้ทันที):</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {inDiagramAiParts.slice(0, 4).map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                        <div className="min-w-0 pr-2">
                          <div className="font-bold text-white truncate">{p.name}</div>
                          <div className="text-[10px] text-emerald-400 font-mono font-bold">฿{p.price.toLocaleString()}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectPartForInvoice(p.name, p.price)}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] flex items-center gap-1 transition cursor-pointer shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          <span>ใส่ในบิล</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Parts List of Current Diagram */}
          <section
            id="fiche-parts-sheet"
            className={`fiche-parts-panel min-w-0 bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5 ${isPartsSheetOpen ? 'is-open' : 'is-collapsed'}`}
            aria-label="รายการอะไหล่ในผัง"
          >
            <button
              type="button"
              className="fiche-parts-sheet-toggle sm:hidden"
              aria-controls="fiche-parts-sheet"
              aria-expanded={isPartsSheetOpen}
              onClick={() => setIsPartsSheetOpen((open) => !open)}
            >
              <span className="min-w-0 truncate">
                {isPartsSheetOpen ? 'ปิดรายการอะไหล่' : 'รายการอะไหล่'}
                <span className="ml-2 text-amber-300 font-mono">{diagram.parts.length}</span>
                {selectedMarker ? <span className="ml-2 text-amber-200">· เลือก #{selectedMarker}</span> : null}
              </span>
              <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isPartsSheetOpen ? 'rotate-180' : ''}`} />
            </button>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="font-bold text-xs text-white flex items-center gap-2 flex-wrap">
                <span>รายการอะไหล่ในผังนี้</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                  {diagram.parts.length} รายการ
                </span>
                {selectedMarker && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    เลือกชิ้นหมายเลข {selectedMarker}
                  </span>
                )}
              </div>
              <div className="w-full sm:w-52">
                <input
                  type="text"
                  placeholder="กรองชื่อ / เบอร์พาร์ท..."
                  value={partTableFilter}
                  onChange={(e) => setPartTableFilter(e.target.value)}
                  className="w-full h-9 bg-slate-900 border border-slate-800 rounded-lg px-2.5 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="space-y-1.5 max-h-[42vh] sm:max-h-64 overflow-y-auto custom-scrollbar pr-1">
              {diagram.parts
                .filter((p) => {
                  // เดิม: เลือกชิ้นไหนจะกรองเหลือชิ้นเดียว ทำให้ช่างนึกว่ารายการหาย — ตอนนี้ไฮไลต์อย่างเดียว
                  if (partTableFilter.trim()) {
                    const q = partTableFilter.toLowerCase();
                    return p.name.toLowerCase().includes(q) || p.partNo.toLowerCase().includes(q);
                  }
                  return true;
                })
                .map((p) => {
                  const active = selectedMarker === p.marker;
                  return (
                    <div
                      key={`${p.marker}-${p.partNo}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => focusMarker(p.marker)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          focusMarker(p.marker);
                        }
                      }}
                      title="แตะเพื่อให้ผังแพนไปที่ชิ้นนี้"
                      className={`p-2 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 transition cursor-pointer ${
                        active
                          ? 'bg-amber-950/60 border-amber-500 shadow-md shadow-amber-500/10'
                          : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-700 active:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2 w-full sm:w-auto">
                        <span
                          className={`inline-flex items-center justify-center font-mono font-black rounded-lg px-2 py-1 text-[11px] shrink-0 ${
                            active
                              ? 'bg-amber-500 text-slate-950 shadow'
                              : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          }`}
                        >
                          #{p.marker}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">{p.name}</div>
                          <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2 mt-0.5">
                            <span className="text-amber-300 font-semibold">{p.partNo}</span>
                            {p.qty > 1 && (
                              <span className="bg-slate-800 px-1 rounded text-slate-300">ใช้ {p.qty} ชิ้น</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenLoggerWithPreset({
                              bikeModel: selectedModel?.name || '',
                              diagramTitle: diagram.title,
                              partName: p.name,
                              partNo: p.partNo,
                              marker: p.marker,
                            })
                          }
                          className="h-9 px-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
                          title="ถ่ายภาพบันทึกอาการเสียและสาเหตุจริงของอะไหล่ชิ้นนี้ (คู่มือปฏิบัติจริง & กันลืม)"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>บันทึกอาการ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMarker(p.marker);
                            askInDiagramAi(
                              `ขอข้อมูลวิเคราะห์เจาะจงอะไหล่ "${p.name}" (รหัส OEM: ${p.partNo}, หมายเลข #${p.marker} ในผัง ${diagram.title}):\n1) ราคาโดยประมาณและเปรียบเทียบแท้ศูนย์ vs เทียบตรงรุ่น\n2) ข้อควรระวังพิเศษในการถอด-ประกอบและติดตั้ง\n3) อาการเสียยอดฮิตเมื่อชิ้นนี้เสื่อมสภาพ และสาเหตุหลักที่ทำให้พังครับ`
                            );
                          }}
                          className="h-9 w-9 flex items-center justify-center bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 hover:text-amber-200 rounded-lg transition cursor-pointer border border-amber-500/30 shadow-xs active:scale-95 shrink-0"
                          title={`ถาม AI เจาะจงชิ้นนี้ (${p.name}) ทันทีในผัง`}
                        >
                          <Sparkles className="w-3.5 h-3.5 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const priceToUse = fichePriceForPart(diagramPrice, p.partNo);
                            onSelectPartForInvoice(`${p.name} (${p.partNo})`, priceToUse);
                          }}
                          className="h-9 px-3 flex-1 sm:flex-none justify-center bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition cursor-pointer shadow-sm active:scale-95"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          <span>+ ใส่ในบิล</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>
        </div>
      ) : navMode === 'model' ? (
        /* ================= MODEL BROWSER MODE ================= */
        <div className="space-y-4">
          {/* Step 1: Model Selection */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-white">
                <Bike className="w-4 h-4 text-amber-400" />
                <span>ขั้นตอนที่ 1: เลือกรุ่นรถจักรยานยนต์</span>
              </div>
              <div className="w-full sm:w-56">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="พิมพ์ค้นชื่อรุ่นรถ..."
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            </div>

            {/* Popular Shortcut Chips + Auto-Synced Custom Bike Models */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-1">
                  รุ่นยอดนิยม & รุ่นที่ซิงค์อัตโนมัติ:
                </span>
                {Array.from(
                  new Set([
                    ...POPULAR_THAI_BIKES,
                    ...customBikeModels.map((cm) => cm.name),
                  ])
                ).map((bikeName) => {
                  const matched = combinedModels.find(
                    (m) => m.name.toLowerCase() === bikeName.toLowerCase()
                  );
                  const active = selectedModel && selectedModel.name.toLowerCase() === bikeName.toLowerCase();
                  const isCustom = !POPULAR_THAI_BIKES.some(
                    (p) => p.toLowerCase() === bikeName.toLowerCase()
                  );
                  return (
                    <button
                      key={bikeName}
                      type="button"
                      disabled={modelsLoading || variantsLoading || pagesLoading || diagramLoading || loading}
                      onClick={() => {
                        if (matched) void handleSelectModel(matched);
                        else setModelSearch(bikeName);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'bg-amber-500 text-slate-950 font-black shadow-md shadow-amber-500/20'
                          : isCustom
                            ? 'bg-cyan-950/70 border border-cyan-500/40 text-cyan-200 hover:border-cyan-400'
                            : 'bg-slate-900 border border-slate-800 text-slate-300 hover:border-amber-500/60 hover:text-white'
                      }`}
                    >
                      {isCustom ? `⚡ ${bikeName}` : bikeName}
                    </button>
                  );
                })}
              </div>

              {/* ช่องเพิ่มรุ่นรถอัตโนมัติ & Push ซิงค์ไม่วนลูป */}
              <div className="flex flex-wrap items-center gap-2 bg-slate-900/80 border border-slate-800 rounded-xl p-2">
                <Bike className="w-3.5 h-3.5 text-cyan-400 shrink-0 ml-1" />
                <input
                  type="text"
                  value={newBikeInput}
                  onChange={(e) => setNewBikeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newBikeInput.trim()) {
                      e.preventDefault();
                      onRegisterBikeModel?.(newBikeInput.trim(), 'manual');
                      setNewBikeInput('');
                    }
                  }}
                  placeholder="พิมพ์เพิ่มรุ่นรถใหม่ (เช่น Yamaha Grand Filano, GPX Drone, Vespa Sprint) ระบบจำและ Push ซิงค์อัตโนมัติ..."
                  className="flex-1 min-w-[200px] bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newBikeInput.trim()) return;
                    onRegisterBikeModel?.(newBikeInput.trim(), 'manual');
                    setNewBikeInput('');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>เพิ่มรุ่นรถ & Push ซิงค์</span>
                </button>
              </div>
            </div>

            {/* Models Dropdown / Select List */}
            {modelsLoading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                <span>กำลังโหลดรายชื่อรุ่นรถทั้งหมด...</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 max-h-40 overflow-y-auto custom-scrollbar p-1">
                {filteredModels.map((m) => {
                  const active = selectedModel?.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={modelsLoading || variantsLoading || pagesLoading || diagramLoading || loading}
                      onClick={() => void handleSelectModel(m)}
                      className={`p-2 rounded-xl text-left text-xs font-bold transition cursor-pointer truncate border ${
                        active
                          ? 'bg-amber-600 text-white border-amber-500 shadow-md'
                          : 'bg-slate-900/60 text-slate-300 border-slate-800/80 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Variant / Year Selection */}
          {selectedModel && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-2.5 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div className="font-bold text-xs sm:text-sm text-white flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs font-black">
                    2
                  </span>
                  <span>เลือกรุ่นย่อย / ปี ของ {selectedModel.name}</span>
                </div>
                {variantsLoading && <Loader2 className="w-4 h-4 animate-spin text-amber-500" />}
              </div>

              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const active = selectedVariant?.lineNo === v.lineNo && selectedVariant?.modelId === v.modelId;
                  return (
                    <button
                      key={`${v.modelId}-${v.lineNo}`}
                      type="button"
                      disabled={pagesLoading || diagramLoading || loading}
                      onClick={() => void handleSelectVariant(v)}
                      className={`p-2.5 rounded-xl border text-left text-xs font-bold transition cursor-pointer flex items-center gap-2 ${
                        active
                          ? 'bg-amber-600 text-white border-amber-500 shadow-md'
                          : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-amber-500/50'
                      }`}
                    >
                      <span>{v.name}</span>
                      {v.year && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/30 text-amber-300 font-mono">
                          ปี {v.year}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 3: Sections & Pages Grid */}
          {selectedVariant && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 animate-fadeIn">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs font-black">
                    3
                  </span>
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-white">เลือกหมวดผังระเบิดชิ้นส่วน</h4>
                    <p className="text-[11px] text-slate-400">พบทั้งหมด {pages.length} ผัง</p>
                  </div>
                </div>

                {/* Category filters */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSectionFilter('ALL')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      sectionFilter === 'ALL'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    ทั้งหมด ({pages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSectionFilter('E')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      sectionFilter === 'E'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    🔧 เครื่องยนต์ (E)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSectionFilter('F')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      sectionFilter === 'F'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    🛵 โครงรถ & ระบบไฟ (F)
                  </button>
                </div>
              </div>

              {/* Search within pages */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="ค้นชื่อหน้าผัง เช่น ฝาสูบ, เพลาลูกเบี้ยว, คลัตช์, เรือนลิ้นเร่ง, โครงตัวถัง, ไฟหน้า..."
                  value={pageSearch}
                  onChange={(e) => setPageSearch(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              {pagesLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
                  <span>กำลังดึงรายการผังระเบิดทั้งหมด...</span>
                </div>
              ) : (
                <div className="fiche-page-grid grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[46vh] min-w-0 max-w-full overflow-y-auto custom-scrollbar p-1">
                  {filteredPages.map((page) => (
                    <button
                      key={`${page.pageNo}-${page.pageId}`}
                      type="button"
                      disabled={diagramLoading || loading}
                      onClick={() => void handleOpenPageDiagram(page.pageNo)}
                      className="min-w-0 max-w-full bg-slate-900/90 border border-slate-800 hover:border-amber-500/60 rounded-xl p-2.5 text-left transition cursor-pointer group flex flex-col justify-between space-y-2 hover:shadow-lg hover:shadow-amber-500/10"
                    >
                      <div className="space-y-1.5">
                        <div className="aspect-video w-full rounded-lg overflow-hidden bg-white/95 border border-slate-800 flex items-center justify-center p-1 group-hover:scale-[1.02] transition">
                          {page.thumb ? (
                            <img
                              src={page.thumb}
                              alt={page.name}
                              className="w-full h-full object-contain"
                              loading="lazy"
                            />
                          ) : (
                            <MapIcon className="w-6 h-6 text-slate-400" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            {page.pageId}
                          </span>
                          <span className="text-[10px] text-slate-500">หน้า {page.pageNo}</span>
                        </div>
                        <h5 className="min-w-0 break-words [overflow-wrap:anywhere] font-bold text-xs text-white group-hover:text-amber-400 transition line-clamp-2 leading-tight">
                          {page.name}
                        </h5>
                      </div>

                      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-bold text-amber-400">
                        <span>เปิดผังระเบิด</span>
                        <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* ================= SEARCH BY PART NUMBER MODE ================= */
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                disabled={loading || diagramLoading}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void doSearch()}
                placeholder="ค้นเบอร์พาร์ทแท้ เช่น 06455-KWB-601 หรือชื่อชิ้นส่วน..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
            <button
              type="button"
              onClick={() => void doSearch()}
              disabled={loading || diagramLoading}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'ค้นผังแท้'}
            </button>
          </div>

          {/* Matches List when user clicked "ดูผังระเบิด" from part search */}
          {matches ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMatches(null);
                  setMatchesFor(null);
                }}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> กลับไปผลค้นหา
              </button>
              <div className="text-xs text-slate-300">
                <span className="font-bold text-white">{matchesFor?.name}</span>{' '}
                <span className="font-mono text-amber-300">{matchesFor?.partNo}</span>
                {matchesFor && matchesFor.price > 0 && (
                  <span className="ml-2 font-mono font-bold text-emerald-400">฿{matchesFor.price}</span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">พบในผังทั้งหมด {matches.length} รุ่น/หน้า:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto custom-scrollbar">
                {matches.map((m, idx) => (
                  <button
                    key={`${m.modelId}-${m.pageNo}-${idx}`}
                    type="button"
                    disabled={diagramLoading || loading}
                    onClick={() => void openDiagramFromMatch(m, matchesFor)}
                    className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-amber-500/50 text-left transition cursor-pointer"
                  >
                    <div className="text-xs font-bold text-white">
                      {m.modelName} {m.year && <span className="text-slate-400">({m.year})</span>}
                    </div>
                    <div className="text-[11px] text-amber-400 mt-0.5">
                      หน้า {m.pageNo} • {m.pageName || m.pageId}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Part search results list */
            <div className="space-y-2">
              {results.length === 0 && !loading && (
                <div className="text-center py-10 text-slate-500 text-xs space-y-2">
                  <Wrench className="w-8 h-8 mx-auto text-slate-600" />
                  <p>ค้นเบอร์พาร์ทแท้ (เช่น 06455-KWB-601) เพื่อดูราคาศูนย์และเปิดดูผังระเบิดที่ใช้พาร์ทนี้</p>
                </div>
              )}
              {results.map((item) => (
                <div
                  key={`${item.partNo}-${item.productId}`}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-white">{item.name}</div>
                      <div className="font-mono text-[11px] text-amber-300 mt-0.5">{item.partNo}</div>
                    </div>
                    {item.price > 0 && (
                      <div className="text-right shrink-0">
                        <div className="font-mono font-extrabold text-emerald-400">฿{item.price}</div>
                        {item.retailPrice > item.price && (
                          <div className="text-[10px] text-slate-500 line-through font-mono">฿{item.retailPrice}</div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPartForInvoice(`${item.name} (${item.partNo})`, item.price > 0 ? item.price : 0)
                      }
                      className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition cursor-pointer"
                    >
                      <ShoppingBag className="w-3 h-3" />
                      <span>ใส่ในบิล{item.price > 0 ? ` ฿${item.price}` : ''}</span>
                    </button>
                    <button
                      type="button"
                      disabled={loading || diagramLoading}
                      onClick={() => void openMatches(item)}
                      className="flex-1 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition cursor-pointer"
                    >
                      <MapIcon className="w-3 h-3" />
                      <span>เปิดดูผังระเบิด</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
