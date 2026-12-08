import React, { useState, useEffect } from 'react';
import { X, Package, Search, Plus, Minus, AlertTriangle, Send, ShoppingCart, CheckCircle2, ExternalLink, Pencil, Trash2, Check, Camera, Eye } from 'lucide-react';
import { InventoryItem } from '../types';
import { RCMB_MASCOT_AVATAR } from '../assets/logo';
import { getPendingPurchaseOrders, markPurchaseOrderDone } from '../services/autoBillService';
// ภาพอะไหล่: ฟิลด์ใส่ภาพ (ย่อเองก่อนเก็บ) + กล่องดูภาพขยาย + ตัวตรวจงบพื้นที่ในเครื่องร้าน
import { PartImageField } from './parts/PartImageField';
import { PartImageViewer } from './parts/PartImageViewer';
import { inventoryStorageReport, partImageDataUrl } from '../lib/partImages';
import type { CloudInventoryRow } from '../services/inventoryCloud';
import { listInventoryOutbox } from '../lib/inventoryOutbox';
import { INVENTORY_TAXONOMY, classifyInventoryCategory } from '../lib/inventoryTaxonomy';
import type { InventoryOutboxRecord } from '../lib/db';
import { matchesInventoryModel, normalizeCompatibleModels } from '../lib/inventoryFitment';

function readOutboxPayload(entry: InventoryOutboxRecord): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(entry.payloadJson);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function formatConflictValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

interface InventoryTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: InventoryItem[];
  onUpdateStock: (id: string, newStock: number) => void;
  onUpdateItem: (id: string, updates: Partial<InventoryItem>) => void;
  onDeleteItem?: (id: string) => void;
  onAddItem: (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => void;
  cloudStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
  cloudError?: string;
  cloudItemCount?: number;
  cloudItems?: CloudInventoryRow[];
  cloudConflictCount?: number;
  cloudOnlyCount?: number;
  localOnlyCount?: number;
  onCloudLogin?: (pin: string) => Promise<void>;
  onCloudLogout?: () => Promise<void>;
  onCloudRefresh?: () => Promise<void>;
  onCloudDeactivate?: (id: string, expectedVersion: number) => Promise<unknown>;
  onCloudPublish?: (id: string) => Promise<unknown>;
  onCloudRetry?: (id: string) => Promise<unknown>;
  onCloudResolveConflict?: (id: string, resolution: 'keep_cloud' | 'use_attempted') => Promise<unknown>;
  onSendToChat: (prompt: string) => void;
}

