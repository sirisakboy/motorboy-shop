import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  ClipboardCheck,
  History,
  Loader2,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Trash2,
  Unplug,
  Wrench,
  X,
} from 'lucide-react';
import type { ActiveJob, Customer, PendingSyncItem } from '../types';
import type { ObdDtcReadResult, ObdDtcSnapshot, ObdScanRecord, ObdVehicleIdentity } from '../types/obd';
import { assessObdScan, matchesObdVehicle, matchingRepairHistory, normalizeVehicleKey } from '../services/obd2/assessment';
import { deleteObdScan, getObdScan, getObdScanClearBlockReason, isObdScanClearable, listObdScans, saveObdScan } from '../services/obd2/scanStore';
import { listArchivedRepairHistory } from '../services/obd2/repairHistory';
import { createObdBleSession, type ObdBleSession } from '../services/obd2/transport';

interface ObdScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeJob: ActiveJob | null;
  customers: Customer[];
  pendingItems: PendingSyncItem[];
  onAddPendingItem: (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => Promise<void>;
}

type PendingRepairPayload = Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>;

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error || 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ');
}

function dateLabel(value?: string): string {
  if (!value) return 'ไม่ระบุวัน';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'ไม่ระบุวัน';
  return date.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
}

function statusLabel(status: ObdDtcReadResult['status']): string {
  if (status === 'ok') return 'อ่านแล้ว';
  if (status === 'no_data') return 'ไม่มีข้อมูล/อาจไม่รองรับ';
  if (status === 'unsupported') return 'ECU ไม่รองรับโหมดนี้';
  return 'อ่านไม่สำเร็จ';
}

function codesFromSnapshot(snapshot: ObdDtcSnapshot): string[] {
  return [...new Set([
    ...snapshot.stored.codes,
    ...snapshot.pending.codes,
    ...snapshot.permanent.codes,
  ].map((code) => code.code))].sort();
}

function scanDetailText(scan: ObdScanRecord): string {
  const groups: Array<[string, ObdDtcReadResult]> = [
    ['Stored DTC (Mode 03)', scan.snapshot.stored],
    ['Pending DTC (Mode 07)', scan.snapshot.pending],
    ['Permanent DTC (Mode 0A)', scan.snapshot.permanent],
  ];
  const lines = [
    `ผลสแกน ECU OBD-II วันที่ ${dateLabel(scan.createdAt)}`,
    `รถ: ${scan.bikeModel || 'ไม่ระบุรุ่น'}${scan.licensePlate ? ` ทะเบียน ${scan.licensePlate}` : ''}`,
    ...groups.map(([label, result]) => `${label}: ${result.codes.length ? result.codes.map((code) => code.code).join(', ') : result.message || statusLabel(result.status)}`),
    'หมายเหตุ: DTC เป็นแนวทางตรวจต่อ ไม่ยืนยันว่าอะไหล่ชิ้นใดเสีย',
  ];
  if (scan.note?.trim()) lines.push(`บันทึกช่าง: ${scan.note.trim()}`);
  return lines.join('\n');
}

const GROUPS: Array<{ key: keyof ObdDtcSnapshot; title: string; mode: string }> = [
  { key: 'stored', title: 'รหัสที่บันทึกอยู่', mode: 'Mode 03' },
  { key: 'pending', title: 'รหัสรอตรวจยืนยัน', mode: 'Mode 07' },
  { key: 'permanent', title: 'รหัสถาวร', mode: 'Mode 0A' },
];

