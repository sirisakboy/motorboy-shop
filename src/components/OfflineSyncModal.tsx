import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  RotateCw,
  CheckCircle2,
  Database,
  ShieldCheck,
  Server,
  Download,
  Upload,
  Trash2,
  PlusCircle,
  Activity,
  Layers,
  Radio,
  Clock,
  Sparkles,
  Wifi,
  WifiOff,
  History,
  AlertTriangle,
  BookOpen,
  RotateCcw,
  KeyRound
} from 'lucide-react';
import { Customer, InventoryItem } from '../types';
import { PendingSyncItem } from '../types/job';
import { syncManager, SyncDiagnosticReport, SyncStrategy, type FullCloudSyncResult } from '../lib/syncManager';
import { parseBackupPayload, type ParsedBackupPayload } from '../services/invoiceMath';
import type { SyncSnapshotRecord, SyncConflictRecord, CentralKnowledgeRecord } from '../lib/db';
import type { WeeklyOldDataAnalysis } from '../lib/centralKnowledgeService';
import { MOTORBOY_LOGO } from '../assets/logo';

interface OfflineSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  isOnline: boolean;
  onToggleOnline?: () => void;
  pendingItems: PendingSyncItem[];
  customers?: Customer[];
  inventoryItems?: InventoryItem[];
  onSyncAll: () => Promise<FullCloudSyncResult | void> | FullCloudSyncResult | void;
  onAddPendingItem?: (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => void;
  onClearItem: (id: string) => void;
  onUpdateItem?: (id: string, updates: Partial<PendingSyncItem>) => void;
  onClearSynced: () => void;
  onRestoreBackup?: (items: PendingSyncItem[]) => void | boolean | Promise<void | boolean>;
  onRestoreCustomers?: (customers: Customer[]) => void | boolean | Promise<void | boolean>;
  onRestoreInventory?: (items: InventoryItem[]) => void | boolean | Promise<void | boolean>;
  onRunWeeklyHygiene?: () => Promise<void>;
  onSendToChat?: (prompt: string) => void;
}

type TabType = 'diagnostics' | 'queue' | 'hygiene' | 'tools';
type QueueFilter = 'all' | 'pending' | 'synced' | 'failed';
const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;

