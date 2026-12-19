import React, { useState, useEffect } from 'react';
import { X, Package, Search, Plus, Minus, AlertTriangle, Send, ShoppingCart, CheckCircle2, ExternalLink, Pencil, Trash2, Check, Camera, Eye, Cloud, CloudOff, RefreshCw, Bot, TrendingUp } from 'lucide-react';
import { InventoryItem } from '../types';
import type { InventoryBotSettings, InventoryDemandReport } from '../services/inventoryPlanning';
import { getPendingPurchaseOrders, markPurchaseOrderDone } from '../services/autoBillService';
// ภาพอะไหล่: ฟิลด์ใส่ภาพ (ย่อเองก่อนเก็บ) + กล่องดูภาพขยาย + ตัวตรวจงบพื้นที่ในเครื่องร้าน
import { PartImageField } from './parts/PartImageField';
import { PartImageViewer } from './parts/PartImageViewer';
import { inventoryStorageReport, partImageDataUrl } from '../lib/partImages';
import { INVENTORY_TAXONOMY, classifyInventoryCategory } from '../lib/inventoryTaxonomy';
import { matchesInventoryModel, normalizeCompatibleModels } from '../lib/inventoryFitment';

interface InventoryTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: InventoryItem[];
  onUpdateStock: (id: string, newStock: number) => void;
  onUpdateItem: (id: string, updates: Partial<InventoryItem>) => void;
  onDeleteItem?: (id: string) => void;
  onAddItem: (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => void;
  onSyncInventory: () => Promise<void> | void;
  onOpenCloudSync: () => void;
  cloudSyncConnected: boolean;
  isOnline: boolean;
  lastSyncAt: string | null;
  demandReport: InventoryDemandReport;
  inventoryBotSettings: InventoryBotSettings;
  inventoryBotLastRunAt?: string | null;
  onUpdateInventoryBotSettings: (updates: Partial<InventoryBotSettings>) => void;
  onRunInventoryBot: () => void;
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
  onSyncInventory,
  onOpenCloudSync,
  cloudSyncConnected,
  isOnline,
  lastSyncAt,
  demandReport,
  inventoryBotSettings,
  inventoryBotLastRunAt,
  onUpdateInventoryBotSettings,
  onRunInventoryBot,
  onSendToChat,
}) => {
  const [search, setSearch] = useState('');
  const [showCloudTools, setShowCloudTools] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [taxonomyFilter, setTaxonomyFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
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
  const [servicePrice, setServicePrice] = useState(0);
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
    servicePrice: 0,
    location: '',
    compatibleModels: '',
    imageDataUrl: '',
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // ภาพอะไหล่ของฟอร์มเพิ่มใหม่ + กล่องดูภาพขยาย (null = ไม่ได้ดูอยู่)
  const [newImage, setNewImage] = useState('');
  const [viewer, setViewer] = useState<{ image: string; title: string; subtitle?: string } | null>(null);

  // ใบสั่งซื้อค้าง (สร้างอัตโนมัติตอนออกบิลแล้วของหมด — ก่อนหน้านี้ไม่มีที่ดู)
  const [pendingPOs, setPendingPOs] = useState<Awaited<ReturnType<typeof getPendingPurchaseOrders>>>([]);
  const [showPOs, setShowPOs] = useState(false);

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
      servicePrice: item.servicePrice ?? 0,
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
      costPriceKnown: editForm.costPriceKnown && Boolean(editForm.costSource) && Boolean(editForm.costReference.trim()),
      costSource: editForm.costPriceKnown && editForm.costSource && editForm.costReference.trim() ? editForm.costSource : undefined,
      costReference: editForm.costPriceKnown && editForm.costSource && editForm.costReference.trim() ? editForm.costReference.trim() : undefined,
      sellPrice: Math.max(0, Number(editForm.sellPrice) || 0),
      servicePrice: Math.max(0, Number(editForm.servicePrice) || 0),
      location: editForm.location.trim(),
      compatibleModels: normalizeCompatibleModels(editForm.compatibleModels),
      // ค่าว่าง = ช่างกดลบภาพ (ต้องลบได้จริง ไม่ใช่ค้างภาพเดิมไว้)
      imageDataUrl: editForm.imageDataUrl || '',
    });
    setEditingId(null);
  };

  const handleReceivePO = async (id: number) => {
    await markPurchaseOrderDone(id);
    setPendingPOs((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSyncInventory = async () => {
    setIsSyncing(true);
    try { await onSyncInventory(); } finally { setIsSyncing(false); }
  };

  if (!isOpen) return null;

  // ตรวจงบพื้นที่ก่อนโชว์รายการ: ภาพอะไหล่กิน localStorage จริง → เกินงบต้องเตือนตรง ๆ
  // (ของเดิม useLocalStorage กลืน error ตอนพื้นที่เต็มด้วย console.warn = บันทึกพลาดแบบเงียบ ซึ่งผิดกติการ้าน)
  const storageReport = inventoryStorageReport(items);

  const lastSyncLabel = lastSyncAt && Number.isFinite(Date.parse(lastSyncAt))
    ? new Date(lastSyncAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
    : 'ยังไม่มีข้อมูลซิงค์';
  const lastBotRunLabel = inventoryBotLastRunAt && Number.isFinite(Date.parse(inventoryBotLastRunAt))
    ? new Date(inventoryBotLastRunAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
    : 'ยังไม่เคยตรวจ';
  const demandRecommendationCount = demandReport.recommendations.filter((item) => item.suggestedOrderQty > 0).length;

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
      costPriceKnown: costPrice > 0 && Boolean(costSource) && Boolean(costReference.trim()),
      costSource: costPrice > 0 && costSource && costReference.trim() ? costSource : undefined,
      costReference: costPrice > 0 && costSource && costReference.trim() ? costReference.trim() : undefined,
      sellPrice,
      servicePrice: Math.max(0, Number(servicePrice) || 0),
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

  const renderDemandRecommendation = (item: InventoryDemandReport['recommendations'][number]) => (
    <div key={item.itemId} className="flex items-center justify-between gap-2 border-b border-slate-800/80 py-1.5 last:border-0">
      <div className="min-w-0">
        <p className="truncate text-[11px] font-semibold text-slate-200">{item.name}</p>
        <p className="truncate text-[10px] text-slate-500">
          {item.partNo ? `${item.partNo} · ` : ''}ตัด {item.soldUnits}/{demandReport.salesWindowDays} วัน
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-[10px] tabular-nums ${item.stock <= 0 ? 'font-bold text-rose-300' : 'text-slate-400'}`}>เหลือ {item.stock}</p>
        <p className={`text-[10px] font-bold ${item.suggestedOrderQty > 0 ? (item.stock <= 0 ? 'text-rose-300' : 'text-amber-200') : 'text-violet-200'}`}>
          {item.suggestedOrderQty > 0 ? `แนะนำเติม ${item.suggestedOrderQty}` : 'ถึงจุดสั่งซื้อ'}
        </p>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-none sm:rounded-2xl w-full h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[92dvh] max-w-3xl flex flex-col min-h-0 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-3 py-2 sm:p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20 shrink-0">
              <Package className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-white truncate">คลังอะไหล่และสต็อกสินค้า</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* PR Cloud Sync: the shop-owner PIN protects the shared inventory snapshot/tombstones. */}
        <button type="button" onClick={() => setShowCloudTools((value) => !value)} aria-expanded={showCloudTools} aria-controls="inventory-cloud-tools" className="sm:hidden shrink-0 min-h-9 px-3 border-b border-slate-800 bg-slate-950/60 text-[11px] text-slate-300 inline-flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            {cloudSyncConnected && isOnline
              ? <Cloud className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              : <CloudOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
            {cloudSyncConnected && isOnline ? 'ซิงค์พร้อมใช้' : !isOnline ? 'ออฟไลน์ · เก็บในเครื่อง' : 'ยังไม่ซิงก์'}
          </span>
          <span className="shrink-0 text-sky-300">{showCloudTools ? 'ซ่อน' : 'ตั้งค่าซิงก์'}</span>
        </button>
        <div id="inventory-cloud-tools" className={`${showCloudTools ? 'flex' : 'hidden sm:flex'} shrink-0 px-3 py-2 sm:px-4 sm:py-2.5 border-b border-slate-800 bg-slate-950/50 flex-wrap items-center gap-2`}>
          <div className="flex-1 min-w-[150px] flex items-start gap-2">
            {cloudSyncConnected && isOnline
              ? <Cloud className="w-4 h-4 mt-0.5 text-emerald-400 shrink-0" />
              : <CloudOff className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />}
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-slate-100">
                {cloudSyncConnected && isOnline ? 'คลังนี้พร้อมซิงค์กับอุปกรณ์อื่น' : !isOnline ? 'ออฟไลน์ · บันทึกไว้ในเครื่องนี้ก่อน' : 'คลังนี้ยังไม่เชื่อมต่อ Cloud Sync'}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5">
                {cloudSyncConnected && isOnline
                  ? `ใช้ PIN เจ้าของร้านในแท็บนี้ · ซิงค์ล่าสุด ${lastSyncLabel} · ภาพเก็บเฉพาะเครื่อง`
                  : 'เชื่อมต่อด้วย PIN เจ้าของร้านจากเมนูซิงค์ เพื่อแชร์สต็อกอย่างปลอดภัย'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => cloudSyncConnected ? void handleSyncInventory() : onOpenCloudSync()}
              disabled={isSyncing || (cloudSyncConnected && !isOnline)}
              className={`min-h-10 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${cloudSyncConnected ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/25' : 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-950/30'}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'กำลังซิงค์…' : cloudSyncConnected ? 'ซิงค์คลังตอนนี้' : 'เชื่อมต่อด้วย PIN'}
            </button>
            {cloudSyncConnected && (
              <button type="button" onClick={onOpenCloudSync} className="min-h-10 px-3 rounded-xl text-xs font-semibold text-slate-300 border border-slate-700 hover:bg-slate-800 transition cursor-pointer">
                ตั้งค่า
              </button>
            )}
          </div>
        </div>

        {/* Search & Action bar */}
        <div className="shrink-0 p-3 border-b border-slate-800 bg-slate-950/40 flex gap-2">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาอะไหล่, รหัสพาร์ท หรือรุ่นรถ..."
              aria-label="ค้นหาชื่ออะไหล่ รหัสพาร์ท หมวดหมู่ ตำแหน่ง หรือรุ่นรถ"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-md shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAdding ? 'ยกเลิก' : 'เพิ่มอะไหล่'}</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar pb-[calc(1rem+env(safe-area-inset-bottom))]">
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
                <p role="note" className="mt-1 text-xs font-semibold text-amber-200">⚠️ ระบุเฉพาะรุ่นที่ตรวจสอบแล้ว อย่าเดาจากชื่ออะไหล่</p>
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
                {costPrice > 0 && (!costSource || !costReference.trim()) && (
                  <p role="note" className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-xs font-semibold leading-snug text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-300" />
                    <span>ยังขาดหลักฐานอ้างอิง — ซิงค์เป็นต้นทุนที่ยังไม่ยืนยันจนกว่าจะระบุแหล่งที่มาและเลขอ้างอิง</span>
                  </p>
                )}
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
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">ราคาพร้อมบริการ (ติดตั้ง/เปลี่ยนถ่าย)</label>
                <input
                  type="number"
                  min={0}
                  value={servicePrice}
                  onChange={(e) => setServicePrice(parseFloat(e.target.value) || 0)}
                  placeholder="ใส่ 0 หากไม่มีราคาชุดบริการ"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
                <p className="mt-1 text-xs text-slate-400">รวมค่าบริการแล้ว · แยกจากราคาขายอะไหล่</p>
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
          <div role="note" className="mx-3 mt-3 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm font-semibold leading-snug flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>{storageReport.warning}</span>
          </div>
        )}

        {/* Deterministic offline inventory bot: compact status, primary action, and expandable details. */}
        <section className="mx-3 mt-3 rounded-2xl border border-violet-500/30 bg-violet-950/20 p-3" aria-label="ผู้ช่วยวิเคราะห์สต็อกออฟไลน์">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="p-1.5 rounded-lg bg-violet-500/15 text-violet-300 border border-violet-400/20 shrink-0"><Bot className="w-4 h-4" /></span>
              <div className="min-w-0">
                <h4 className="text-xs font-black text-violet-100">วิเคราะห์สต็อก</h4>
                <p className="mt-0.5 truncate text-[10px] leading-snug text-slate-400" title={`ทำงานออฟไลน์จากยอดตัดบิลในเครื่อง · ตรวจล่าสุด ${lastBotRunLabel}`}>
                  ทำงานออฟไลน์ · ตรวจล่าสุด {lastBotRunLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-pressed={inventoryBotSettings.enabled}
              aria-label="การตรวจสต็อกอัตโนมัติ"
              onClick={() => onUpdateInventoryBotSettings({ enabled: !inventoryBotSettings.enabled })}
              className={`shrink-0 min-h-9 px-2.5 rounded-lg border text-[10px] font-bold transition ${inventoryBotSettings.enabled ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-700 text-slate-300'}`}
            >
              {inventoryBotSettings.enabled ? 'เปิดอยู่' : 'ปิดอยู่'}
            </button>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={onRunInventoryBot}
              aria-label="วิเคราะห์สต็อกจากยอดตัดจริงตอนนี้"
              className="shrink-0 min-h-11 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" /> วิเคราะห์ตอนนี้
            </button>
            <p className="min-w-0 text-[10px] leading-snug text-slate-400">
              {inventoryBotSettings.enabled
                ? `ตรวจตามรอบเมื่อเปิดแอป · ทุก ${inventoryBotSettings.reviewEveryHours} ชม.`
                : 'การตรวจตามรอบปิดอยู่ · กดเพื่อวิเคราะห์ได้ทันที'}
            </p>
          </div>

          <div className="mt-3 border-t border-violet-400/15 pt-2.5">
            <div className="flex items-start gap-1.5 text-xs font-bold text-slate-100">
              <TrendingUp className="w-3.5 h-3.5 mt-0.5 text-violet-300 shrink-0" />
              <div className="min-w-0">
                <p>{demandReport.recommendations.length} รายการต้องตรวจ</p>
                <p className="mt-0.5 text-[10px] font-medium text-slate-400">
                  {demandRecommendationCount} รายการมีจำนวนเติมแนะนำ
                </p>
              </div>
            </div>

            {demandReport.recommendations.length > 0 ? (
              <div className="mt-1.5">
                {demandReport.recommendations.slice(0, 3).map(renderDemandRecommendation)}
                {demandReport.recommendations.length > 3 && (
                  <details className="mt-1 border-t border-slate-800/80 pt-1">
                    <summary className="min-h-10 cursor-pointer py-2 text-[11px] font-semibold text-violet-200 hover:text-violet-100">
                      ดูเพิ่มอีก {demandReport.recommendations.length - 3} รายการ
                    </summary>
                    <div>
                      {demandReport.recommendations.slice(3).map(renderDemandRecommendation)}
                    </div>
                  </details>
                )}
                {demandRecommendationCount === 0 && (
                  <p className="mt-1 text-[10px] leading-snug text-slate-400">
                    รายการเหล่านี้เป็นสัญญาณเตือนสต็อก · ยังไม่มีจำนวนเติมที่แนะนำ
                  </p>
                )}
              </div>
            ) : demandReport.salesDataAvailable ? (
              <p className="mt-1.5 text-[10px] text-emerald-200">ยังไม่พบรายการที่ถึงจุดสั่งซื้อ</p>
            ) : (
              <p role="note" className="mt-1.5 text-[10px] leading-snug text-amber-200">
                ยังไม่มีบิลที่จับคู่ยอดตัดได้ · จึงไม่มีข้อมูลพอแนะนำจำนวนเติม
              </p>
            )}

            <p role="note" className="mt-2 flex items-start gap-1 text-[10px] leading-snug text-slate-400">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
              คำแนะนำเท่านั้น · ไม่ปรับสต็อกหรือสร้างใบสั่งซื้ออัตโนมัติ
            </p>
          </div>

          <details className="mt-2 border-t border-violet-400/15 pt-2">
            <summary className="cursor-pointer text-[11px] font-semibold text-violet-100 hover:text-white">
              ปรับเงื่อนไข <span className="font-normal text-slate-400">· ย้อนหลัง {inventoryBotSettings.salesWindowDays} วัน · เป้า {inventoryBotSettings.targetCoverageDays} วัน · รอบ {inventoryBotSettings.reviewEveryHours} ชม.</span>
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="text-[10px] text-slate-400">
                ยอดย้อนหลัง
                <select
                  value={inventoryBotSettings.salesWindowDays}
                  onChange={(e) => onUpdateInventoryBotSettings({ salesWindowDays: Number(e.target.value) })}
                  className="mt-1 w-full min-h-11 rounded-lg bg-slate-900 border border-slate-700 px-2 text-[11px] text-slate-100"
                >
                  {[7, 30, 90].map((days) => <option key={days} value={days}>{days} วัน</option>)}
                </select>
              </label>
              <label className="text-[10px] text-slate-400">
                เป้าสต็อก
                <select
                  value={inventoryBotSettings.targetCoverageDays}
                  onChange={(e) => onUpdateInventoryBotSettings({ targetCoverageDays: Number(e.target.value) })}
                  className="mt-1 w-full min-h-11 rounded-lg bg-slate-900 border border-slate-700 px-2 text-[11px] text-slate-100"
                >
                  {[7, 14, 30].map((days) => <option key={days} value={days}>{days} วัน</option>)}
                </select>
              </label>
              <label className="col-span-2 text-[10px] text-slate-400 sm:col-span-1">
                รอบตรวจ (ขณะเปิดแอป)
                <select
                  value={inventoryBotSettings.reviewEveryHours}
                  onChange={(e) => onUpdateInventoryBotSettings({ reviewEveryHours: Number(e.target.value) })}
                  disabled={!inventoryBotSettings.enabled}
                  className="mt-1 w-full min-h-11 rounded-lg bg-slate-900 border border-slate-700 px-2 text-[11px] text-slate-100 disabled:opacity-50"
                >
                  {[6, 12, 24].map((hours) => <option key={hours} value={hours}>{hours} ชม.</option>)}
                </select>
              </label>
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">การตรวจตามรอบทำงานเมื่อเปิดแอปเท่านั้น ไม่ทำงานเบื้องหลัง</p>
          </details>

          <details className="mt-1 border-t border-violet-400/15 pt-2">
            <summary className="cursor-pointer text-[11px] font-semibold text-slate-400 hover:text-slate-200">
              วิธีคำนวณและข้อจำกัด
            </summary>
            <p className="mt-1 text-[10px] leading-snug text-slate-400">
              ใช้สูตรคำนวณที่ตรวจสอบได้ ไม่ใช้ AI สร้างคำตอบ · จำนวนเติม = max(ขั้นต่ำ, ยอดตัดเฉลี่ย/วัน × เป้าสต็อก {demandReport.targetCoverageDays} วัน) − คงเหลือ · ไม่รวมระยะเวลารอสินค้า จำนวนสั่งซื้อขั้นต่ำ ฤดูกาล หรือยอดขายนอกบิล
            </p>
          </details>
        </section>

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
            <span>จัดกลุ่มจากข้อมูลเดิม · ไม่แก้สินค้า</span>
            <span className="tabular-nums">{filtered.length} / {items.length} รายการ</span>
          </div>
        </div>

        {/* Item List */}
        <div className="p-4 space-y-2.5">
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
                        <p role="note" className="mt-1 text-xs font-semibold text-amber-200">⚠️ ระบุเฉพาะรุ่นที่ตรวจสอบแล้ว อย่าเดาจากชื่ออะไหล่</p>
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
                        <label className="text-[10px] text-slate-400 block mb-0.5">จุดสั่งซื้อขั้นต่ำ</label>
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
                            {(!editForm.costSource || !editForm.costReference.trim()) && (
                              <p role="note" className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-xs font-semibold leading-snug text-amber-200">
                                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-300" />
                                <span>ต้นทุนยังไม่ถือเป็นราคาซื้อจริงจนกว่าจะระบุแหล่งที่มาและเลขอ้างอิง</span>
                              </p>
                            )}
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
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">ราคาพร้อมบริการ (ติดตั้ง/เปลี่ยนถ่าย) (฿)</label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.servicePrice}
                          onChange={(e) => setEditForm((f) => ({ ...f, servicePrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums"
                        />
                        <p className="mt-1 text-xs text-slate-400">รวมค่าบริการแล้ว · 0 = ไม่มีราคาชุดบริการ</p>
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
                          <span className={`flex items-center gap-1 px-2 py-px rounded-full text-xs font-bold border ${item.stock <= 0 ? 'bg-rose-500/15 text-rose-300 border-rose-500/35' : 'bg-amber-500/15 text-amber-300 border-amber-500/35'}`}>
                            <AlertTriangle className="w-3 h-3" /> {item.stock <= 0 ? 'สินค้าหมด' : 'ใกล้หมด'}
                          </span>
                        )}
                      </div>
                      {!!item.compatibleModels?.length && <div className="text-[10px] text-sky-300/80">ใช้กับ: {item.compatibleModels.join(' · ')}</div>}
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
                        <span>รหัส: <strong className="text-slate-200 font-mono">{item.partNo}</strong></span>
                        {item.location && <span>ตำแหน่ง: {item.location}</span>}
                        <span>
                          {item.costPriceKnown === true ? (
                            `ทุน ฿${item.costPrice.toLocaleString()}`
                          ) : (
                            <strong className="font-extrabold text-amber-300">⚠️ ทุนยังไม่ยืนยัน</strong>
                          )}
                          {' | ขาย ฿'}{item.sellPrice.toLocaleString()}
                          {Number(item.servicePrice) > 0 && <>{' | พร้อมบริการ ฿'}{Number(item.servicePrice).toLocaleString()}</>}
                        </span>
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
                        <span className={`w-8 text-center font-bold text-sm tabular-nums ${item.stock <= 0 ? 'text-rose-300' : isLow ? 'text-amber-300' : 'text-emerald-300'}`}>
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
                          <div role="alert" className="flex flex-col items-start gap-1.5 bg-rose-950/70 border border-rose-500/50 rounded-xl px-2.5 py-2">
                            <span className="text-sm font-extrabold leading-tight text-rose-100">⚠️ ลบอะไหล่รายการนี้ออกจากคลัง?</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteItem(item.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-extrabold cursor-pointer"
                              >
                                ลบอะไหล่
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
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

                      <button
                        type="button"
                        onClick={() => {
                          onSendToChat(
                            `ขอข้อมูลเจาะจงสำหรับอะไหล่ในสต็อกร้าน: "${item.name}"\n- รหัสพาร์ท OEM: ${item.partNo || 'ไม่มีรหัส'}\n- หมวดหมู่: ${item.category || 'ทั่วไป'}\n- สต็อกคงเหลือ: ${item.stock} ชิ้น (จุดสั่งซื้อขั้นต่ำ: ${item.minThreshold})\n- ราคาต้นทุน: ${item.costPriceKnown === true ? '฿' + item.costPrice : 'ยังไม่ยืนยัน ห้ามสรุปกำไร'} | ราคาขายหน้าร้าน: ฿${item.sellPrice || 0} | ราคาพร้อมบริการ: ${Number(item.servicePrice) > 0 ? '฿' + item.servicePrice : 'ยังไม่กำหนด'}\n\nกรุณาช่วยวิเคราะห์:\n1) รถรุ่นที่สามารถนำชิ้นส่วนนี้ไปใช้ร่วมกันได้ (Cross-reference models)\n2) ราคาตลาดเปรียบเทียบในไทย (แท้ศูนย์ vs เทียบเกรด A) และกำไรของร้านเหมาะสมหรือไม่\n3) จุดระวังพิเศษในการติดตั้งและสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) หากต้องการเปิดดูผังหรือสร้างบิล แนะนำ action card \`\`\`garage_action ให้ด้วยครับ`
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
