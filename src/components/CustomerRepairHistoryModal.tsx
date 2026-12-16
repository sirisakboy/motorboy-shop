import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  History,
  FileText,
  CheckCircle2,
  Clock,
  Send,
  Search,
  Bike,
  User,
  Wrench,
  Trash2,
  Filter,
  Sparkles,
  CheckSquare,
  Square,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { PendingSyncItem } from '../types';
import { PAYMENT_METHOD_LABELS } from '../services/invoiceMath';
import { getSuggestedTools, summarizeBatchTools } from '../services/toolSuggestionEngine';

export interface CustomerRepairSummary {
  customerKey: string;
  displayName: string;
  totalCases: number;
  totalInvoices: number;
  totalSpent: number;
  lastVisit: string | null;
  lastBikeModel?: string;
  lastLicensePlate?: string;
  frequentSymptoms: string[];
  commonBikeModels: string[];
  recentItems: PendingSyncItem[];
  billingHint: string;
  referenceText: string;
}

const HISTORY_KEYWORDS = [
  'สตาร์ทไม่ติด', 'เบาดับ', 'สตาร์ทติดยาก', 'ควันขาว', 'ควันดำ', 'กินน้ำมัน',
  'เบรก', 'ผ้าเบรก', 'จานเบรก', 'โซ่', 'สเตอร์', 'สายพาน', 'เม็ดชาม', 'คลัตช์',
  'หัวเทียน', 'หัวฉีด', 'ปั๊มติ๊ก', 'แบตเตอรี่', 'แผ่นชาร์จ', 'ไฟไม่ชาร์จ',
  'น้ำมันเครื่อง', 'กรองอากาศ', 'กรองน้ำมัน', 'วาล์ว', 'วาล์วยัน', 'ลูกสูบ',
  'โช้ค', 'ซีลโช้ค', 'ยาง', 'ไฟหน้า', 'แตร', 'สวิตช์', 'คาบู', 'ล้างคาบู',
  'ตั้งวาล์ว', 'ผ่าเครื่อง', 'คว้าน', 'ฟิตเครื่อง', 'ระบบไฟ', 'รีเลย์',
];

