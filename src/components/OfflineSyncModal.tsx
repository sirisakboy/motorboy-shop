import React, { useState, useEffect } from 'react';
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
import { syncManager, SyncDiagnosticReport, SyncStrategy } from '../lib/syncManager';
import { parseBackupPayload } from '../services/invoiceMath';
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
  onSyncAll: () => Promise<void> | void;
  onAddPendingItem?: (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => void;
  onClearItem: (id: string) => void;
  onUpdateItem?: (id: string, updates: Partial<PendingSyncItem>) => void;
  onClearSynced: () => void;
  onRestoreBackup?: (items: PendingSyncItem[]) => void;
  onRestoreCustomers?: (customers: Customer[]) => void;
  onRestoreInventory?: (items: InventoryItem[]) => void;
  onRunWeeklyHygiene?: () => Promise<void>;
  onSendToChat?: (prompt: string) => void;
}

type TabType = 'diagnostics' | 'queue' | 'hygiene' | 'tools';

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
  const [diagnostics, setDiagnostics] = useState<SyncDiagnosticReport | null>(null);
  const [snapshots, setSnapshots] = useState<SyncSnapshotRecord[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [centralEntries, setCentralEntries] = useState<CentralKnowledgeRecord[]>([]);
  const [weeklyAnalysis, setWeeklyAnalysis] = useState<WeeklyOldDataAnalysis | null>(null);
  const [isCheckingDiagnostics, setIsCheckingDiagnostics] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<SyncStrategy>(syncManager.getStrategy());
  const [filterType, setFilterType] = useState<'all' | 'pending' | 'synced'>('all');
  const [shopInventoryPin, setShopInventoryPin] = useState(() => syncManager.getShopInventoryPin());
  const [isVerifyingShopPin, setIsVerifyingShopPin] = useState(false);
  const [shopInventoryConnected, setShopInventoryConnected] = useState(false);
  const [shopInventoryPinMessage, setShopInventoryPinMessage] = useState('');

  const pendingCount = pendingItems.filter((i) => i.status === 'sync_pending').length;
  const syncedCount = pendingItems.filter((i) => i.status === 'synced').length;
  const cloudSyncReady = shopInventoryConnected && isOnline;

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
        setShopInventoryPinMessage('PIN ถูกต้อง · เชื่อมต่อแล้วและเก็บไว้เฉพาะแท็บนี้');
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
    await syncManager.createSnapshot(
      'manual_checkpoint',
      { pendingItems },
      `จุดสำรองด้วยมือ (${pendingItems.length} งานในคิว)`
    );
    await handleRunDiagnostics();
    setSyncStatusMsg('✅ สร้าง Snapshot จุดย้อนกลับก่อนซิงค์เรียบร้อยแล้ว');
  };

  const handleRollbackSnapshot = async (snapshotId: string) => {
    const payload = await syncManager.parseSnapshotPayload(snapshotId);
    if (!payload) {
      setSyncStatusMsg('⚠️ ไม่พบข้อมูล Snapshot นี้');
      return;
    }
    const restoredParts: string[] = [];
    if (Array.isArray(payload.pendingItems) && onRestoreBackup) {
      onRestoreBackup(payload.pendingItems);
      await syncManager.replacePendingItems(payload.pendingItems);
      restoredParts.push(`คิว/ประวัติ ${payload.pendingItems.length} รายการ`);
    }
    if (Array.isArray(payload.customers) && onRestoreCustomers) {
      onRestoreCustomers(payload.customers);
      restoredParts.push(`ลูกค้า ${payload.customers.length} คน`);
    }
    if (Array.isArray(payload.inventoryItems) && onRestoreInventory) {
      onRestoreInventory(payload.inventoryItems);
      restoredParts.push(`คลังอะไหล่ ${payload.inventoryItems.length} รายการ`);
    }
    if (restoredParts.length > 0) {
      setSyncStatusMsg(`⏪ ย้อนกลับข้อมูลจาก Snapshot สำเร็จ: ${restoredParts.join(' · ')}`);
    } else {
      setSyncStatusMsg('ℹ️ Snapshot นี้สำรองข้อมูลหน้าอะไหล่/อาการ (ไม่มีรายการคิวงานให้ย้อน)');
    }
    await handleRunDiagnostics();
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
          onRestoreBackup(res.keptPendingItems);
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

  const handleExecuteFullSync = async () => {
    setIsSyncing(true);
    setSyncStatusMsg(null);
    try {
      await onSyncAll();
      await handleRunDiagnostics();
      setSyncStatusMsg(
        !isOnline
          ? '✅ บันทึกข้อมูลในเครื่องแล้ว (ออฟไลน์ — รอเชื่อมต่อเน็ตและ PIN เจ้าของร้านเพื่อซิงค์ข้อมูลกลาง)'
          : syncManager.getShopInventoryPin()
          ? 'ℹ️ ซิงค์ข้อมูลในเครื่องเสร็จแล้ว; หากข้อมูลกลางไม่อัปเดต ให้ตรวจ PIN/สถานะเซิร์ฟเวอร์ในการ์ดด้านบน'
          : 'ℹ️ ข้อมูลในเครื่องพร้อมแล้ว; ยังไม่ได้เชื่อมต่อ Cloud Sync — ใส่ PIN เจ้าของร้านในการ์ดด้านบนก่อน'
      );
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ เกิดข้อผิดพลาดในการซิงค์: ${err?.message || 'โปรดตรวจสอบการเชื่อมต่อ'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    setSyncStatusMsg(null);
    try {
      await onSyncAll();
      await handleRunDiagnostics();
      setSyncStatusMsg(
        syncManager.getShopInventoryPin()
          ? 'ℹ️ บันทึกข้อมูลในเครื่องเรียบร้อย; หาก Cloud Sync ไม่อัปเดต ให้ตรวจ PIN/สถานะเซิร์ฟเวอร์ในการ์ดด้านบน'
          : 'ℹ️ บันทึกข้อมูลในเครื่องเรียบร้อย; ยังไม่ได้เชื่อมต่อ Cloud Sync ด้วย PIN เจ้าของร้าน'
      );
    } catch (err: any) {
      setSyncStatusMsg(`⚠️ เกิดข้อผิดพลาด: ${err?.message || 'โปรดตรวจสอบการเชื่อมต่อ'}`);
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

      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backupData, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `motorboy_sync_backup_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setSyncStatusMsg('💾 ส่งออกไฟล์สำรองข้อมูล JSON สำเร็จเรียบร้อย');
    } catch (e) {
      setSyncStatusMsg('เกิดข้อผิดพลาดในการส่งออกไฟล์สำรองข้อมูล');
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    const fileReader = new FileReader();
    fileReader.onload = async (event) => {
      try {
        const parsedRaw = JSON.parse(event.target?.result as string);
        const parsed = parseBackupPayload(parsedRaw);
        if (!parsed.valid) {
          setSyncStatusMsg('⚠️ รูปแบบไฟล์สำรองข้อมูลไม่ถูกต้อง (ไม่พบข้อมูลลูกค้า คลังอะไหล่ หรือประวัติงานซ่อม)');
          return;
        }

        // สร้าง Snapshot ก่อนทับข้อมูลเดิม กันพลาดย้อนกลับได้
        await syncManager.createSnapshot(
          'manual_checkpoint',
          { pendingItems, customers, inventoryItems },
          `สำรองอัตโนมัติก่อนกู้คืน Backup (${customers.length} ลูกค้า / ${inventoryItems.length} อะไหล่ / ${pendingItems.length} คิว)`
        );

        const summaryParts: string[] = [];
        if (parsed.customers && onRestoreCustomers) {
          onRestoreCustomers(parsed.customers);
          summaryParts.push(`ลูกค้า ${parsed.counts.customers} ราย`);
        }
        if (parsed.inventory && onRestoreInventory) {
          onRestoreInventory(parsed.inventory);
          summaryParts.push(`คลังอะไหล่ ${parsed.counts.inventory} รายการ`);
        }
        if (parsed.pendingItems && onRestoreBackup) {
          onRestoreBackup(parsed.pendingItems);
          await syncManager.replacePendingItems(parsed.pendingItems);
          summaryParts.push(`บิล/ประวัติงานซ่อม ${parsed.counts.pendingItems} รายการ`);
        }

        setSyncStatusMsg(`📥 กู้คืนข้อมูลสำเร็จแล้ว: ${summaryParts.join(' · ')}`);
        await handleRunDiagnostics();
      } catch {
        setSyncStatusMsg('⚠️ ไม่สามารถอ่านไฟล์ JSON ที่นำเข้าได้');
      } finally {
        inputEl.value = '';
      }
    };
    fileReader.readAsText(file, 'UTF-8');
  };

  if (!isOpen) return null;

  const filteredItems = pendingItems.filter((item) => {
    if (filterType === 'pending') return item.status === 'sync_pending';
    if (filterType === 'synced') return item.status === 'synced';
    return true;
  });

  return (
    <div className="fixed inset-0 z-90 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl h-[min(92dvh,900px)] max-h-[92dvh] min-h-0 flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/30 shadow-inner">
              <RotateCw className={`w-5 h-5 ${isSyncing || isCheckingDiagnostics ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base sm:text-lg text-white">ตรวจเช็คการซิงค์ข้อมูล & ฐานข้อมูลออฟไลน์</h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  Dexie + IndexedDB
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ตรวจสอบความสมบูรณ์ของข้อมูลในเครื่อง คิวงานซ่อม และการซิงค์ข้อมูลสองทาง
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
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
                  <span>เชื่อมต่อออนไลน์</span>
                  {diagnostics?.pingLatencyMs !== undefined && (
                    <span className="text-[10px] text-emerald-300/80 font-mono">({diagnostics.pingLatencyMs}ms)</span>
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 font-bold">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>ทำงานออฟไลน์ (Local Only)</span>
                </span>
              )}
            </div>

            {/* Simulated Toggle for testing offline */}
            {onToggleOnline && (
              <button
                onClick={onToggleOnline}
                className="text-[11px] text-slate-400 hover:text-amber-400 underline underline-offset-2 transition cursor-pointer"
                title="คลิกเพื่อจำลองการตัด/ต่อเน็ตเพื่อทดสอบ"
              >
                [จำลองสลับโหมด {isOnline ? 'ออฟไลน์' : 'ออนไลน์'}]
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onSendToChat && (
              <button
                onClick={() => {
                  onSendToChat(
                    `น้อง Racing MotorBoy (RCMB) ช่วยสรุปและวิเคราะห์รายงานสถานะออฟไลน์ของร้าน:\n- สถานะเครือข่าย: ${isOnline ? 'เชื่อมต่อออนไลน์ปกติ' : 'ทำงานออฟไลน์ (Local Dexie)'}\n- ข้อมูลค้างซิงค์: ${pendingCount} รายการ (ซิงค์แล้ว ${syncedCount} รายการ)\n- ลูกค้าในระบบ: ${customers.length} คน\n- อะไหล่ในสต็อก: ${inventoryItems.length} รายการ\nช่วยประเมินความพร้อมและสรุปวิธีป้องกันข้อมูลสูญหายสำหรับอู่ให้ทีครับ`
                  );
                  onClose();
                }}
                className="px-3 py-1.5 rounded-xl text-amber-300 hover:text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="ให้ AI ช่วยสรุปสถานะออฟไลน์"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">ให้ AI สรุปสถานะ</span>
              </button>
            )}

            <button
              onClick={handleRunDiagnostics}
              disabled={isCheckingDiagnostics}
              className="px-3 py-1.5 rounded-xl text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 transition text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              title="ตรวจสุขภาพระบบใหม่"
            >
              <Activity className={`w-3.5 h-3.5 text-sky-400 ${isCheckingDiagnostics ? 'animate-pulse' : ''}`} />
              <span>ตรวจเช็คใหม่</span>
            </button>

            <button
              onClick={handleExecuteFullSync}
              disabled={isSyncing}
              className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-md ${
                pendingCount > 0
                  ? 'bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'กำลังซิงค์...' : pendingCount > 0 ? `ซิงค์ทันที (${pendingCount})` : 'ซิงค์ข้อมูลทั้งหมด'}</span>
            </button>
          </div>
        </div>

        {/* Status notification if any */}
        {syncStatusMsg && (
          <div className="mx-4 sm:mx-5 mt-3 p-3 bg-slate-800/80 border border-slate-700 text-xs rounded-xl flex items-center justify-between text-slate-200">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{syncStatusMsg}</span>
            </div>
            <button
              onClick={() => setSyncStatusMsg(null)}
              className="text-slate-400 hover:text-white text-xs px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-5 pt-3 flex border-b border-slate-800 gap-2 overflow-x-auto shrink-0">
          <button
            onClick={() => setActiveTab('diagnostics')}
            className={`pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'diagnostics'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>สถานะระบบ ({diagnostics?.overallHealth === 'excellent' ? 'สมบูรณ์' : 'พร้อมซิงค์'})</span>
          </button>

          <button
            onClick={() => setActiveTab('queue')}
            className={`pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'queue'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>คิวรอซิงค์</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-px rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold tabular-nums border border-amber-500/40">
                {pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('hygiene')}
            className={`pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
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
            onClick={() => setActiveTab('tools')}
            className={`pb-2.5 px-3 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer shrink-0 ${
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
                            เชื่อมต่อแล้ว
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
                    placeholder="ใส่ PIN เจ้าของร้าน"
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConnectShopInventory()}
                    disabled={isVerifyingShopPin || !shopInventoryPin.trim()}
                    className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isVerifyingShopPin ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                    <span>{isVerifyingShopPin ? 'กำลังตรวจสอบ…' : 'เชื่อมต่อ Cloud Sync'}</span>
                  </button>
                  {shopInventoryConnected && (
                    <button
                      type="button"
                      onClick={handleDisconnectShopInventory}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition"
                    >
                      ตัดการเชื่อมต่อ
                    </button>
                  )}
                </div>
                {shopInventoryPinMessage && (
                  <p className={`text-[11px] ${shopInventoryConnected ? 'text-emerald-300' : 'text-slate-400'}`} role="status">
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
                    onClick={handleSyncNow}
                    disabled={isSyncing}
                    className="w-full sm:w-auto px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md"
                    title={cloudSyncReady ? 'ซิงค์คลังอะไหล่ด้วย PIN ที่ตรวจสอบแล้ว' : 'บันทึกข้อมูลในเครื่อง; เชื่อมต่อด้วย PIN เจ้าของร้านจากการ์ดด้านบนเพื่อซิงค์คลัง'}
                  >
                    <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>
                      {isSyncing ? 'กำลังบันทึก…' : cloudSyncReady ? 'ซิงค์คลังอะไหล่เดี๋ยวนี้' : 'บันทึกข้อมูลในเครื่อง'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Summary Health Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-800/80 to-slate-900/90 border border-slate-700/70 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className={`p-3 rounded-2xl ${!isOnline || diagnostics?.overallHealth === 'offline' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : !shopInventoryConnected || diagnostics?.pendingCount ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}`}>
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
                              ? 'ระบบทำงานในโหมดออฟไลน์ (Local Safe)'
                              : diagnostics?.pendingCount
                                ? `มีรายการรอซิงค์ ${diagnostics.pendingCount} รายการ`
                                : 'ฐานข้อมูลและ Cloud Sync พร้อมใช้งาน'}
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                        {diagnostics?.indexedDbReady ? 'IndexedDB: ออนไลน์' : 'LocalStorage Mode'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      ซิงค์ล่าสุด: {diagnostics?.lastSyncedAt ? new Date(diagnostics.lastSyncedAt).toLocaleString('th-TH') : 'ยังไม่เคยซิงค์ในรอบนี้'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
                  <button
                    onClick={handleExecuteFullSync}
                    disabled={isSyncing}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-2 transition cursor-pointer shadow-sm w-full sm:w-auto justify-center"
                  >
                    <RotateCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>กดซิงค์ทั้งหมดเดี๋ยวนี้</span>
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
              {/* Queue Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setFilterType('all')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'all'
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ทั้งหมด ({pendingItems.length})
                  </button>
                  <button
                    onClick={() => setFilterType('pending')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'pending'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    รอซิงค์ ({pendingCount})
                  </button>
                  <button
                    onClick={() => setFilterType('synced')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      filterType === 'synced'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ซิงค์แล้ว ({syncedCount})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddSampleOfflineCase}
                    className="px-2.5 py-1 text-xs text-amber-300 hover:text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-lg flex items-center gap-1 transition cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>+ เพิ่มเคสทดสอบ</span>
                  </button>

                  {syncedCount > 0 && (
                    <button
                      onClick={onClearSynced}
                      className="px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200 bg-slate-800 rounded-lg transition cursor-pointer"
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
                    ข้อมูลทั้งหมดได้รับการบันทึกและซิงค์เรียบร้อยแล้ว หรือท่านสามารถกดปุ่ม "+ เพิ่มเคสทดสอบ" ด้านบนเพื่อทดลองได้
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
                          : 'bg-slate-950/60 border-slate-800 opacity-80'
                      }`}
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-white">{item.title}</span>
                          {item.status === 'synced' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>ซิงค์สำเร็จแล้ว</span>
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold border border-amber-500/30 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>รอการซิงค์</span>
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
                          onClick={() => onClearItem(item.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 transition cursor-pointer rounded-lg hover:bg-slate-800"
                          title="ลบรายการ"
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
                    onClick={handleTriggerWeeklyHygiene}
                    disabled={isRunningHygiene}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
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
                    <span>จุดย้อนกลับก่อนซิงค์ (Snapshots สูงสุด 5 จุด)</span>
                  </div>
                  <button
                    onClick={handleCreateManualSnapshot}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-xs border border-slate-700 transition cursor-pointer"
                  >
                    + สร้างจุดสำรองตอนนี้
                  </button>
                </div>
                {snapshots.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded-lg">
                    ยังไม่มี Snapshot (ระบบจะสร้างอัตโนมัติก่อนดึงข้อมูลคลาวด์มาทับ หรือกดสร้างด้วยมือ)
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-200 truncate">{snap.summary}</div>
                          <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                            {new Date(snap.createdAt).toLocaleString('th-TH')}
                          </div>
                        </div>
                        <button
                          onClick={() => handleRollbackSnapshot(snap.id)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-bold shrink-0 transition cursor-pointer"
                        >
                          ย้อนกลับจุดนี้
                        </button>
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
                      onClick={handleClearConflictLogs}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition cursor-pointer"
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
                  <span>ส่งออกและสำรองข้อมูลฉุกเฉิน (Full Local Backup)</span>
                </div>
                <p className="text-slate-400 text-xs leading-relaxed">
                  ดาวน์โหลดไฟล์สำรองข้อมูล JSON รวมทั้งรายการคลังอะไหล่ ({inventoryItems.length} รายการ), 
                  ทะเบียนลูกค้า ({customers.length} คน) และคิวงานซ่อมออฟไลน์ เพื่อเก็บไว้บนแฟลชไดรฟ์หรือ Google Drive
                </p>
                <button
                  onClick={handleExportBackup}
                  className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs rounded-xl flex items-center justify-center gap-2 border border-amber-500/30 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>ดาวน์โหลดไฟล์สำรองข้อมูล (.json)</span>
                </button>
              </div>

              {/* Import / Restore */}
              <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                  <Upload className="w-4 h-4 text-sky-400" />
                  <span>กู้คืนข้อมูลจากไฟล์สำรอง (Restore Backup)</span>
                </div>
                <p className="text-slate-400 text-xs leading-relaxed">
                  เลือกไฟล์ JSON ที่เคยสำรองไว้เพื่อนำข้อมูลลูกค้า คลังอะไหล่ และคิวงานซ่อม/บิลกลับเข้ามาสู่ระบบ (สร้างจุดสำรองก่อนกู้คืนให้อัตโนมัติ)
                </p>
                <label className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-xs rounded-xl flex items-center justify-center gap-2 border border-sky-500/30 transition cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>เลือกไฟล์ JSON เพื่อกู้คืน</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleImportBackup}
                    className="hidden"
                  />
                </label>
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
                  <li>สังเกตว่าโปรแกรมยังทำงานได้ปกติ 100% ข้อมูลจะถูกเก็บใน IndexedDB ทันที</li>
                  <li>เมื่อสลับกลับเป็น <strong>ออนไลน์</strong> ให้กดปุ่ม <strong>"ซิงค์ทันที"</strong> เพื่อตรวจสอบการอัปเดต</li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between">
          <div className="text-xs text-slate-400">
            {pendingCount > 0 ? (
              <span className="text-amber-400 font-bold">⚠️ มี {pendingCount} รายการรอการซิงค์</span>
            ) : (
              <span className="text-emerald-400 flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" /> ข้อมูลทั้งหมดซิงค์แล้ว
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