export const OfflineSyncModal: React.FC<OfflineSyncModalProps> = ({
  isOpen,
  onClose,
  isOnline,
  onToggleOnline,
  pendingItems,
  customers = [],
  inventoryItems = [],
  onSyncAll,
  onAddPendingItem,
  onClearItem,
  onClearSynced,
  onRestoreBackup,
  onRestoreCustomers,
  onRestoreInventory,
  onRunWeeklyHygiene,
  onSendToChat,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('diagnostics');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRunningHygiene, setIsRunningHygiene] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isReadingBackup, setIsReadingBackup] = useState(false);
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    parsed: ParsedBackupPayload;
    fileName: string;
  } | null>(null);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isRestoringRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const restorePreviewRef = useRef<HTMLDivElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const hadRestorePreviewRef = useRef(false);
  const [diagnostics, setDiagnostics] = useState<SyncDiagnosticReport | null>(null);
  const [snapshots, setSnapshots] = useState<SyncSnapshotRecord[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [centralEntries, setCentralEntries] = useState<CentralKnowledgeRecord[]>([]);
  const [weeklyAnalysis, setWeeklyAnalysis] = useState<WeeklyOldDataAnalysis | null>(null);
  const [isCheckingDiagnostics, setIsCheckingDiagnostics] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<SyncStrategy>(syncManager.getStrategy());
  const [filterType, setFilterType] = useState<QueueFilter>('all');
  const [shopInventoryPin, setShopInventoryPin] = useState(() => syncManager.getShopInventoryPin());
  const [isVerifyingShopPin, setIsVerifyingShopPin] = useState(false);
  const [shopInventoryConnected, setShopInventoryConnected] = useState(false);
  const [shopInventoryPinMessage, setShopInventoryPinMessage] = useState('');

  const cloudQueueItems = pendingItems.filter((item) => item.status !== 'local_only' && item.source !== 'visual-library');
  const pendingCount = cloudQueueItems.filter((i) => i.status === 'sync_pending').length;
  const syncedCount = cloudQueueItems.filter((i) => i.status === 'synced').length;
  const failedCount = cloudQueueItems.filter((i) => i.status === 'failed').length;
  const unresolvedQueueCount = pendingCount + failedCount;
  const cloudSyncReady = shopInventoryConnected && isOnline;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLElement>('[data-dialog-initial-focus]')?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!isRestoringRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      previousActiveElement?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (pendingRestore) {
      hadRestorePreviewRef.current = true;
      restorePreviewRef.current?.focus();
    } else if (hadRestorePreviewRef.current) {
      hadRestorePreviewRef.current = false;
      backupInputRef.current?.focus();
    }
  }, [pendingRestore]);

  // Run diagnostics on modal open
  useEffect(() => {
    if (isOpen) {
      handleRunDiagnostics();
    }
  }, [isOpen, pendingItems.length, isOnline]);

  useEffect(() => {
    if (!isOpen) return;
    const savedPin = syncManager.getShopInventoryPin();
    setShopInventoryPin(savedPin);
    setShopInventoryConnected(false);
    setShopInventoryPinMessage(savedPin ? 'กำลังตรวจสอบ PIN ในแท็บนี้…' : 'ยังไม่ได้เชื่อมต่อ Cloud Sync');
    if (!savedPin) return;

    let active = true;
    void syncManager.verifyShopInventoryPin(savedPin).then((result) => {
      if (!active) return;
      if (result === 'connected') {
        setShopInventoryConnected(true);
        setShopInventoryPinMessage('ตรวจสอบ PIN ผ่านแล้ว · ใช้ได้จนกว่าจะปิดแท็บนี้');
      } else if (result === 'invalid') {
        syncManager.clearShopInventoryPin();
        setShopInventoryPin('');
        setShopInventoryPinMessage('PIN ที่บันทึกไว้ไม่ถูกต้องแล้ว กรุณาใส่ใหม่');
      } else if (result === 'not_configured') {
        setShopInventoryPinMessage('เซิร์ฟเวอร์ยังไม่ได้ตั้ง SHOP_INVENTORY_PIN');
      } else if (result === 'rate_limited') {
        setShopInventoryPinMessage('ตรวจสอบ PIN ถี่เกินไป กรุณารอสักครู่');
      } else if (result === 'offline') {
        setShopInventoryPinMessage('ยังตรวจสอบไม่ได้เพราะออฟไลน์ · PIN เดิมยังอยู่ในแท็บนี้');
      } else {
        setShopInventoryPinMessage('ตรวจสอบ Cloud Sync ไม่สำเร็จ กรุณาลองใหม่');
      }
    }).catch(() => {
      if (active) setShopInventoryPinMessage('ตรวจสอบ PIN ไม่สำเร็จเพราะเชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    });
    return () => { active = false; };
  }, [isOpen]);

  const handleRunDiagnostics = async () => {
    setIsCheckingDiagnostics(true);
    try {
      const [report, snaps, confs] = await Promise.all([
        syncManager.runDiagnostics(pendingItems, customers.length, inventoryItems.length),
        syncManager.getSnapshots(),
        syncManager.getConflicts(),
      ]);
      setDiagnostics(report);
      setSnapshots(snaps);
      setConflicts(confs);
      setCentralEntries(syncManager.getCentralKnowledge());
      setWeeklyAnalysis(syncManager.getWeeklyAnalysis());
    } catch (e) {
      console.warn('Diagnostics error', e);
    } finally {
      setIsCheckingDiagnostics(false);
    }
  };

  const handleConnectShopInventory = async () => {
    if (isVerifyingShopPin || isSyncing) return;
    const pin = shopInventoryPin.trim();
    if (!pin) {
      setShopInventoryPinMessage('กรุณาใส่ PIN เจ้าของร้านก่อนเชื่อมต่อ');
      return;
    }

    setIsVerifyingShopPin(true);
    setShopInventoryConnected(false);
    setShopInventoryPinMessage('กำลังตรวจสอบ PIN กับเซิร์ฟเวอร์…');
    try {
      const result = await syncManager.verifyShopInventoryPin(pin);
      if (result === 'connected') {
        if (!syncManager.saveShopInventoryPin(pin)) {
          setShopInventoryPinMessage('บันทึก PIN ใน session ของแท็บนี้ไม่ได้ กรุณาอนุญาต session storage');
          return;
        }
        setShopInventoryConnected(true);
        setShopInventoryPinMessage('PIN ผ่านการตรวจสอบ · เก็บไว้เฉพาะ session ของแท็บนี้');
        await handleSyncNow();
      } else if (result === 'invalid') {
        syncManager.clearShopInventoryPin();
        setShopInventoryPinMessage('PIN ไม่ถูกต้อง กรุณาตรวจแล้วลองใหม่');
      } else if (result === 'not_configured') {
        setShopInventoryPinMessage('เซิร์ฟเวอร์ยังไม่ได้ตั้ง SHOP_INVENTORY_PIN');
      } else if (result === 'rate_limited') {
        setShopInventoryPinMessage('ตรวจสอบ PIN ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
      } else if (result === 'offline') {
        setShopInventoryPinMessage('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
      } else {
        setShopInventoryPinMessage('ตรวจสอบ PIN ไม่สำเร็จ เซิร์ฟเวอร์ไม่พร้อมใช้งาน');
      }
    } catch {
      setShopInventoryConnected(false);
      setShopInventoryPinMessage('ตรวจสอบ PIN ไม่สำเร็จเพราะเชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    } finally {
      setIsVerifyingShopPin(false);
    }
  };

  const handleDisconnectShopInventory = () => {
    syncManager.clearShopInventoryPin();
    setShopInventoryPin('');
    setShopInventoryConnected(false);
    setShopInventoryPinMessage('ยกเลิกการเชื่อมต่อ Cloud Sync แล้ว');
  };

  const handleCreateManualSnapshot = async () => {
    if (isCreatingSnapshot) return;
    setIsCreatingSnapshot(true);
    try {
      const snapshot = await syncManager.createSnapshot(
        'manual_checkpoint',
        { pendingItems },
        `จุดสำรองด้วยมือ (คิวงานในเครื่อง ${pendingItems.length} รายการ)`
      );
      const savedSnapshot = (await syncManager.getSnapshots()).find((item) => item.id === snapshot.id);
      if (!savedSnapshot || savedSnapshot.payloadJson !== snapshot.payloadJson) {
        throw new Error('ตรวจไม่พบจุดสำรองในพื้นที่จัดเก็บ');
      }
      await handleRunDiagnostics();
      setSyncStatusMsg('✅ สร้างจุดสำรองคิวงานในเครื่องแล้ว · จุดสำรองไม่รวมภาพอะไหล่');
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ สร้างจุดสำรองไม่สำเร็จ: ${err?.message || 'พื้นที่จัดเก็บอาจไม่พอ'}`);
    } finally {
      setIsCreatingSnapshot(false);
    }
  };

  const savePreRestoreSnapshot = async (summary: string) => {
    const snapshot = await syncManager.createSnapshot(
      'pre_restore',
      { pendingItems, customers, inventoryItems },
      summary
    );
    const savedSnapshot = (await syncManager.getSnapshots()).find((item) => item.id === snapshot.id);
    if (!savedSnapshot || savedSnapshot.payloadJson !== snapshot.payloadJson) {
      throw new Error('สร้างจุดสำรองข้อมูลปัจจุบันไม่สำเร็จ จึงยกเลิกการแทนที่ข้อมูล');
    }
    return snapshot;
  };

  const applyRestoredCollections = async (parsed: ParsedBackupPayload) => {
    const restoredParts: string[] = [];
    const skippedParts: string[] = [];

    if (parsed.pendingItems !== undefined) {
      if (!onRestoreBackup) {
        skippedParts.push('คิวงาน (ไม่มีตัวจัดเก็บ)');
      } else {
        const result = await onRestoreBackup(parsed.pendingItems);
        if (result === false) throw new Error('บันทึกคิวงานในเครื่องไม่สำเร็จ');
        restoredParts.push(`คิวงานในเครื่อง ${parsed.counts.pendingItems} รายการ`);
      }
    }
    if (parsed.customers !== undefined) {
      if (!onRestoreCustomers) {
        skippedParts.push('ทะเบียนลูกค้า (ไม่มีตัวจัดเก็บ)');
      } else {
        const result = await onRestoreCustomers(parsed.customers);
        if (result === false) throw new Error('บันทึกทะเบียนลูกค้าไม่สำเร็จ');
        restoredParts.push(`ลูกค้า ${parsed.counts.customers} คน`);
      }
    }
    if (parsed.inventory !== undefined) {
      if (!onRestoreInventory) {
        skippedParts.push('คลังอะไหล่ (ไม่มีตัวจัดเก็บ)');
      } else {
        const result = await onRestoreInventory(parsed.inventory);
        if (result === false) throw new Error('บันทึกคลังอะไหล่ไม่สำเร็จ');
        restoredParts.push(`คลังอะไหล่ ${parsed.counts.inventory} รายการ`);
      }
    }

    return { restoredParts, skippedParts };
  };

  const handleRollbackSnapshot = async (snapshotId: string) => {
    if (isRestoring || isRestoringRef.current) return;
    isRestoringRef.current = true;
    setIsRestoring(true);
    let checkpointSaved = false;
    try {
      const payload = await syncManager.parseSnapshotPayload(snapshotId);
      if (!payload) {
        setSyncStatusMsg('⚠️ ไม่พบข้อมูลจุดสำรองนี้ หรือไฟล์จุดสำรองอ่านไม่ได้');
        return;
      }
      const payloadRecord = payload as Record<string, unknown>;
      const parsed = parseBackupPayload({
        ...(Object.prototype.hasOwnProperty.call(payloadRecord, 'customers') ? { customers: payloadRecord.customers } : {}),
        ...(Object.prototype.hasOwnProperty.call(payloadRecord, 'inventoryItems') ? { inventoryItems: payloadRecord.inventoryItems } : {}),
        ...(Object.prototype.hasOwnProperty.call(payloadRecord, 'pendingItems') ? { pendingItems: payloadRecord.pendingItems } : {}),
      });
      if (!parsed.valid) {
        setSyncStatusMsg('ℹ️ จุดสำรองนี้ไม่มีชุดข้อมูลลูกค้า คลัง หรือคิวงานที่รองรับให้ย้อนกลับ');
        return;
      }
      const hasRestorableCollection = (parsed.pendingItems !== undefined && Boolean(onRestoreBackup))
        || (parsed.customers !== undefined && Boolean(onRestoreCustomers))
        || (parsed.inventory !== undefined && Boolean(onRestoreInventory));
      if (!hasRestorableCollection) {
        setSyncStatusMsg('⚠️ หน้านี้ไม่มีตัวจัดเก็บข้อมูลที่รองรับ · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
        return;
      }

      await savePreRestoreSnapshot(
        `สำรองข้อมูลปัจจุบันก่อนย้อนกลับ (${customers.length} ลูกค้า / ${inventoryItems.length} อะไหล่ / ${pendingItems.length} คิว)`
      );
      checkpointSaved = true;
      const { restoredParts, skippedParts } = await applyRestoredCollections(parsed);
      if (restoredParts.length === 0) {
        setSyncStatusMsg('⚠️ ไม่ได้ย้อนข้อมูล: ไม่มีตัวจัดเก็บข้อมูลที่รองรับในหน้านี้');
        return;
      }
      const skipped = skippedParts.length > 0 ? ` · ข้าม ${skippedParts.join(', ')}` : '';
      setSyncStatusMsg(`✅ ย้อนข้อมูลจากจุดสำรองแล้ว (แทนที่ ไม่ได้ผสาน): ${restoredParts.join(' · ')}${skipped} · สร้างจุดสำรองข้อมูลเดิมไว้แล้ว`);
      setConfirmRollbackId(null);
      await handleRunDiagnostics();
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ ย้อนกลับไม่สำเร็จ${checkpointSaved ? ' · สร้างจุดสำรองข้อมูลเดิมไว้แล้ว' : ''}: ${err?.message || 'ตรวจสอบข้อมูลแล้วลองใหม่'}`);
      if (checkpointSaved) await handleRunDiagnostics();
    } finally {
      isRestoringRef.current = false;
      setIsRestoring(false);
    }
  };

  const handleClearConflictLogs = async () => {
    await syncManager.clearConflicts();
    await handleRunDiagnostics();
    setSyncStatusMsg('🧹 ล้างประวัติข้อมูลชนกันเรียบร้อยแล้ว');
  };

  const handleTriggerWeeklyHygiene = async () => {
    setIsRunningHygiene(true);
    try {
      if (onRunWeeklyHygiene) {
        await onRunWeeklyHygiene();
      } else {
        const res = await syncManager.runWeeklyHygiene(pendingItems);
        if (res.archivedCount > 0 && onRestoreBackup) {
          const restored = await onRestoreBackup(res.keptPendingItems);
          if (restored === false) throw new Error('บันทึกคิวงานหลังจัดระเบียบไม่สำเร็จ');
        }
      }
      await handleRunDiagnostics();
      setSyncStatusMsg('✅ วิเคราะห์ข้อมูลเก่า เก็บประวัติ >7 วัน และอัปเดตความรู้กลางเรียบร้อยแล้ว');
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ จัดระเบียบข้อมูลไม่สำเร็จ: ${err?.message || 'ลองใหม่อีกครั้ง'}`);
    } finally {
      setIsRunningHygiene(false);
    }
  };

  const getSyncOutcomeMessage = (result: FullCloudSyncResult | void): string => {
    if (result && result.cloudConnected) {
      return `✅ เซิร์ฟเวอร์ตอบรับ Cloud Sync แล้ว · คลังอะไหล่ในระบบ ${result.syncedCount} รายการ · ลูกค้า บิลค้าง และภาพอะไหล่ยังอยู่ในเครื่อง`;
    }
    if (!isOnline) {
      return 'ℹ️ บันทึกข้อมูลในเครื่องแล้ว แต่ออฟไลน์จึงยังยืนยันการส่งคลังขึ้น Cloud ไม่ได้';
    }
    if ((result && result.requiresAuth) || !syncManager.getShopInventoryPin()) {
      return 'ℹ️ บันทึกข้อมูลในเครื่องแล้ว · Cloud Sync ยังไม่ยืนยัน เพราะต้องเชื่อมต่อด้วย PIN เจ้าของร้าน';
    }
    if (result) {
      return '⚠️ บันทึกข้อมูลในเครื่องแล้ว แต่ Cloud Sync ยังไม่สำเร็จ · ตรวจ PIN และสถานะเซิร์ฟเวอร์';
    }
    return 'ℹ️ ส่งคำขอซิงค์แล้ว แต่ยังไม่ได้รับผลยืนยันจากตัวเรียก · ตรวจสถานะ Cloud Sync ก่อนถือว่าข้อมูลสำรองแล้ว';
  };

  const handleExecuteFullSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatusMsg(null);
    try {
      const result = await onSyncAll();
      await handleRunDiagnostics();
      setSyncStatusMsg(getSyncOutcomeMessage(result));
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ เกิดข้อผิดพลาดระหว่างซิงค์: ${err?.message || 'ตรวจสอบการเชื่อมต่อ'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncNow = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatusMsg(null);
    try {
      const result = await onSyncAll();
      await handleRunDiagnostics();
      setSyncStatusMsg(getSyncOutcomeMessage(result));
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ เกิดข้อผิดพลาดระหว่างซิงค์: ${err?.message || 'ตรวจสอบการเชื่อมต่อ'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleChangeStrategy = (newStrategy: SyncStrategy) => {
    setStrategy(newStrategy);
    syncManager.setStrategy(newStrategy);
    if (diagnostics) {
      setDiagnostics({ ...diagnostics, strategy: newStrategy });
    }
  };

  const handleAddSampleOfflineCase = () => {
    if (!onAddPendingItem) return;
    const testModels = ['Honda Wave 110i', 'Yamaha Grand Filano', 'Honda PCX 160', 'Yamaha NMAX 155'];
    const randomModel = testModels[Math.floor(Math.random() * testModels.length)];
    const timeStr = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

    onAddPendingItem({
      type: 'repair_note',
      title: `ทดสอบบันทึกออฟไลน์ (${randomModel})`,
      customerName: 'ลูกค้าทดสอบ (โหมดออฟไลน์)',
      bikeModel: randomModel,
      details: `เช็คระยะ เปลี่ยนน้ำมันเครื่อง และตรวจเช็คระบบเบรก บันทึกเวลา ${timeStr}`,
    });

    setActiveTab('queue');
  };

  const handleExportBackup = () => {
    try {
      const backupData = {
        exportedAt: new Date().toISOString(),
        version: '1.0',
        garage: 'บอย อะไหล่ยนต์ หนองตาไก้',
        customersCount: customers.length,
        inventoryCount: inventoryItems.length,
        pendingItemsCount: pendingItems.length,
        customers,
        inventory: inventoryItems,
        pendingItems,
      };

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json;charset=utf-8' });
      const objectUrl = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.href = objectUrl;
      downloadAnchor.download = `motorboy_sync_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
      setSyncStatusMsg('💾 สร้างไฟล์สำรอง JSON แล้ว · ไฟล์มีข้อมูลลูกค้าและข้อมูลร้าน ควรเก็บในที่ปลอดภัย');
    } catch {
      setSyncStatusMsg('⚠️ ส่งออกไฟล์สำรองไม่สำเร็จ · ตรวจพื้นที่จัดเก็บแล้วลองใหม่');
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file || isReadingBackup || isRestoring) return;
    setPendingRestore(null);

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setSyncStatusMsg('⚠️ ไฟล์มีขนาดเกิน 25 MB จึงไม่อ่านเพื่อป้องกันแอปค้าง · เลือกไฟล์สำรองที่เล็กลง');
      return;
    }

    setIsReadingBackup(true);
    setSyncStatusMsg(null);
    const fileReader = new FileReader();
    fileReader.onload = () => {
      try {
        if (typeof fileReader.result !== 'string') throw new Error('ไฟล์อ่านไม่สำเร็จ');
        const parsed = parseBackupPayload(JSON.parse(fileReader.result));
        if (!parsed.valid) {
          setSyncStatusMsg('⚠️ รูปแบบไฟล์หรือข้อมูลภายในไม่ถูกต้อง · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
          return;
        }
        setPendingRestore({ parsed, fileName: file.name.slice(0, 160) });
      } catch {
        setSyncStatusMsg('⚠️ อ่านไฟล์ JSON ไม่ได้หรือข้อมูลไม่ครบ · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
      } finally {
        setIsReadingBackup(false);
      }
    };
    fileReader.onerror = () => {
      setIsReadingBackup(false);
      setSyncStatusMsg('⚠️ อ่านไฟล์ไม่สำเร็จ · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
    };
    fileReader.onabort = () => {
      setIsReadingBackup(false);
      setSyncStatusMsg('⚠️ ยกเลิกการอ่านไฟล์แล้ว · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
    };
    try {
      fileReader.readAsText(file, 'UTF-8');
    } catch {
      setIsReadingBackup(false);
      setSyncStatusMsg('⚠️ เปิดไฟล์ไม่สำเร็จ · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || isRestoring || isRestoringRef.current) return;
    const { parsed } = pendingRestore;
    const hasRestorableCollection = (parsed.pendingItems !== undefined && Boolean(onRestoreBackup))
      || (parsed.customers !== undefined && Boolean(onRestoreCustomers))
      || (parsed.inventory !== undefined && Boolean(onRestoreInventory));
    if (!hasRestorableCollection) {
      setSyncStatusMsg('⚠️ ไม่มีชุดข้อมูลที่หน้านี้กู้คืนได้ · ยังไม่มีข้อมูลใดถูกเปลี่ยน');
      return;
    }

    isRestoringRef.current = true;
    setIsRestoring(true);
    let checkpointSaved = false;
    try {
      await savePreRestoreSnapshot(
        `สำรองข้อมูลปัจจุบันก่อนนำเข้า (${customers.length} ลูกค้า / ${inventoryItems.length} อะไหล่ / ${pendingItems.length} คิว)`
      );
      checkpointSaved = true;
      const { restoredParts, skippedParts } = await applyRestoredCollections(parsed);
      const skipped = skippedParts.length > 0 ? ` · ข้าม ${skippedParts.join(', ')}` : '';
      setSyncStatusMsg(`✅ กู้คืนข้อมูลแล้ว (แทนที่ ไม่ได้ผสาน): ${restoredParts.join(' · ')}${skipped} · สร้างจุดสำรองข้อมูลเดิมไว้แล้ว`);
      setPendingRestore(null);
      await handleRunDiagnostics();
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ กู้คืนไม่สำเร็จ${checkpointSaved ? ' · ข้อมูลเดิมถูกเก็บในจุดสำรองก่อนกู้คืน' : ''}: ${err?.message || 'ตรวจข้อมูลแล้วลองใหม่'} · ยังไม่ควรถือว่ากู้คืนครบ`);
      if (checkpointSaved) await handleRunDiagnostics();
    } finally {
      isRestoringRef.current = false;
      setIsRestoring(false);
    }
  };

  if (!isOpen) return null;

  const filteredItems = cloudQueueItems.filter((item) => {
    if (filterType === 'pending') return item.status === 'sync_pending';
    if (filterType === 'synced') return item.status === 'synced';
    if (filterType === 'failed') return item.status === 'failed';
    return true;
  });

  const restoreCanRun = Boolean(pendingRestore && (
    (pendingRestore.parsed.pendingItems !== undefined && onRestoreBackup)
    || (pendingRestore.parsed.customers !== undefined && onRestoreCustomers)
    || (pendingRestore.parsed.inventory !== undefined && onRestoreInventory)
  ));

  return (
    <div className="fixed inset-0 z-90 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-sync-title"
        tabIndex={-1}
        className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl h-[min(92dvh,900px)] max-h-[92dvh] min-h-0 flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/30 shadow-inner">
              <RotateCw className={`w-5 h-5 ${isSyncing || isCheckingDiagnostics ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="offline-sync-title" className="font-bold text-base sm:text-lg text-white">สถานะข้อมูลและการสำรอง</h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  ข้อมูลหลักอยู่ในเครื่อง
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ตรวจสอบข้อมูลในเครื่อง คิวงานซ่อม และสถานะสำรองคลังอะไหล่
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isRestoring}
            data-dialog-initial-focus
            aria-label="ปิดหน้าสถานะข้อมูลและการสำรอง"
            className="min-h-11 min-w-11 flex items-center justify-center p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            title="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Global Connection & Quick Action Strip */}
        <div className="px-4 sm:px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-3">
            {/* Connection Status */}
            <div className="flex items-center gap-2">
              {isOnline ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">
                  <Wifi className="w-3.5 h-3.5" />
                  <span>แอปรายงานว่าออนไลน์</span>
                  {diagnostics?.pingLatencyMs !== undefined && (
                    <span className="text-[10px] text-emerald-300/80 font-mono">({diagnostics.pingLatencyMs}ms)</span>
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 font-bold">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>แอปรายงานออฟไลน์ · ข้อมูลหลักอยู่ในเครื่อง</span>
                </span>
              )}
            </div>

            {/* Simulated Toggle for testing offline */}
            {onToggleOnline && (
              <button
                type="button"
                onClick={onToggleOnline}
                aria-label={`จำลองสลับสถานะเครือข่ายเป็น${isOnline ? 'ออฟไลน์' : 'ออนไลน์'}`}
                className="min-h-11 px-2 text-[11px] text-slate-300 hover:text-amber-400 underline underline-offset-2 transition cursor-pointer"
                title="สลับสถานะจำลองเท่านั้น ไม่ได้ตัดการเชื่อมต่ออินเทอร์เน็ตจริง"
              >
                [จำลองสลับโหมด {isOnline ? 'ออฟไลน์' : 'ออนไลน์'}]
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onSendToChat && (
              <button
                type="button"
                onClick={() => {
                  onSendToChat(
                    `น้อง Racing MotorBoy (RCMB) ช่วยสรุปสถานะข้อมูลในเครื่องของร้าน:\n- สถานะเครือข่ายตามเบราว์เซอร์: ${isOnline ? 'ออนไลน์' : 'ออฟไลน์'}\n- คิวงาน: รอซิงค์ ${pendingCount} รายการ, สถานะซิงค์แล้ว ${syncedCount} รายการ, ล้มเหลว ${failedCount} รายการ\n- ลูกค้า ${customers.length} คน และอะไหล่ ${inventoryItems.length} รายการอยู่ในเครื่อง; Cloud Sync สำรองคลังอะไหล่เท่านั้นหลังยืนยัน PIN\nช่วยแนะนำวิธีป้องกันข้อมูลสูญหายโดยไม่อ้างว่าข้อมูลที่ยังไม่ยืนยันขึ้น Cloud แล้ว`
                  );
                  onClose();
                }}
                aria-label="ให้ AI สรุปสถานะข้อมูลในเครื่อง"
                className="min-h-11 px-3 py-1.5 rounded-xl text-amber-300 hover:text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="ให้ AI ช่วยสรุปสถานะออฟไลน์"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">ให้ AI สรุปสถานะ</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRunDiagnostics}
              disabled={isCheckingDiagnostics}
              className="min-h-11 px-3 py-1.5 rounded-xl text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 transition text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="ตรวจสถานะข้อมูลในเครื่องและการเชื่อมต่ออีกครั้ง"
            >
              <Activity className={`w-3.5 h-3.5 text-sky-400 ${isCheckingDiagnostics ? 'animate-pulse' : ''}`} />
              <span>ตรวจเช็คใหม่</span>
            </button>

            <button
              type="button"
              onClick={handleExecuteFullSync}
              disabled={isSyncing || isRestoring}
              className={`min-h-11 px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-md disabled:opacity-50 disabled:cursor-not-allowed ${
                cloudSyncReady
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
              title="ส่งคลังอะไหล่และข้อมูลกลางขึ้น Cloud เมื่อ PIN ผ่าน; ลูกค้าและบิลค้างยังอยู่ในเครื่อง"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'กำลังซิงค์คลัง…' : 'ซิงค์คลัง/ความรู้กลาง'}</span>
            </button>
          </div>
        </div>

        {/* Status notification if any */}
        {syncStatusMsg && (
          <div role="status" aria-live="polite" className="mx-4 sm:mx-5 mt-3 p-3 bg-slate-800/80 border border-slate-700 text-xs rounded-xl flex items-center justify-between gap-3 text-slate-200">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{syncStatusMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncStatusMsg(null)}
              aria-label="ปิดข้อความสถานะ"
              className="min-h-11 min-w-11 shrink-0 text-slate-400 hover:text-white text-xs px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div role="group" aria-label="เลือกหมวดสถานะข้อมูล" className="px-4 sm:px-5 pt-3 flex border-b border-slate-800 gap-2 overflow-x-auto shrink-0">
          <button
            type="button"
            aria-pressed={activeTab === 'diagnostics'}
            onClick={() => setActiveTab('diagnostics')}
            className={`min-h-11 pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'diagnostics'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>สถานะระบบ ({!isOnline ? 'ออฟไลน์' : cloudSyncReady ? 'PIN ผ่าน' : 'ข้อมูลในเครื่อง'})</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'queue'}
            onClick={() => setActiveTab('queue')}
            className={`min-h-11 pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'queue'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>คิวงานในเครื่อง</span>
            {unresolvedQueueCount > 0 && (
              <span className="px-1.5 py-px rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold tabular-nums border border-amber-500/40" aria-label={`มีงานค้างหรือผิดพลาด ${unresolvedQueueCount} รายการ`}>
                {unresolvedQueueCount}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'hygiene'}
            onClick={() => setActiveTab('hygiene')}
            className={`min-h-11 pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'hygiene'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            <span>ย้อนหลัง & ความรู้กลาง</span>
            {conflicts.length > 0 && (
              <span className="px-1.5 py-px rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold tabular-nums border border-rose-500/30">
                {conflicts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'tools'}
            onClick={() => setActiveTab('tools')}
            className={`min-h-11 pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'tools'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="w-4 h-4" />
            <span>สำรองข้อมูล</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-4">
          {/* TAB 1: DIAGNOSTICS */}
          {activeTab === 'diagnostics' && (
            <div className="space-y-4">
              {/* Owner PIN for shared cloud data — the expected value stays on the server. */}
              <div className="p-4 rounded-xl bg-sky-950/30 border border-sky-500/30 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-300">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-white">PIN เจ้าของร้าน · Cloud Sync</h4>
                        {shopInventoryConnected && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                            PIN ผ่านในแท็บนี้
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        สต็อกอะไหล่ซิงค์ข้ามอุปกรณ์หลังยืนยัน PIN · ลูกค้า บิลค้าง และภาพอะไหล่ยังอยู่เฉพาะเครื่อง
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={shopInventoryPin}
                    onChange={(e) => {
                      const next = e.target.value;
                      setShopInventoryPin(next);
                      setShopInventoryConnected(false);
                      if (next.trim() !== syncManager.getShopInventoryPin()) syncManager.clearShopInventoryPin();
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') void handleConnectShopInventory(); }}
                    maxLength={256}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="PIN เจ้าของร้านสำหรับ Cloud Sync"
                    aria-describedby={shopInventoryPinMessage ? 'shop-pin-status' : undefined}
                    placeholder="ใส่ PIN เจ้าของร้าน"
                    className="min-h-11 flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConnectShopInventory()}
                    disabled={isVerifyingShopPin || isSyncing || !shopInventoryPin.trim()}
                    className="min-h-11 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isVerifyingShopPin ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                    <span>{isVerifyingShopPin ? 'กำลังตรวจสอบ…' : 'เชื่อมต่อ Cloud Sync'}</span>
                  </button>
                  {shopInventoryConnected && (
                    <button
                      type="button"
                      onClick={handleDisconnectShopInventory}
                      className="min-h-11 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition"
                    >
                      ตัดการเชื่อมต่อ
                    </button>
                  )}
                </div>
                {shopInventoryPinMessage && (
                  <p id="shop-pin-status" className={`text-[11px] ${shopInventoryConnected ? 'text-emerald-300' : 'text-slate-400'}`} role="status" aria-live="polite">
                    {shopInventoryPinMessage}
                  </p>
                )}
                <p className="text-[10px] text-slate-500">
                  PIN แนบใน header (ไม่ใส่ URL) และเก็บใน session ของแท็บนี้เท่านั้น; เว็บ production ใช้ HTTPS ไม่บันทึกใน localStorage, IndexedDB หรือไฟล์ซิงค์
                </p>
              </div>

              {/* Shop Owner Account Sync Card */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-amber-500/30 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="relative shrink-0">
                    <img
                      src={MOTORBOY_LOGO}
                      alt="MotorBoy Garage"
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full border-2 border-amber-400/80 object-cover shadow-sm"
                    />
                    <span className="absolute -bottom-1 -right-1 p-0.5 rounded-full bg-slate-950 border border-amber-500/40 text-amber-400">
                      <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                    </span>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-sm text-white">
                        {diagnostics?.syncedByAccount?.name || 'ช่างบอย (บอย อะไหล่ยนต์)'}
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 flex items-center gap-1">
                        <span>🏪 บัญชีเครื่องนี้ (ไม่มีบัญชีผู้ใช้)</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5 flex-wrap">
                      <span className="font-mono text-sky-400 font-semibold">
                        {diagnostics?.syncedByAccount?.email || 'local-device'}
                      </span>
                      <span className="text-slate-500">•</span>
                      <span className={`flex items-center gap-1 text-[11px] ${cloudSyncReady ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {cloudSyncReady ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                        {!isOnline
                          ? 'ออฟไลน์ · ข้อมูลคลังจะรอซิงค์เมื่อมีอินเทอร์เน็ต'
                          : cloudSyncReady
                            ? 'PIN ผ่าน · Cloud Sync พร้อมใช้; ลูกค้า/บิลค้าง/ภาพอะไหล่ยังอยู่ในเครื่อง'
                            : 'ยังไม่เชื่อม Cloud Sync · ข้อมูลคลังยังอยู่ในเครื่องจนกว่าจะยืนยัน PIN'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleSyncNow}
                    disabled={isSyncing || isRestoring}
                    className="min-h-11 w-full sm:w-auto px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                    title={cloudSyncReady ? 'ส่งคลังอะไหล่และความรู้กลางด้วย PIN ที่ตรวจผ่านแล้ว' : 'เก็บข้อมูลในเครื่องและตรวจสถานะ; ต้องยืนยัน PIN ก่อนส่งคลังขึ้น Cloud'}
                  >
                    <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>
                      {isSyncing ? 'กำลังซิงค์คลัง…' : cloudSyncReady ? 'ซิงค์คลัง/ความรู้กลาง' : 'บันทึกในเครื่อง/ลองซิงค์'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Summary Health Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-800/80 to-slate-900/90 border border-slate-700/70 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className={`p-3 rounded-2xl ${!isOnline || diagnostics?.overallHealth === 'offline' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : !shopInventoryConnected || diagnostics?.pendingCount || failedCount > 0 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}`}>
                    <Database className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-sm sm:text-base text-white">
                        {!isOnline
                          ? 'ข้อมูลในเครื่องพร้อม · รออินเทอร์เน็ต'
                          : !shopInventoryConnected
                            ? 'ข้อมูลในเครื่องพร้อม · รอ PIN สำหรับ Cloud Sync'
                            : diagnostics?.overallHealth === 'offline'
                              ? 'ระบบรายงานออฟไลน์ · ข้อมูลยังอยู่ในเครื่อง'
                              : failedCount > 0
                                ? `คิวงานในเครื่องล้มเหลว ${failedCount} รายการ`
                                : diagnostics?.pendingCount
                                  ? `มีงานค้างในคิวเครื่องนี้ ${diagnostics.pendingCount} รายการ`
                                  : 'PIN ผ่าน · พร้อมส่งคลังอะไหล่/ความรู้กลางขึ้น Cloud'}
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                        {diagnostics?.indexedDbReady ? 'IndexedDB: พร้อม' : 'LocalStorage: ใช้งานแทน'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Cloud Sync ของเครื่องนี้ล่าสุด: {diagnostics?.lastSyncedAt ? new Date(diagnostics.lastSyncedAt).toLocaleString('th-TH') : 'ยังไม่มีผลซิงค์ที่ยืนยันได้'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
                  <button
                    type="button"
                    onClick={handleExecuteFullSync}
                    disabled={isSyncing || isRestoring}
                    className="min-h-11 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-2 transition cursor-pointer shadow-sm w-full sm:w-auto justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                    title="ส่งคลังอะไหล่และข้อมูลกลางขึ้น Cloud เมื่อยืนยัน PIN สำเร็จ"
                  >
                    <RotateCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>ซิงค์คลัง/ความรู้กลาง</span>
                  </button>
                </div>
              </div>

              {/* Table Diagnostic Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-amber-400" />
                    <span>ตารางฐานข้อมูลที่เชื่อมต่อ (Local Storage & IndexedDB)</span>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    พื้นที่ใช้งาน: ~{diagnostics?.storageEstimateMb || '0.85'} MB
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {diagnostics?.tables.map((table, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded-xl flex items-center justify-between gap-3 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-white">{table.name}</span>
                          <span className="text-[9px] px-1.5 py-px rounded bg-slate-800 text-slate-400 font-mono">
                            {table.storageType}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">{table.description}</p>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-bold text-sm sm:text-base text-amber-400 font-mono">
                          {table.count}
                        </span>
                        <div className="text-[10px] text-slate-500">รายการ</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Conflict Resolution Strategy */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold text-white">นโยบายป้องกันข้อมูลขัดแย้ง (Conflict Resolution)</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold border border-indigo-500/30">
                    Active: {strategy}
                  </span>
                </div>

                <p className="text-slate-400 text-[11px] leading-relaxed">
                  เมื่อมีการแก้ไขข้อมูลเดียวกันจากทั้งโหมดออฟไลน์และออนไลน์พร้อมกัน ระบบจะใช้กลยุทธ์นี้ในการตัดสิน:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button
                    onClick={() => handleChangeStrategy('LAST_WRITE_WINS')}
                    className={`p-2.5 rounded-xl border text-left text-xs transition cursor-pointer flex items-start gap-2 ${
                      strategy === 'LAST_WRITE_WINS'
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="mt-0.5">
                      {strategy === 'LAST_WRITE_WINS' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Radio className="w-3.5 h-3.5 text-slate-600" />
                      )}
                    </div>
                    <div>
                      <div className="font-bold text-white text-[11px]">Last-Write-Wins (แนะนำ)</div>
                      <div className="text-[10px] text-slate-400">ยึดข้อมูลเวลาล่าสุดเป็นหลัก ป้องกันข้อมูลเก่าทับข้อมูลใหม่</div>
                    </div>
                  </button>

                  <button
                    onClick={() => handleChangeStrategy('FIELD_MERGE')}
                    className={`p-2.5 rounded-xl border text-left text-xs transition cursor-pointer flex items-start gap-2 ${
                      strategy === 'FIELD_MERGE'
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="mt-0.5">
                      {strategy === 'FIELD_MERGE' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Radio className="w-3.5 h-3.5 text-slate-600" />
                      )}
                    </div>
                    <div>
                      <div className="font-bold text-white text-[11px]">Smart Field-Merge</div>
                      <div className="text-[10px] text-slate-400">ผสานเฉพาะช่องที่มีการเปลี่ยนแปลงโดยไม่ลบข้อมูลเดิม</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: QUEUE */}
          {activeTab === 'queue' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-slate-400 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                คิวงานและบิลนี้เก็บในเครื่อง; Cloud Sync ปัจจุบันส่งคลังอะไหล่/ความรู้กลางเท่านั้น ไม่ได้อัปโหลดข้อมูลลูกค้าหรือบิลค้าง
              </p>
              {/* Queue Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={filterType === 'all'}
                    onClick={() => setFilterType('all')}
                    className={`min-h-11 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'all'
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ทั้งหมด ({cloudQueueItems.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={filterType === 'pending'}
                    onClick={() => setFilterType('pending')}
                    className={`min-h-11 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'pending'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    รอซิงค์ ({pendingCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={filterType === 'synced'}
                    onClick={() => setFilterType('synced')}
                    className={`min-h-11 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'synced'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    สถานะซิงค์แล้ว ({syncedCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={filterType === 'failed'}
                    onClick={() => setFilterType('failed')}
                    className={`min-h-11 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'failed'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ล้มเหลว ({failedCount})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddSampleOfflineCase}
                    disabled={!onAddPendingItem}
                    className="min-h-11 px-2.5 py-1 text-xs text-amber-300 hover:text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-lg flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>+ เพิ่มเคสทดสอบ</span>
                  </button>

                  {syncedCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearSynced}
                      className="min-h-11 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200 bg-slate-800 rounded-lg transition cursor-pointer"
                    >
                      ล้างที่ซิงค์แล้ว
                    </button>
                  )}
                </div>
              </div>

              {/* Items List */}
              {filteredItems.length === 0 ? (
                <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl p-6">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400/50 mx-auto mb-2" />
                  <div className="text-sm font-bold text-slate-300">ไม่มีรายการในคิวตามตัวกรองนี้</div>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    ไม่มีรายการตามตัวกรองนี้ · ไม่ได้แปลว่าข้อมูลลูกค้าหรือบิลถูกสำรองขึ้น Cloud; ใช้ไฟล์สำรองเพื่อสำรองข้อมูลในเครื่อง
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredItems.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 transition ${
                        item.status === 'sync_pending'
                          ? 'bg-slate-900/90 border-amber-500/30 shadow-xs'
                          : item.status === 'failed'
                            ? 'bg-rose-950/20 border-rose-500/30'
                            : 'bg-slate-950/60 border-slate-800 opacity-80'
                      }`}
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-white">{item.title}</span>
                          {item.status === 'synced' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>สถานะซิงค์แล้ว</span>
                            </span>
                          ) : item.status === 'failed' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>ซิงค์ไม่สำเร็จ · ยังอยู่ในเครื่อง</span>
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold border border-amber-500/30 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>รอซิงค์ · ยังอยู่ในเครื่อง</span>
                            </span>
                          )}
                          {item.bikeModel && (
                            <span className="text-[10px] px-1.5 py-px rounded bg-slate-800 text-slate-300 font-mono">
                              {item.bikeModel}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-400 line-clamp-2">{item.details}</p>

                        <div className="flex items-center gap-3 text-[10px] text-slate-500">
                          <span>บันทึกเมื่อ: {new Date(item.createdAt).toLocaleString('th-TH')}</span>
                          {item.syncedAt && (
                            <span className="text-emerald-400/80">
                              ซิงค์เมื่อ: {new Date(item.syncedAt).toLocaleTimeString('th-TH')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onClearItem(item.id)}
                          aria-label={`ลบรายการ ${item.title} ออกจากคิวในเครื่อง`}
                          className="min-h-11 min-w-11 p-1.5 text-slate-400 hover:text-rose-400 transition cursor-pointer rounded-lg hover:bg-slate-800"
                          title="ลบรายการออกจากคิวในเครื่อง"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: HYGIENE, SNAPSHOTS, CONFLICTS & CENTRAL KB */}
          {activeTab === 'hygiene' && (
            <div className="space-y-4">
              {/* Weekly Reorganization & Central KB */}
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                    <BookOpen className="w-4 h-4 text-amber-400" />
                    <span>จัดระเบียบข้อมูลรายสัปดาห์ & ความรู้กลาง (ไม่ระบุร้าน)</span>
                  </div>
                    <button
                    type="button"
                    onClick={handleTriggerWeeklyHygiene}
                    disabled={isRunningHygiene}
                    className="min-h-11 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  >
                    <RotateCw className={`w-3.5 h-3.5 ${isRunningHygiene ? 'animate-spin' : ''}`} />
                    <span>{isRunningHygiene ? 'กำลังจัดระเบียบ...' : 'จัดระเบียบตอนนี้'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400">ความรู้กลาง (รายการ)</div>
                    <div className="text-base font-bold text-amber-400 font-mono tabular-nums">
                      {centralEntries.length}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400">เก็บเข้าคลังเก่า (&gt;7 วัน)</div>
                    <div className="text-base font-bold text-emerald-400 font-mono tabular-nums">
                      {diagnostics?.archivedCount ?? 0}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400">จัดระเบียบล่าสุด</div>
                    <div className="text-[11px] font-bold text-slate-200 mt-1 tabular-nums">
                      {diagnostics?.lastWeeklyHygieneAt
                        ? new Date(diagnostics.lastWeeklyHygieneAt).toLocaleDateString('th-TH')
                        : 'ยังไม่เคยรัน'}
                    </div>
                  </div>
                </div>
                {weeklyAnalysis && (
                  <div className="p-3 rounded-lg bg-slate-900/90 border border-amber-500/20 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-amber-300">
                        ผลวิเคราะห์ข้อมูลเก่าอัตโนมัติ (วิเคราะห์แล้ว {weeklyAnalysis.totalAnalyzed} เคส)
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        รอบถัดไป: {new Date(weeklyAnalysis.nextScheduledAt).toLocaleDateString('th-TH')}
                      </span>
                    </div>
                    {weeklyAnalysis.topSystems.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-400">ระบบงานพบบ่อย:</span>
                        {weeklyAnalysis.topSystems.slice(0, 4).map((sys) => (
                          <span
                            key={sys.system}
                            className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 tabular-nums"
                          >
                            {sys.label} ({sys.count})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {centralEntries.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                    {centralEntries.slice(0, 12).map((kb) => (
                      <div
                        key={kb.id}
                        className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {kb.bikeModel} • {kb.system}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{kb.symptomPattern}</div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div className="text-amber-300 font-bold text-[11px]">
                            อะไหล่ ฿{kb.estimatedPartsMin.toLocaleString()}–{kb.estimatedPartsMax.toLocaleString()}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            แรง ฿{kb.estimatedLaborMin.toLocaleString()}–{kb.estimatedLaborMax.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Snapshots Rollback Section */}
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                    <RotateCcw className="w-4 h-4 text-sky-400" />
                    <span>จุดสำรองและย้อนข้อมูล (เก็บสูงสุด 5 จุด)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateManualSnapshot}
                    disabled={isCreatingSnapshot || isRestoring}
                    className="min-h-11 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-xs border border-slate-700 transition cursor-pointer disabled:opacity-50"
                  >
                    {isCreatingSnapshot ? 'กำลังสร้างจุดสำรอง…' : '+ สำรองคิวงานตอนนี้'}
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  การย้อนกลับจะแทนที่เฉพาะชุดข้อมูลที่มีในจุดนั้น (ไม่ผสานกับข้อมูลปัจจุบัน) และระบบจะสำรองข้อมูลปัจจุบันก่อนให้ · Snapshot ไม่รวมภาพอะไหล่; ปุ่มสำรองด้วยมือเก็บเฉพาะคิวงานในเครื่อง
                </p>
                {snapshots.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded-lg">
                    ยังไม่มีจุดสำรองที่อ่านได้ · ระบบสร้างอัตโนมัติก่อนซิงค์คลังหรือใช้ปุ่มสำรองคิวงานด้านบน
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {snapshots.map((snap) => (
                      <div key={snap.id} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-200 truncate">{snap.summary}</div>
                            <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                              {new Date(snap.createdAt).toLocaleString('th-TH')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setConfirmRollbackId(confirmRollbackId === snap.id ? null : snap.id)}
                            disabled={isRestoring || isCreatingSnapshot}
                            aria-expanded={confirmRollbackId === snap.id}
                            className="min-h-11 px-3 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-bold shrink-0 transition cursor-pointer disabled:opacity-50"
                          >
                            ย้อนกลับ…
                          </button>
                        </div>
                        {confirmRollbackId === snap.id && (
                          <div role="group" aria-labelledby={`rollback-confirm-title-${snap.id}`} className="p-3 rounded-lg bg-rose-950/30 border border-rose-500/40 space-y-2">
                            <p id={`rollback-confirm-title-${snap.id}`} className="text-xs leading-relaxed text-rose-100">
                              ยืนยันแทนที่ชุดข้อมูลที่อยู่ในจุดนี้หรือไม่? ข้อมูลปัจจุบันในหมวดเดียวกันจะถูกแทนที่ ไม่ได้ผสาน · สร้างจุดสำรองข้อมูลปัจจุบันก่อนย้อน
                            </p>
                            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmRollbackId(null)}
                                disabled={isRestoring}
                                className="min-h-11 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold disabled:opacity-50"
                              >
                                ยกเลิก
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRollbackSnapshot(snap.id)}
                                disabled={isRestoring}
                                className="min-h-11 px-3 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                              >
                                {isRestoring ? 'กำลังตรวจและย้อนข้อมูล…' : 'ยืนยันแทนที่ข้อมูลจากจุดนี้'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Conflict Log Section */}
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    <span>ประวัติข้อมูลชนกันระหว่างเครื่อง (Conflict Log)</span>
                  </div>
                  {conflicts.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearConflictLogs}
                      className="min-h-11 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition cursor-pointer"
                    >
                      ล้างประวัติ
                    </button>
                  )}
                </div>
                {conflicts.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded-lg">
                    ไม่พบประวัติข้อมูลชนกันในรอบนี้
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar">
                    {conflicts.map((conf) => (
                      <div
                        key={conf.id}
                        className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="text-slate-200 font-semibold truncate block">{conf.recordLabel}</span>
                          <span className="text-slate-400 block">
                            {conf.entityType} · ยึดฝั่ง {conf.winner} ({conf.strategy})
                          </span>
                          {(conf.localSummary || conf.remoteSummary) && (
                            <span className="text-[10px] text-slate-500 block truncate">
                              เครื่อง: {conf.localSummary || '-'} vs Cloud: {conf.remoteSummary || '-'}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono tabular-nums shrink-0">
                          {new Date(conf.resolvedAt).toLocaleTimeString('th-TH')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: TOOLS & BACKUP */}
          {activeTab === 'tools' && (
            <div className="space-y-4">
              {/* Local Storage & Export */}
              <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                  <Download className="w-4 h-4 text-amber-400" />
                  <span>ส่งออกไฟล์สำรองข้อมูลในเครื่อง</span>
                </div>
                <p className="text-slate-400 text-xs leading-relaxed">
                  ไฟล์ JSON รวมคลังอะไหล่ {inventoryItems.length} รายการ ทะเบียนลูกค้า {customers.length} คน และคิวงาน/บิล {pendingItems.length} รายการ พร้อมข้อมูลภาพอะไหล่ที่มีในเครื่อง
                </p>
                <p role="note" className="text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3 text-xs leading-relaxed">
                  ไฟล์มีข้อมูลส่วนบุคคล เช่น ชื่อลูกค้า เบอร์โทร ทะเบียนรถ และประวัติซ่อม · เก็บในอุปกรณ์หรือพื้นที่ส่วนตัวที่จำกัดสิทธิ์/เข้ารหัส อย่าส่งต่อสาธารณะ
                </p>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="min-h-12 w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs rounded-xl flex items-center justify-center gap-2 border border-amber-500/30 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>ดาวน์โหลดไฟล์สำรอง (.json)</span>
                </button>
              </div>

              {/* Import / Restore */}
              <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                  <Upload className="w-4 h-4 text-sky-400" />
                  <span>กู้คืนข้อมูลจากไฟล์ JSON</span>
                </div>
                <p id="backup-import-help" className="text-slate-400 text-xs leading-relaxed">
                  ไฟล์ต้องมีอย่างน้อยหนึ่งชุดข้อมูล · ขนาดไม่เกิน 25 MB · ระบบตรวจโครงสร้างก่อนแสดงตัวอย่าง และจะยังไม่เปลี่ยนข้อมูลจนกว่าจะยืนยัน
                </p>
                <label className="min-h-12 w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-xs rounded-xl flex items-center justify-center gap-2 border border-sky-500/30 transition cursor-pointer focus-within:ring-2 focus-within:ring-sky-400">
                  <Upload className="w-4 h-4" />
                  <span>{isReadingBackup ? 'กำลังตรวจไฟล์…' : 'เลือกไฟล์สำรองเพื่อดูตัวอย่าง'}</span>
                  <input
                    ref={backupInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportBackup}
                    disabled={isReadingBackup || isRestoring}
                    aria-label="เลือกไฟล์สำรองข้อมูล JSON"
                    aria-describedby="backup-import-help"
                    className="sr-only"
                  />
                </label>

                {pendingRestore && (
                  <div
                    ref={restorePreviewRef}
                    tabIndex={-1}
                    role="group"
                    aria-labelledby="backup-restore-preview-title"
                    className="p-3 sm:p-4 rounded-xl bg-sky-950/30 border border-sky-500/40 space-y-3"
                  >
                    <div>
                      <h5 id="backup-restore-preview-title" className="text-sm font-bold text-white">ตรวจสอบข้อมูลก่อนกู้คืน</h5>
                      <p className="text-xs text-slate-300 mt-1 break-words">ไฟล์: {pendingRestore.fileName}</p>
                    </div>
                    <ul className="space-y-1 text-xs text-slate-200">
                      {pendingRestore.parsed.customers !== undefined && (
                        <li>ลูกค้า: {pendingRestore.parsed.counts.customers} คน (ปัจจุบัน {customers.length} คน){pendingRestore.parsed.counts.customers === 0 ? ' · จะแทนที่ด้วยรายการว่าง' : ''}</li>
                      )}
                      {pendingRestore.parsed.inventory !== undefined && (
                        <li>คลังอะไหล่: {pendingRestore.parsed.counts.inventory} รายการ (ปัจจุบัน {inventoryItems.length} รายการ){pendingRestore.parsed.counts.inventory === 0 ? ' · จะล้างรายการคลังปัจจุบัน' : ''}</li>
                      )}
                      {pendingRestore.parsed.pendingItems !== undefined && (
                        <li>คิวงาน/บิลในเครื่อง: {pendingRestore.parsed.counts.pendingItems} รายการ (ปัจจุบัน {pendingItems.length} รายการ){pendingRestore.parsed.counts.pendingItems === 0 ? ' · จะล้างรายการคิวปัจจุบัน' : ''}</li>
                      )}
                    </ul>
                    <p role="note" className="text-xs leading-relaxed text-amber-200 bg-amber-500/10 rounded-lg p-3">
                      การยืนยันจะแทนที่เฉพาะชุดข้อมูลที่ไฟล์มี ไม่ได้ผสานกับข้อมูลเดิม และสร้างจุดสำรองข้อมูลปัจจุบันก่อน · จุดสำรองไม่รวมภาพอะไหล่
                    </p>
                    {!restoreCanRun && (
                      <p role="alert" className="text-xs text-rose-200">หน้านี้ไม่มีตัวจัดเก็บสำหรับชุดข้อมูลในไฟล์ จึงกู้คืนไม่ได้</p>
                    )}
                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingRestore(null)}
                        disabled={isRestoring}
                        className="min-h-11 px-4 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold disabled:opacity-50"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConfirmRestore()}
                        disabled={!restoreCanRun || isRestoring || isReadingBackup}
                        className="min-h-11 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isRestoring ? 'กำลังสำรองและกู้คืน…' : 'ยืนยันแทนที่ข้อมูล'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Test Simulator */}
              <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-xs">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>วิธีทดสอบระบบออฟไลน์และการซิงค์ข้อมูล:</span>
                </div>
                <ol className="list-decimal list-inside text-[11px] text-slate-300 space-y-1 leading-relaxed">
                  <li>กดปุ่ม <strong>[จำลองสลับโหมด ออฟไลน์]</strong> ด้านบนเพื่อจำลองว่าเน็ตหลุด</li>
                  <li>กดปุ่ม <strong>+ เพิ่มเคสทดสอบ</strong> หรือสร้างบิล/เปิดเคสรับรถในโปรแกรม</li>
                  <li>สร้างเคสทดสอบเพื่อดูว่าข้อมูลถูกเก็บในเครื่อง โดยไม่ต้องพึ่ง Cloud</li>
                  <li>เมื่อสลับกลับเป็น <strong>ออนไลน์</strong> กด <strong>ซิงค์คลัง/ความรู้กลาง</strong> เพื่อส่งข้อมูลส่วนที่รองรับ · คิวงานและบิลยังอยู่ในเครื่อง</li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-900/90 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="text-xs text-slate-400" role="status" aria-live="polite">
            {unresolvedQueueCount > 0 ? (
              <span className="text-amber-300 font-bold">
                คิวในเครื่อง: {pendingCount} รายการรอ · {failedCount} รายการล้มเหลว
              </span>
            ) : (
              <span className="text-slate-300 flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" /> ไม่มีงานที่รอในคิวเครื่องนี้ · สถานะ Cloud แสดงแยกด้านบน
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isRestoring}
              className="min-h-11 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