function normalizeKey(v?: string): string {
  return (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchCustomer(item: PendingSyncItem, nameKey: string, plateKey: string): boolean {
  if (!nameKey && !plateKey) return false;
  const itemName = normalizeKey(item.customerName);
  const itemPlate = normalizeKey(item.licensePlate).replace(/\s+/g, '');
  const qPlate = plateKey.replace(/\s+/g, '');
  if (nameKey && itemName && (itemName === nameKey || itemName.includes(nameKey) || nameKey.includes(itemName))) {
    return true;
  }
  if (qPlate && itemPlate && (itemPlate === qPlate || itemPlate.includes(qPlate) || qPlate.includes(itemPlate))) {
    return true;
  }
  return false;
}

/**
 * ดึงรายการซ่อมล่าสุดของลูกค้านั้นๆ มาสรุปเป็นประวัติย่อ (Summary)
 * ใช้เป็นฐานข้อมูลอ้างอิงในการออกบิลครั้งถัดไปให้แม่นยำขึ้น
 */
export function getCustomerRepairSummary(
  pendingItems: PendingSyncItem[],
  customerName?: string | null,
  licensePlate?: string | null,
  limit = 5,
): CustomerRepairSummary | null {
  const nameKey = normalizeKey(customerName || '');
  const plateKey = normalizeKey(licensePlate || '');
  if (!nameKey && !plateKey) return null;

  const matched = pendingItems
    .filter((i) => matchCustomer(i, nameKey, plateKey))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  if (matched.length === 0) return null;

  const recentItems = matched.slice(0, Math.max(1, Math.min(limit, 10)));
  const invoices = matched.filter((i) => i.type === 'invoice');
  const cases = matched.filter((i) => i.type !== 'invoice');
  const totalSpent = invoices.reduce((s, i) => s + (typeof i.amount === 'number' && !Number.isNaN(i.amount) ? i.amount : 0), 0);

  const symptomCount = new Map<string, number>();
  for (const item of matched) {
    const text = `${item.symptoms || ''} ${item.details || ''} ${item.title || ''}`;
    for (const kw of HISTORY_KEYWORDS) {
      if (text.includes(kw)) symptomCount.set(kw, (symptomCount.get(kw) || 0) + 1);
    }
  }
  const frequentSymptoms = [...symptomCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([kw]) => kw);

  const bikeCount = new Map<string, number>();
  for (const item of matched) {
    const bike = (item.bikeModel || '').trim();
    if (bike) bikeCount.set(bike, (bikeCount.get(bike) || 0) + 1);
  }
  const commonBikeModels = [...bikeCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([bike]) => bike);

  const latest = matched[0];
  const displayName = latest.customerName || customerName || 'ลูกค้าหน้าร้าน';
  const lastVisit = latest.createdAt || null;

  const hintParts: string[] = [];
  if (frequentSymptoms.length > 0) hintParts.push(`อาการประจำ: ${frequentSymptoms.slice(0, 3).join(', ')}`);
  if (invoices.length > 0) {
    const avg = Math.round(totalSpent / Math.max(1, invoices.length));
    hintParts.push(`เคยออกบิล ${invoices.length} ครั้ง ยอดรวม ฿${totalSpent.toLocaleString()} (เฉลี่ยครั้งละ ฿${avg.toLocaleString()})`);
  } else if (cases.length > 0) {
    hintParts.push(`เคยเปิดเคสซ่อม ${cases.length} ครั้ง ยังไม่เคยออกบิลในระบบ`);
  }
  if (commonBikeModels.length > 0) hintParts.push(`รถที่ใช้ประจำ: ${commonBikeModels.join(', ')}`);
  const billingHint = hintParts.length > 0 ? hintParts.join(' • ') : 'ยังไม่มีประวัติย้อนหลังสำหรับอ้างอิง';

  const recentLines = recentItems.map((i, idx) => {
    const date = i.createdAt ? new Date(i.createdAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-';
    const amt = typeof i.amount === 'number' && i.amount > 0 ? ` ยอด ฿${i.amount.toLocaleString()}` : '';
    const detail = (i.details || i.symptoms || i.title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    return `${idx + 1}. [${date}] ${i.type === 'invoice' ? 'บิล' : 'เคส'} ${i.bikeModel || ''}${amt}${detail ? ` — ${detail}` : ''}`;
  });

  const referenceText =
    `ประวัติย่อ ${displayName}${latest.licensePlate ? ` (ทะเบียน ${latest.licensePlate})` : ''}:\n` +
    `- เข้าร้านทั้งหมด ${matched.length} ครั้ง (เคสซ่อม ${cases.length} / บิล ${invoices.length}) ยอดสะสม ฿${totalSpent.toLocaleString()}\n` +
    (frequentSymptoms.length ? `- อาการที่เจอบ่อย: ${frequentSymptoms.join(', ')}\n` : '') +
    (commonBikeModels.length ? `- รถ: ${commonBikeModels.join(', ')}\n` : '') +
    `รายการล่าสุด:\n${recentLines.join('\n')}`;

  return {
    customerKey: plateKey || nameKey,
    displayName,
    totalCases: cases.length,
    totalInvoices: invoices.length,
    totalSpent,
    lastVisit,
    lastBikeModel: latest.bikeModel,
    lastLicensePlate: latest.licensePlate,
    frequentSymptoms,
    commonBikeModels,
    recentItems,
    billingHint,
    referenceText,
  };
}

interface CustomerRepairHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  pendingItems: PendingSyncItem[];
  onUpdatePendingItem?: (id: string, updates: Partial<PendingSyncItem>) => void;
  onDeletePendingItem?: (id: string) => void;
  onEditInvoice?: (item: PendingSyncItem) => void;
  onVoidInvoice?: (item: PendingSyncItem) => void;
  onSendToChat: (prompt: string) => void;
  onSelectCaseToContinue?: (item: PendingSyncItem) => void;
  onSelectCaseToInvoice?: (item: PendingSyncItem) => void;
  onOpenCustomerProfile?: (customerName: string) => void;
  initialFilter?: string | null;
}

export const CustomerRepairHistoryModal: React.FC<CustomerRepairHistoryModalProps> = ({
  isOpen,
  onClose,
  pendingItems,
  onDeletePendingItem,
  onEditInvoice,
  onVoidInvoice,
  onSendToChat,
  onSelectCaseToContinue,
  onSelectCaseToInvoice,
  initialFilter,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'repair_note' | 'invoice' | 'pending' | 'synced'>('all');
  const [search, setSearch] = useState('');
  const [showBatchToolSummary, setShowBatchToolSummary] = useState(false);
  const [confirmVoidId, setConfirmVoidId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [preparedTools, setPreparedTools] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('motorboy:prepared_tools');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [expandedToolCards, setExpandedToolCards] = useState<Record<string, boolean>>({});

  const toggleToolPrepared = (key: string) => {
    setPreparedTools((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('motorboy:prepared_tools', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const toggleCardToolsExpanded = (id: string) => {
    setExpandedToolCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (isOpen && initialFilter) {
      setSearch(initialFilter);
    }
  }, [isOpen, initialFilter]);

  // ประวัติย่อของลูกค้าที่กำลังค้นหา — ใช้เป็นฐานอ้างอิงออกบิลครั้งถัดไป
  const customerSummary = useMemo(() => {
    const q = search.trim();
    if (q.length < 2) return null;
    return getCustomerRepairSummary(pendingItems, q, q, 5);
  }, [pendingItems, search]);

  if (!isOpen) return null;

  const filtered = pendingItems.filter((i) => {
    // Type/Status filter
    if (filterType === 'repair_note' && i.type !== 'repair_note') return false;
    if (filterType === 'invoice' && i.type !== 'invoice') return false;
    if (filterType === 'pending' && i.status !== 'sync_pending') return false;
    if (filterType === 'synced' && i.status !== 'synced') return false;

    // Text search
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchTitle = i.title.toLowerCase().includes(q);
      const matchCust = i.customerName ? i.customerName.toLowerCase().includes(q) : false;
      const matchBike = i.bikeModel ? i.bikeModel.toLowerCase().includes(q) : false;
      const matchPlate = i.licensePlate ? i.licensePlate.toLowerCase().includes(q) : false;
      const matchDetails = i.details ? i.details.toLowerCase().includes(q) : false;
      return matchTitle || matchCust || matchBike || matchPlate || matchDetails;
    }

    return true;
  });

  const batchTools = summarizeBatchTools(filtered);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <History className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">บันทึกประวัติงานซ่อม & บิลย้อนหลัง</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {pendingItems.length} รายการ
                </span>
                <button
                  onClick={() => {
                    onSendToChat(
                      `ในฐานะผู้จัดการอู่ซ่อมรถมอเตอร์ไซค์อัจฉริยะ ช่วยวิเคราะห์ภาพรวมประวัติงานซ่อมและบิลย้อนหลังทั้งหมด (${pendingItems.length} รายการ):\n1) วิเคราะห์สถิติอาการเสียที่พบบ่อยที่สุด และรุ่นรถที่เข้าซ่อมมากที่สุด\n2) สรุปรายการอะไหล่สิ้นเปลืองที่ควรสั่งสต็อกสำรองไว้ล่วงหน้าเพื่อไม่ให้ขาดมือ\n3) รายการลูกค้าหรือเคสที่ควรติดตามผล (Follow-up) หรือแนะนำการเช็คระยะครั้งถัดไป\n4) แนบ action card \`\`\`garage_action ที่จำเป็นสำหรับการจัดการร้านหรือตรวจเช็คสต็อกให้ด้วยครับ`
                    );
                    onClose();
                  }}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 cursor-pointer flex items-center gap-1 transition shadow-xs"
                  title="สั่ง AI วิเคราะห์ประวัติและจัดสรรงานร้านทันที"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                  <span>ให้ AI จัดการร้านจากประวัติ</span>
                </button>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/40 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาตามชื่อลูกค้า, ป้ายทะเบียน, รุ่นรถ, หรืออาการเสีย..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                filterType === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              ทั้งหมด ({pendingItems.length})
            </button>
            <button
              onClick={() => setFilterType('repair_note')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                filterType === 'repair_note'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Wrench className="w-3 h-3" />
              <span>เคสงานซ่อม ({pendingItems.filter((i) => i.type === 'repair_note').length})</span>
            </button>
            <button
              onClick={() => setFilterType('invoice')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                filterType === 'invoice'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>บิล & ใบเสร็จ ({pendingItems.filter((i) => i.type === 'invoice').length})</span>
            </button>
            <button
              onClick={() => setFilterType('pending')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                filterType === 'pending'
                  ? 'bg-amber-700 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>รอดำเนินการซิงค์</span>
            </button>
            <button
              onClick={() => setFilterType('synced')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                filterType === 'synced'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>ซิงค์แล้ว</span>
            </button>

            {/* Batch Tool Preparation Button */}
            <button
              onClick={() => setShowBatchToolSummary(!showBatchToolSummary)}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ml-auto ${
                showBatchToolSummary
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30'
              }`}
              title="ดูรายการเครื่องมือที่ต้องจัดเตรียมล่วงหน้าสำหรับทุกเคสในหน้านี้"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>เครื่องมือที่ต้องเตรียม ({batchTools.totalTools})</span>
            </button>
          </div>
        </div>

        {/* Customer Summary Card — ฐานอ้างอิงออกบิลครั้งถัดไป */}
        {customerSummary && (
          <div className="p-3.5 bg-emerald-950/40 border-b border-emerald-500/30 space-y-2.5 animate-in slide-in-from-top-2 duration-150">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
                  <User className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-emerald-200 truncate">
                    ประวัติย่อ {customerSummary.displayName}
                    {customerSummary.lastLicensePlate ? ` • ${customerSummary.lastLicensePlate}` : ''}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    เข้าร้าน {customerSummary.totalCases + customerSummary.totalInvoices} ครั้ง
                    (เคส {customerSummary.totalCases} / บิล {customerSummary.totalInvoices})
                    • ยอดสะสม ฿{customerSummary.totalSpent.toLocaleString()}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                ฐานอ้างอิงบิล
              </span>
            </div>

            <p className="text-[11px] text-emerald-100/90 leading-relaxed bg-slate-950/60 border border-emerald-500/20 rounded-lg p-2">
              💡 {customerSummary.billingHint}
            </p>

            {customerSummary.frequentSymptoms.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {customerSummary.frequentSymptoms.map((s) => (
                  <span key={s} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {s}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  const target = customerSummary.recentItems[0];
                  if (target && onSelectCaseToInvoice) {
                    onSelectCaseToInvoice(target);
                    onClose();
                  }
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition cursor-pointer shadow-md shadow-emerald-950/40"
                title="เปิดบิลโดยดึงข้อมูลลูกค้า + ประวัติล่าสุดไปกรอกให้อัตโนมัติ"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>ออกบิลจากประวัติล่าสุด</span>
              </button>
              <button
                onClick={() => {
                  onSendToChat(
                    `ช่วยวิเคราะห์และเตรียมข้อมูลออกบิลสำหรับลูกค้ารายนี้ โดยอ้างอิงจากประวัติการซ่อมเดิม:\n${customerSummary.referenceText}\n\nกรุณาดำเนินการ:
1) สรุปอาการเดิมและระยะเวลา/ประวัติการเปลี่ยนอะไหล่ล่าสุด
2) แนะนำรายการอะไหล่และค่าแรงมาตรฐานที่ควรประเมินในครั้งนี้ พร้อมราคาตลาด
3) สรุปข้อความชี้แจงลูกค้าอย่างโปร่งใสและน่าเชื่อถือ
4) แนบ action card \`\`\`garage_action (create_invoice หรือ create_job) ที่กรอกรายการอะไหล่และค่าแรงครบถ้วน เพื่อให้ช่างกดยืนยันเปิดบิลได้ทันทีครับ`
                  );
                  onClose();
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-bold transition cursor-pointer border border-amber-500/30"
                title="ส่งประวัติย่อให้ AI วิเคราะห์ก่อนออกบิล"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>ส่งสรุปให้ AI ช่วยออกบิล</span>
              </button>
            </div>
          </div>
        )}

        {/* Batch Tool Preparation Drawer */}
        {showBatchToolSummary && (
          <div className="p-3.5 bg-slate-950 border-b border-amber-500/30 space-y-3 animate-in slide-in-from-top-2 duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400">
                  <Wrench className="w-4 h-4" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-amber-300">
                    เครื่องมือที่ต้องเตรียม ({batchTools.totalTools} รายการ)
                  </h4>
                  <p className="text-xs text-slate-400">จัดเครื่องมือใส่ถาดหรือรถเข็นก่อนเริ่มงาน</p>
                </div>
              </div>
              <button
                onClick={() => setShowBatchToolSummary(false)}
                className="text-[11px] text-slate-400 hover:text-white px-2 py-1 rounded bg-slate-800 cursor-pointer"
              >
                ปิดสรุป
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {batchTools.essentialTools.length > 0 && (
                <div className="bg-slate-900/90 rounded-xl p-2.5 border border-rose-500/30 space-y-1.5">
                  <div className="text-[11px] font-bold text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    <span>เครื่องมือจำเป็นต้องใช้ ({batchTools.essentialTools.length})</span>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto custom-scrollbar">
                    {batchTools.essentialTools.map((t, idx) => {
                      const toolKey = `batch-ess-${t.name}-${t.spec}`;
                      const isDone = !!preparedTools[toolKey];
                      return (
                        <div
                          key={idx}
                          onClick={() => toggleToolPrepared(toolKey)}
                          className={`p-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between transition border ${
                            isDone
                              ? 'bg-emerald-950/40 border-emerald-500/40 text-slate-400 line-through'
                              : 'bg-slate-950/60 border-slate-800 text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <span className="font-semibold block truncate">{t.name}</span>
                            {t.spec && <span className="text-[10px] text-amber-400 font-mono block">{t.spec}</span>}
                          </div>
                          {isDone ? (
                            <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {batchTools.specialTools.length > 0 && (
                <div className="bg-slate-900/90 rounded-xl p-2.5 border border-amber-500/30 space-y-1.5">
                  <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1">
                    <Wrench className="w-3 h-3" />
                    <span>เครื่องมือพิเศษเฉพาะทาง ({batchTools.specialTools.length})</span>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto custom-scrollbar">
                    {batchTools.specialTools.map((t, idx) => {
                      const toolKey = `batch-spec-${t.name}-${t.spec}`;
                      const isDone = !!preparedTools[toolKey];
                      return (
                        <div
                          key={idx}
                          onClick={() => toggleToolPrepared(toolKey)}
                          className={`p-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between transition border ${
                            isDone
                              ? 'bg-emerald-950/40 border-emerald-500/40 text-slate-400 line-through'
                              : 'bg-slate-950/60 border-slate-800 text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <span className="font-semibold block truncate">{t.name}</span>
                            {t.spec && <span className="text-[10px] text-amber-400 font-mono block">{t.spec}</span>}
                          </div>
                          {isDone ? (
                            <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {batchTools.measuringTools.length > 0 && (
                <div className="bg-slate-900/90 rounded-xl p-2.5 border border-emerald-500/30 space-y-1.5">
                  <div className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>เครื่องมือวัดละเอียด ({batchTools.measuringTools.length})</span>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto custom-scrollbar">
                    {batchTools.measuringTools.map((t, idx) => {
                      const toolKey = `batch-meas-${t.name}-${t.spec}`;
                      const isDone = !!preparedTools[toolKey];
                      return (
                        <div
                          key={idx}
                          onClick={() => toggleToolPrepared(toolKey)}
                          className={`p-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between transition border ${
                            isDone
                              ? 'bg-emerald-950/40 border-emerald-500/40 text-slate-400 line-through'
                              : 'bg-slate-950/60 border-slate-800 text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <span className="font-semibold block truncate">{t.name}</span>
                            {t.spec && <span className="text-[10px] text-emerald-400 font-mono block">{t.spec}</span>}
                          </div>
                          {isDone ? (
                            <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div role="note" className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2.5 flex items-start gap-2.5">
              <span className="text-lg leading-none text-amber-300" aria-hidden="true">⚠️</span>
              <div>
                <div className="text-sm sm:text-base font-extrabold leading-tight text-amber-300">กันลืม — เก็บชิ้นส่วนรอประกอบ</div>
                <p className="mt-0.5 text-sm font-medium leading-snug text-amber-100">
                  แยกน็อตและชิ้นส่วนที่ถอดใส่ถาดติดป้าย เก็บตามตำแหน่งจนประกอบและตรวจครบ ระวังปนหรือหาย
                </p>
              </div>
            </div>
          </div>
        )}

        {/* History List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs space-y-2">
              <History className="w-8 h-8 mx-auto text-slate-600" />
              <p>ไม่มีรายการงานซ่อมหรือบิลที่ตรงตามเงื่อนไข</p>
            </div>
          ) : (
            filtered.map((item) => {
              const suggestedTools = getSuggestedTools(
                item.bikeModel || '',
                `${item.symptoms || ''} ${item.details || ''}`
              );
              const isToolsExpanded = expandedToolCards[item.id] !== false;

              const isCancelled = item.paymentStatus === 'cancelled';
              const isConfirmVoid = confirmVoidId === item.id;
              const isConfirmDelete = confirmDeleteId === item.id;
              const paymentLabel = item.paymentMethod ? PAYMENT_METHOD_LABELS[item.paymentMethod] : null;

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-xl border transition space-y-2.5 shadow-xs ${
                    isCancelled
                      ? 'bg-slate-950/40 border-rose-500/30 opacity-85'
                      : 'bg-slate-950/70 border-slate-800 hover:border-indigo-500/40'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                            isCancelled
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : item.type === 'invoice'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {isCancelled ? 'บิลยกเลิกแล้ว' : item.type === 'invoice' ? 'ใบเสร็จ/บิล' : 'เคสตรวจเช็ค'}
                        </span>
                        {item.billNo && (
                          <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                            #{item.billNo}
                          </span>
                        )}
                        {paymentLabel && item.type === 'invoice' && !isCancelled && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            {paymentLabel}
                          </span>
                        )}
                        {item.type === 'invoice' && !isCancelled && (item.balanceDue ?? 0) > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                            ค้างชำระ ฿{item.balanceDue!.toLocaleString()}
                          </span>
                        )}
                        <h4 className={`font-bold text-sm ${isCancelled ? 'text-slate-400 line-through' : 'text-white'}`}>
                          {item.title}
                        </h4>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400 mt-1.5">
                        {item.customerName && (
                          <span className="flex items-center gap-1 text-purple-300">
                            <User className="w-3 h-3 text-purple-400" />
                            {item.customerName}
                          </span>
                        )}
                        {item.bikeModel && (
                          <span className="flex items-center gap-1 text-amber-300 font-medium">
                            <Bike className="w-3 h-3 text-amber-400" />
                            {item.bikeModel}
                          </span>
                        )}
                        {item.licensePlate && (
                          <span className="px-1.5 py-px rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300">
                            {item.licensePlate}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      {item.amount !== undefined && item.amount > 0 && (
                        <div className="text-right tabular-nums">
                          <span className={`text-xs font-extrabold ${isCancelled ? 'text-slate-500 line-through' : 'text-emerald-400'}`}>
                            ฿{item.amount.toLocaleString()}
                          </span>
                          {(item.discount ?? 0) > 0 && (
                            <span className="block text-[10px] text-rose-300">
                              ลด ฿{item.discount!.toLocaleString()}
                            </span>
                          )}
                        </div>
                      )}

                      {item.status === 'synced' ? (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" /> ซิงค์แล้ว
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                          <Clock className="w-3 h-3" /> รอซิงค์
                        </span>
                      )}

                      {onDeletePendingItem && (
                        isConfirmDelete ? (
                          <div role="alert" className="flex flex-col items-start gap-1.5 bg-rose-950/70 border border-rose-500/50 rounded-lg px-2.5 py-2">
                            <span className="text-sm text-rose-100 font-extrabold leading-tight">
                              {item.type === 'invoice' && !isCancelled
                                ? '⚠️ ลบบิลออกจากประวัติ คืนอะไหล่และปรับยอดลูกค้า?'
                                : '⚠️ ลบรายการนี้ออกจากประวัติ?'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeletePendingItem(item.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-extrabold cursor-pointer"
                              >
                                {item.type === 'invoice' && !isCancelled ? 'ลบ + คืนสต็อก' : 'ยืนยันลบ'}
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
                            onClick={() => {
                              setConfirmVoidId(null);
                              setConfirmDeleteId(item.id);
                            }}
                            className="p-1 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                            title={item.type === 'invoice' && !isCancelled ? 'ลบบิลและคืนสต็อกอัตโนมัติ' : 'ลบรายการนี้'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-300 bg-slate-900/90 p-2.5 rounded-lg border border-slate-800/80 leading-relaxed whitespace-pre-line">
                    {item.details}
                  </div>

                  {/* AI Repair Insights: Specific Tool Preparation Section */}
                  {suggestedTools.length > 0 && (
                    <div className="bg-slate-900/95 rounded-xl p-3 border border-amber-500/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-1 rounded-md bg-amber-500/20 text-amber-400">
                            <Wrench className="w-3.5 h-3.5" />
                          </div>
                          <span className="text-xs font-bold text-amber-200">
                            เครื่องมือที่ต้องเตรียม (AI Tool Preparation):
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-amber-300 border border-amber-500/30">
                            {suggestedTools.length} รายการ
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              onSendToChat(
                                `ขอคำแนะนำเชิงช่างมืออาชีพสำหรับเคสนี้:\n- รุ่นรถ: ${item.bikeModel || 'ไม่ระบุรุ่น'}\n- อาการ/หัวข้องาน: ${item.title} (${item.details})\n\nกรุณาช่วยแนะนำอย่างละเอียด:\n1) รายการเครื่องมือจำเป็นและเครื่องมือพิเศษ (พร้อมเบอร์/ขนาดที่ต้องใช้)\n2) ทริคการถอดประกอบ เทคนิคเซฟเกลียว/ป้องกันน็อตขาด และลำดับขั้นตอนปฏิบัติงาน\n3) สเปกสำคัญ (แรงขันปอนด์ N.m และระยะห่างวาล์วหรือค่าความต้านทานที่เกี่ยวข้อง)\n4) แนบ action card \`\`\`garage_action (เช่น open_tool: 'valve_specs' หรือ 'parts_diagram' หรือ 'wiring') ให้ช่างเปิดดูข้อมูลเสริมได้ทันทีครับ`
                              );
                              onClose();
                            }}
                            className="text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                            title="ขอคำแนะนำเทคนิคถอดประกอบและเครื่องมือจาก AI"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>ขอเทคนิคซ่อมจาก AI</span>
                          </button>
                          <button
                            onClick={() => toggleCardToolsExpanded(item.id)}
                            className="p-1 text-slate-400 hover:text-white transition cursor-pointer"
                            title={isToolsExpanded ? 'ย่อรายการเครื่องมือ' : 'ขยายรายการเครื่องมือ'}
                          >
                            {isToolsExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isToolsExpanded && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          {suggestedTools.map((tool, tIdx) => {
                            const itemToolKey = `${item.id}-${tool.name}-${tool.spec || ''}`;
                            const isDone = !!preparedTools[itemToolKey];

                            return (
                              <div
                                key={tIdx}
                                onClick={() => toggleToolPrepared(itemToolKey)}
                                className={`p-2 rounded-lg border text-xs transition cursor-pointer flex items-start justify-between gap-2 ${
                                  isDone
                                    ? 'bg-emerald-950/30 border-emerald-500/30 text-slate-400 line-through'
                                    : 'bg-slate-950/80 border-slate-800/90 text-slate-200 hover:border-slate-700'
                                }`}
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-slate-100">{tool.name}</span>
                                    {tool.importance === 'essential' && (
                                      <span className="text-[9px] font-bold px-1.5 py-px rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                                        จำเป็น
                                      </span>
                                    )}
                                    {tool.category === 'special' && (
                                      <span className="text-[9px] font-bold px-1.5 py-px rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                        เครื่องมือพิเศษ
                                      </span>
                                    )}
                                    {tool.category === 'measuring' && (
                                      <span className="text-[9px] font-bold px-1.5 py-px rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                        เครื่องมือวัด
                                      </span>
                                    )}
                                  </div>
                                  {tool.spec && (
                                    <div className="text-[11px] font-mono text-amber-300">
                                      ขนาด/สเปก: {tool.spec}
                                    </div>
                                  )}
                                  {tool.tip && (
                                    <p className="text-[10px] text-slate-400 italic leading-tight">
                                      💡 {tool.tip}
                                    </p>
                                  )}
                                </div>
                                <div className="pt-0.5 shrink-0">
                                  {isDone ? (
                                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-500" />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Workflow Linked Action Buttons */}
                <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 pt-1 gap-2">
                  <span>บันทึกเมื่อ: {new Date(item.createdAt).toLocaleString('th-TH')}</span>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.type === 'invoice' && !isCancelled && onEditInvoice && (
                      <button
                        type="button"
                        onClick={() => {
                          onEditInvoice(item);
                          onClose();
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-bold transition cursor-pointer"
                        title="แก้ไขรายการ ส่วนลด มัดจำ หรือวิธีชำระเงินในบิลนี้ (ปรับสต็อกให้อัตโนมัติ)"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>แก้ไขบิล</span>
                      </button>
                    )}

                    {item.type === 'invoice' && !isCancelled && onVoidInvoice && (
                      isConfirmVoid ? (
                        <div role="alert" className="flex flex-col gap-1.5 bg-rose-950/70 border border-rose-500/50 rounded-lg px-2.5 py-2">
                          <div className="text-sm text-rose-100 font-extrabold">⚠️ ยกเลิกบิลและคืนอะไหล่เข้าคลัง?</div>
                          <div className="text-xs text-rose-200">ยอดสะสมลูกค้าจะถูกปรับคืนด้วย</div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onVoidInvoice(item);
                                setConfirmVoidId(null);
                              }}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-extrabold cursor-pointer"
                            >
                              ยืนยันยกเลิก
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmVoidId(null)}
                              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs cursor-pointer"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setConfirmVoidId(item.id);
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold transition cursor-pointer"
                          title="ยกเลิกบิล คืนอะไหล่เข้าคลัง และหักยอดสะสมลูกค้าคืน"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>ยกเลิกบิล (คืนสต็อก)</span>
                        </button>
                      )
                    )}

                    {onSelectCaseToContinue && (
                      <button
                        onClick={() => {
                          onSelectCaseToContinue(item);
                          onClose();
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold transition cursor-pointer"
                        title="ตั้งเป็นเคสที่กำลังตรวจเช็ค และสลับเข้าหน้าแชทเพื่อทำงานต่อ"
                      >
                        <Wrench className="w-3 h-3 text-amber-400" />
                        <span>เปิดเคสนี้ต่อ</span>
                      </button>
                    )}

                    {onSelectCaseToInvoice && item.type !== 'invoice' && (
                      <button
                        onClick={() => {
                          onSelectCaseToInvoice(item);
                          onClose();
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold transition cursor-pointer"
                        title="สร้างบิลหรือใบเสนอราคาจากเคสซ่อมนี้"
                      >
                        <FileText className="w-3 h-3 text-emerald-400" />
                        <span>สร้างบิลจากเคสนี้</span>
                      </button>
                    )}

                    <button
                      onClick={() => {
                        onSendToChat(
                          `รับหน้าที่เป็นผู้จัดการอู่ ช่วยจัดการเคสนี้ให้สมบูรณ์:\n- เคสงาน: ${item.title}\n- ลูกค้า: ${item.customerName || 'ลูกค้าหน้าร้าน'}\n- รุ่นรถ: ${item.bikeModel || '-'}\n- รายละเอียดอาการ: ${item.details}\n\nขั้นตอนที่ต้องการ:\n1) วิเคราะห์ขั้นตอนการซ่อมและเครื่องมือจำเป็น\n2) ออกรายการประเมินราคา (อะไหล่ + ค่าแรง) ที่เป็นธรรมตามราคาตลาด\n3) สร้าง action card \`\`\`garage_action (create_job หรือ create_invoice) สำหรับเคสนี้ให้ช่างกดยืนยันในแชทได้ทันทีครับ`
                        );
                        onClose();
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold transition cursor-pointer border border-amber-500/30"
                      title="สั่งให้ AI จัดการงานนี้แทนทันที"
                    >
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      <span>ให้ AI จัดการงานนี้</span>
                    </button>

                    <button
                      onClick={() => {
                        onSendToChat(
                          `ขอคำปรึกษาเชิงลึกต่อเนื่องสำหรับเคสนี้: "${item.title}"\n- ข้อมูลรถ: ${item.bikeModel || '-'}\n- อาการ/รายละเอียด: ${item.details}\n\nช่วยวิเคราะห์: 1) ปัญหาแฝงที่อาจเกิดขึ้นตามมาหากซ่อมไม่ตรงจุด 2) สเปกและขั้นตอนการตั้งค่าปรับจูน (เช่น Reset ECM, ตั้งวาล์ว, หรือไล่ลมเบรก) 3) รายการตรวจสอบ (Checklist) ก่อนส่งมอบรถให้ลูกค้า และ 4) แนบ action card \`\`\`garage_action สำหรับเครื่องมือที่เกี่ยวข้องให้ด้วยครับ`
                        );
                        onClose();
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 font-bold transition cursor-pointer"
                      title="ส่งข้อมูลเคสให้ Racing MotorBoy (RCMB) วิเคราะห์ต่อ"
                    >
                      <Send className="w-3 h-3" />
                      <span>ถาม AI ต่อยอด</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
          )}
        </div>
      </div>
    </div>
  );
};
