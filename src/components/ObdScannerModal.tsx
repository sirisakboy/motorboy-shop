import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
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

function workOrderStatusLabel(status: ActiveJob['status']): string {
  if (status === 'pending') return 'รับงาน / รอตรวจ';
  if (status === 'repairing') return 'กำลังซ่อม';
  if (status === 'waiting_for_parts') return 'รออะไหล่';
  return 'ปิดงาน';
}

function matchesObdWorkContext(scan: ObdScanRecord, identity: ObdVehicleIdentity, jobId?: string): boolean {
  return Boolean((jobId && scan.jobId === jobId) || matchesObdVehicle(scan, identity));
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
    `ใบงาน: ${scan.jobId ? `#${scan.jobId}` : 'งานหน้าร้าน'}`,
    `รถ: ${scan.bikeModel || 'ไม่ระบุรุ่น'}${scan.licensePlate ? ` ทะเบียน ${scan.licensePlate}` : ''}`,
    ...(scan.mileage ? [`เลขไมล์: ${scan.mileage}`] : []),
    ...(scan.technicianName ? [`ช่างผู้ตรวจ: ${scan.technicianName}`] : []),
    ...groups.map(([label, result]) => `${label}: ${result.codes.length ? result.codes.map((code) => code.code).join(', ') : result.message || statusLabel(result.status)}`),
    'หมายเหตุ: DTC เป็นแนวทางตรวจต่อ ไม่ยืนยันว่าอะไหล่ชิ้นใดเสีย',
  ];
  if (scan.note?.trim()) lines.push(`อาการที่รับแจ้ง: ${scan.note.trim()}`);
  if (scan.clearResult?.reason) lines.push(`งานซ่อมก่อนลบรหัส: ${scan.clearResult.reason}`);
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
  const [mileage, setMileage] = useState('');
  const [technicianName, setTechnicianName] = useState('');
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
  const [clearModalStep, setClearModalStep] = useState<1 | 2>(1);
  const [showClearSuccess, setShowClearSuccess] = useState(false);
  const [clearRepairReason, setClearRepairReason] = useState('');
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [clearAcknowledged, setClearAcknowledged] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearAttemptedForScanId, setClearAttemptedForScanId] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [demoScanReady, setDemoScanReady] = useState(false);
  const [demoLiveData, setDemoLiveData] = useState({ rpm: 0, temp: '--', volt: '--' });
  const sessionRef = useRef<ObdBleSession | null>(null);
  const clearInProgressRef = useRef(false);

  const identity = useMemo<ObdVehicleIdentity>(() => ({
    customerId: customerId || undefined,
    customerName: customerName.trim() || undefined,
    phone: phone.trim() || undefined,
    licensePlate: licensePlate.trim() || undefined,
    bikeModel: bikeModel.trim() || undefined,
  }), [customerId, customerName, phone, licensePlate, bikeModel]);
  const scanContextError = !identity.bikeModel
    ? 'กรอกรุ่นรถในข้อมูลรับรถก่อนเริ่มสแกน'
    : !identity.licensePlate && !identity.customerName && !activeJob?.id
      ? 'ระบุทะเบียนหรือชื่อลูกค้า หรือเปิดเครื่องมือจากใบงานซ่อม'
      : !technicianName.trim()
        ? 'ระบุชื่อช่างผู้ตรวจ เพื่อบันทึกผู้รับผิดชอบในรายงาน'
        : '';
  const scanContextReady = !scanContextError;

  const previousScans = useMemo(() => allScans
    .filter((scan) => scan.id !== scanRecord?.id && matchesObdWorkContext(scan, identity, activeJob?.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [allScans, identity, scanRecord?.id, activeJob?.id]);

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
      setClearModalStep(1);
      setShowClearSuccess(false);
      setClearRepairReason('');
      setClearConfirmText('');
      setClearAcknowledged(false);
      setIsClearing(false);
      setClearAttemptedForScanId(null);
      setIsDemoMode(false);
      setDemoScanReady(false);
      setDemoLiveData({ rpm: 0, temp: '--', volt: '--' });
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
    setMileage(activeJob?.mileage || '');
    setNote(activeJob?.symptoms || activeJob?.notes || '');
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
    setClearModalStep(1);
    setShowClearSuccess(false);
    setClearRepairReason('');
    setClearConfirmText('');
    setClearAcknowledged(false);
    setIsClearing(false);
    setClearAttemptedForScanId(null);
    setIsDemoMode(false);
    setDemoScanReady(false);
    setDemoLiveData({ rpm: 0, temp: '--', volt: '--' });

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
  }, [isOpen, activeJob?.id, activeJob?.customerName, activeJob?.phone, activeJob?.licensePlate, activeJob?.bikeModel, activeJob?.mileage, activeJob?.symptoms, activeJob?.notes, customers, disconnect]);

  useEffect(() => {
    if (!isOpen || !isDemoMode) return;
    const updateDemoValues = () => {
      setDemoLiveData({
        rpm: Math.floor(1400 + Math.random() * 300),
        temp: String(Math.floor(82 + Math.random() * 5)),
        volt: (13.8 + Math.random() * 0.4).toFixed(1),
      });
    };
    updateDemoValues();
    const interval = window.setInterval(updateDemoValues, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, isDemoMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy && !showClearConfirm && !showClearSuccess) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy, showClearConfirm, showClearSuccess, onClose]);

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

  const toggleDemoMode = async () => {
    if (isBusy || isClearing) return;
    if (isDemoMode) {
      setIsDemoMode(false);
      setDemoScanReady(false);
      setDemoLiveData({ rpm: 0, temp: '--', volt: '--' });
      setStatus('พร้อมเชื่อมต่อ');
      setModeStatus('');
      return;
    }
    setError('');
    await disconnect();
    setScanRecord(null);
    setIsHistoricalReport(false);
    setHistoryAttached(false);
    setIsDemoMode(true);
    setDemoScanReady(false);
    setStatus('DEMO — ข้อมูลจำลองเท่านั้น');
    setModeStatus('ไม่ได้อ่านจากรถจริง · ไม่มีการบันทึกหรือส่งคำสั่งไปยัง ECU');
  };

  const connectAdapter = async () => {
    if (isBusy || isConnected) return;
    setIsDemoMode(false);
    setDemoScanReady(false);
    setDemoLiveData({ rpm: 0, temp: '--', volt: '--' });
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
    if (isDemoMode) {
      if (isBusy) return;
      setDemoScanReady(true);
      setStatus('DEMO — แสดง DTC ตัวอย่าง');
      setModeStatus('ตัวอย่าง 7-1 ไม่ได้อ่านจาก ECU และห้ามใช้แทนคู่มือรุ่นรถ');
      return;
    }
    if (!scanContextReady) {
      setStatus('ข้อมูลรับรถยังไม่ครบ');
      setModeStatus('รายงานทุกครั้งควรผูกกับรุ่นรถและใบงาน/ข้อมูลลูกค้า');
      setError(scanContextError);
      return;
    }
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
        jobId: activeJob?.id,
        mileage: mileage.trim() || undefined,
        technicianName: technicianName.trim(),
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
    if (!session || !scanRecord || isDemoMode || isHistoricalReport || !scanContextReady || !matchesObdWorkContext(scanRecord, identity, activeJob?.id) || !technicianName.trim() || !clearRepairReason.trim() || clearConfirmText.trim() !== 'ลบโค้ดแล้ว' || !clearAcknowledged || isBusy || clearInProgressRef.current || clearAttemptedForScanId === scanRecord.id) return;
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
        technicianName: technicianName.trim(),
        clearResult: {
          attemptedAt,
          success: false,
          message: 'เริ่มขั้นตอนลบรหัสแล้ว แต่ยังไม่มีผลยืนยัน; สแกนใหม่ก่อนส่งคำสั่งลบซ้ำ',
          reason: clearRepairReason.trim(),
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
          reason: clearRepairReason.trim(),
          after: outcome.after,
        },
      };
      await saveScanLocally(updated);
      setStatus(outcome.success ? 'ECU ตอบรับคำสั่งลบแล้ว' : 'ECU ไม่ยืนยันว่าลบรหัสสำเร็จ');
      if (outcome.after) setModeStatus(`ตรวจซ้ำแล้ว: เหลือ ${codesFromSnapshot(outcome.after).length} DTC ในผลอ่านหลังลบ`);
      else setModeStatus('ผลก่อนลบยังเก็บอยู่; ไม่มีผลสแกนยืนยันหลังลบ');
      if (outcome.success) setShowClearSuccess(true);
      else setError(outcome.message);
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
    const reportIdentity = {
      customerId: scanRecord.customerId || identity.customerId,
      customerName: scanRecord.customerName || identity.customerName,
      phone: scanRecord.phone || identity.phone,
      licensePlate: scanRecord.licensePlate || identity.licensePlate,
      bikeModel: scanRecord.bikeModel || identity.bikeModel,
    };
    if (!reportIdentity.licensePlate && !reportIdentity.customerName && !scanRecord.jobId && !activeJob?.id) {
      setError('กรอกทะเบียน/ชื่อลูกค้า หรือเปิดรายงานจากใบงานก่อนแนบเข้าประวัติซ่อม');
      return;
    }
    setError('');
    setIsSavingHistory(true);
    try {
      const codes = codesFromSnapshot(scanRecord.snapshot);
      const jobPrefix = scanRecord.jobId ? `ใบงาน #${scanRecord.jobId} · ` : '';
      const title = `${jobPrefix}${codes.length ? `สแกน ECU OBD-II: ${codes.join(', ')}` : 'สแกน ECU OBD-II — ไม่พบรหัสที่อ่านได้'}`;
      const payload: PendingRepairPayload = {
        type: 'repair_note',
        title,
        customerId: reportIdentity.customerId,
        customerName: reportIdentity.customerName || 'งานหน้าร้าน',
        phone: reportIdentity.phone,
        licensePlate: reportIdentity.licensePlate,
        bikeModel: reportIdentity.bikeModel,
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

  const canClear = Boolean(scanRecord && isObdScanClearable(scanRecord) && !isDemoMode && !isHistoricalReport && scanContextReady && matchesObdWorkContext(scanRecord, identity, activeJob?.id) && clearAttemptedForScanId !== scanRecord.id && isConnected && !isBusy);
  const vehicleClearHistory = allScans
    .filter((record) => Boolean(record.clearResult) && matchesObdWorkContext(record, identity, activeJob?.id))
    .slice(0, 10);
  const clearConfirmReady = Boolean(clearRepairReason.trim() && clearConfirmText.trim() === 'ลบโค้ดแล้ว' && clearAcknowledged);
  const shopWorkflowStage = !scanContextReady
    ? 0
    : !scanRecord || isHistoricalReport
      ? 1
      : !scanRecord.clearResult
        ? 2
        : scanRecord.clearResult.success && scanRecord.clearResult.after
          ? 4
          : 3;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="obd-scanner-title"
        className="w-full max-w-6xl max-h-[96dvh] overflow-hidden rounded-2xl border border-[#ff2d55]/30 bg-[#0a0a12] text-white shadow-2xl flex flex-col"
      >
        <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 bg-[#111126] border-b-2 border-[#ff2d55]">
          <div className="min-w-0">
            <h2 id="obd-scanner-title" className="font-black text-lg sm:text-xl tracking-wide">MOTORBOY <span className="text-[#ff2d55]">RACING TECH AI</span></h2>
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-400">เครื่องมือช่างสำหรับร้านซ่อมมอเตอร์ไซค์ · รับรถ → สแกนก่อนซ่อม → ซ่อม → ลบและอ่านยืนยัน</p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className={`rounded-full px-2.5 py-1.5 text-[10px] sm:text-xs font-extrabold ${isConnected ? 'bg-emerald-400 text-black' : isDemoMode ? 'bg-cyan-300 text-black' : isHistoricalReport ? 'bg-slate-500/30 text-slate-200' : 'bg-slate-700/70 text-slate-200'}`}>
              {isConnected ? '● เชื่อมต่อแล้ว' : isDemoMode ? '● DEMO' : isHistoricalReport ? '● รายงานเดิม' : '● ยังไม่เชื่อมต่อ'}
            </span>
            <button type="button" onClick={onClose} disabled={isClearing} aria-label="ปิดหน้าสแกน" className="min-w-11 min-h-11 grid place-items-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40">
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 custom-scrollbar">
          <div className="mx-auto grid max-w-[1100px] grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
            <section className="min-w-0 rounded-2xl border border-[#2a2a4a] bg-[#16162a] p-4 sm:p-5 space-y-4">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-black">🏍️ {identity.bikeModel || 'ยังไม่ได้ระบุรุ่นรถ'}</h2>
                  <span className="text-[10px] sm:text-xs text-slate-400">ECM: ไม่ได้อ่าน · Adapter: {connectionName || '—'}</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">OBD-II ผ่าน Bluetooth LE · โปรโตคอล {protocol || 'ตรวจจับอัตโนมัติเมื่อเชื่อมต่อ'} · รองรับเฉพาะโหมดมาตรฐานที่อะแดปเตอร์ตอบกลับ</p>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="rounded-xl bg-[#0d0d1d] p-3 text-center">
                  <small className="text-[10px] text-slate-400">RPM</small>
                  <b className={`block text-2xl sm:text-[28px] tabular-nums ${isDemoMode ? 'text-cyan-300' : 'text-slate-500'}`}>{isDemoMode ? demoLiveData.rpm.toLocaleString('th-TH') : '—'}</b>
                  <small className="text-[9px] text-slate-500">{isDemoMode ? 'ค่าจำลอง' : 'ยังไม่รองรับ Live PID'}</small>
                </div>
                <div className="rounded-xl bg-[#0d0d1d] p-3 text-center">
                  <small className="text-[10px] text-slate-400">อุณหภูมิน้ำ</small>
                  <b className={`block text-2xl sm:text-[28px] tabular-nums ${isDemoMode ? 'text-amber-300' : 'text-slate-500'}`}>{isDemoMode ? demoLiveData.temp : '—'}</b>
                  <small className="text-[9px] text-slate-500">°C · {isDemoMode ? 'ค่าจำลอง' : 'ยังไม่รองรับ Live PID'}</small>
                </div>
                <div className="rounded-xl bg-[#0d0d1d] p-3 text-center">
                  <small className="text-[10px] text-slate-400">แบตเตอรี่</small>
                  <b className={`block text-2xl sm:text-[28px] tabular-nums ${isDemoMode ? 'text-emerald-300' : 'text-slate-500'}`}>{isDemoMode ? demoLiveData.volt : '—'}</b>
                  <small className="text-[9px] text-slate-500">V · {isDemoMode ? 'ค่าจำลอง' : 'ยังไม่รองรับ Live PID'}</small>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {isConnected ? (
                  <button type="button" disabled={isBusy} onClick={() => { void disconnect(); setStatus('ตัดการเชื่อมต่อแล้ว'); setModeStatus(''); }} className="min-h-12 rounded-xl bg-[#2a2a4a] px-4 font-bold text-white hover:bg-[#38385b] disabled:opacity-50">⏏️ ตัดการเชื่อมต่อรถ</button>
                ) : (
                  <button type="button" disabled={isBusy || isDemoMode} onClick={connectAdapter} className="min-h-12 rounded-xl bg-cyan-300 px-4 font-black text-slate-950 hover:bg-cyan-200 disabled:opacity-40">🔌 เชื่อมต่อรถ (BLE OBD-II)</button>
                )}
                <button type="button" disabled={isBusy || isClearing} onClick={() => { void toggleDemoMode(); }} className="min-h-12 rounded-xl bg-[#2a2a4a] px-4 font-bold text-white hover:bg-[#38385b] disabled:opacity-50">
                  {isDemoMode ? '⏹️ ออกจากโหมดฝึกช่าง' : '🎓 สาธิตช่าง (ข้อมูลจำลอง)'}
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0d0d1d] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">{status}</p>
                    {modeStatus && <p className="mt-1 text-xs leading-relaxed text-slate-400">{modeStatus}</p>}
                  </div>
                  {isConnected && <span className="rounded-full bg-emerald-400/10 px-2 py-1 text-[10px] font-bold text-emerald-300">{connectionName || 'BLE OBD'}</span>}
                </div>
                {error && <div role="alert" className="mt-3 rounded-lg border border-rose-400/25 bg-rose-500/10 p-3 text-xs sm:text-sm text-rose-200">{error}</div>}
                <p className="mt-3 text-[10px] leading-relaxed text-slate-500">รุ่นทดลองรองรับอะแดปเตอร์ BLE แบบ UART/NUS, FFE0 หรือ FFF0 และคำสั่ง ELM327 มาตรฐานเท่านั้น · ECU มอเตอร์ไซค์บางรุ่นใช้หัวแปลง/โปรโตคอลเฉพาะ จึงอาจเชื่อมต่อไม่ได้</p>
              </div>

              {isDemoMode && (
                <div className="rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-3 text-xs leading-relaxed text-cyan-50" role="status">
                  <b>โหมดทดลองเท่านั้น</b> — ค่ามาตรวัดและ DTC เป็นข้อมูลจำลอง ไม่ได้อ่านจากรถ ไม่ถูกบันทึก และปิดการส่งคำสั่งลบรหัสไว้
                </div>
              )}

              <section className="space-y-3 rounded-xl border border-amber-300/15 bg-amber-500/[0.04] p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-black text-white">🧾 รับรถ / ใบงานซ่อม</h3>
                    <p className="mt-0.5 text-[10px] text-slate-400">ผูกผลสแกนกับรถและช่างผู้ตรวจ ก่อนบันทึกเข้าแฟ้มงาน</p>
                  </div>
                  <span className="rounded-full border border-amber-300/15 bg-black/20 px-2.5 py-1 text-[10px] font-bold text-amber-100">
                    {activeJob ? `ใบงาน ${activeJob.id ? `#${activeJob.id}` : 'ปัจจุบัน'} · ${workOrderStatusLabel(activeJob.status)}` : 'งานหน้าร้าน / Walk-in'}
                  </span>
                </div>
                <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {['รับรถ', 'สแกนก่อนซ่อม', 'ซ่อม / บันทึกงาน', 'ลบรหัส / อ่านซ้ำ'].map((step, index) => (
                    <li key={step} className={`rounded-lg border px-2 py-2 text-[10px] font-semibold ${index < shopWorkflowStage ? 'border-emerald-300/20 bg-emerald-500/10 text-emerald-200' : index === shopWorkflowStage ? 'border-[#ff2d55]/40 bg-[#ff2d55]/10 text-rose-100' : 'border-white/5 bg-black/15 text-slate-500'}`}>
                      <span className="mr-1 font-mono">{index < shopWorkflowStage ? '✓' : `0${index + 1}`}</span>{step}
                    </li>
                  ))}
                </ol>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>เลือกลูกค้า (ถ้ามี)</span>
                    <select value={customerId} onChange={(event) => {
                      const selected = customers.find((item) => item.id === event.target.value);
                      setCustomerId(selected?.id || '');
                      if (selected) {
                        setCustomerName(selected.name);
                        setPhone(selected.phone || '');
                        setLicensePlate(selected.licensePlate || '');
                        setBikeModel(selected.bikeModel || bikeModel);
                      }
                    }} className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60">
                      <option value="">ลูกค้าหน้าร้าน / Walk-in</option>
                      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.licensePlate ? ` · ${customer.licensePlate}` : ''}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>รุ่นรถ <b className="text-rose-300">*</b></span>
                    <input value={bikeModel} onChange={(event) => setBikeModel(event.target.value)} placeholder="เช่น Honda Wave 110i" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>ชื่อลูกค้า</span>
                    <input value={customerName} onChange={(event) => { setCustomerName(event.target.value); if (customerId) setCustomerId(''); }} placeholder="ใช้จับคู่ประวัติงานซ่อม" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>ทะเบียนรถ</span>
                    <input value={licensePlate} onChange={(event) => setLicensePlate(event.target.value)} placeholder="ทะเบียนตามใบรับรถ" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>เบอร์ติดต่อ</span>
                    <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="เบอร์ลูกค้า (ถ้ามี)" inputMode="tel" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400">
                    <span>เลขไมล์ / กม.</span>
                    <input value={mileage} onChange={(event) => setMileage(event.target.value)} placeholder="เลขไมล์ตอนรับรถ" inputMode="numeric" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400 sm:col-span-2">
                    <span>ช่างผู้ตรวจ <b className="text-rose-300">*</b></span>
                    <input value={technicianName} onChange={(event) => setTechnicianName(event.target.value)} placeholder="ชื่อช่างผู้รับผิดชอบการสแกน" className="min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                  <label className="space-y-1 text-xs text-slate-400 sm:col-span-2">
                    <span>อาการที่ลูกค้าแจ้ง / หมายเหตุรับรถ</span>
                    <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} placeholder="เช่น สตาร์ทยากตอนเครื่องร้อน / ไฟ FI ติด" className="w-full resize-y rounded-lg border border-white/10 bg-[#0d0d1d] p-3 text-sm text-white outline-none focus:border-cyan-300/60" />
                  </label>
                </div>
                {!isDemoMode && scanContextError && <p role="status" className="rounded-lg border border-amber-300/15 bg-amber-500/10 p-2.5 text-[10px] text-amber-100">กรอกข้อมูลใบงานก่อนเริ่มสแกน: {scanContextError}</p>}
              </section>

              <section className="space-y-3 rounded-xl border border-[#ff2d55]/30 bg-[#200b15] p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-black text-white">⚠️ ผลตรวจ ECU / DTC</h3>
                  <span className="text-[10px] text-slate-400">{isDemoMode && demoScanReady ? 'ตัวอย่างฝึกช่าง' : scanRecord ? `${scanRecord.jobId ? `ใบงาน #${scanRecord.jobId} · ` : ''}${dateLabel(scanRecord.createdAt)}` : 'รอสแกนรับรถ'}</span>
                </div>

                {isDemoMode && demoScanReady ? (
                  <div className="rounded-xl border border-[#ff2d55]/40 bg-[#2a0a12] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><b className="font-mono text-lg text-[#ff8299]">7-1</b><span className="ml-2 text-sm">EOT Sensor วงจรผิดปกติ</span></div>
                      <span className="rounded-full bg-[#ff2d55] px-3 py-1 text-[10px] font-extrabold text-white">ตัวอย่าง</span>
                    </div>
                    <p className="mt-2 text-[10px] leading-relaxed text-amber-100">ข้อมูลตัวอย่างจากต้นแบบเท่านั้น ไม่ใช่ผลสแกนหรือการวินิจฉัย ECU จริง — รหัสเฉพาะผู้ผลิตต้องตรวจคู่มือของรุ่นรถ/ปีผลิต</p>
                  </div>
                ) : scanRecord && assessment ? (
                  <>
                    <div className="rounded-lg border border-white/5 bg-black/20 p-3 text-xs leading-relaxed text-slate-200">
                      {assessment.summary}
                      {isHistoricalReport && <p className="mt-1 text-[10px] text-amber-200">รายงานเดิมใช้ดูข้อมูลเท่านั้น ไม่ใช้ส่งคำสั่งไปยัง ECU</p>}
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {GROUPS.map((group) => {
                        const result = scanRecord.snapshot[group.key];
                        return (
                          <div key={group.key} className="rounded-xl border border-white/10 bg-[#0d0d1d] p-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-xs font-bold text-white">{group.title} <span className="ml-1 font-normal text-slate-500">{group.mode}</span></h4>
                              <span className={`rounded-full border px-2 py-1 text-[9px] ${result.status === 'ok' ? 'border-emerald-300/20 bg-emerald-500/10 text-emerald-200' : result.status === 'error' ? 'border-rose-300/20 bg-rose-500/10 text-rose-200' : 'border-white/10 bg-white/5 text-slate-300'}`}>{statusLabel(result.status)}</span>
                            </div>
                            {result.codes.length === 0 ? (
                              <p className="text-xs text-slate-400">{result.message || 'ไม่มีรหัสในกลุ่มนี้'}</p>
                            ) : <div className="space-y-2">
                              {result.codes.map((code) => (
                                <article key={`${group.key}-${code.code}`} className="rounded-lg border border-[#ff2d55]/25 bg-[#2a0a12] p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div><b className={`font-mono text-base ${code.severity === 'urgent' ? 'text-rose-300' : code.severity === 'warning' ? 'text-amber-200' : 'text-slate-100'}`}>{code.code}</b><span className="ml-2 text-xs font-bold text-white">{code.title}</span></div>
                                    <span className="rounded-full bg-[#ff2d55] px-2.5 py-1 text-[9px] font-extrabold">{code.state === 'stored' ? 'บันทึกอยู่' : code.state === 'pending' ? 'รอตรวจ' : 'ถาวร'}</span>
                                  </div>
                                  <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{code.description}</p>
                                  {!code.genericDefinition && <p className="mt-1 text-[10px] text-amber-200">คำอธิบายนี้ขึ้นกับผู้ผลิต — ตรวจคู่มือเฉพาะรุ่นก่อนซ่อม</p>}
                                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] text-slate-400">{code.nextChecks.map((check) => <li key={check}>{check}</li>)}</ul>
                                </article>
                              ))}
                            </div>}
                          </div>
                        );
                      })}
                    </div>
                    <div className="rounded-xl border border-amber-300/15 bg-amber-500/[0.06] p-3">
                      {assessment.repeatedCodes.length > 0 && <p className="text-xs text-amber-100">⚠️ พบซ้ำจากผลสแกนเดิมของรถคันนี้: {assessment.repeatedCodes.join(', ')}</p>}
                      <p className="text-xs leading-relaxed text-amber-100/90">{assessment.safetyNote}</p>
                      {assessment.laborHints.length > 0 && <p className="mt-2 text-[10px] text-slate-400">ค่าแรงอ้างอิง: {assessment.laborHints.map((hint) => `${hint.laborName} ฿${hint.price.toLocaleString()}`).join(' · ')} · ต้องตรวจอาการจริงก่อนประเมิน</p>}
                    </div>
                    {scanRecord.clearResult && (
                      <div className={`rounded-lg border p-3 text-xs ${scanRecord.clearResult.success ? 'border-emerald-300/20 bg-emerald-500/10 text-emerald-100' : 'border-rose-300/20 bg-rose-500/10 text-rose-100'}`}>
                        <b>ผลการลบรหัส · {dateLabel(scanRecord.clearResult.attemptedAt)}</b>
                        <p className="mt-1">{scanRecord.clearResult.message}</p>
                        {scanRecord.clearResult.reason && <p className="mt-1">บันทึกการซ่อม: {scanRecord.clearResult.reason}</p>}
                        {scanRecord.clearResult.after && <p className="mt-1">ผลสแกนซ้ำหลังลบ: {codesFromSnapshot(scanRecord.clearResult.after).join(', ') || 'ไม่พบรหัสในโหมดที่ตอบกลับ'}</p>}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="rounded-lg bg-black/20 p-3 text-xs text-slate-400">ยังไม่ได้อ่านโค้ด — เชื่อมต่ออะแดปเตอร์และกดปุ่มอ่านโค้ดด้านล่าง หรือเข้าโหมด DEMO เพื่อดูตัวอย่าง</p>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button type="button" disabled={(!isConnected && !isDemoMode) || (!isDemoMode && !scanContextReady) || isBusy} onClick={() => { void runScan(); }} title={!isDemoMode && !scanContextReady ? scanContextError : undefined} className="min-h-12 rounded-xl bg-cyan-300 px-4 font-black text-slate-950 hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-35">
                    {isBusy ? 'กำลังอ่าน…' : isDemoMode ? '📖 แสดง DTC ตัวอย่าง' : '📖 สแกนก่อนซ่อม / อ่าน DTC'}
                  </button>
                  <button type="button" disabled={!canClear} onClick={() => {
                    setClearRepairReason('');
                    setClearConfirmText('');
                    setClearAcknowledged(false);
                    setClearModalStep(1);
                    setShowClearConfirm(true);
                  }} className="min-h-12 rounded-xl bg-[#ff2d55] px-4 font-black text-white hover:bg-[#f31643] disabled:cursor-not-allowed disabled:opacity-35" title={isDemoMode ? 'ปิดการลบรหัสในโหมดทดลอง' : 'ลบได้เมื่อมีรายงานจริงที่บันทึกไว้และพบ DTC'}>
                    🗑️ ลบโค้ด DTC
                  </button>
                </div>
                {scanRecord && <p className="text-[10px] leading-relaxed text-slate-500">รายงาน OBD เก็บในเครื่อง · หากกดแนบ สรุปจะเข้า repair history ตามการซิงค์ปกติของร้าน</p>}
                {scanRecord && (
                  <button type="button" disabled={isSavingHistory || historyAttached || isDemoMode} onClick={() => { void attachToRepairHistory(); }} className="min-h-11 w-full rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-4 text-xs font-bold text-cyan-100 hover:bg-cyan-400/15 disabled:opacity-40">
                    {isSavingHistory ? 'กำลังบันทึกประวัติ…' : historyAttached ? '✅ แนบผลเข้าประวัติซ่อมแล้ว' : '📎 แนบผลสแกนเข้าประวัติซ่อม'}
                  </button>
                )}
                <p className="text-center text-[10px] leading-relaxed text-slate-500">ส่งคำสั่งลบได้หลังซ่อมแล้วเท่านั้น: ต้องต่อรถจริง มีรายงานก่อนซ่อมที่ตรงกับใบงาน และบันทึกช่าง/เหตุผลซ่อม · การลบรหัสไม่ใช่การซ่อมต้นเหตุ</p>
              </section>
            </section>

            <aside className="min-w-0 space-y-4">
              <section className="rounded-2xl border border-[#2a2a4a] bg-[#16162a] p-4 sm:p-5">
                <h3 className="font-black text-white">📋 ประวัติการลบรหัส</h3>
                <p className="mt-1 text-xs text-slate-400">เก็บในเครื่องนี้เท่านั้น · แสดงเฉพาะรายงานที่ตรงกับรถคันนี้</p>
                <div className="mt-3 max-h-56 space-y-2 overflow-y-auto rounded-xl bg-[#0d0d1d] p-3 text-xs leading-relaxed custom-scrollbar">
                  {vehicleClearHistory.length === 0 ? (
                    <p className="text-slate-500">{identity.licensePlate || (identity.customerName && identity.bikeModel) || activeJob?.id ? 'ยังไม่มีประวัติการลบรหัสของรถ/ใบงานนี้' : 'ระบุทะเบียน ชื่อลูกค้าพร้อมรุ่นรถ หรือเปิดจากใบงานเพื่อค้นประวัติ'}</p>
                  ) : vehicleClearHistory.map((record) => (
                    <article key={record.id} className="border-b border-white/10 pb-2 last:border-0 last:pb-0">
                      <p className="font-bold text-slate-200">📅 {dateLabel(record.clearResult?.attemptedAt)}</p>
                      <p className="mt-0.5 text-slate-400">{record.jobId ? `ใบงาน #${record.jobId} · ` : ''}รถ {record.bikeModel || 'ไม่ระบุรุ่น'}{record.licensePlate ? ` · ${record.licensePlate}` : ''}</p>
                      {record.mileage && <p className="text-slate-400">เลขไมล์ {record.mileage} กม. · ช่าง {record.technicianName || 'ไม่ระบุ'}</p>}
                      <p className="text-slate-300">DTC ก่อนซ่อม: {codesFromSnapshot(record.snapshot).join(', ') || 'ไม่พบ'}</p>
                      {record.clearResult?.reason && <p className="text-slate-400">งานซ่อม: {record.clearResult.reason}</p>}
                      {record.technicianName && !record.mileage && <p className="text-slate-400">ช่างผู้รับผิดชอบ: {record.technicianName}</p>}
                      <p className={record.clearResult?.success ? 'text-emerald-300' : 'text-amber-200'}>{record.clearResult?.success ? 'ECU ตอบรับคำสั่งลบ' : 'มีประวัติพยายามลบ — ตรวจสถานะก่อนดำเนินการต่อ'}</p>
                    </article>
                  ))}
                </div>
                <p className="mt-2 text-[10px] text-slate-500">จัดการหรือลบรายงานได้จากรายการประวัติสแกนด้านล่าง</p>

                <div className="mt-4 rounded-xl border border-emerald-300/15 bg-[#0d0d1d] p-3 text-xs leading-relaxed">
                  <b className="text-emerald-200">📌 ขั้นตอนหลังลบโค้ด (ทำตามได้เลย)</b>
                  <p className="mt-1 text-[10px] text-slate-400">หลัง ECU ตอบรับการลบรหัส ให้ทำ Idle Learn ตามขั้นตอนนี้ทันที</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-200">
                    <li>ดับเครื่อง</li>
                    <li>บิด ON รอ 30 วินาที</li>
                    <li>ดับกุญแจ</li>
                    <li>สตาร์ท เดินเบา 10 นาที โดยไม่บิดคันเร่ง</li>
                  </ol>
                </div>
              </section>

              <section className="rounded-2xl border border-[#2a2a4a] bg-[#16162a] p-4 sm:p-5">
                <h3 className="font-bold text-white">🧾 ประวัติซ่อมของรถคันนี้</h3>
                {!identity.licensePlate && (!identity.customerName || !identity.bikeModel) ? (
                  <p className="mt-2 text-xs text-slate-400">ใส่ทะเบียน หรือชื่อลูกค้าพร้อมรุ่นรถ เพื่อค้นประวัติแบบไม่ปนกับรถคันอื่น</p>
                ) : repairHistory.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">ไม่พบประวัติซ่อมที่ตรงกับข้อมูลรถนี้</p>
                ) : (
                  <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto custom-scrollbar">
                    {repairHistory.map((item) => <li key={item.id} className="rounded-lg border border-white/5 bg-black/20 p-2.5">
                      <div className="flex justify-between gap-2 text-[10px] text-slate-500"><span>{dateLabel(item.createdAt)}</span><span>{item.type === 'invoice' ? `บิล ฿${(item.amount || 0).toLocaleString()}` : 'เคสซ่อม'}</span></div>
                      <p className="mt-1 text-xs font-semibold text-white">{item.title}</p>
                      <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-[11px] text-slate-400">{item.details || item.symptoms || 'ไม่มีรายละเอียดเพิ่มเติม'}</p>
                    </li>)}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-[#2a2a4a] bg-[#16162a] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-white">🔁 ประวัติสแกน ECU</h3>
                  <span className="text-[10px] text-slate-500">ในเครื่องนี้</span>
                </div>
                {!identity.licensePlate && (!identity.customerName || !identity.bikeModel) && !activeJob?.id ? (
                  <p className="mt-2 text-xs text-slate-400">ใส่ทะเบียน ชื่อลูกค้าพร้อมรุ่นรถ หรือเปิดจากใบงาน เพื่อค้นรายงานเดิม</p>
                ) : previousScans.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">ยังไม่มีรายงานสแกนก่อนหน้าที่ตรงกับรถคันนี้</p>
                ) : (
                  <>
                    <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto custom-scrollbar">
                      {(showAllScans ? previousScans : previousScans.slice(0, 5)).map((previous) => <li key={previous.id} className="rounded-lg border border-white/5 bg-black/20 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 text-[10px] text-slate-500">{dateLabel(previous.createdAt)} · {previous.adapterName || 'BLE OBD'}</div>
                          <div className="flex shrink-0 gap-1">
                            <button type="button" disabled={isBusy} onClick={() => openHistoricalScan(previous)} className="min-h-9 rounded-md bg-cyan-400/10 px-2 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-400/15 disabled:opacity-40">เปิดรายงาน</button>
                            <button type="button" disabled={isBusy} onClick={() => { void deleteHistoricalScan(previous); }} aria-label="ลบรายงานสแกนเก่านี้" title="ลบรายงานในเครื่อง" className="grid min-h-9 min-w-9 place-items-center rounded-md text-slate-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-slate-200">{codesFromSnapshot(previous.snapshot).join(', ') || 'ไม่พบ DTC ที่อ่านได้'}</p>
                        {(previous.jobId || previous.technicianName || previous.mileage) && <p className="mt-1 text-[10px] text-slate-500">{previous.jobId ? `ใบงาน #${previous.jobId} · ` : ''}{previous.technicianName ? `ช่าง ${previous.technicianName} · ` : ''}{previous.mileage ? `${previous.mileage} กม.` : ''}</p>}
                        {previous.clearResult && <p className="mt-1 text-[10px] text-slate-500">มีประวัติส่งคำสั่งลบรหัส</p>}
                      </li>)}
                    </ul>
                    {previousScans.length > 5 && <button type="button" onClick={() => setShowAllScans((value) => !value)} className="mt-2 min-h-9 rounded-md px-2 text-xs text-cyan-200 hover:bg-white/5">{showAllScans ? 'แสดง 5 รายการล่าสุด' : `ดูรายงานทั้งหมด (${previousScans.length})`}</button>}
                  </>
                )}
              </section>
            </aside>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/20 px-4 py-3 sm:px-5">
          <p className="text-[10px] leading-relaxed text-slate-500">DTC มาตรฐานเท่านั้น · manufacturer-specific / Live PID ยังไม่รองรับ · อ่านรายงานก่อนลบเสมอ</p>
          <button type="button" onClick={onClose} disabled={isClearing} className="min-h-11 rounded-lg bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-40">ปิด</button>
        </footer>
      </div>

      {showClearConfirm && scanRecord && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm">
          <div role="alertdialog" aria-modal="true" aria-labelledby="obd-clear-title" className="w-full max-w-lg rounded-2xl border-2 border-[#ff2d55] bg-[#16162a] p-4 sm:p-5 shadow-2xl">
            {clearModalStep === 1 ? (
              <>
                <h2 id="obd-clear-title" className="text-lg font-black">🗑️ ลบโค้ดไฟเครื่อง</h2>
                <p className="mt-1 text-xs text-slate-300">รถ: {identity.bikeModel || scanRecord.bikeModel || 'ไม่ระบุรุ่น'} · ECM: ไม่ได้อ่านจากอะแดปเตอร์</p>
                <div className="mt-3 space-y-1 rounded-xl bg-[#0d0d1d] p-3 text-sm">
                  {codesFromSnapshot(scanRecord.snapshot).map((code) => <p key={code} className="text-rose-200">🔴 {code}</p>)}
                </div>
                <label className="mt-4 block text-sm font-bold text-white">
                  ซ่อมอะไรไปแล้ว?
                  <textarea value={clearRepairReason} onChange={(event) => setClearRepairReason(event.target.value)} rows={2} maxLength={500} placeholder="เช่น ตรวจสาย/ขั้วต่อ EOT Sensor และซ่อมจุดบกพร่องแล้ว" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0d0d1d] p-3 text-sm font-normal text-white outline-none focus:border-cyan-300/60" />
                </label>
                <p className="mt-2 text-[10px] text-slate-400">บันทึกเหตุผลไว้กับรายงานในเครื่องนี้เท่านั้น</p>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => { setShowClearConfirm(false); setClearRepairReason(''); setClearConfirmText(''); setClearAcknowledged(false); }} className="min-h-11 rounded-lg bg-[#2a2a4a] px-4 text-sm text-white">ยกเลิก</button>
                  <button type="button" disabled={!clearRepairReason.trim()} onClick={() => setClearModalStep(2)} className="min-h-11 rounded-lg bg-cyan-300 px-4 text-sm font-black text-slate-950 disabled:opacity-35">ต่อไป →</button>
                </div>
              </>
            ) : (
              <>
                <h2 id="obd-clear-title" className="text-lg font-black">⚠️ ยืนยันครั้งสุดท้าย</h2>
                <p className="mt-2 rounded-xl bg-amber-100 p-3 text-xs leading-relaxed text-black">การลบรหัสจะส่งคำสั่ง OBD-II Mode 04 และอาจลบ freeze-frame/readiness; ไม่ได้ซ่อมสาเหตุ และรหัสถาวรอาจยังคงอยู่</p>
                <p className="mt-3 text-xs leading-relaxed text-slate-300">จอดรถในที่ปลอดภัย อ่านผลสแกน และซ่อมสาเหตุของ DTC ให้เรียบร้อยก่อนส่งคำสั่งลบ</p>
                <label className="mt-4 block text-xs text-slate-200">พิมพ์คำว่า <b className="text-white">ลบโค้ดแล้ว</b> เพื่อยืนยัน
                  <input value={clearConfirmText} onChange={(event) => setClearConfirmText(event.target.value)} autoComplete="off" placeholder="ลบโค้ดแล้ว" className="mt-2 min-h-11 w-full rounded-lg border border-white/10 bg-[#0d0d1d] px-3 text-sm text-white outline-none focus:border-[#ff2d55]" />
                </label>
                <label className="mt-3 flex items-start gap-3 rounded-lg border border-rose-300/15 bg-rose-500/[0.06] p-3 text-xs text-rose-100">
                  <input type="checkbox" checked={clearAcknowledged} onChange={(event) => setClearAcknowledged(event.target.checked)} className="mt-0.5 h-5 w-5 accent-[#ff2d55]" />
                  <span>ยืนยันว่าซ่อมแล้ว รถจอดปลอดภัย อ่านรายงานก่อนลบ และเข้าใจผลของคำสั่ง Mode 04</span>
                </label>
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button type="button" disabled={isBusy} onClick={() => { setShowClearConfirm(false); setClearRepairReason(''); setClearConfirmText(''); setClearAcknowledged(false); }} className="min-h-11 rounded-lg bg-[#2a2a4a] px-4 text-sm text-white disabled:opacity-40">ยกเลิก</button>
                  <button type="button" disabled={isBusy} onClick={() => setClearModalStep(1)} className="min-h-11 rounded-lg bg-[#2a2a4a] px-4 text-sm text-white disabled:opacity-40">← กลับ</button>
                  <button type="button" disabled={!clearConfirmReady || isBusy} onClick={() => { void clearCodes(); }} className="flex min-h-11 items-center gap-2 rounded-lg bg-[#ff2d55] px-4 text-sm font-black text-white disabled:opacity-35">
                    {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    {isBusy ? 'กำลังลบ…' : 'ยืนยันลบโค้ด'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showClearSuccess && scanRecord?.clearResult?.success && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/90 p-3 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="obd-clear-success-title" className="w-full max-w-lg rounded-2xl border-2 border-emerald-400/50 bg-[#16162a] p-4 sm:p-5 shadow-2xl">
            <h2 id="obd-clear-success-title" className="text-xl font-black text-emerald-300">✅ ECU ตอบรับคำสั่งลบรหัส</h2>
            <p className="mt-2 text-sm text-slate-200">รหัสก่อนลบ: <b>{codesFromSnapshot(scanRecord.snapshot).join(', ') || 'ไม่พบรหัสในรายงาน'}</b></p>
            <p className="mt-1 text-[10px] text-slate-400">{scanRecord.jobId ? `ใบงาน #${scanRecord.jobId} · ` : ''}ช่าง {scanRecord.technicianName || technicianName || 'ไม่ระบุ'}{scanRecord.mileage ? ` · ${scanRecord.mileage} กม.` : ''}</p>
            <p className="mt-1 text-xs text-slate-400">ผลตอบกลับ: {scanRecord.clearResult.message}</p>
            {scanRecord.clearResult.after && <p className="mt-2 rounded-lg bg-black/20 p-3 text-xs text-slate-200">ผลสแกนซ้ำหลังลบ: {codesFromSnapshot(scanRecord.clearResult.after).join(', ') || 'ไม่พบ DTC ในโหมดที่ตอบกลับ'}</p>}
            <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-black">
              <b>ต่อไป: ทำ Idle Learn ทันที</b>
              <p className="mt-1 text-[10px] text-slate-700">ทำตามขั้นตอนหลังลบรหัสด้านล่างนี้</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs">
                <li>ดับเครื่อง</li>
                <li>บิด ON รอ 30 วินาที</li>
                <li>ดับกุญแจ</li>
                <li>สตาร์ท เดินเบา 10 นาที โดยไม่บิดคันเร่ง</li>
              </ol>
            </div>
            <button type="button" disabled={isClearing} onClick={() => {
              setShowClearSuccess(false);
              setShowClearConfirm(false);
              setClearRepairReason('');
              setClearConfirmText('');
              setClearAcknowledged(false);
              setStatus('บันทึกผลการลบแล้ว — สแกนใหม่เพื่อตรวจสถานะปัจจุบัน');
            }} className="mt-4 min-h-12 w-full rounded-xl bg-emerald-400 px-4 font-black text-black hover:bg-emerald-300 disabled:opacity-40">เสร็จสิ้น → กลับหน้าเช็ค</button>
          </div>
        </div>
      )}
    </div>
  );
};