export const ObdScannerModal: React.FC<ObdScannerModalProps> = ({
  isOpen,
  onClose,
  activeJob,
  customers,
  pendingItems,
  onAddPendingItem,
}) => {
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [bikeModel, setBikeModel] = useState('');
  const [note, setNote] = useState('');
  const [connectionName, setConnectionName] = useState('');
  const [protocol, setProtocol] = useState('');
  const [status, setStatus] = useState('พร้อมเชื่อมต่อ');
  const [modeStatus, setModeStatus] = useState('');
  const [error, setError] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isSavingHistory, setIsSavingHistory] = useState(false);
  const [historyAttached, setHistoryAttached] = useState(false);
  const [scanRecord, setScanRecord] = useState<ObdScanRecord | null>(null);
  const [isHistoricalReport, setIsHistoricalReport] = useState(false);
  const [allScans, setAllScans] = useState<ObdScanRecord[]>([]);
  const [archivedRepairHistory, setArchivedRepairHistory] = useState<PendingSyncItem[]>([]);
  const [showAllScans, setShowAllScans] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearAcknowledged, setClearAcknowledged] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearAttemptedForScanId, setClearAttemptedForScanId] = useState<string | null>(null);
  const sessionRef = useRef<ObdBleSession | null>(null);
  const clearInProgressRef = useRef(false);

  const identity = useMemo<ObdVehicleIdentity>(() => ({
    customerId: customerId || undefined,
    customerName: customerName.trim() || undefined,
    phone: phone.trim() || undefined,
    licensePlate: licensePlate.trim() || undefined,
    bikeModel: bikeModel.trim() || undefined,
  }), [customerId, customerName, phone, licensePlate, bikeModel]);

  const previousScans = useMemo(() => allScans
    .filter((scan) => scan.id !== scanRecord?.id && matchesObdVehicle(scan, identity))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [allScans, identity, scanRecord?.id]);

  const repairHistory = useMemo(() => {
    const byId = new Map([...pendingItems, ...archivedRepairHistory].map((item) => [item.id, item]));
    return matchingRepairHistory([...byId.values()], identity, 5);
  }, [pendingItems, archivedRepairHistory, identity]);

  const assessment = useMemo(() => {
    if (!scanRecord) return null;
    const scanTime = Date.parse(scanRecord.createdAt);
    const earlierScans = previousScans.filter((record) => Date.parse(record.createdAt) < scanTime);
    return assessObdScan(scanRecord, earlierScans);
  }, [scanRecord, previousScans]);

  const disconnect = useCallback(async () => {
    const current = sessionRef.current;
    sessionRef.current = null;
    setIsConnected(false);
    if (current) await current.disconnect().catch(() => {});
  }, []);

  useEffect(() => {
    if (!isOpen) {
      void disconnect();
      setScanRecord(null);
      setIsHistoricalReport(false);
      setAllScans([]);
      setArchivedRepairHistory([]);
      setShowAllScans(false);
      setConnectionName('');
      setProtocol('');
      setIsConnected(false);
      setHistoryAttached(false);
      setShowClearConfirm(false);
      setClearAcknowledged(false);
      setIsClearing(false);
      setClearAttemptedForScanId(null);
      return;
    }

    const plateKey = normalizeVehicleKey(activeJob?.licensePlate);
    const nameKey = normalizeVehicleKey(activeJob?.customerName);
    const matchedCustomer = customers.find((customer) => {
      if (plateKey && normalizeVehicleKey(customer.licensePlate) === plateKey) return true;
      return Boolean(nameKey && normalizeVehicleKey(customer.name) === nameKey);
    });
    setCustomerId(matchedCustomer?.id || '');
    setCustomerName(activeJob?.customerName || matchedCustomer?.name || '');
    setPhone(activeJob?.phone || matchedCustomer?.phone || '');
    setLicensePlate(activeJob?.licensePlate || matchedCustomer?.licensePlate || '');
    setBikeModel(activeJob?.bikeModel || matchedCustomer?.bikeModel || '');
    setNote('');
    setConnectionName('');
    setProtocol('');
    setStatus('พร้อมเชื่อมต่อ');
    setModeStatus('');
    setError('');
    setIsConnected(false);
    setIsBusy(false);
    setHistoryAttached(false);
    setScanRecord(null);
    setIsHistoricalReport(false);
    setAllScans([]);
    setArchivedRepairHistory([]);
    setShowAllScans(false);
    setShowClearConfirm(false);
    setClearAcknowledged(false);
    setIsClearing(false);
    setClearAttemptedForScanId(null);

    let active = true;
    void listObdScans().then((records) => {
      if (active) setAllScans(records);
    }).catch((loadError) => {
      if (active) setError(`อ่านประวัติสแกนจากเครื่องไม่ได้: ${errorMessage(loadError)}`);
    });
    void listArchivedRepairHistory().then((records) => {
      if (active) setArchivedRepairHistory(records);
    }).catch((loadError) => {
      if (active) setError(`อ่านประวัติเก่าจากเครื่องไม่ได้: ${errorMessage(loadError)}`);
    });

    return () => {
      active = false;
      void disconnect();
    };
  }, [isOpen, activeJob?.customerName, activeJob?.phone, activeJob?.licensePlate, activeJob?.bikeModel, customers, disconnect]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy && !showClearConfirm) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy, showClearConfirm, onClose]);

  if (!isOpen) return null;

  const saveScanLocally = async (record: ObdScanRecord): Promise<void> => {
    await saveObdScan(record);
    setAllScans((previous) => [record, ...previous.filter((item) => item.id !== record.id)]);
    setScanRecord(record);
    setHistoryAttached(false);
  };

  const deleteHistoricalScan = async (record: ObdScanRecord) => {
    if (!window.confirm(`ลบรายงานสแกน ECU ของ ${record.licensePlate || record.bikeModel || 'รถคันนี้'} จากเครื่องนี้หรือไม่?`)) return;
    setError('');
    try {
      await deleteObdScan(record.id);
      setAllScans((previous) => previous.filter((item) => item.id !== record.id));
    } catch (deleteError) {
      setError(`ลบรายงานสแกนในเครื่องไม่สำเร็จ: ${errorMessage(deleteError)}`);
    }
  };

  const openHistoricalScan = (record: ObdScanRecord) => {
    void disconnect();
    setScanRecord(record);
    setIsHistoricalReport(true);
    setHistoryAttached(false);
    setConnectionName(record.adapterName || '');
    setProtocol(record.protocol || '');
    setStatus('เปิดรายงานสแกนเดิมจากเครื่อง');
    setModeStatus('รายงานเดิมเป็นข้อมูลอ้างอิง — เชื่อมต่อและสแกนใหม่ก่อนส่งคำสั่ง ECU');
    setError('');
  };

  const connectAdapter = async () => {
    if (isBusy || isConnected) return;
    setError('');
    setModeStatus('');
    setStatus('กำลังเปิดหน้าค้นหาอะแดปเตอร์ BLE…');
    setIsBusy(true);
    const session = createObdBleSession();
    sessionRef.current = session;
    try {
      const result = await session.connect();
      setConnectionName(result.adapterName);
      setProtocol(result.protocol);
      setIsConnected(true);
      setStatus('เชื่อมต่อแล้ว พร้อมอ่านรหัส ECU');
    } catch (connectionError) {
      await disconnect();
      setStatus('ยังไม่ได้เชื่อมต่อ');
      setError(errorMessage(connectionError));
    } finally {
      setIsBusy(false);
    }
  };

  const runScan = async () => {
    const session = sessionRef.current;
    if (!session || !isConnected || isBusy) return;
    setIsBusy(true);
    setError('');
    setModeStatus('กำลังตรวจสอบการตอบสนอง OBD-II…');
    setStatus('กำลังอ่านรหัส DTC');
    try {
      const snapshot = await session.readDtcSnapshot((progress) => {
        setModeStatus(`อ่าน ${progress.mode} — ${statusLabel(progress.status)}`);
      });
      const record: ObdScanRecord = {
        id: `obd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ...identity,
        createdAt: new Date().toISOString(),
        adapterName: connectionName,
        protocol: protocol || undefined,
        snapshot,
        note: note.trim() || undefined,
      };
      await saveScanLocally(record);
      setIsHistoricalReport(false);
      setClearAttemptedForScanId(null);
      const count = codesFromSnapshot(snapshot).length;
      setStatus(count ? `สแกนเสร็จ พบ ${count} DTC` : 'สแกนเสร็จ — ไม่พบ DTC ที่อ่านได้');
      setModeStatus('บันทึกรายงานไว้ในเครื่องแล้ว');
    } catch (scanError) {
      setStatus('สแกนไม่สำเร็จ');
      setError(errorMessage(scanError));
      setModeStatus('ผลนี้ไม่ได้บันทึกเป็น “ไม่พบรหัส”');
    } finally {
      setIsBusy(false);
    }
  };

  const clearCodes = async () => {
    const session = sessionRef.current;
    if (!session || !scanRecord || isHistoricalReport || !clearAcknowledged || isBusy || clearInProgressRef.current || clearAttemptedForScanId === scanRecord.id) return;
    clearInProgressRef.current = true;
    setIsBusy(true);
    setIsClearing(true);
    setError('');
    let outcome: Awaited<ReturnType<ObdBleSession['clearDtcCodes']>> | null = null;
    let mode04MayHaveBeenSent = false;
    try {
      const persistedPreClearScan = await getObdScan(scanRecord.id);
      if (!persistedPreClearScan || persistedPreClearScan.createdAt !== scanRecord.createdAt) {
        throw new Error('ไม่พบผลสแกนก่อนลบที่บันทึกไว้; สแกนและบันทึกผลใหม่ก่อน');
      }
      const clearBlockReason = getObdScanClearBlockReason(persistedPreClearScan);
      if (clearBlockReason) {
        setScanRecord(persistedPreClearScan);
        setAllScans((records) => [persistedPreClearScan, ...records.filter((record) => record.id !== persistedPreClearScan.id)]);
        setClearAttemptedForScanId(persistedPreClearScan.id);
        throw new Error(clearBlockReason);
      }

      // Write an attempt marker first. If the app closes or result persistence fails after Mode 04,
      // the same saved report can never be used to send a second clear command.
      const attemptedAt = new Date().toISOString();
      const attemptedRecord: ObdScanRecord = {
        ...persistedPreClearScan,
        clearResult: {
          attemptedAt,
          success: false,
          message: 'เริ่มขั้นตอนลบรหัสแล้ว แต่ยังไม่มีผลยืนยัน; สแกนใหม่ก่อนส่งคำสั่งลบซ้ำ',
        },
      };
      await saveScanLocally(attemptedRecord);
      setClearAttemptedForScanId(scanRecord.id);
      setShowClearConfirm(false);
      setStatus('กำลังส่งคำสั่งลบรหัส OBD-II…');
      mode04MayHaveBeenSent = true;
      outcome = await session.clearDtcCodes({ userConfirmed: true, preClearScanSaved: true });
      const updated: ObdScanRecord = {
        ...attemptedRecord,
        clearResult: {
          attemptedAt,
          success: outcome.success,
          message: outcome.message,
          after: outcome.after,
        },
      };
      await saveScanLocally(updated);
      setStatus(outcome.success ? 'ECU ตอบรับคำสั่งลบแล้ว' : 'ECU ไม่ยืนยันว่าลบรหัสสำเร็จ');
      if (outcome.after) setModeStatus(`ตรวจซ้ำแล้ว: เหลือ ${codesFromSnapshot(outcome.after).length} DTC ในผลอ่านหลังลบ`);
      else setModeStatus('ผลก่อนลบยังเก็บอยู่; ไม่มีผลสแกนยืนยันหลังลบ');
      if (!outcome.success) setError(outcome.message);
    } catch (clearError) {
      setStatus(outcome?.success
        ? 'ECU ตอบรับคำสั่งลบ แต่บันทึกผลการลบไม่สำเร็จ'
        : outcome
          ? 'ECU ไม่ยืนยันคำสั่งลบ และบันทึกผลการพยายามไม่สำเร็จ'
          : mode04MayHaveBeenSent
            ? 'ไม่ทราบผลคำสั่งลบ — สแกนใหม่ก่อนดำเนินการซ้ำ'
            : 'ไม่ส่งคำสั่งลบ — ไม่สามารถตรวจ/บันทึกผลก่อนลบได้');
      setModeStatus(mode04MayHaveBeenSent
        ? 'รายงานก่อนลบยังคงบันทึกไว้; ห้ามส่ง Mode 04 ซ้ำจากผลเดิม ให้สแกนใหม่ก่อน'
        : 'ไม่มีคำสั่ง Mode 04 ถูกส่ง; ตรวจฐานข้อมูลแล้วลองสแกนและบันทึกใหม่');
      setError(errorMessage(clearError));
    } finally {
      clearInProgressRef.current = false;
      setClearAcknowledged(false);
      setIsClearing(false);
      setIsBusy(false);
    }
  };

  const attachToRepairHistory = async () => {
    if (!scanRecord || isSavingHistory) return;
    if (!identity.licensePlate && !identity.customerName) {
      setError('ระบุทะเบียนรถหรือลูกค้าก่อนแนบผลเข้าในประวัติซ่อม');
      return;
    }
    setError('');
    setIsSavingHistory(true);
    try {
      const codes = codesFromSnapshot(scanRecord.snapshot);
      const title = codes.length ? `สแกน ECU OBD-II: ${codes.join(', ')}` : 'สแกน ECU OBD-II — ไม่พบรหัสที่อ่านได้';
      const payload: PendingRepairPayload = {
        type: 'repair_note',
        title,
        customerId: identity.customerId,
        customerName: identity.customerName || 'ลูกค้าหน้าร้าน',
        phone: identity.phone,
        licensePlate: identity.licensePlate,
        bikeModel: identity.bikeModel,
        symptoms: codes.length ? `DTC ${codes.join(', ')}` : 'สแกน ECU OBD-II',
        details: scanDetailText(scanRecord),
        source: 'manual',
      };
      await onAddPendingItem(payload);
      setHistoryAttached(true);
    } catch (historyError) {
      setError(`แนบประวัติซ่อมไม่สำเร็จ: ${errorMessage(historyError)}`);
    } finally {
      setIsSavingHistory(false);
    }
  };

  const canClear = Boolean(scanRecord && isObdScanClearable(scanRecord) && !isHistoricalReport && clearAttemptedForScanId !== scanRecord.id && isConnected && !isBusy);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="obd-scanner-title"
        className="w-full max-w-5xl max-h-[96dvh] overflow-hidden rounded-2xl border border-cyan-400/20 bg-slate-950 text-slate-100 shadow-2xl shadow-cyan-950/40 flex flex-col"
      >
        <header className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-white/10 bg-gradient-to-r from-cyan-500/10 via-transparent to-amber-500/5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-xl grid place-items-center bg-cyan-400/10 border border-cyan-300/20 text-cyan-200">
              <ScanLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="obd-scanner-title" className="text-lg sm:text-xl font-bold text-white">สแกน ECU ด้วย OBD-II</h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">อ่าน DTC มาตรฐาน · อ้างอิงประวัติรถ · ราคาเป็นเพียงแนวทางตรวจ</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={isClearing} aria-label="ปิดหน้าสแกน" className="min-w-11 min-h-11 grid place-items-center rounded-xl hover:bg-white/10 disabled:opacity-40 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4">
          <div className="rounded-xl border border-cyan-300/15 bg-cyan-950/25 p-3 sm:p-4 text-xs sm:text-sm text-cyan-50/90">
            <div className="flex gap-2 items-start">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-cyan-300" />
              <p>
                รุ่นทดลองรองรับอะแดปเตอร์ BLE ที่สื่อสารแบบ UART/NUS, FFE0 หรือ FFF0 และคำสั่ง ELM327 มาตรฐานเท่านั้น
                รถ/ECU มอเตอร์ไซค์บางรุ่นใช้หัวแปลงหรือโปรโตคอลเฉพาะ จึงไม่รับประกันว่าจะเชื่อมได้ทุกคัน
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-white flex items-center gap-2"><Wrench className="w-4 h-4 text-amber-300" /> ข้อมูลลูกค้าและรถ</h3>
              <span className="text-[10px] text-slate-500">จับคู่ประวัติด้วยทะเบียนก่อน</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-slate-400 space-y-1">
                <span>เลือกลูกค้า (ถ้ามี)</span>
                <select
                  value={customerId}
                  onChange={(event) => {
                    const selected = customers.find((item) => item.id === event.target.value);
                    setCustomerId(selected?.id || '');
                    if (selected) {
                      setCustomerName(selected.name);
                      setPhone(selected.phone || '');
                      setLicensePlate(selected.licensePlate || '');
                      setBikeModel(selected.bikeModel || bikeModel);
                    }
                  }}
                  className="w-full min-h-11 rounded-lg border border-white/10 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-400/50"
                >
                  <option value="">ลูกค้าหน้าร้าน / ไม่เลือก</option>
                  {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.licensePlate ? ` · ${customer.licensePlate}` : ''}</option>)}
                </select>
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>รุ่นรถ</span>
                <input value={bikeModel} onChange={(event) => setBikeModel(event.target.value)} placeholder="เช่น Honda Wave 110i" className="w-full min-h-11 rounded-lg border border-white/10 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-400/50" />
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>ชื่อลูกค้า</span>
                <input value={customerName} onChange={(event) => { setCustomerName(event.target.value); if (customerId) setCustomerId(''); }} placeholder="ชื่อที่ใช้ค้นประวัติ" className="w-full min-h-11 rounded-lg border border-white/10 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-400/50" />
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>ทะเบียนรถ</span>
                <input value={licensePlate} onChange={(event) => setLicensePlate(event.target.value)} placeholder="แนะนำให้ใส่เพื่อกันประวัติข้ามคัน" className="w-full min-h-11 rounded-lg border border-white/10 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-400/50" />
              </label>
            </div>
            <label className="block text-xs text-slate-400 space-y-1">
              <span>อาการที่ลูกค้าแจ้ง (บันทึกประกอบ ไม่ส่งออกจากเครื่อง)</span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} placeholder="เช่น สตาร์ทยากตอนเครื่องร้อน / ไฟ FI ติด" className="w-full rounded-lg border border-white/10 bg-slate-900 p-3 text-sm text-white outline-none focus:border-cyan-400/50 resize-y" />
            </label>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-semibold text-white">
                  <Bluetooth className="w-4 h-4 text-cyan-300" />
                  {isConnected ? connectionName || 'เชื่อมต่อ BLE แล้ว' : isHistoricalReport ? `รายงานเดิม · ${connectionName || 'BLE OBD'}` : 'อะแดปเตอร์ ECU'}
                </div>
                <div className="mt-1 text-xs text-slate-400">{status}{protocol ? ` · โปรโตคอล ${protocol}` : ''}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {!isConnected ? (
                  <button type="button" disabled={isBusy} onClick={connectAdapter} className="min-h-11 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center gap-2">
                    {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bluetooth className="w-4 h-4" />}
                    {isBusy ? 'กำลังเชื่อมต่อ…' : 'ค้นหา / เชื่อมต่อ'}
                  </button>
                ) : (
                  <>
                    <button type="button" disabled={isBusy} onClick={runScan} className="min-h-11 px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center gap-2">
                      {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                      สแกน DTC
                    </button>
                    <button type="button" disabled={isBusy} onClick={() => { void disconnect(); setStatus('ตัดการเชื่อมต่อแล้ว'); }} className="min-h-11 px-3 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-slate-200 text-sm flex items-center gap-2">
                      <Unplug className="w-4 h-4" /> ตัดการเชื่อมต่อ
                    </button>
                  </>
                )}
              </div>
            </div>
            {modeStatus && <p className="mt-2 text-xs text-slate-400">{modeStatus}</p>}
            {error && <div role="alert" className="mt-3 rounded-lg border border-rose-400/25 bg-rose-500/10 p-3 text-xs sm:text-sm text-rose-200">{error}</div>}
          </section>

          {scanRecord && assessment && (
            <>
              <section className="rounded-xl border border-amber-300/20 bg-amber-500/[0.045] p-3 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-white flex items-center gap-2 flex-wrap"><ClipboardCheck className="w-4 h-4 text-amber-300" /> ผลสแกน · {dateLabel(scanRecord.createdAt)}{isHistoricalReport && <span className="text-[10px] px-2 py-1 rounded-full border border-slate-400/15 bg-white/5 text-slate-300">รายงานเดิม · ไม่ใช้ส่งคำสั่ง ECU</span>}</h3>
                    <p className="text-xs text-slate-400 mt-1">รายงาน OBD เก็บในเครื่อง · หากกด “แนบเข้าประวัติซ่อม” จะส่งเฉพาะสรุปเข้า repair history ตามการซิงค์ปกติของร้าน</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={isSavingHistory || historyAttached} onClick={attachToRepairHistory} className="min-h-10 px-3 rounded-lg border border-cyan-300/20 bg-cyan-400/10 hover:bg-cyan-400/15 disabled:opacity-50 text-cyan-100 text-xs font-semibold flex items-center gap-2">
                      {isSavingHistory ? <Loader2 className="w-4 h-4 animate-spin" /> : historyAttached ? <CheckCircle2 className="w-4 h-4" /> : <History className="w-4 h-4" />}
                      {historyAttached ? 'เพิ่มในประวัติแล้ว' : 'แนบเข้าประวัติซ่อม'}
                    </button>
                    <button type="button" disabled={!canClear} onClick={() => { setClearAcknowledged(false); setShowClearConfirm(true); }} className="min-h-10 px-3 rounded-lg border border-rose-400/20 bg-rose-500/10 hover:bg-rose-500/15 disabled:opacity-40 text-rose-200 text-xs font-semibold flex items-center gap-2" title="ลบรหัส ECU ต้องยืนยันแยก">
                      <Trash2 className="w-4 h-4" /> ลบรหัส ECU
                    </button>
                  </div>
                </div>

                <div className="rounded-lg bg-black/20 border border-white/5 p-3 text-sm text-slate-200">{assessment.summary}</div>
                {assessment.repeatedCodes.length > 0 && (
                  <div className="text-xs text-amber-100 flex gap-2 items-center"><AlertTriangle className="w-4 h-4" /> รหัสที่พบซ้ำจากสแกนก่อน: {assessment.repeatedCodes.join(', ')}</div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {GROUPS.map((group) => {
                    const result = scanRecord.snapshot[group.key];
                    return (
                      <div key={group.key} className="rounded-lg border border-white/10 bg-slate-900/70 p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-semibold text-sm text-white">{group.title}</h4>
                            <span className="text-[10px] text-slate-500">{group.mode}</span>
                          </div>
                          <span className={`text-[10px] px-2 py-1 rounded-full border ${result.status === 'ok' ? 'text-emerald-200 bg-emerald-500/10 border-emerald-300/15' : result.status === 'error' ? 'text-rose-200 bg-rose-500/10 border-rose-300/15' : 'text-slate-300 bg-white/5 border-white/10'}`}>
                            {statusLabel(result.status)}
                          </span>
                        </div>
                        {result.codes.length === 0 ? (
                          <p className="text-xs text-slate-400">{result.message || 'ไม่มีรหัสในกลุ่มนี้'}</p>
                        ) : result.codes.map((code) => (
                          <article key={`${group.key}-${code.code}`} className="rounded-md border border-white/10 bg-black/25 p-2.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <code className={`font-mono font-black tracking-wide ${code.severity === 'urgent' ? 'text-rose-300' : code.severity === 'warning' ? 'text-amber-200' : 'text-slate-200'}`}>{code.code}</code>
                              {code.severity === 'urgent' && <span className="text-[9px] text-rose-200 border border-rose-400/20 bg-rose-500/10 px-1.5 py-0.5 rounded">เร่งตรวจ</span>}
                              {!code.genericDefinition && <span className="text-[9px] text-slate-300 border border-white/10 px-1.5 py-0.5 rounded">ต้องเช็กคู่มือรุ่นรถ</span>}
                            </div>
                            <h5 className="text-xs font-semibold text-white mt-1">{code.title}</h5>
                            <p className="text-[11px] text-slate-400 mt-1">{code.description}</p>
                            <ul className="mt-2 space-y-1 text-[10px] text-slate-300 list-disc pl-4">
                              {code.nextChecks.map((check) => <li key={check}>{check}</li>)}
                            </ul>
                          </article>
                        ))}
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-lg border border-violet-300/15 bg-violet-500/[0.06] p-3">
                  <h4 className="text-sm font-bold text-violet-100 flex items-center gap-2"><Wrench className="w-4 h-4" /> ราคาอ้างอิงสำหรับตรวจต่อ</h4>
                  {assessment.laborHints.length ? (
                    <ul className="mt-2 space-y-1 text-xs text-slate-200">
                      {assessment.laborHints.map((hint) => <li key={hint.laborName} className="flex flex-wrap items-center justify-between gap-2"><span>{hint.laborName}</span><strong>฿{hint.price.toLocaleString()}</strong></li>)}
                    </ul>
                  ) : <p className="mt-2 text-xs text-slate-400">ยังไม่มีรายการค่าแรงที่จับคู่ได้ — ต้องตรวจอาการจริงก่อนประเมิน</p>}
                  <p className="mt-2 text-[10px] leading-relaxed text-slate-400">อ้างจากตารางค่าแรงร้าน · ไม่รวมอะไหล่และไม่ใช่ราคาซ่อมที่ยืนยันแล้ว · แต่ละงานไม่จำเป็นต้องบวกทุกรายการ</p>
                  <p className="mt-2 text-[10px] leading-relaxed text-amber-100/80">{assessment.safetyNote}</p>
                </div>

                {scanRecord.clearResult && (
                  <div className={`rounded-lg border p-3 text-xs ${scanRecord.clearResult.success ? 'border-emerald-300/20 bg-emerald-500/10 text-emerald-100' : 'border-rose-300/20 bg-rose-500/10 text-rose-100'}`}>
                    <div className="font-bold flex items-center gap-2"><ShieldAlert className="w-4 h-4" /> ผลการลบรหัส · {dateLabel(scanRecord.clearResult.attemptedAt)}</div>
                    <p className="mt-1">{scanRecord.clearResult.message}</p>
                    {scanRecord.clearResult.after && <p className="mt-1">รหัสที่อ่านซ้ำหลังลบ: {codesFromSnapshot(scanRecord.clearResult.after).join(', ') || 'ไม่พบรหัสในโหมดที่ตอบกลับ'}</p>}
                  </div>
                )}
              </section>

            </>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
              <h3 className="font-bold text-white flex items-center gap-2"><History className="w-4 h-4 text-cyan-300" /> ประวัติซ่อมของลูกค้า/รถคันนี้</h3>
              {!identity.licensePlate && (!identity.customerName || !identity.bikeModel) ? (
                <p className="mt-2 text-xs text-slate-400">ใส่ทะเบียน หรือชื่อลูกค้าพร้อมรุ่นรถ เพื่อค้นประวัติแบบไม่ปนกับรถคันอื่น</p>
              ) : repairHistory.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">ไม่พบประวัติซ่อมที่ตรงกับข้อมูลรถนี้</p>
              ) : (
                <ul className="mt-2 space-y-2 max-h-72 overflow-y-auto">
                  {repairHistory.map((item) => <li key={item.id} className="rounded-lg bg-black/20 border border-white/5 p-2.5">
                    <div className="flex justify-between gap-2 text-[10px] text-slate-500"><span>{dateLabel(item.createdAt)}</span><span>{item.type === 'invoice' ? `บิล ฿${(item.amount || 0).toLocaleString()}` : 'เคสซ่อม'}</span></div>
                    <p className="text-xs font-semibold text-white mt-1">{item.title}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line line-clamp-3">{item.details || item.symptoms || 'ไม่มีรายละเอียดเพิ่มเติม'}</p>
                  </li>)}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-white flex items-center gap-2"><RefreshCw className="w-4 h-4 text-amber-300" /> ประวัติสแกน ECU ของรถคันนี้</h3>
                <span className="text-[10px] text-slate-500">ในเครื่องนี้</span>
              </div>
              {!identity.licensePlate && (!identity.customerName || !identity.bikeModel) ? (
                <p className="mt-2 text-xs text-slate-400">ใส่ทะเบียน หรือชื่อลูกค้าพร้อมรุ่นรถ เพื่อค้นรายงานเดิม</p>
              ) : previousScans.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">ยังไม่มีรายงานสแกนก่อนหน้าที่ตรงกับรถคันนี้</p>
              ) : (
                <>
                  <ul className="mt-2 space-y-2 max-h-72 overflow-y-auto">
                    {(showAllScans ? previousScans : previousScans.slice(0, 5)).map((previous) => <li key={previous.id} className="rounded-lg bg-black/20 border border-white/5 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 text-[10px] text-slate-500">{dateLabel(previous.createdAt)} · {previous.adapterName || 'BLE OBD'}</div>
                        <div className="flex gap-1 shrink-0">
                          <button type="button" disabled={isBusy} onClick={() => openHistoricalScan(previous)} className="min-h-9 px-2 rounded-md text-[10px] font-semibold text-cyan-100 bg-cyan-400/10 hover:bg-cyan-400/15 disabled:opacity-40">เปิดรายงาน</button>
                          <button type="button" disabled={isBusy} onClick={() => { void deleteHistoricalScan(previous); }} aria-label="ลบรายงานสแกนเก่านี้" title="ลบรายงานในเครื่อง" className="min-w-9 min-h-9 grid place-items-center rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{codesFromSnapshot(previous.snapshot).join(', ') || 'ไม่พบ DTC ที่อ่านได้'}</p>
                      {previous.clearResult && <p className="text-[10px] text-slate-500 mt-1">มีประวัติส่งคำสั่งลบรหัส</p>}
                    </li>)}
                  </ul>
                  {previousScans.length > 5 && <button type="button" onClick={() => setShowAllScans((value) => !value)} className="mt-2 min-h-9 px-2 rounded-md text-xs text-cyan-200 hover:bg-white/5">{showAllScans ? 'แสดง 5 รายการล่าสุด' : `ดูรายงานทั้งหมด (${previousScans.length})`}</button>}
                </>
              )}
            </section>
          </div>
        </div>

        <footer className="border-t border-white/10 px-3 sm:px-5 py-3 bg-black/20 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-slate-500">DTC มาตรฐานเท่านั้น · manufacturer-specific / live data ยังไม่รวม · อ่านรายงานก่อนลบเสมอ</p>
          <button type="button" onClick={onClose} disabled={isClearing} className="min-h-11 px-4 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white text-sm font-semibold">ปิด</button>
        </footer>
      </div>

      {showClearConfirm && scanRecord && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 bg-black/85 backdrop-blur-sm">
          <div role="alertdialog" aria-modal="true" aria-labelledby="obd-clear-title" className="w-full max-w-lg rounded-2xl border border-rose-400/25 bg-slate-950 p-4 sm:p-5 shadow-2xl">
            <div className="flex gap-3 items-start">
              <div className="w-10 h-10 rounded-xl grid place-items-center bg-rose-500/15 text-rose-300 shrink-0"><AlertTriangle className="w-5 h-5" /></div>
              <div>
                <h3 id="obd-clear-title" className="text-lg font-bold text-white">ยืนยันลบรหัส DTC จาก ECU</h3>
                <p className="mt-1 text-sm text-slate-300">ระบบจะส่งคำสั่ง OBD-II Mode 04 หลังเก็บผลก่อนลบไว้แล้วเท่านั้น</p>
              </div>
            </div>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-slate-300 list-disc pl-5">
              <li>จอดรถในที่ปลอดภัย ดับเครื่อง และทำตามเงื่อนไขกุญแจ/สวิตช์ในคู่มือรถ</li>
              <li>การลบรหัสอาจลบ freeze-frame และสถานะ readiness; ไม่ได้ซ่อมต้นเหตุ</li>
              <li>รหัสถาวรอาจยังอยู่หลังสั่งลบ และบาง ECU/อะแดปเตอร์อาจไม่รองรับ</li>
              <li>หากไม่แน่ใจ ให้ยกเลิกและส่งรายงานให้ช่างตรวจต่อ</li>
            </ul>
            <label className="mt-4 flex items-start gap-3 rounded-lg border border-rose-300/15 bg-rose-500/[0.06] p-3 text-xs text-rose-100">
              <input type="checkbox" checked={clearAcknowledged} onChange={(event) => setClearAcknowledged(event.target.checked)} className="mt-0.5 w-5 h-5 accent-rose-500" />
              <span>ยืนยันว่ารถจอดปลอดภัย อ่านรายงานก่อนลบแล้ว และเข้าใจผลของ Mode 04</span>
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { setShowClearConfirm(false); setClearAcknowledged(false); }} className="min-h-11 px-4 rounded-lg border border-white/10 bg-white/5 text-slate-200 text-sm">ยกเลิก</button>
              <button type="button" disabled={!clearAcknowledged || isBusy} onClick={clearCodes} className="min-h-11 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold text-sm flex items-center gap-2">
                {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                ยืนยันส่งคำสั่งลบรหัส
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
