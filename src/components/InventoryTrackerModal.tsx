import React, { useState, useEffect } from 'react';
import { X, Package, Search, Plus, Minus, AlertTriangle, Send, ShoppingCart, CheckCircle2, ExternalLink, Sparkles, Pencil, Trash2, Check, Camera, Eye, Cloud, CloudOff, RefreshCw, Boxes, CircleDollarSign, Filter } from 'lucide-react';
import { InventoryItem } from '../types';
import { getPendingPurchaseOrders, markPurchaseOrderDone } from '../services/autoBillService';
// ภาพอะไหล่: ฟิลด์ใส่ภาพ (ย่อเองก่อนเก็บ) + กล่องดูภาพขยาย + ตัวตรวจงบพื้นที่ในเครื่องร้าน
import { PartImageField } from './parts/PartImageField';
import { PartImageViewer } from './parts/PartImageViewer';
import { inventoryStorageReport, partImageDataUrl } from '../lib/partImages';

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
  onSendToChat,
}) => {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [partNo, setPartNo] = useState('');
  const [category, setCategory] = useState('อะไหล่ทั่วไป');
  const [stock, setStock] = useState(5);
  const [minThreshold, setMinThreshold] = useState(2);
  const [costPrice, setCostPrice] = useState(100);
  const [sellPrice, setSellPrice] = useState(150);
  const [location, setLocation] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    partNo: '',
    category: '',
    stock: 0,
    minThreshold: 2,
    costPrice: 0,
    sellPrice: 0,
    location: '',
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
      sellPrice: item.sellPrice,
      location: item.location || '',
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
      sellPrice: Math.max(0, Number(editForm.sellPrice) || 0),
      location: editForm.location.trim(),
      // ค่าว่าง = ช่างกดลบภาพ (ต้องลบได้จริง ไม่ใช่ค้างภาพเดิมไว้)
      imageDataUrl: editForm.imageDataUrl || '',
    });
    setEditingId(null);
  };

  const handleReceivePO = async (id: number) => {
    await markPurchaseOrderDone(id);
    setPendingPOs((prev) => prev.filter((p) => p.id !== id));
  };

  if (!isOpen) return null;

  // ตรวจงบพื้นที่ก่อนโชว์รายการ: ภาพอะไหล่กิน localStorage จริง → เกินงบต้องเตือนตรง ๆ
  // (ของเดิม useLocalStorage กลืน error ตอนพื้นที่เต็มด้วย console.warn = บันทึกพลาดแบบเงียบ ซึ่งผิดกติการ้าน)
  const storageReport = inventoryStorageReport(items);
  const lowStockCount = items.filter((item) => item.stock <= item.minThreshold).length;
  const outOfStockCount = items.filter((item) => item.stock <= 0).length;
  const totalUnits = items.reduce((sum, item) => sum + Math.max(0, Number(item.stock) || 0), 0);
  const stockCostValue = items.reduce((sum, item) => sum + (Math.max(0, Number(item.stock) || 0) * Math.max(0, Number(item.costPrice) || 0)), 0);
  const categories = Array.from(new Set(items.map((item) => item.category?.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'th'));
  const query = search.trim().toLowerCase();
  const filtered = items.filter((item) => {
    const matchesQuery = !query || [item.name, item.partNo, item.category, item.location, item.supplier]
      .some((value) => String(value || '').toLowerCase().includes(query));
    const matchesStock = stockFilter === 'all'
      || (stockFilter === 'low' && item.stock <= item.minThreshold)
      || (stockFilter === 'out' && item.stock <= 0);
    const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
    return matchesQuery && matchesStock && matchesCategory;
  });

  const handleSyncInventory = async () => {
    setIsSyncing(true);
    try {
      await onSyncInventory();
    } finally {
      setIsSyncing(false);
    }
  };

  const lastSyncLabel = lastSyncAt && Number.isFinite(Date.parse(lastSyncAt))
    ? new Date(lastSyncAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
    : 'ยังไม่มีข้อมูลซิงค์';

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
      sellPrice,
      location,
      imageDataUrl: newImage || undefined,
    });

    setIsAdding(false);
    setName('');
    setPartNo('');
    setNewImage('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-slate-950 border border-slate-700/80 rounded-2xl w-full max-w-5xl max-h-[min(94dvh,920px)] flex flex-col shadow-[0_24px_100px_rgba(0,0,0,0.65)] overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-800 bg-gradient-to-r from-slate-900 via-slate-950 to-slate-900 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-300 border border-sky-400/20 shadow-inner shadow-sky-400/10">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base sm:text-lg text-white truncate">คลังอะไหล่และสต็อกสินค้า</h3>
              <p className="text-[11px] sm:text-xs text-slate-400">ดูยอดคงเหลือ · ปรับราคา · สั่งซื้อ เติมสต็อก</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="ปิดคลังอะไหล่"
            className="p-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cloud connection status and sync action */}
        <div className={`px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b ${cloudSyncConnected && isOnline ? 'bg-emerald-950/30 border-emerald-900/50' : 'bg-slate-900/80 border-slate-800'}`}>
          <div className="flex items-start gap-2.5 min-w-0">
            <div className={`mt-0.5 p-2 rounded-xl border ${cloudSyncConnected && isOnline ? 'text-emerald-300 border-emerald-500/20 bg-emerald-500/10' : 'text-slate-400 border-slate-700 bg-slate-800/80'}`}>
              {cloudSyncConnected && isOnline ? <Cloud className="w-4 h-4" /> : <CloudOff className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-100">
                {cloudSyncConnected && isOnline ? 'คลังนี้พร้อมซิงค์กับอุปกรณ์อื่น' : !isOnline ? 'ออฟไลน์ · บันทึกไว้ในเครื่องนี้ก่อน' : 'คลังนี้ยังไม่เชื่อมต่อ Cloud Sync'}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5">
                {cloudSyncConnected && isOnline ? `ใช้ PIN ในแท็บนี้ · ซิงค์ล่าสุด ${lastSyncLabel} · ภาพยังเก็บเฉพาะเครื่อง` : 'เชื่อมต่อด้วย PIN เจ้าของร้านจากเมนูซิงค์ เพื่อแชร์สต็อกอย่างปลอดภัย'}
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

        {/* At-a-glance inventory metrics */}
        <div className="px-3 py-3 sm:px-5 grid grid-cols-3 gap-2 sm:gap-3 bg-slate-950">
          <div className="p-2.5 sm:p-3 rounded-xl border border-slate-800 bg-slate-900/70 flex items-center gap-2.5 min-w-0">
            <div className="hidden sm:flex p-2 rounded-lg bg-sky-500/10 text-sky-300"><Boxes className="w-4 h-4" /></div>
            <div className="min-w-0">
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wide text-slate-500">รายการ / จำนวนชิ้น</div>
              <div className="text-sm sm:text-base font-black text-white tabular-nums">{items.length.toLocaleString('th-TH')} <span className="text-[10px] sm:text-xs font-medium text-slate-400">/ {totalUnits.toLocaleString('th-TH')}</span></div>
            </div>
          </div>
          <div className="p-2.5 sm:p-3 rounded-xl border border-amber-900/40 bg-amber-950/20 flex items-center gap-2.5 min-w-0">
            <div className="hidden sm:flex p-2 rounded-lg bg-amber-500/10 text-amber-300"><AlertTriangle className="w-4 h-4" /></div>
            <div className="min-w-0">
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wide text-amber-300/70">ใกล้หมด / หมด</div>
              <div className="text-sm sm:text-base font-black text-amber-200 tabular-nums">{lowStockCount} <span className="text-[10px] sm:text-xs font-medium text-rose-300">/ {outOfStockCount} หมด</span></div>
            </div>
          </div>
          <div className="p-2.5 sm:p-3 rounded-xl border border-emerald-900/40 bg-emerald-950/20 flex items-center gap-2.5 min-w-0">
            <div className="hidden sm:flex p-2 rounded-lg bg-emerald-500/10 text-emerald-300"><CircleDollarSign className="w-4 h-4" /></div>
            <div className="min-w-0">
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wide text-emerald-300/70">มูลค่าทุนคงคลัง</div>
              <div className="text-sm sm:text-base font-black text-emerald-200 tabular-nums truncate">฿{stockCostValue.toLocaleString('th-TH', { maximumFractionDigits: 0 })}</div>
            </div>
          </div>
        </div>

        {/* Search & Action bar */}
        <div className="px-3 py-3 sm:px-5 border-b border-slate-800 bg-slate-900/50 flex flex-wrap gap-2">
          <div className="flex-1 relative min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="ค้นหาชื่ออะไหล่, รหัสพาร์ท, หมวดหมู่…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-11 bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
            />
          </div>
          <button
            onClick={() => {
              const lowStockItems = items.filter(i => i.stock <= i.minThreshold);
              const lowSummary = lowStockItems.length > 0
                ? lowStockItems.map(i => `- ${i.name} (คงเหลือ ${i.stock} ชิ้น, จุดสั่งซื้อขั้นต่ำ ${i.minThreshold} ชิ้น | ทุน ~${i.costPrice || 0}฿)`).join('\n')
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
            className="min-h-11 px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border border-amber-500/25 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
            title="ให้ AI วิเคราะห์สต็อกและวางแผนสั่งของ"
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">ให้ AI แพลนสั่งของ</span>
          </button>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="min-h-11 px-3.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-sky-950/30 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAdding ? 'ยกเลิก' : 'เพิ่มอะไหล่'}</span>
          </button>
          <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar py-0.5 basis-full">
            <span className="flex items-center gap-1 text-[10px] font-bold text-slate-500 shrink-0"><Filter className="w-3.5 h-3.5" />กรอง</span>
            {([
              { id: 'all', label: 'ทั้งหมด', count: items.length },
              { id: 'low', label: 'ใกล้หมด', count: lowStockCount },
              { id: 'out', label: 'หมดสต็อก', count: outOfStockCount },
            ] as const).map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={stockFilter === filter.id}
                onClick={() => setStockFilter(filter.id)}
                className={`min-h-8 px-3 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer ${stockFilter === filter.id ? 'bg-sky-500/15 text-sky-200 border-sky-400/35' : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white hover:border-slate-600'}`}
              >
                {filter.label} <span className="ml-1 tabular-nums opacity-70">{filter.count}</span>
              </button>
            ))}
            {categories.length > 0 && (
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="กรองตามหมวดหมู่"
                className="min-h-8 max-w-40 px-2.5 rounded-lg border border-slate-800 bg-slate-950 text-[11px] font-semibold text-slate-300 outline-none focus:border-sky-500"
              >
                <option value="all">ทุกหมวดหมู่</option>
                {categories.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            )}
            <span className="ml-auto text-[10px] text-slate-500 whitespace-nowrap shrink-0">แสดง {filtered.length.toLocaleString('th-TH')} รายการ</span>
          </div>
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
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">หมวดหมู่</label>
                <input
                  type="text"
                  placeholder="เช่น ระบบเบรก"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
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

        {/* Item List */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 sm:p-4 space-y-2.5">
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
            <div className="min-h-44 rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 flex flex-col items-center justify-center text-center px-5 py-8">
              <div className="p-3 rounded-2xl bg-slate-800 text-slate-400 mb-3"><Package className="w-6 h-6" /></div>
              <h4 className="text-sm font-bold text-slate-200">{items.length === 0 ? 'คลังอะไหล่ยังว่างอยู่' : 'ไม่พบรายการที่ตรงกับตัวกรอง'}</h4>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">{items.length === 0 ? 'เพิ่มรายการแรกเพื่อเริ่มติดตามยอดคงเหลือและจุดสั่งซื้อขั้นต่ำ' : 'ลองเปลี่ยนคำค้นหา หรือเลือกดูหมวดหมู่อื่น'}</p>
              {items.length === 0 && (
                <button type="button" onClick={() => setIsAdding(true)} className="mt-4 min-h-10 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer">
                  <Plus className="w-4 h-4" />เพิ่มอะไหล่รายการแรก
                </button>
              )}
            </div>
          )}
          {filtered.map((item) => {
            const isLow = item.stock <= item.minThreshold;
            const isOut = item.stock <= 0;
            const isEditing = editingId === item.id;
            const isConfirmingDelete = confirmDeleteId === item.id;

            return (
              <div
                key={item.id}
                className="p-3.5 bg-slate-900/70 border border-slate-800 hover:border-slate-700 rounded-xl space-y-3 shadow-sm shadow-black/10 transition-colors"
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
                          <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${isOut ? 'bg-rose-500/10 text-rose-300 border-rose-400/25' : 'bg-amber-400/10 text-amber-300 border-amber-400/25'}`}>
                            <AlertTriangle className="w-3 h-3" /> {isOut ? 'หมดสต็อก' : 'ใกล้หมด'}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 tabular-nums">
                        {item.category && <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">{item.category}</span>}
                        {item.partNo && <span>รหัส <strong className="text-slate-200 font-mono">{item.partNo}</strong></span>}
                        {item.location && <span>เก็บที่ {item.location}</span>}
                        <span>ขั้นต่ำ {item.minThreshold} ชิ้น</span>
                        <span>ทุน ฿{item.costPrice.toLocaleString()} <span className="text-slate-600">·</span> ขาย ฿{item.sellPrice.toLocaleString()}</span>
                      </div>
                    </div>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                      <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl p-1">
                        <button
                          type="button"
                          aria-label={`ลดสต็อก ${item.name} หนึ่งชิ้น`}
                          onClick={() => onUpdateStock(item.id, item.stock - 1)}
                          className="min-h-10 min-w-10 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-12 text-center font-black text-sm text-amber-200 tabular-nums" aria-label={`คงเหลือ ${item.stock} ชิ้น`}>
                          {item.stock}<span className="ml-0.5 text-[9px] font-medium text-slate-500">ชิ้น</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`เพิ่มสต็อก ${item.name} หนึ่งชิ้น`}
                          onClick={() => onUpdateStock(item.id, item.stock + 1)}
                          className="min-h-10 min-w-10 rounded-lg text-sky-300 hover:text-white hover:bg-slate-800 transition cursor-pointer flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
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

                      <button
                        type="button"
                        onClick={() => {
                          onSendToChat(
                            `ขอข้อมูลเจาะจงสำหรับอะไหล่ในสต็อกร้าน: "${item.name}"\n- รหัสพาร์ท OEM: ${item.partNo || 'ไม่มีรหัส'}\n- หมวดหมู่: ${item.category || 'ทั่วไป'}\n- สต็อกคงเหลือ: ${item.stock} ชิ้น (จุดสั่งซื้อขั้นต่ำ: ${item.minThreshold})\n- ราคาต้นทุน: ฿${item.costPrice || 0} | ราคาขายหน้าร้าน: ฿${item.sellPrice || 0}\n\nกรุณาช่วยวิเคราะห์:\n1) รถรุ่นที่สามารถนำชิ้นส่วนนี้ไปใช้ร่วมกันได้ (Cross-reference models)\n2) ราคาตลาดเปรียบเทียบในไทย (แท้ศูนย์ vs เทียบเกรด A) และกำไรของร้านเหมาะสมหรือไม่\n3) จุดระวังพิเศษในการติดตั้งและสเปกแรงขันปอนด์ที่เกี่ยวข้อง\n4) หากต้องการเปิดดูผังหรือสร้างบิล แนะนำ action card \`\`\`garage_action ให้ด้วยครับ`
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