export const InventoryTrackerModal: React.FC<InventoryTrackerModalProps> = ({
  isOpen,
  onClose,
  items,
  onUpdateStock,
  onUpdateItem,
  onDeleteItem,
  onAddItem,
  cloudStatus = 'disconnected',
  cloudError = '',
  cloudItemCount = 0,
  cloudItems = [],
  cloudConflictCount = 0,
  cloudOnlyCount = 0,
  localOnlyCount = 0,
  onCloudLogin,
  onCloudLogout,
  onCloudRefresh,
  onCloudDeactivate,
  onCloudPublish,
  onCloudRetry,
  onCloudResolveConflict,
  onSendToChat,
}) => {
  const [search, setSearch] = useState('');
  const [showCloudTools, setShowCloudTools] = useState(false);
  const [taxonomyFilter, setTaxonomyFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [cloudPin, setCloudPin] = useState('');
  const [cloudActionBusy, setCloudActionBusy] = useState(false);
  const [outboxEntries, setOutboxEntries] = useState<InventoryOutboxRecord[]>([]);
  const [outboxBusyId, setOutboxBusyId] = useState<string | null>(null);
  const [outboxMessage, setOutboxMessage] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [partNo, setPartNo] = useState('');
  const [category, setCategory] = useState('อะไหล่ทั่วไป');
  const [stock, setStock] = useState(5);
  const [minThreshold, setMinThreshold] = useState(2);
  const [costPrice, setCostPrice] = useState(0);
  const [costSource, setCostSource] = useState<'' | 'purchase_invoice' | 'supplier_receipt' | 'owner_confirmed'>('');
  const [costReference, setCostReference] = useState('');
  const [sellPrice, setSellPrice] = useState(150);
  const [location, setLocation] = useState('');
  const [compatibleModels, setCompatibleModels] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    partNo: '',
    category: '',
    stock: 0,
    minThreshold: 2,
    costPrice: 0,
    costPriceKnown: false,
    costSource: '' as '' | 'purchase_invoice' | 'supplier_receipt' | 'owner_confirmed',
    costReference: '',
    sellPrice: 0,
    location: '',
    compatibleModels: '',
    imageDataUrl: '',
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmCloudDeactivateId, setConfirmCloudDeactivateId] = useState<string | null>(null);
  const [cloudDeactivateBusyId, setCloudDeactivateBusyId] = useState<string | null>(null);
  const [confirmCloudPublishId, setConfirmCloudPublishId] = useState<string | null>(null);
  const [cloudPublishBusyId, setCloudPublishBusyId] = useState<string | null>(null);
  // ภาพอะไหล่ของฟอร์มเพิ่มใหม่ + กล่องดูภาพขยาย (null = ไม่ได้ดูอยู่)
  const [newImage, setNewImage] = useState('');
  const [viewer, setViewer] = useState<{ image: string; title: string; subtitle?: string } | null>(null);

  // ใบสั่งซื้อค้าง (สร้างอัตโนมัติตอนออกบิลแล้วของหมด — ก่อนหน้านี้ไม่มีที่ดู)
  const [pendingPOs, setPendingPOs] = useState<Awaited<ReturnType<typeof getPendingPurchaseOrders>>>([]);
  const [showPOs, setShowPOs] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    listInventoryOutbox().then(setOutboxEntries).catch(() => setOutboxEntries([]));
  }, [isOpen, cloudStatus]);

  useEffect(() => {
    if (isOpen) {
      getPendingPurchaseOrders().then(setPendingPOs).catch(() => setPendingPOs([]));
    }
  }, [isOpen]);

  const startEditItem = (item: InventoryItem) => {
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditForm({
      name: item.name,
      partNo: item.partNo || '',
      category: item.category || 'อะไหล่ทั่วไป',
      stock: item.stock,
      minThreshold: item.minThreshold,
      costPrice: item.costPrice,
      costPriceKnown: item.costPriceKnown === true,
      costSource: item.costSource || '',
      costReference: item.costReference || '',
      sellPrice: item.sellPrice,
      location: item.location || '',
      compatibleModels: (item.compatibleModels || []).join(', '),
      imageDataUrl: item.imageDataUrl || '',
    });
  };

  const handleSaveEditItem = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!editForm.name.trim()) return;
    onUpdateItem(id, {
      name: editForm.name.trim(),
      partNo: editForm.partNo.trim() || `PN-${Date.now().toString().slice(-4)}`,
      category: editForm.category.trim() || 'อะไหล่ทั่วไป',
      stock: Math.max(0, Math.floor(Number(editForm.stock) || 0)),
      minThreshold: Math.max(0, Math.floor(Number(editForm.minThreshold) || 0)),
      costPrice: Math.max(0, Number(editForm.costPrice) || 0),
      costPriceKnown: editForm.costPriceKnown,
      costSource: editForm.costPriceKnown && editForm.costSource ? editForm.costSource : undefined,
      costReference: editForm.costPriceKnown ? editForm.costReference.trim() : undefined,
      sellPrice: Math.max(0, Number(editForm.sellPrice) || 0),
      location: editForm.location.trim(),
      compatibleModels: normalizeCompatibleModels(editForm.compatibleModels),
      // ค่าว่าง = ช่างกดลบภาพ (ต้องลบได้จริง ไม่ใช่ค้างภาพเดิมไว้)
      imageDataUrl: editForm.imageDataUrl || '',
    });
    setEditingId(null);
  };

  const handleResolveConflict = async (id: string, resolution: 'keep_cloud' | 'use_attempted') => {
    if (!onCloudResolveConflict) return;
    setOutboxBusyId(id);
    setOutboxMessage('');
    try {
      await onCloudResolveConflict(id, resolution);
      setOutboxMessage(resolution === 'keep_cloud'
        ? 'ยืนยันใช้ข้อมูลคลังกลางแล้ว'
        : 'ส่งรายการใหม่จากค่าที่ตรวจสอบแล้ว');
    } catch (error) {
      setOutboxMessage(error instanceof Error ? error.message : 'แก้ไข Conflict ไม่สำเร็จ');
    } finally {
      const latest = await listInventoryOutbox().catch(() => outboxEntries);
      setOutboxEntries(latest);
      setOutboxBusyId(null);
    }
  };

  const handleReceivePO = async (id: number) => {
    await markPurchaseOrderDone(id);
    setPendingPOs((prev) => prev.filter((p) => p.id !== id));
  };

  if (!isOpen) return null;

  // ตรวจงบพื้นที่ก่อนโชว์รายการ: ภาพอะไหล่กิน localStorage จริง → เกินงบต้องเตือนตรง ๆ
  // (ของเดิม useLocalStorage กลืน error ตอนพื้นที่เต็มด้วย console.warn = บันทึกพลาดแบบเงียบ ซึ่งผิดกติการ้าน)
  const storageReport = inventoryStorageReport(items);

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const lowStockCount = items.filter((item) => item.stock <= item.minThreshold).length;
  const outOfStockCount = items.filter((item) => item.stock === 0).length;
  const filtered = items.filter((item) => {
    const matchesSearch = !normalizedSearch || [
      item.name,
      item.partNo,
      item.category,
      item.location || '',
      item.supplier || '',
    ].some((value) => value.toLocaleLowerCase().includes(normalizedSearch))
      || matchesInventoryModel(item, search);
    const matchesTaxonomy = taxonomyFilter === 'all' || classifyInventoryCategory(item) === taxonomyFilter;
    const matchesStock = stockFilter === 'all'
      || (stockFilter === 'low' && item.stock <= item.minThreshold)
      || (stockFilter === 'out' && item.stock === 0);
    return matchesSearch && matchesTaxonomy && matchesStock;
  });

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddItem({
      name,
      partNo: partNo || `PN-${Date.now().toString().slice(-4)}`,
      category,
      stock,
      minThreshold,
      costPrice,
      costPriceKnown: costPrice > 0,
      costSource: costPrice > 0 && costSource ? costSource : undefined,
      costReference: costPrice > 0 ? costReference.trim() : undefined,
      sellPrice,
      location,
      compatibleModels: normalizeCompatibleModels(compatibleModels),
      imageDataUrl: newImage || undefined,
    });

    setIsAdding(false);
    setName('');
    setPartNo('');
    setCompatibleModels('');
    setNewImage('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-none sm:rounded-2xl w-full h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[92dvh] max-w-3xl flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-3 py-2 sm:p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20 shrink-0">
              <Package className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-white truncate">คลังอะไหล่และสต็อกสินค้า</h3>
              <p className="hidden sm:block text-xs text-slate-400">ควบคุมสต็อก จุดสั่งซื้อขั้นต่ำ และคำนวณกำไร</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Compact cloud status on mobile; connection and reconciliation tools are on demand. */}
        <button type="button" onClick={() => setShowCloudTools((value) => !value)} aria-expanded={showCloudTools} aria-controls="inventory-cloud-tools" className="sm:hidden min-h-9 px-3 border-b border-slate-800 bg-slate-950/60 text-[11px] text-slate-300 inline-flex items-center justify-between gap-2">
          <span>{cloudStatus === 'connected' ? `● คลังกลางเชื่อมต่อแล้ว · ${cloudItemCount} รายการ` : cloudStatus === 'connecting' ? '● กำลังเชื่อมต่อคลังกลาง...' : cloudStatus === 'error' ? '● เชื่อมต่อคลังกลางไม่สำเร็จ' : '● โหมดข้อมูลในเครื่อง'}</span>
          <span className="text-sky-300">{showCloudTools ? 'ซ่อน' : 'จัดการคลาวด์'}</span>
        </button>
        <div id="inventory-cloud-tools" className={`${showCloudTools ? 'flex' : 'hidden sm:flex'} px-3 py-2 sm:px-4 sm:py-2.5 border-b border-slate-800 bg-slate-950/50 flex-wrap items-center gap-2`}>
          <div className="flex-1 min-w-[150px]">
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span className={cloudStatus === 'connected' ? 'text-emerald-400' : cloudStatus === 'connecting' ? 'text-amber-300' : 'text-slate-400'}>
                {cloudStatus === 'connected' ? '● คลังกลางเชื่อมต่อแล้ว' : cloudStatus === 'connecting' ? '● กำลังเชื่อมต่อ...' : cloudStatus === 'error' ? '● เชื่อมต่อไม่สำเร็จ' : '● โหมดข้อมูลในเครื่อง'}
              </span>
              {cloudStatus === 'connected' && <span className="text-slate-500 font-normal">คลาวด์ {cloudItemCount} รายการ · อ่านข้อมูลกลาง (การแก้ไขยังไม่ซิงค์)</span>}
            </div>
            {cloudStatus === 'connected' && localOnlyCount > 0 && (
              <p className="text-[10px] text-amber-300/90 mt-1">มีข้อมูลเฉพาะเครื่อง {localOnlyCount} รายการ — ยังไม่ได้นำเข้าคลังกลาง</p>
            )}
            {cloudError && <p className="text-[10px] text-rose-300 mt-1">{cloudError}</p>}
          </div>
          {cloudStatus === 'connected' ? (
            <>
              <button type="button" disabled={cloudActionBusy} onClick={async () => {
                setCloudActionBusy(true);
                try { await onCloudRefresh?.(); } finally { setCloudActionBusy(false); }
              }} className="px-3 py-2 rounded-lg border border-slate-700 text-slate-300 text-[11px] font-semibold disabled:opacity-50">
                รีเฟรชข้อมูล
              </button>
              <button type="button" disabled={cloudActionBusy} onClick={async () => {
                setCloudActionBusy(true);
                try { await onCloudLogout?.(); } finally { setCloudActionBusy(false); }
              }} className="px-3 py-2 rounded-lg border border-slate-700 text-slate-400 text-[11px] disabled:opacity-50">
                ออกจากระบบ
              </button>
            </>
          ) : (
            <form className="flex items-center gap-2 w-full sm:w-auto" onSubmit={async (event) => {
              event.preventDefault();
              if (!cloudPin || !onCloudLogin) return;
              setCloudActionBusy(true);
              try { await onCloudLogin(cloudPin); setCloudPin(''); } catch { /* status is shown by the hook */ }
              finally { setCloudActionBusy(false); }
            }}>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                aria-label="รหัส PIN เจ้าของร้าน"
                placeholder="PIN เจ้าของร้าน"
                value={cloudPin}
                onChange={(event) => setCloudPin(event.target.value)}
                className="w-36 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
              />
              <button type="submit" disabled={cloudActionBusy || cloudStatus === 'connecting' || !cloudPin} className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold disabled:opacity-50">
                เชื่อมคลังกลาง
              </button>
            </form>
          )}
        </div>

        {cloudStatus === 'connected' && (
          <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/30 space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px]">
              <span className="text-amber-300">เฉพาะเครื่อง {localOnlyCount}</span>
              <span className="text-sky-300">เฉพาะคลาวด์ {cloudOnlyCount}</span>
              <span className={cloudConflictCount > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                ข้อมูลไม่ตรงกัน {cloudConflictCount}
              </span>
            </div>
            {(cloudOnlyCount > 0 || cloudConflictCount > 0) && (
              <details className="text-[11px]">
                <summary className="cursor-pointer text-slate-300 select-none">ตรวจรายการที่ต้องเทียบก่อนซิงค์</summary>
                <div className="mt-2 max-h-32 overflow-y-auto space-y-1.5">
                  {cloudItems.filter((remote) => !items.some((local) => local.id === remote.id)).slice(0, 20).map((remote) => (
                    <div key={remote.id} className="flex items-start justify-between gap-2 rounded-lg bg-slate-900/80 px-2 py-1.5">
                      <span className="min-w-0 text-slate-200 truncate">{remote.name} <span className="text-slate-500">({remote.partNo || remote.id})</span></span>
                      <span className="shrink-0 text-sky-300">คลาวด์เท่านั้น</span>
                    </div>
                  ))}
                  {items.filter((local) => {
                    const remote = cloudItems.find((row) => row.id === local.id);
                    return remote && (
                      local.name !== remote.name ||
                      local.partNo !== remote.partNo ||
                      local.category !== remote.category ||
                      local.stock !== remote.stock ||
                      local.minThreshold !== remote.minThreshold ||
                      (local.costPriceKnown === true ? local.costPrice : null) !== remote.costPrice ||
                      (local.costSource || null) !== remote.costSource ||
                      (local.costReference || null) !== remote.costReference ||
                      local.sellPrice !== remote.sellPrice ||
                      (local.location || '') !== (remote.location || '') ||
                      (local.supplier || null) !== remote.supplier
                    );
                  }).slice(0, 20).map((local) => (
                    <div key={local.id} className="flex items-start justify-between gap-2 rounded-lg bg-rose-950/20 px-2 py-1.5">
                      <span className="min-w-0 text-slate-200 truncate">{local.name} <span className="text-slate-500">({local.partNo || local.id})</span></span>
                      <span className="shrink-0 text-rose-300">ข้อมูลต่างกัน</span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10px] text-slate-500">รายการนี้เป็นการตรวจสอบเท่านั้น ยังไม่มีการเขียนทับ นำเข้า หรือลบข้อมูลจากทั้งสองฝั่ง</p>
              </details>
            )}
          </div>
        )}

        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/20">
          <details>
            <summary className="cursor-pointer select-none flex items-center justify-between text-[11px] text-slate-300">
              <span>Outbox · รายการซิงค์ที่ต้องตรวจสอบ</span>
              <span className="text-amber-300">{outboxEntries.filter((entry) => entry.status !== 'completed' && entry.status !== 'resolved').length} ค้าง</span>
            </summary>
            <div className="mt-2 space-y-2 max-h-72 overflow-y-auto">
              {outboxEntries.filter((entry) => entry.status !== 'completed' && entry.status !== 'resolved').slice(0, 20).map((entry) => {
                const attempted = entry.status === 'conflict' ? readOutboxPayload(entry) : null;
                const remote = entry.status === 'conflict' ? cloudItems.find((row) => row.id === entry.entityId) : undefined;
                const fields: Array<[string, string, unknown, unknown]> = attempted && remote ? [
                  ['ชื่อสินค้า', 'name', attempted.name, remote.name],
                  ['รหัสอะไหล่', 'partNo', attempted.partNo, remote.partNo],
                  ['หมวดหมู่', 'category', attempted.category, remote.category],
                  ['ขั้นต่ำ', 'minThreshold', attempted.minThreshold, remote.minThreshold],
                  ['ต้นทุน', 'costPrice', attempted.costPrice, remote.costPrice],
                  ['แหล่งต้นทุน', 'costSource', attempted.costSource, remote.costSource],
                  ['อ้างอิงต้นทุน', 'costReference', attempted.costReference, remote.costReference],
                  ['ราคาขาย', 'sellPrice', attempted.sellPrice, remote.sellPrice],
                  ['ตำแหน่งเก็บ', 'location', attempted.location, remote.location],
                  ['ผู้จำหน่าย', 'supplier', attempted.supplier, remote.supplier],
                  ['สต็อกหลังใช้ผลต่าง', 'stockDelta', typeof attempted.stockDelta === 'number' ? remote.stock + attempted.stockDelta : null, remote.stock],
                ] : [];
                const changedFields = fields.filter(([, , localValue, cloudValue]) =>
                  formatConflictValue(localValue) !== formatConflictValue(cloudValue));
                return (
                  <div key={entry.id} className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-2 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-200 truncate">{entry.operation === 'deactivate' ? 'ปิดใช้งานสินค้า' : 'แก้ไขสินค้า'} · {entry.entityId}</div>
                        <div className="text-[10px] text-slate-500">
                          {entry.status === 'failed' ? 'ส่งไม่สำเร็จ' : entry.status === 'conflict' ? 'ข้อมูลชนกัน — ต้องตรวจสอบ' : entry.status === 'sending' ? 'กำลังส่ง / รอการกู้คืน' : 'รอการดำเนินการ'}
                          {' · '}ลองส่ง {entry.attempts} ครั้ง
                        </div>
                        {entry.status === 'conflict' && <div className="text-[10px] text-rose-300 mt-1">Expected version เดิม: {entry.expectedVersion ?? 'ใหม่'} · เวอร์ชันคลาวด์ล่าสุด: {remote?.version ?? 'ไม่พบ'}</div>}
                        {entry.lastError && <div className="text-[10px] text-rose-300 break-words">{entry.lastError}</div>}
                      </div>
                      {entry.status === 'failed' && onCloudRetry && (
                        <button type="button" disabled={cloudStatus !== 'connected' || outboxBusyId === entry.id}
                          onClick={async () => {
                            setOutboxBusyId(entry.id); setOutboxMessage('');
                            try { await onCloudRetry(entry.id); setOutboxMessage('ส่งรายการซ้ำสำเร็จ'); }
                            catch (error) { setOutboxMessage(error instanceof Error ? error.message : 'ส่งรายการซ้ำไม่สำเร็จ'); }
                            finally {
                              const latest = await listInventoryOutbox().catch(() => outboxEntries);
                              setOutboxEntries(latest); setOutboxBusyId(null);
                            }
                          }}
                          className="shrink-0 px-2.5 py-1.5 rounded-md border border-amber-500/30 text-amber-300 text-[10px] disabled:opacity-40">
                          {outboxBusyId === entry.id ? 'กำลังตรวจ...' : 'ตรวจแล้วส่งซ้ำ'}
                        </button>
                      )}
                    </div>
                    {entry.status === 'conflict' && (
                      <div className="space-y-2 border-t border-slate-800 pt-2">
                        <div className="text-[10px] text-slate-400">เปรียบเทียบค่าที่พยายามส่งกับ D1 ปัจจุบัน</div>
                        {remote && attempted ? (
                          <div className="space-y-1">
                            <div className="grid grid-cols-3 gap-2 text-[9px] text-slate-500"><span>ฟิลด์</span><span>ค่าที่ส่งเดิม</span><span>ค่า D1 ล่าสุด</span></div>
                            {changedFields.length > 0 ? changedFields.map(([label, key, localValue, cloudValue]) => (
                              <div key={key} className="grid grid-cols-3 gap-2 text-[10px]">
                                <span className="text-slate-400">{label}</span>
                                <span className="text-amber-200 break-words">{formatConflictValue(localValue)}</span>
                                <span className="text-sky-200 break-words">{formatConflictValue(cloudValue)}</span>
                              </div>
                            )) : <p className="text-[10px] text-slate-500">ไม่พบค่าที่ต่างกันในฟิลด์ที่แสดง</p>}
                          </div>
                        ) : <p className="text-[10px] text-rose-300">ไม่พบสินค้า Active หรืออ่าน payload เดิมไม่ได้ — อนุญาตเฉพาะการคงข้อมูลคลาวด์</p>}
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={cloudStatus !== 'connected' || outboxBusyId === entry.id || !onCloudResolveConflict}
                            onClick={() => void handleResolveConflict(entry.id, 'keep_cloud')}
                            className="px-2.5 py-1.5 rounded-md border border-slate-600 text-slate-200 text-[10px] disabled:opacity-40">
                            {outboxBusyId === entry.id ? 'กำลังบันทึก...' : 'คงข้อมูลคลาวด์'}
                          </button>
                          {entry.operation === 'upsert' && remote?.isActive && attempted && (
                            <button type="button" disabled={cloudStatus !== 'connected' || outboxBusyId === entry.id || !onCloudResolveConflict}
                              onClick={() => void handleResolveConflict(entry.id, 'use_attempted')}
                              className="px-2.5 py-1.5 rounded-md bg-amber-600/20 border border-amber-500/30 text-amber-200 text-[10px] disabled:opacity-40">
                              ใช้ค่าที่ตรวจแล้วสร้างรายการใหม่
                            </button>
                          )}
                        </div>
                        <p className="text-[9px] text-slate-500">การใช้ค่าเดิมจะสร้าง idempotency key ใหม่และส่งด้วยเวอร์ชัน D1 ล่าสุดเท่านั้น ไม่มีการ replay operation เดิม</p>
                      </div>
                    )}
                  </div>
                );
              })}
              {outboxEntries.every((entry) => entry.status === 'completed' || entry.status === 'resolved') && <p className="text-[10px] text-slate-500">ไม่มีรายการค้างใน Outbox</p>}
            </div>
            {outboxMessage && <p className="mt-2 text-[10px] text-sky-300">{outboxMessage}</p>}
            <p className="mt-2 text-[10px] text-slate-500">รายการ Conflict จะไม่ถูกส่งซ้ำจากหน้านี้ ต้องเทียบข้อมูลก่อน ส่วน Failed จะให้เซิร์ฟเวอร์ตรวจ idempotency key และ expectedVersion ก่อนเขียน</p>
          </details>
        </div>

        {/* Search & Action bar */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/40 flex gap-2">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาชื่ออะไหล่, Part No., หมวดหมู่ หรือรุ่นรถ..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            onClick={() => {
              const lowStockItems = items.filter(i => i.stock <= i.minThreshold);
              const lowSummary = lowStockItems.length > 0
                ? lowStockItems.map(i => `- ${i.name} (คงเหลือ ${i.stock} ชิ้น, จุดสั่งซื้อขั้นต่ำ ${i.minThreshold} ชิ้น | ${i.costPriceKnown === true ? 'ทุนจริง ฿' + i.costPrice : 'ยังไม่ยืนยันต้นทุน'})`).join('\n')
                : 'ขณะนี้อะไหล่ทุกรายการในสต็อกยังอยู่ในระดับปกติ';
              onSendToChat(
                `วิเคราะห์สต็อกอะไหล่และวางแผนสั่งซื้อของเข้าร้าน:\n- รายการอะไหล่ที่ต่ำกว่าเกณฑ์ (${lowStockItems.length} รายการ):\n${lowSummary}\n\nกรุณาช่วยดำเนินการ:
1) จัดลำดับความเร่งด่วนในการสั่งซื้อ (รายการไหนควรสั่งด่วนที่สุดเพื่อไม่ให้เสียโอกาสงานซ่อม)
2) คำนวณจำนวนชิ้นที่ควรสั่งเติมให้พอดีกับความต้องการของอู่
3) ประเมินงบประมาณจัดซื้อรวมโดยประมาณ และแนะนำแหล่งซื้อ/ยี่ห้อที่คุ้มค่า
4) แนบ action card \`\`\`garage_action สำหรับการจัดการสต็อกหรือบันทึกบิลที่เกี่ยวข้องเพื่อให้กดยืนยันได้ทันทีครับ`
              );
              onClose();
            }}
            className="px-3 py-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
            title="ให้ AI วิเคราะห์สต็อกและวางแผนสั่งของ"
          >
            <img src={RCMB_MASCOT_AVATAR} alt="" className="w-6 h-6 rounded-full object-cover border border-amber-300/40" />
            <span className="hidden sm:inline">ให้ AI แพลนสั่งของ</span>
          </button>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-md shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAdding ? 'ยกเลิก' : 'เพิ่มอะไหล่'}</span>
          </button>
        </div>

        {/* Add form */}
        {isAdding && (
          <form onSubmit={handleAddNew} className="p-4 bg-slate-850 border-b border-slate-700 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ชื่ออะไหล่ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ผ้าเบรกหน้า Wave 110i"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">รหัสพาร์ท (Part No.)</label>
                <input
                  type="text"
                  placeholder="เช่น 06455-KWB-601"
                  value={partNo}
                  onChange={(e) => setPartNo(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">รุ่นรถที่ยืนยันว่าใช้ร่วมกันได้</label>
                <input type="text" value={compatibleModels} onChange={(e) => setCompatibleModels(e.target.value)}
                  placeholder="เช่น Wave 110i, Wave 125i (คั่นด้วย ,)"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                <p className="mt-1 text-[10px] text-slate-500">บันทึกเฉพาะรุ่นที่ช่างตรวจสอบแล้ว ไม่เดาจากชื่ออะไหล่</p>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">จำนวนคงเหลือ</label>
                <input
                  type="number"
                  min={0}
                  value={stock}
                  onChange={(e) => setStock(parseInt(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">จุดสั่งซื้อขั้นต่ำ</label>
                <input
                  type="number"
                  min={0}
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(parseInt(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ราคาต้นทุน (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={costPrice}
                  onChange={(e) => setCostPrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">แหล่งที่มาต้นทุน</label>
                <select value={costSource} onChange={(e) => setCostSource(e.target.value as typeof costSource)} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white">
                  <option value="">ยังไม่ระบุ</option>
                  <option value="purchase_invoice">ใบกำกับ/ใบเสร็จซื้อ</option>
                  <option value="supplier_receipt">ใบส่งของจากผู้จำหน่าย</option>
                  <option value="owner_confirmed">เจ้าของร้านยืนยัน</option>
                </select>
                <input type="text" value={costReference} onChange={(e) => setCostReference(e.target.value)} maxLength={160} placeholder="เลขที่เอกสาร / เลขอ้างอิง" className="mt-1.5 w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                {costPrice > 0 && (!costSource || !costReference.trim()) && <p className="mt-1 text-[10px] text-amber-300">ยังขาดหลักฐานอ้างอิง — ใช้ข้อมูลในเครื่องได้ แต่ยังส่งเข้าคลังกลางไม่ได้</p>}
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ราคาขายหน้าร้าน (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={sellPrice}
                  onChange={(e) => setSellPrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ตำแหน่งจัดเก็บ</label>
                <input
                  type="text"
                  placeholder="เช่น ชั้น A2"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <PartImageField value={newImage} onChange={setNewImage} itemName={name} partNo={partNo} />
            <button
              type="submit"
              className="w-full py-2 bg-sky-600 hover:bg-sky-500 font-bold text-xs text-white rounded-lg transition"
            >
              บันทึกอะไหล่เข้าคลัง
            </button>
          </form>
        )}

        {storageReport.overBudget && (
          <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] font-semibold leading-snug flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{storageReport.warning}</span>
          </div>
        )}

        {/* Inventory overview + quick filters */}
        <div className="px-4 pt-3 pb-2 border-b border-slate-800 bg-slate-950/20 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <button type="button" aria-pressed={stockFilter === 'all'} onClick={() => setStockFilter('all')}
              className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition ${stockFilter === 'all' ? 'border-sky-500/50 bg-sky-500/10' : 'border-slate-800 bg-slate-900/70'}`}>
              <span className="block text-[10px] text-slate-400">ทั้งหมด</span>
              <strong className="block text-lg leading-6 text-white tabular-nums">{items.length}</strong>
            </button>
            <button type="button" aria-pressed={stockFilter === 'low'} onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
              className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition ${stockFilter === 'low' ? 'border-amber-500/50 bg-amber-500/10' : 'border-slate-800 bg-slate-900/70'}`}>
              <span className="block text-[10px] text-amber-300">ถึงจุดสั่งซื้อ</span>
              <strong className="block text-lg leading-6 text-amber-200 tabular-nums">{lowStockCount}</strong>
            </button>
            <button type="button" aria-pressed={stockFilter === 'out'} onClick={() => setStockFilter(stockFilter === 'out' ? 'all' : 'out')}
              className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition ${stockFilter === 'out' ? 'border-rose-500/50 bg-rose-500/10' : 'border-slate-800 bg-slate-900/70'}`}>
              <span className="block text-[10px] text-rose-300">สินค้าหมด</span>
              <strong className="block text-lg leading-6 text-rose-200 tabular-nums">{outOfStockCount}</strong>
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="กรองประเภทอะไหล่">
            <button type="button" aria-pressed={taxonomyFilter === 'all'} onClick={() => setTaxonomyFilter('all')}
              className={`shrink-0 min-h-10 px-3 rounded-full border text-[11px] font-semibold transition ${taxonomyFilter === 'all' ? 'bg-sky-500/15 border-sky-500/40 text-sky-200' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
              ทุกประเภท
            </button>
            {INVENTORY_TAXONOMY.map((group) => (
              <button key={group.id} type="button" aria-pressed={taxonomyFilter === group.id} onClick={() => setTaxonomyFilter(group.id)}
                className={`shrink-0 min-h-10 px-3 rounded-full border text-[11px] font-semibold transition ${taxonomyFilter === group.id ? 'bg-sky-500/15 border-sky-500/40 text-sky-200' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                {group.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
            <span>จัดกลุ่มจากชื่อ/หมวดเดิมอัตโนมัติ ไม่แก้ข้อมูลสินค้า</span>
            <span className="tabular-nums">{filtered.length} / {items.length} รายการ</span>
          </div>
        </div>

        {/* Item List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
          {/* ใบสั่งซื้อค้าง — กดดู/สั่ง/ปิดงานได้ตรงนี้ */}
          <button
            type="button"
            onClick={() => setShowPOs(!showPOs)}
            className="w-full p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 flex items-center justify-between hover:bg-amber-950/60 transition cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <ShoppingCart className="w-4 h-4" />
              <span>ใบสั่งซื้ออะไหล่ค้าง ({pendingPOs.length})</span>
            </span>
            <span className="text-[11px] text-amber-400/80">{showPOs ? 'ซ่อน ▲' : 'ดู ▼'}</span>
          </button>
          {showPOs && (
            <div className="space-y-1.5">
              {pendingPOs.length === 0 ? (
                <div className="text-center py-3 text-slate-500 text-xs">ไม่มีใบสั่งซื้อค้าง — ของครบดีครับลูกพี่ 👍</div>
              ) : (
                pendingPOs.map((po) => (
                  <div key={po.id ?? po.partName} className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">{po.partName}</span>
                      {typeof po.price === 'number' && po.price > 0 && (
                        <span className="font-mono font-bold text-emerald-400 shrink-0">฿{po.price.toLocaleString()}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {po.supplier || 'ร้านออนไลน์'} {po.billTitle ? `• บิล ${po.billTitle}` : ''}
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      {po.affiliateUrl && (
                        <a
                          href={po.affiliateUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center justify-center gap-1 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>เปิดร้านสั่งของ</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => po.id !== undefined && handleReceivePO(po.id)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>รับของแล้ว</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
          {filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/40 px-4 py-8 text-center">
              <Package className="w-7 h-7 text-slate-600 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-300">ไม่พบอะไหล่ตามตัวกรองนี้</p>
              <button type="button" onClick={() => { setSearch(''); setTaxonomyFilter('all'); setStockFilter('all'); }}
                className="mt-2 min-h-10 px-3 rounded-lg border border-slate-700 text-[11px] text-sky-300">ล้างตัวกรอง</button>
            </div>
          )}
          {filtered.map((item) => {
            const isLow = item.stock <= item.minThreshold;
            const isEditing = editingId === item.id;
            const isConfirmingDelete = confirmDeleteId === item.id;
            const remoteCloudItem = cloudItems.find((row) => row.id === item.id && row.isActive);
            const hasCloudItem = cloudItems.some((row) => row.id === item.id);
            const isConfirmingCloudPublish = confirmCloudPublishId === item.id;
            const isConfirmingCloudDeactivate = confirmCloudDeactivateId === item.id;

            return (
              <div
                key={item.id}
                className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2.5"
              >
                {isEditing ? (
                  <form onSubmit={(e) => handleSaveEditItem(e, item.id)} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                        <Pencil className="w-3.5 h-3.5" />
                        <span>แก้ไขข้อมูลอะไหล่</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="text-xs text-slate-400 hover:text-white cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] text-slate-400 block mb-0.5">ชื่ออะไหล่ *</label>
                        <input
                          type="text"
                          required
                          value={editForm.name}
                          onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">รหัสพาร์ท</label>
                        <input
                          type="text"
                          value={editForm.partNo}
                          onChange={(e) => setEditForm((f) => ({ ...f, partNo: e.target.value }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">หมวดหมู่</label>
                        <input
                          type="text"
                          value={editForm.category}
                          onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] text-slate-400 block mb-0.5">รุ่นรถที่ยืนยันว่าใช้ร่วมกันได้</label>
                        <input type="text" value={editForm.compatibleModels}
                          onChange={(e) => setEditForm((f) => ({ ...f, compatibleModels: e.target.value }))}
                          placeholder="Wave 110i, Wave 125i"
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">คงเหลือ</label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.stock}
                          onChange={(e) => setEditForm((f) => ({ ...f, stock: parseInt(e.target.value) || 0 }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">จุดแจ้งเตือน</label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.minThreshold}
                          onChange={(e) => setEditForm((f) => ({ ...f, minThreshold: parseInt(e.target.value) || 0 }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">ต้นทุน (฿)</label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.costPrice}
                          onChange={(e) => setEditForm((f) => ({ ...f, costPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums"
                        />
                        <label className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <input type="checkbox" checked={editForm.costPriceKnown} onChange={(e) => setEditForm((f) => ({ ...f, costPriceKnown: e.target.checked }))} />
                          ยืนยันว่าต้นทุนมาจากราคาซื้อจริง
                        </label>
                        {editForm.costPriceKnown && (
                          <div className="mt-2 space-y-1.5">
                            <select value={editForm.costSource} onChange={(e) => setEditForm((f) => ({ ...f, costSource: e.target.value as typeof f.costSource }))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-[10px] text-white">
                              <option value="">ยังไม่ระบุแหล่งที่มา</option>
                              <option value="purchase_invoice">ใบกำกับ/ใบเสร็จซื้อ</option>
                              <option value="supplier_receipt">ใบส่งของจากผู้จำหน่าย</option>
                              <option value="owner_confirmed">เจ้าของร้านยืนยัน</option>
                            </select>
                            <input type="text" value={editForm.costReference} onChange={(e) => setEditForm((f) => ({ ...f, costReference: e.target.value }))} maxLength={160} placeholder="เลขที่เอกสาร / เลขอ้างอิง" className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-[10px] text-white" />
                            {(!editForm.costSource || !editForm.costReference.trim()) && <p className="text-[10px] text-amber-300">ข้อมูลต้นทุนยังไม่ครบสำหรับคลังกลาง</p>}
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">ราคาขาย (฿)</label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.sellPrice}
                          onChange={(e) => setEditForm((f) => ({ ...f, sellPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums"
                        />
                      </div>
                    </div>
                    <PartImageField
                      value={editForm.imageDataUrl}
                      onChange={(dataUrl) => setEditForm((f) => ({ ...f, imageDataUrl: dataUrl }))}
                      itemName={editForm.name}
                      partNo={editForm.partNo}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        placeholder="ตำแหน่งจัดเก็บ (เช่น ชั้น A2)"
                        value={editForm.location}
                        onChange={(e) => setEditForm((f) => ({ ...f, location: e.target.value }))}
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>บันทึก</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {/* การ์ดภาพอะไหล่: มีภาพแล้วแตะดูขยาย · ยังไม่มีภาพแตะเพื่อถ่าย/เลือกรูป (เข้าเมนูแก้ไขให้เลย) */}
                      <button
                        type="button"
                        onClick={() => {
                          const url = partImageDataUrl(item.imageDataUrl);
                          if (url) setViewer({ image: url, title: item.name, subtitle: item.partNo ? `รหัสพาร์ท: ${item.partNo}` : undefined });
                          else startEditItem(item);
                        }}
                        className="w-14 h-14 shrink-0 rounded-xl border border-slate-700 bg-slate-900 overflow-hidden flex flex-col items-center justify-center gap-0.5 hover:border-sky-500/50 transition cursor-pointer"
                        title={partImageDataUrl(item.imageDataUrl) ? 'ดูภาพอะไหล่ขยาย' : 'ถ่ายภาพ/เลือกรูปอะไหล่ชิ้นนี้'}
                      >
                        {partImageDataUrl(item.imageDataUrl) ? (
                          <img src={partImageDataUrl(item.imageDataUrl)} alt={`ภาพ ${item.name}`} className="w-full h-full object-cover" />
                        ) : (
                          <>
                            <Camera className="w-4 h-4 text-slate-500" />
                            <span className="text-[9px] text-slate-500 font-bold">เพิ่มภาพ</span>
                          </>
                        )}
                      </button>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-white">{item.name}</h4>
                        {isLow && (
                          <span className="flex items-center gap-1 px-2 py-px rounded-full text-[10px] font-bold bg-yellow-400/15 text-yellow-400 border border-yellow-400/30">
                            <AlertTriangle className="w-3 h-3" /> ใกล้หมด
                          </span>
                        )}
                      </div>
                      {!!item.compatibleModels?.length && <div className="text-[10px] text-sky-300/80">ใช้กับ: {item.compatibleModels.join(' · ')}</div>}
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
                        <span>รหัส: <strong className="text-slate-200 font-mono">{item.partNo}</strong></span>
                        {item.location && <span>ตำแหน่ง: {item.location}</span>}
                        <span>{item.costPriceKnown === true ? `ทุน ฿${item.costPrice.toLocaleString()}` : 'ทุนยังไม่ยืนยัน'} | ขาย ฿{item.sellPrice.toLocaleString()}</span>
                      </div>
                    </div>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                      <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl p-1">
                        <button
                          type="button"
                          onClick={() => onUpdateStock(item.id, item.stock - 1)}
                          className="min-h-11 min-w-11 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                          aria-label="ลดสต็อก 1 ชิ้น"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-8 text-center font-bold text-sm text-amber-300 tabular-nums">
                          {item.stock}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateStock(item.id, item.stock + 1)}
                          className="min-h-11 min-w-11 p-2 rounded-lg text-emerald-300 hover:text-white hover:bg-emerald-600/20 transition cursor-pointer"
                          aria-label="เติมสต็อก 1 ชิ้น"
                          title="เติมสต็อก 1 ชิ้น"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      {partImageDataUrl(item.imageDataUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            setViewer({
                              image: partImageDataUrl(item.imageDataUrl),
                              title: item.name,
                              subtitle: item.partNo ? `รหัสพาร์ท: ${item.partNo}` : undefined,
                            })
                          }
                          className="min-h-[48px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-300 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                          title="ดูภาพอะไหล่ขยาย"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>ดูภาพ</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => startEditItem(item)}
                        className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition cursor-pointer"
                        title="แก้ไขข้อมูลอะไหล่"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      {onDeleteItem && (
                        isConfirmingDelete ? (
                          <div className="flex items-center gap-1 bg-rose-950/50 border border-rose-500/40 rounded-xl px-2 py-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteItem(item.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-bold cursor-pointer"
                            >
                              ยืนยันลบ
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] cursor-pointer"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="p-2 rounded-xl bg-slate-900 hover:bg-rose-950/40 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-500/40 transition cursor-pointer"
                            title="ลบรายการอะไหล่"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}

                      {onCloudPublish && cloudStatus === 'connected' && !hasCloudItem && item.stock === 0 && (
                        isConfirmingCloudPublish ? (
                          <div className="flex items-center gap-1 bg-sky-950/40 border border-sky-500/40 rounded-xl px-2 py-1">
                            <button type="button" disabled={cloudPublishBusyId === item.id}
                              onClick={async () => {
                                setCloudPublishBusyId(item.id);
                                try { await onCloudPublish(item.id); setConfirmCloudPublishId(null); }
                                catch { /* cloud status/error is reported by the inventory hook */ }
                                finally { setCloudPublishBusyId(null); }
                              }}
                              className="px-2 py-0.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-[11px] font-bold disabled:opacity-50">
                              {cloudPublishBusyId === item.id ? 'กำลังส่ง...' : 'ยืนยันส่งข้อมูล'}
                            </button>
                            <button type="button" onClick={() => setConfirmCloudPublishId(null)}
                              className="px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded text-[11px]">ยกเลิก</button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setConfirmCloudPublishId(item.id)}
                            className="px-2 py-1.5 rounded-lg bg-sky-950/30 hover:bg-sky-900/50 text-sky-300 border border-sky-700/50 text-[10px] font-semibold"
                            title="ส่งเฉพาะข้อมูลสินค้าและสต็อกศูนย์ ไม่ส่งยอดสต็อกเดิม">
                            ส่งคลาวด์
                          </button>
                        )
                      )}
                      {onCloudDeactivate && cloudStatus === 'connected' && remoteCloudItem && (
                        isConfirmingCloudDeactivate ? (
                          <div className="flex items-center gap-1 bg-amber-950/40 border border-amber-500/40 rounded-xl px-2 py-1">
                            <button
                              type="button"
                              disabled={cloudDeactivateBusyId === item.id}
                              onClick={async () => {
                                setCloudDeactivateBusyId(item.id);
                                try { await onCloudDeactivate(item.id, remoteCloudItem.version); setConfirmCloudDeactivateId(null); }
                                catch { /* cloud status/error is reported by the inventory hook */ }
                                finally { setCloudDeactivateBusyId(null); }
                              }}
                              className="px-2 py-0.5 bg-amber-600 hover:bg-amber-500 text-white rounded text-[11px] font-bold disabled:opacity-50"
                            >
                              {cloudDeactivateBusyId === item.id ? 'กำลังปิด...' : 'ยืนยันปิดคลาวด์'}
                            </button>
                            <button type="button" onClick={() => setConfirmCloudDeactivateId(null)}
                              className="px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded text-[11px]">ยกเลิก</button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setConfirmCloudDeactivateId(item.id)}
                            className="px-2 py-1.5 rounded-lg bg-amber-950/30 hover:bg-amber-900/50 text-amber-300 border border-amber-700/50 text-[10px] font-semibold"
                            title="ปิดใช้งานเฉพาะรายการในคลังกลาง ไม่ลบข้อมูลในเครื่อง">
                            ปิดคลาวด์
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onSendToChat(
                            `ขอข้อมูลเจาะจงสำหรับอะไหล่ในสต็อกร้าน: "${item.name}"\n- รหัสพาร์ท OEM: ${item.partNo || 'ไม่มีรหัส'}\n- หมวดหมู่: ${item.category || 'ทั่วไป'}\n- สต็อกคงเหลือ: ${item.stock} ชิ้น (จุดสั่งซื้อขั้นต่ำ: ${item.minThreshold})\n- ราคาต้นทุน: ${item.costPriceKnown === true ? '฿' + item.costPrice : 'ยังไม่ยืนยัน ห้ามสรุปกำไร'} | ราคาขายหน้าร้าน: ฿${item.sellPrice || 0}\n\nกรุณาช่วยวิเคราะห์:\n1) รถรุ่นที่สามารถนำชิ้นส่วนนี้ไปใช้ร่วมกันได้ (Cross-reference models)\n2) ราคาตลาดเปรียบเทียบในไทย (แท้ศูนย์ vs เทียบเกรด A) และกำไรของร้านเหมาะสมหรือไม่\n3) จุดระวังพิเศษในการติดตั้งและสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) หากต้องการเปิดดูผังหรือสร้างบิล แนะนำ action card \`\`\`garage_action ให้ด้วยครับ`
                          );
                          onClose();
                        }}
                        className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-400 border border-slate-700 transition cursor-pointer"
                        title="ถาม AI เช็คราคาและอะไหล่เทียบเคียง"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {viewer && (
        <PartImageViewer
          image={viewer.image}
          title={viewer.title}
          subtitle={viewer.subtitle}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
};
