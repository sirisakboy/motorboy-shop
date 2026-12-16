import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  Package,
  User,
  Search,
  History,
  Sparkles,
  Download,
  Copy,
  Eye,
  Camera,
  Layers,
  RefreshCw,
  QrCode,
  ChevronDown,
  ExternalLink
} from 'lucide-react';
import { toBlob as htmlToImageToBlob } from 'html-to-image';
import { domToBlob } from 'modern-screenshot';
import { ANDROID_SAVE_PENDING, saveBlobToAndroidShell } from '../lib/androidShell';
import { PendingSyncItem, Customer, InventoryItem } from '../types';
import type { ActiveJob, DeductedPartRecord, PaymentMethod } from '../types/job';
import { MOTORBOY_LOGO } from '../assets/logo';
import { CustomerInvoiceSlip } from './CustomerInvoiceSlip';
import {
  loadPaymentSettings,
  savePaymentSettings,
  paymentShortLabel,
  type PaymentSettings,
} from '../lib/paymentLink';
import { resolvePaymentQr } from '../lib/promptPayQr';
import { indexedLaborPrice } from '../lib/laborIndex';
import { generateRepairSummary, coerceInvoiceLineItems, type RepairSummary } from '../services/repairSummaryService';
import { checkStockAndSuggestOrder, createPurchaseOrdersForBill, createAutoBill } from '../services/autoBillService';
import {
  calculateInvoiceTotals,
  enrichInvoiceItemsWithInventoryCost,
  inventoryInvoicePrice,
  PAYMENT_METHOD_LABELS,
  type StockAdjustmentResult,
} from '../services/invoiceMath';
import {
  LABOR_CATALOG,
  laborCategories,
  toOwnPartsPrice,
  OWN_PARTS_WARRANTY,
  type BillMode,
} from '../services/laborCatalog';

interface InvoiceItem {
  id: string;
  name: string;
  quantity: number;
  cost: number;
  price: number;
  type: 'part' | 'labor';
  partId?: string;
  partNo?: string;
  note?: string;
}

interface QuickInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendToChat: (prompt: string) => void;
  onSaveOffline: (item: Omit<PendingSyncItem, 'id' | 'createdAt' | 'status'>) => void;
  editingInvoice?: PendingSyncItem | null;
  onUpdateInvoice?: (
    invoiceId: string,
    updates: Partial<PendingSyncItem>,
    meta: {
      previousInvoice: PendingSyncItem;
      newDeductions: Array<{ id?: string; partNo?: string; name: string; quantity: number }>;
      nextBillMode: BillMode;
    },
  ) => StockAdjustmentResult | void;
  initialItem?: { name: string; price: number; cost?: number; type?: 'part' | 'labor'; partId?: string; partNo?: string; note?: string } | null;
  initialCustomer?: { name?: string; phone?: string; licensePlate?: string; bikeModel?: string; laborFee?: number; partsTotal?: number; lineItems?: Array<{ name: string; price: number; quantity?: number; cost?: number; type: 'part' | 'labor'; note?: string; partNo?: string; partId?: string }>; symptoms?: string; diagnosis?: string; workDone?: string[]; packageName?: string; warranty?: string; toolsToPrepare?: string[]; invoiceTitle?: string; invoiceDetails?: string; billMode?: BillMode } | null;
  initialJob?: ActiveJob | null;
  repairSummary?: RepairSummary | null;
  customers?: Customer[];
  inventoryItems?: InventoryItem[];
  onRecordCustomerTransaction?: (
    name: string,
    amount: number,
    licensePlate?: string,
    bikeModel?: string,
    phone?: string,
    notes?: string,
    options?: { incrementCount?: boolean; customerId?: string },
  ) => void;
  onDeductInventoryStock?: (deductions: { id?: string; partNo?: string; name: string; quantity: number }[]) => StockAdjustmentResult | void;
  onOpenRepairHistory?: (filterText?: string) => void;
  onRefreshSummary?: () => RepairSummary | null;
}

export const QuickInvoiceModal: React.FC<QuickInvoiceModalProps> = ({
  isOpen,
  onClose,
  onSendToChat,
  onSaveOffline,
  editingInvoice,
  onUpdateInvoice,
  initialItem,
  initialCustomer,
  initialJob,
  repairSummary,
  customers = [],
  inventoryItems = [],
  onRecordCustomerTransaction,
  onDeductInventoryStock,
  onOpenRepairHistory,
  onRefreshSummary,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [bikeModel, setBikeModel] = useState('Honda Wave 110i');
  const [discount, setDiscount] = useState<number>(0);
  const [deposit, setDeposit] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  // ช่องทางรับเงิน TrueMoney ของร้าน — อ่านจากเครื่องตอนเปิดโมดัล (แก้ได้ที่หน้าตั้งค่า)
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(() => loadPaymentSettings());
  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);

  const [items, setItems] = useState<InvoiceItem[]>([
    {
      id: 'item-1',
      name: 'ค่าแรงบริการตรวจเช็คและบำรุงรักษา',
      quantity: 1,
      cost: 0,
      price: 150,
      type: 'labor',
    },
  ]);

  // View state: editor vs preview slip
  const [activeTab, setActiveTab] = useState<'editor' | 'slip'>('editor');
  const [slipTheme, setSlipTheme] = useState<'clean_white' | 'warm_garage' | 'cute_pastel'>('clean_white');

  // Inventory Picker state
  const [isInventoryPickerOpen, setIsInventoryPickerOpen] = useState(false);
  const [inventorySearch, setInventorySearch] = useState('');

  // Customer Picker state
  const [isCustomerPickerOpen, setIsCustomerPickerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');

  // Saved feedback & Export status
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' } | null>(null);
  const [previewModalImg, setPreviewModalImg] = useState<string | null>(null);

  // เลขบิลคงที่ต่อรอบที่เปิดโมดัล — กันเลขในภาพสลิปเปลี่ยนทุกครั้งที่พิมพ์
  // และให้เลขในภาพตรงกับเลขที่บันทึกฐานข้อมูล (เดิมสลิปใช้ MB- แบบสุ่มต่อ render
  // ส่วนตอน save ดันสุ่ม OVH- ใหม่อีกรอบ ทำให้ภาพกับประวัติเลขไม่ตรงกัน)
  const [invoiceNo, setInvoiceNo] = useState(() => `OVH-${Date.now().toString().slice(-6)}`);
  const [invoiceDateStr, setInvoiceDateStr] = useState(() =>
    new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })
  );

  // โหมดราคา: shop = อะไหล่ร้าน / own-parts = ลูกค้านำมาเอง (อะไหล่ 0฿ + เรทนำมาเอง)
  const [billMode, setBillMode] = useState<BillMode>('shop');
  // เก็บราคาเดิมก่อนสลับไปโหมดนำมาเอง — สลับกลับแล้วคืนราคาเป๊ะ (รวมโน้ตเดิม)
  const origPricesRef = useRef<Record<string, { price: number; note?: string }>>({});
  // ตัวเลือกค่าแรงมาตรฐาน (select แล้วเติมลงบิลทันที)
  const [quickLaborId, setQuickLaborId] = useState('');

  // References to the slip DOM element for image export
  const offscreenSlipRef = useRef<HTMLDivElement>(null);
  const visibleSlipRef = useRef<HTMLDivElement>(null);

  const [repairSummaryState, setRepairSummaryState] = useState<RepairSummary | null>(null);
  // โน้ตสต็อกต่อรายการ: ในร้านหมด -> โชว์ร้านออนไลน์ถูกสุด + ปุ่มสั่งเลย
  const [stockNotes, setStockNotes] = useState<Record<string, {
    inShop: boolean;
    stock: number;
    cheapest?: { name: string; price: number; merchant: string; affiliateUrl: string };
  }>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  const summaryToItems = (summary: RepairSummary): InvoiceItem[] =>
    enrichInvoiceItemsWithInventoryCost(
      [
        ...summary.parts.map((p, idx) => ({
          id: `item-part-${Date.now()}-${idx}`,
          name: p.partNo ? `${p.name} (${p.partNo})` : p.name,
          quantity: Math.max(1, p.quantity || 1),
          cost: p.cost || 0,
          price: p.price || 0,
          type: 'part' as const,
          partId: p.partId,
          partNo: p.partNo,
          note: p.note,
        })),
        ...summary.labors.map((l, idx) => ({
          id: `item-labor-${Date.now()}-${idx}`,
          name: l.note ? `${l.name} (${l.note})` : l.name,
          quantity: Math.max(1, l.quantity || 1),
          cost: 0,
          price: l.price || 0,
          type: 'labor' as const,
          note: l.note,
        })),
      ],
      inventoryItems,
    );

  const applySummaryToForm = (summary: RepairSummary | null, cust?: typeof initialCustomer) => {
    setRepairSummaryState(summary);
    setBillMode(summary?.billMode || cust?.billMode || 'shop');
    origPricesRef.current = {};
    if (summary) {
      setCustomerName(summary.customerName || cust?.name || '');
      setPhone(summary.phone || cust?.phone || '');
      setLicensePlate(summary.licensePlate || cust?.licensePlate || '');
      setBikeModel(summary.bikeModel || cust?.bikeModel || 'Honda Wave 110i');
      if (summary.parts.length > 0 || summary.labors.length > 0) {
        setItems(summaryToItems(summary));
      } else {
        const query = [summary.symptoms, summary.bikeModel].filter(Boolean).join(' ') || 'ตรวจเช็คตามระยะ';
        const autoDraft = createAutoBill(query, 'motorcycle', summary.customerName, summary.bikeModel);
        if (autoDraft.items.length > 0) {
          const autoItems: InvoiceItem[] = enrichInvoiceItemsWithInventoryCost(
            autoDraft.items.map((it, idx) => ({
              id: `item-autobill-${Date.now()}-${idx}`,
              name: it.partNo ? `${it.name} (${it.partNo})` : it.name,
              quantity: Math.max(1, it.qty || 1),
              cost: 0,
              price: it.unitPrice || 0,
              type: it.kind,
              partNo: it.partNo,
              note: it.note,
            })),
            inventoryItems,
          );
          setItems(autoItems);
        }
      }
      setLastRefreshedAt(
        new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
      );
    }
  };

  // แปะข้อมูลครั้งแรกตอนเปิดหน้าต่างเท่านั้น — กันเขียนทับตอนลูกพี่กำลังแก้บิล
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setSavedSuccess(false);
      setToastMessage(null);

      // โหมดแก้ไขบิลเดิมที่บันทึกแล้ว
      if (editingInvoice) {
        setRepairSummaryState(null);
        setBillMode(editingInvoice.billMode || 'shop');
        origPricesRef.current = {};
        setInvoiceNo(editingInvoice.billNo || `OVH-${Date.now().toString().slice(-6)}`);
        setInvoiceDateStr(
          new Date(editingInvoice.createdAt).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })
        );
        setCustomerName(editingInvoice.customerName || '');
        setPhone(editingInvoice.phone || '');
        setLicensePlate(editingInvoice.licensePlate || '');
        setBikeModel(editingInvoice.bikeModel || 'Honda Wave 110i');
        setDiscount(editingInvoice.discount || 0);
        setDeposit(editingInvoice.deposit || 0);
        setPaymentMethod(editingInvoice.paymentMethod || 'cash');

        if (Array.isArray(editingInvoice.items) && editingInvoice.items.length > 0) {
          setItems(
            editingInvoice.items.map((it, idx) => ({
              id: it.id || `edit-item-${Date.now()}-${idx}`,
              name: it.name || 'รายการซ่อม',
              quantity: Math.max(1, Number(it.quantity) || 1),
              cost: Number(it.cost) || 0,
              price: Number(it.price) || 0,
              type: it.type === 'labor' ? 'labor' : 'part',
              partId: it.partId,
              partNo: it.partNo,
              note: it.note,
            }))
          );
        } else {
          setItems([
            {
              id: `edit-item-${Date.now()}`,
              name: editingInvoice.title || 'ค่าซ่อมและอะไหล่ตามบิลเดิม',
              quantity: 1,
              cost: editingInvoice.costTotal || 0,
              price: editingInvoice.subtotal ?? editingInvoice.amount ?? 0,
              type: 'part',
            },
          ]);
        }
        return;
      }

      setDiscount(0);
      setDeposit(0);
      setPaymentMethod('cash');
      // ล็อกเลขบิล + วันที่รอบนี้รอบเดียว — ห้ามสุ่มใหม่ตอนพิมพ์/รีเฟรช
      setInvoiceNo(`OVH-${Date.now().toString().slice(-6)}`);
      setInvoiceDateStr(
        new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })
      );

      // 1. สรุปงานซ่อมตรงจาก activeJob (source of truth) — แม่นสุด
      const summary: RepairSummary | null =
        repairSummary ||
        (initialJob
          ? generateRepairSummary(initialJob)
          : null);
      const cust = initialCustomer;
      if (summary) {
        applySummaryToForm(summary, cust);
      } else if (cust) {
        setRepairSummaryState(null);
        setBillMode(cust.billMode || 'shop');
        origPricesRef.current = {};
        setCustomerName(cust.name || '');
        setPhone(cust.phone || '');
        setLicensePlate(cust.licensePlate || '');
        if (cust.bikeModel) {
          setBikeModel(cust.bikeModel);
        }
        // 2. แปะรายการลงบิลอัตโนมัติ: แยกค่าแรง-ค่าอะไหล่ชัดเจน
        // ใช้ coerce ตัวเดียวกับ repairSummaryService — ทน string/JSON เพี้ยนๆ จาก AI
        const coercedLines = coerceInvoiceLineItems(cust?.lineItems);
        if (coercedLines.length > 0) {
          const autoItems: InvoiceItem[] = enrichInvoiceItemsWithInventoryCost(
            coercedLines.map((item, idx) => ({
              id: `item-auto-${Date.now()}-${idx}`,
              name: item.partNo ? `${item.name} (${item.partNo})` : item.name || 'รายการซ่อม',
              quantity: Math.max(1, Number(item.quantity) || 1),
              cost: Number(item.cost) || 0,
              price: Number(item.price) || 0,
              type: item.type === 'labor' ? 'labor' : 'part',
              partId: item.partId,
              partNo: item.partNo,
              note: item.note,
            })),
            inventoryItems,
          );
          setItems(autoItems);
        } else if (cust?.laborFee || cust?.partsTotal) {
          const autoItems: InvoiceItem[] = [];
          if (cust.laborFee && cust.laborFee > 0) {
            autoItems.push({
              id: `item-labor-${Date.now()}`,
              name: 'ค่าแรงบริการซ่อม',
              quantity: 1,
              cost: 0,
              price: cust.laborFee,
              type: 'labor',
            });
          }
          if (cust.partsTotal && cust.partsTotal > 0) {
            autoItems.push({
              id: `item-parts-${Date.now()}`,
              name: 'ค่าอะไหล่',
              quantity: 1,
              cost: 0,
              price: cust.partsTotal,
              type: 'part',
            });
          }
          if (autoItems.length > 0) {
            setItems(autoItems);
          }
        }
      }

      if (initialItem) {
        setItems((prev) => {
          // กันรายการซ้ำจริง แต่ให้ part/ราคา/หมายเหตุคนละโหมด (เช่น พร้อมบริการ) อยู่แยกบรรทัดได้
          const sameIdentity = (item: InvoiceItem) => {
            if ((item.type || 'part') !== (initialItem.type || 'part')) return false;
            if (item.partId || initialItem.partId) {
              if (!item.partId || !initialItem.partId || item.partId !== initialItem.partId) return false;
            } else if (item.partNo || initialItem.partNo) {
              if (!item.partNo || !initialItem.partNo || item.partNo.trim().toLowerCase() !== initialItem.partNo.trim().toLowerCase()) return false;
            } else if (item.name.trim().toLowerCase() !== initialItem.name.trim().toLowerCase()) {
              return false;
            }
            return Number(item.price) === Number(initialItem.price)
              && String(item.note || '') === String(initialItem.note || '');
          };
          const duplicateIndex = prev.findIndex(sameIdentity);
          if (duplicateIndex >= 0) {
            return prev.map((item, index) => index === duplicateIndex
              ? { ...item, quantity: item.quantity + 1 }
              : item);
          }
          return [
            ...prev,
            {
              id: `item-${Date.now()}`,
              name: initialItem.name,
              quantity: 1,
              cost: initialItem.cost || 0,
              price: initialItem.price,
              type: initialItem.type || 'part',
              partId: initialItem.partId,
              partNo: initialItem.partNo,
              note: initialItem.note,
            },
          ];
        });
      }
    }
    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
    }
    // ตั้งใจรันเฉพาะตอนเปิด/ปิดหน้าต่าง เพื่อไม่เขียนทับบิลที่ลูกพี่กำลังแก้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // เช็คสต็อกหน้าร้านต่อรายการอะไหล่ (ข้ามเมื่อลูกค้านำอะไหล่มาเอง)
  useEffect(() => {
    if (!isOpen || billMode === 'own-parts') return;
    let cancelled = false;
    const missing = items.filter((i) => i.type === 'part' && !stockNotes[i.id]);
    if (missing.length === 0) return;
    void (async () => {
      const entries: Record<string, {
        inShop: boolean;
        stock: number;
        cheapest?: { name: string; price: number; merchant: string; affiliateUrl: string };
      }> = {};
      for (const item of missing.slice(0, 12)) {
        try {
          entries[item.id] = await checkStockAndSuggestOrder(item.name);
        } catch {
          // ข้ามรายการที่เช็คไม่ได้
        }
        if (cancelled) return;
      }
      if (!cancelled) setStockNotes((prev) => ({ ...prev, ...entries }));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, isOpen, billMode]);

  /** รีเฟรชให้ AI สรุปข้อมูลใหม่จากเคส + แชทล่าสุด — ใช้เมื่อมีการคุย/จดเพิ่มระหว่างเปิดบิล */
  const handleRefreshSummary = () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const fresh = onRefreshSummary?.() || (initialJob ? generateRepairSummary(initialJob) : null);
      if (fresh) {
        applySummaryToForm(fresh, initialCustomer);
        setToastMessage({
          text: `รีเฟรชสรุปใหม่แล้ว! อะไหล่ ${fresh.parts.length} รายการ • ค่าแรง ${fresh.labors.length} รายการ ยอด ฿${fresh.grandTotal.toLocaleString()} ✨`,
          type: 'success',
        });
      } else {
        setToastMessage({
          text: 'ยังไม่มีข้อมูลเคสให้รีเฟรช กรอกข้อมูลลูกค้าหรือจดรายการในแชทก่อนนะครับลูกพี่',
          type: 'info',
        });
      }
    } finally {
      setIsRefreshing(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  const handleToggleSlipQr = () => {
    const next = { ...paymentSettings, showOnSlip: !paymentSettings.showOnSlip };
    const res = savePaymentSettings(next);
    setPaymentSettings(next);
    if (res.ok === false) {
      setToastMessage({ text: res.reason, type: 'info' });
    } else {
      setToastMessage({
        text: next.showOnSlip ? 'ประทับ QR รับเงินลงสลิปทุกใบแล้วครับลูกพี่ ✨' : 'ถอด QR ออกจากสลิปชั่วคราวแล้วครับ',
        type: 'success',
      });
    }
    setTimeout(() => setToastMessage(null), 5000);
  };

  const handleCopyPaymentLink = () => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(paymentSettings.url);
        setToastMessage({ text: 'คัดลอกลิงก์รับเงินแล้ว วางส่งไลน์ให้ลูกค้าได้เลยครับ', type: 'success' });
      } catch {
        setToastMessage({ text: 'เครื่องนี้ไม่ให้เข้าถึงคลิปบอร์ด — กดปุ่มเปิดหน้ารับเงินแล้วคัดลอกจากแถบที่อยู่แทนนะครับ', type: 'info' });
      }
      setTimeout(() => setToastMessage(null), 5000);
    })();
  };

  const totals = calculateInvoiceTotals({
    items,
    discount,
    deposit,
    paymentMethod,
  });
  const subtotal = totals.subtotal;
  const totalCost = totals.costTotal;
  const totalPrice = totals.netTotal;
  const totalProfit = totals.netProfit;
  const balanceDue = totals.balanceDue;
  // QR ที่โชว์ในแผงรับเงิน: ตั้งพร้อมเพย์ไว้ → Thai QR ฝังยอดค้าง · ไม่ตั้ง → QR ทรูมันนี่
  const payQrView = resolvePaymentQr(
    { url: paymentSettings.url, promptPay: paymentSettings.promptPay },
    paymentSettings.promptPay ? (balanceDue > 0 ? balanceDue : totalPrice) : undefined,
    132,
  );

  const handleAddItem = (type: 'part' | 'labor') => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        name: type === 'part' ? 'อะไหล่รายการใหม่' : 'ค่าแรงบริการ',
        quantity: 1,
        cost: 0,
        price: type === 'part' ? 100 : 80,
        type,
      },
    ]);
  };

  const handleAddFromInventory = (inv: InventoryItem, includeService = false) => {
    const pricing = inventoryInvoicePrice(inv, includeService ? 'service' : 'regular');
    setItems((prev) => [
      ...prev,
      {
        id: `item-inv-${Date.now()}`,
        name: inv.name,
        quantity: 1,
        cost: inv.costPrice,
        price: pricing.price,
        type: 'part',
        partId: inv.id,
        partNo: inv.partNo,
        note: pricing.note,
      },
    ]);
    setIsInventoryPickerOpen(false);
  };

    /** สลับโหมดราคา — ไป own-parts: อะไหล่เป็น 0 (ของลูกค้า) + เรทนำมาเอง (ยาง 60/โซ่ 50/อื่น +20%); กลับมา: คืนราคาเดิมเป๊ะ */
  const handleBillModeChange = (next: BillMode) => {
    if (next === billMode) return;
    setBillMode(next);
    if (next === 'own-parts') {
      const saved: Record<string, { price: number; note?: string }> = {};
      setItems((prev) =>
        prev.map((it) => {
          saved[it.id] = { price: it.price, note: it.note };
          if (it.type === 'part') {
            return { ...it, price: 0, note: [it.note, 'ลูกค้านำมาเอง'].filter(Boolean).join(' • ') };
          }
          const newPrice = toOwnPartsPrice(it.name, it.price);
          return { ...it, price: newPrice, note: [it.note, 'เรทนำมาเอง'].filter(Boolean).join(' • ') };
        })
      );
      origPricesRef.current = saved;
    } else {
      const saved = origPricesRef.current;
      setItems((prev) =>
        prev.map((it) => {
          const o = saved[it.id];
          // รายการที่เพิ่มระหว่างอยู่โหมดนำมาเองไม่มีราคาเดิม — คงไว้ตามนั้น
          return o ? { ...it, price: o.price, note: o.note } : it;
        })
      );
      origPricesRef.current = {};
    }
  };

  /** เพิ่มค่าแรงจากตารางมาตรฐาน — ราคาตามโหมดปัจจุบัน (นำมาเองคิดเรทนำมาเองให้เลย) */
  const handleAddQuickLabor = (laborId: string) => {
    const entry = LABOR_CATALOG.find((l) => l.id === laborId);
    if (!entry) return;
    const idxPrice = indexedLaborPrice(entry.shopPrice);
    const price = billMode === 'own-parts' ? toOwnPartsPrice(entry.name, idxPrice) : idxPrice;
    setItems((prev) => [
      ...prev,
      {
        id: `item-labor-std-${Date.now()}`,
        name: entry.name,
        quantity: 1,
        cost: 0,
        price,
        type: 'labor' as const,
        note: billMode === 'own-parts' ? 'เรทนำมาเอง' : entry.note,
      },
    ]);
    setQuickLaborId('');
  };

  const handleAutoSuggestParts = () => {
    const query = [repairSummaryState?.symptoms, bikeModel, 'ตรวจเช็คตามระยะ'].filter(Boolean).join(' ');
    const autoBill = createAutoBill(query, 'motorcycle', customerName, bikeModel);
    if (!autoBill || autoBill.items.length === 0) {
      setToastMessage({ text: 'ไม่พบรายการอะไหล่แนะนำเพิ่มเติมสำหรับอาการนี้', type: 'info' });
      return;
    }

    const existingNames = new Set(items.map((it) => it.name.trim().toLowerCase()));
    const newItems: InvoiceItem[] = [];

    for (const item of autoBill.items) {
      if (!existingNames.has(item.name.trim().toLowerCase())) {
        newItems.push({
          id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          quantity: item.qty || 1,
          cost: 0,
          price: item.unitPrice || 0,
          type: item.kind,
          partNo: item.partNo,
          note: item.note,
        });
        existingNames.add(item.name.trim().toLowerCase());
      }
    }

    if (newItems.length > 0) {
      setItems((prev) => {
        const isDefaultPlaceholder =
          prev.length === 1 &&
          prev[0].type === 'labor' &&
          prev[0].name === 'ค่าแรงบริการตรวจเช็คและบำรุงรักษา';
        return isDefaultPlaceholder ? newItems : [...prev, ...newItems];
      });
      setToastMessage({ text: `⚡ ดึงอะไหล่และค่าแรงแนะนำ ${newItems.length} รายการลงบิลแล้ว`, type: 'success' });
    } else {
      setToastMessage({ text: 'รายการอะไหล่แนะนำอยู่ในบิลครบแล้ว', type: 'info' });
    }
  };

  const handleSelectCustomer = (c: Customer) => {
    setCustomerName(c.name);
    setPhone(c.phone || '');
    setLicensePlate(c.licensePlate || '');
    if (c.bikeModel) {
      setBikeModel(c.bikeModel);
    }
    setIsCustomerPickerOpen(false);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const handleUpdateItem = (id: string, updates: Partial<InvoiceItem>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...updates } : i)));
  };

  const repairParts = items.filter((i) => i.type === 'part');
  const repairLabors = items.filter((i) => i.type === 'labor');
  const repairPartsTotal = repairParts.reduce((s, i) => s + i.price * i.quantity, 0);
  const repairLaborTotal = repairLabors.reduce((s, i) => s + i.price * i.quantity, 0);

  const handleSaveInvoice = () => {
    // กันกดซ้ำ: เดิมกด "บันทึกฐานข้อมูล" 2 ครั้ง = บิลซ้ำ 2 ใบ + ยอดลูกค้าบวกซ้ำ + ตัดสต็อกซ้ำ
    if (savedSuccess) return;
    const partLines = repairParts.length
      ? repairParts.map((i) => `- ${i.name}${i.note ? ` (${i.note})` : ''} (จำนวน ${i.quantity}) ฿${(i.price * i.quantity).toLocaleString()}`).join('\n')
      : '- (ไม่มีรายการอะไหล่)';
    const laborLines = repairLabors.length
      ? repairLabors.map((i) => `- ${i.name} (จำนวน ${i.quantity}) ฿${(i.price * i.quantity).toLocaleString()}`).join('\n')
      : '- (ไม่มีรายการค่าแรง)';
    const header = repairSummaryState
      ? `อาการ: ${repairSummaryState.symptoms}\nวินิจฉัย: ${repairSummaryState.diagnosis}\n` +
        (repairSummaryState.workDone.length ? `งานที่ทำ: ${repairSummaryState.workDone.join(' / ')}\n` : '')
      : '';

    const billNo = invoiceNo;
    const billTitle = editingInvoice
      ? `ใบเสร็จ/บิล ${bikeModel} - ${customerName || 'ลูกค้าหน้าร้าน'}`
      : repairSummaryState?.invoiceTitle || `ใบเสร็จ/บิล ${bikeModel} - ${customerName || 'ลูกค้าหน้าร้าน'}`;
    const modeLine = billMode === 'own-parts'
      ? `โหมดราคา: ลูกค้านำอะไหล่มาเอง (เรทนำมาเอง • ${OWN_PARTS_WARRANTY})\n`
      : '';
    const paymentLine =
      `ชำระโดย: ${PAYMENT_METHOD_LABELS[paymentMethod]}` +
      (totals.discount > 0 ? ` • ส่วนลด ฿${totals.discount.toLocaleString()}` : '') +
      (deposit > 0 ? ` • มัดจำ/ชำระแล้ว ฿${totals.paidAmount.toLocaleString()}` : '') +
      (balanceDue > 0 ? ` • ค้างชำระ ฿${balanceDue.toLocaleString()}` : '');

    const detailsText =
      `${modeLine}` +
      `${header}` +
      `รายการอะไหล่:\n${partLines}\n` +
      `รายการค่าแรง:\n${laborLines}\n` +
      `${paymentLine}\n` +
      `รวมค่าอะไหล่ ฿${repairPartsTotal.toLocaleString()} + ค่าแรง ฿${repairLaborTotal.toLocaleString()}` +
      (totals.discount > 0 ? ` - ส่วนลด ฿${totals.discount.toLocaleString()}` : '') +
      ` = ยอดสุทธิ ฿${totalPrice.toLocaleString()} (กำไรประเมิน ฿${totalProfit.toLocaleString()})`;

    const serializedItems = items.map((i) => ({
      id: i.id,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      cost: i.cost,
      type: i.type,
      partId: i.partId,
      partNo: i.partNo,
      note: i.note,
    }));

    const partsToDeduct = items
      .filter((i) => i.type === 'part' && i.quantity > 0)
      .map((i) => ({ id: i.partId, partNo: i.partNo, name: i.name, quantity: i.quantity }));

    // โหมดแก้ไขบิลเดิม
    if (editingInvoice && onUpdateInvoice) {
      const stockRes = onUpdateInvoice(
        editingInvoice.id,
        {
          title: billTitle,
          customerName: customerName || 'ลูกค้าทั่วไป',
          phone: phone || undefined,
          licensePlate: licensePlate || undefined,
          bikeModel,
          details: detailsText,
          amount: totalPrice,
          subtotal,
          discount: totals.discount,
          deposit: deposit > 0 ? deposit : 0,
          balanceDue,
          costTotal: totalCost,
          netProfit: totalProfit,
          paymentMethod,
          paymentStatus: totals.paymentStatus,
          billMode,
          items: serializedItems,
          updatedAt: new Date().toISOString(),
        },
        {
          previousInvoice: editingInvoice,
          newDeductions: billMode === 'shop' ? partsToDeduct : [],
          nextBillMode: billMode,
        },
      );

      if (stockRes && stockRes.shortfalls.length > 0) {
        const msg = stockRes.shortfalls.map((s) => `${s.name} (ต้องการ ${s.requested} เหลือ ${s.available})`).join(', ');
        setToastMessage({
          text: `บันทึกการแก้ไขบิลแล้ว แต่สต็อกบางรายการไม่พอตัด: ${msg}`,
          type: 'info',
        });
      } else {
        setToastMessage({
          text: `บันทึกการแก้ไขบิล #${billNo} และปรับยอดสต็อก/ลูกค้าเรียบร้อยแล้ว`,
          type: 'success',
        });
      }
      setSavedSuccess(true);
      return;
    }

    // โหมดสร้างบิลใหม่: ตัดสต็อกก่อนเพื่อบันทึก deductedParts จริงลงในบิล (ใช้คืนสต็อกแม่นยำตอนยกเลิก)
    let deductedParts: DeductedPartRecord[] = [];
    if (onDeductInventoryStock && billMode === 'shop' && partsToDeduct.length > 0) {
      const stockRes = onDeductInventoryStock(partsToDeduct);
      if (stockRes) {
        deductedParts = stockRes.deducted;
        if (stockRes.shortfalls.length > 0) {
          const warnList = stockRes.shortfalls
            .map((s) => `${s.name} (ใช้ ${s.requested} เหลือ ${s.available})`)
            .join(', ');
          setToastMessage({
            text: `⚠️ สต็อกในร้านไม่พอตัดเต็มจำนวน: ${warnList}`,
            type: 'info',
          });
          setTimeout(() => setToastMessage(null), 7000);
        }
      }
    }

    onSaveOffline({
      type: 'invoice',
      title: billTitle,
      customerName: customerName || 'ลูกค้าทั่วไป',
      phone: phone || undefined,
      licensePlate: licensePlate || undefined,
      bikeModel,
      symptoms: repairSummaryState?.symptoms,
      details: detailsText,
      amount: totalPrice,
      subtotal,
      discount: totals.discount,
      deposit: deposit > 0 ? deposit : 0,
      balanceDue,
      costTotal: totalCost,
      netProfit: totalProfit,
      paymentMethod,
      paymentStatus: totals.paymentStatus,
      billMode,
      deductedParts,
      items: serializedItems,
      billNo,
      aiSuggested: !!repairSummaryState,
      source: repairSummaryState ? 'auto-bill' : 'manual',
    });

    // 1b. อะไหล่ตัวไหนในร้านหมด -> สร้างใบสั่งซื้อออโต้พร้อมลิงก์ร้านถูกสุด (ข้ามเมื่อนำมาเอง)
    if (billMode === 'shop') {
      void createPurchaseOrdersForBill(
        billNo,
        billTitle,
        items.map((i) => ({ name: i.name, type: i.type })),
      ).then((n) => {
        if (n > 0) {
          setToastMessage({
            text: `ในร้านมีของไม่พอ ${n} รายการ — สร้างใบสั่งซื้อพร้อมลิงก์ร้านถูกสุดให้แล้ว 📦`,
            type: 'info',
          });
          setTimeout(() => setToastMessage(null), 6000);
        }
      });
    }

    // 2. Automatically update Customer Database transaction stats
    if (onRecordCustomerTransaction && customerName.trim()) {
      onRecordCustomerTransaction(
        customerName.trim(),
        totalPrice,
        licensePlate.trim() || undefined,
        bikeModel.trim() || undefined,
        phone.trim() || undefined,
        `ออกบิลยอด ฿${totalPrice.toLocaleString()} (${PAYMENT_METHOD_LABELS[paymentMethod]})`,
        { incrementCount: true },
      );
    }

    setSavedSuccess(true);
  };

  // ---- Bill image export helpers (robust) ----
  // สาเหตุที่เคยพังบ่อย:
  // 1) Tailwind v4 ปล่อยสี oklch ซึ่ง html-to-image รุ่นเก่าอ่านไม่เป็น -> โยน error
  //    จึงใช้ modern-screenshot เป็นตัวหลัก (รองรับ oklch) และเหลือ html-to-image เป็น fallback
  // 2) เรนเดอร์ซ้ำ 2 รอบ (toPng แล้ว toBlob อีกรอบ) เปลือง + เสี่ยงพังรอบสอง -> เรนเดอร์ blob รอบเดียวแล้วแปลงเอา
  // 3) ไม่รอฟอนต์ Prompt/รูปโลโก้ -> ภาพฟอนต์เพี้ยนหรือโลโก้หาย
  const waitForSlipReady = async (el: HTMLElement, timeoutMs = 4000) => {
    try {
      const fontsReady =
        typeof document !== 'undefined' && document.fonts?.ready
          ? (document.fonts.ready as Promise<unknown>)
          : Promise.resolve();
      await Promise.race([
        fontsReady,
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // ฟอนต์ไม่พร้อมก็ไปต่อด้วยฟอนต์สำรอง ดีกว่า export ล้มทั้งบิล
    }
    const imgs = Array.from(el.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            setTimeout(done, timeoutMs);
          })
      )
    );
    // รออีก 2 เฟรมให้ layout นิ่งก่อนจับภาพ
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  };

  const slipBackgroundForExport = slipTheme === 'warm_garage' ? '#fffbeb' : '#ffffff';

  /** เรนเดอร์สลิปเป็น Blob รอบเดียว — ลอง scale สูงก่อน ถ้าเครื่องไม่ไหวค่อยลด (กัน OOM บนมือถือสเปกต่ำ) */
  const renderSlipBlob = async (el: HTMLElement): Promise<Blob> => {
    let lastErr: unknown = null;
    for (const scale of [2, 1.5, 1]) {
      try {
        return await domToBlob(el, {
          scale,
          backgroundColor: slipBackgroundForExport,
          timeout: 15000,
        });
      } catch (err) {
        lastErr = err;
      }
    }
    // Fallback สุดท้าย: html-to-image (รุ่นเก่า อาจพังกับ oklch แต่ดีกว่าไม่มีอะไรเลย)
    try {
      const blob = await htmlToImageToBlob(el, {
        cacheBust: false,
        pixelRatio: 1,
        backgroundColor: slipBackgroundForExport,
      });
      if (blob) return blob;
    } catch {
      // เงียบไว้ แล้วโยน error หลักออกไป
    }
    throw lastErr instanceof Error ? lastErr : new Error('render slip failed');
  };

  const blobToDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error || new Error('blob read failed'));
      reader.readAsDataURL(blob);
    });

  const sanitizeFileToken = (s: string, fallback: string) =>
    (s || fallback)
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 40) || fallback;

  // Main Image Export Handler
  const handleSaveAsImage = async (mode: 'download' | 'copy' | 'share' | 'preview' = 'download') => {
    // อยู่แท็บ editor ให้ใช้สลิปนอกจอ (mount ตลอด) — อยู่แท็บ slip ให้ใช้ตัวที่เห็นจริง
    const targetEl =
      (activeTab === 'slip' ? visibleSlipRef.current : null) || offscreenSlipRef.current;
    if (!targetEl) return;
    if (items.length === 0) {
      setToastMessage({ text: 'ยังไม่มีรายการในบิล เพิ่มอะไหล่หรือค่าแรงก่อนบันทึกภาพนะครับลูกพี่', type: 'info' });
      setTimeout(() => setToastMessage(null), 5000);
      return;
    }

    setIsExporting(true);
    try {
      await waitForSlipReady(targetEl);
      const blob = await renderSlipBlob(targetEl);

      if (mode === 'preview') {
        setPreviewModalImg(await blobToDataUrl(blob));
        return;
      }

      if (mode === 'download') {
        const cleanCustomer = sanitizeFileToken(customerName, 'ลูกค้าหน้าร้าน');
        const cleanModel = sanitizeFileToken(bikeModel, 'รถ');
        const fileName = `ใบเสร็จ_บอยอะไหล่ยนต์_${invoiceNo}_${cleanCustomer}_${cleanModel}.png`;

        // APK ส่ง Blob ตรงเข้าบริดจ์ native แทนการสร้าง blob: URL แล้ว fetch กลับมา
        // การ fetch(blob:) ล้มเหลวได้ใน Android WebView บางรุ่น แม้การเรนเดอร์ภาพจะสำเร็จแล้ว
        const shellPath = await saveBlobToAndroidShell(fileName, blob);
        if (shellPath !== null) {
          const pendingPermission = shellPath === ANDROID_SAVE_PENDING;
          setToastMessage({
            text: pendingPermission
              ? 'กำลังขอสิทธิ์บันทึกภาพบิล…'
              : `บันทึกรูปภาพบิลแล้วที่ ${shellPath} 🏍️✨`,
            type: pendingPermission ? 'info' : 'success',
          });
          return;
        }

        const url = URL.createObjectURL(blob);
        try {
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          // ต้อง append ลง DOM ก่อน click — ไม่งั้น Firefox / iOS Safari ไม่โหลด
          document.body.appendChild(link);
          link.click();
          link.remove();
        } finally {
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        }

        setToastMessage({
          text: 'บันทึกรูปภาพบิลสวยงามแล้ว! สามารถเปิดไฟล์ส่งใน LINE หรือ Messenger ได้ทันที 🏍️✨',
          type: 'success',
        });
        return;
      }

      if (mode === 'copy') {
        if (
          navigator.clipboard?.write &&
          typeof ClipboardItem !== 'undefined'
        ) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            setToastMessage({
              text: 'คัดลอกรูปภาพแล้ว! กด วาง (Ctrl+V / Paste) ส่งให้ลูกค้าใน LINE ได้เลย 📋✨',
              type: 'success',
            });
            return;
          } catch {
            // ตกไปดาวน์โหลดแทนด้านล่าง
          }
        }
        // Fallback: เบราว์เซอร์นี้คัดลอกภาพไม่ได้ -> ดาวน์โหลดแทน
        const dataUrl = await blobToDataUrl(blob);
        const link = document.createElement('a');
        link.download = `ใบเสร็จ_บอยอะไหล่ยนต์_${sanitizeFileToken(customerName, 'ลูกค้า')}.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setToastMessage({
          text: 'ดาวน์โหลดรูปภาพบิลลงเครื่องแล้ว (ระบบคัดลอกภาพอัตโนมัติไม่รองรับในเบราว์เซอร์นี้)',
          type: 'info',
        });
        return;
      }

      if (mode === 'share') {
        const file = new File([blob], `บิล_บอยอะไหล่ยนต์_${sanitizeFileToken(customerName, 'ลูกค้า')}.png`, {
          type: 'image/png',
        });
        let canShareFiles = false;
        try {
          canShareFiles = !!(
            navigator.share &&
            navigator.canShare &&
            navigator.canShare({ files: [file] })
          );
        } catch {
          canShareFiles = false;
        }
        if (canShareFiles) {
          try {
            await navigator.share({
              title: `บิลค่าบริการ บอย อะไหล่ยนต์ - ${customerName || 'ลูกค้า'}`,
              text: `ใบเสร็จ บอย อะไหล่ยนต์ (${bikeModel}) ยอดรวม ฿${totalPrice.toLocaleString()}`,
              files: [file],
            });
          } catch (err) {
            // ลูกพี่กดยกเลิกแชร์เอง (AbortError) ไม่ถือว่า error — เงียบไว้
            if ((err as Error)?.name !== 'AbortError') throw err;
          }
        } else {
          setPreviewModalImg(await blobToDataUrl(blob));
        }
      }
    } catch (err) {
      console.error('Error generating image:', err);
      setToastMessage({
        text: 'เกิดข้อผิดพลาดในการบันทึกภาพ กรุณาลองใหม่อีกครั้ง',
        type: 'info',
      });
    } finally {
      setIsExporting(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  // Filtered customers
  const filteredCustomers = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      c.phone.includes(customerSearch) ||
      c.licensePlate.toLowerCase().includes(customerSearch.toLowerCase())
  );

  // Filtered inventory
  const filteredInventory = inventoryItems.filter(
    (i) =>
      i.name.toLowerCase().includes(inventorySearch.toLowerCase()) ||
      i.partNo.toLowerCase().includes(inventorySearch.toLowerCase()) ||
      i.category.toLowerCase().includes(inventorySearch.toLowerCase())
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-90 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs">
      {/* Offscreen element for rendering image when user is on editor tab */}
      <div
        style={{
          position: 'fixed',
          left: '-9999px',
          top: 0,
          width: '440px',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <CustomerInvoiceSlip
          ref={offscreenSlipRef}
          customerName={customerName}
          phone={phone}
          licensePlate={licensePlate}
          bikeModel={bikeModel}
          items={items}
          totalPrice={totalPrice}
          subtotal={subtotal}
          discount={totals.discount}
          deposit={deposit}
          balanceDue={balanceDue}
          paymentMethod={paymentMethod}
          paymentStatus={editingInvoice?.paymentStatus === 'cancelled' ? 'cancelled' : totals.paymentStatus}
          symptoms={repairSummaryState?.symptoms}
          diagnosis={repairSummaryState?.diagnosis}
          workDone={repairSummaryState?.workDone}
          warranty={repairSummaryState?.warranty || (billMode === 'own-parts' ? OWN_PARTS_WARRANTY : undefined)}
          theme={slipTheme}
          invoiceNo={invoiceNo}
          dateStr={invoiceDateStr}
          billMode={billMode}
          paymentUrl={paymentSettings.showOnSlip ? paymentSettings.url : undefined}
          promptPay={paymentSettings.promptPay}
        />
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl h-[min(92dvh,900px)] max-h-[92dvh] min-h-0 flex flex-col shadow-2xl overflow-x-hidden overflow-y-auto sm:overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="sticky top-0 z-10 sm:static p-3.5 sm:p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/95 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <img
              src={MOTORBOY_LOGO}
              alt="บอย อะไหล่ยนต์"
              className="w-10 h-10 rounded-xl object-cover border border-emerald-500/30 shadow-xs shrink-0"
              referrerPolicy="no-referrer"
            />
            <div>
              {/* จอแคบ 360px: ให้ป้ายตกทั้งเม็ดลงบรรทัดใหม่แทนการตัดคำกลาง-pill (เคยเห็น "โซเชีย ล" บนจอจริง) */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="font-bold text-sm sm:text-base text-white">
                  {editingInvoice ? `แก้ไขบิล #${invoiceNo}` : 'สร้างบิล & บันทึกภาพส่งลูกค้า'}
                </h3>
                <span className={`whitespace-nowrap text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  editingInvoice
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }`}>
                  {editingInvoice ? 'โหมดแก้ไขบิล (ปรับสต็อกอัตโนมัติ)' : 'ส่งง่ายทางไลน์ & โซเชียล'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">บอย อะไหล่ยนต์ (ภาพคมชัด สวยงาม ลูกค้าอ่านง่าย)</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* View Switcher: Editor vs Live Slip */}
            <div className="bg-slate-800/80 p-0.5 rounded-xl border border-slate-700/80 flex items-center">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'editor'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">รายการบิล</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('slip')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'slip'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-amber-300" />
                <span className="hidden sm:inline">ตัวอย่างภาพสลิป</span>
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Dynamic Toast Feedback */}
        {toastMessage && (
          <div
            className={`px-4 py-2.5 text-xs font-bold flex items-center justify-between border-b ${
              toastMessage.type === 'success'
                ? 'bg-emerald-950/80 text-emerald-200 border-emerald-500/40'
                : 'bg-sky-950/80 text-sky-200 border-sky-500/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{toastMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-slate-400 hover:text-white p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tab 1: Editor Mode */}
        {activeTab === 'editor' && (
          <div className="shrink-0 sm:flex-1 sm:min-h-0 sm:overflow-y-auto custom-scrollbar">
            {/* Customer & Vehicle Info Section */}
            <div className="p-3.5 sm:p-4 bg-slate-950/60 border-b border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-purple-400" />
                  <span>ข้อมูลลูกค้า & รุ่นรถ</span>
                </span>

                <button
                  type="button"
                  onClick={() => setIsCustomerPickerOpen(!isCustomerPickerOpen)}
                  className="text-xs px-2.5 py-1 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 font-bold transition cursor-pointer flex items-center gap-1"
                >
                  <Search className="w-3 h-3" />
                  <span>{isCustomerPickerOpen ? 'ปิดค้นหา' : 'เลือกลูกค้าจากฐานข้อมูล'}</span>
                </button>
              </div>

              {/* Quick Customer Picker Dropdown */}
              {isCustomerPickerOpen && (
                <div className="p-3 bg-slate-900 border border-purple-500/40 rounded-xl space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="พิมพ์ค้นหาชื่อลูกค้า, ทะเบียน, เบอร์โทร..."
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar">
                    {filteredCustomers.length === 0 ? (
                      <div className="text-center py-3 text-slate-500 text-[11px]">ไม่พบข้อมูลลูกค้า</div>
                    ) : (
                      filteredCustomers.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => handleSelectCustomer(c)}
                          className="p-2 rounded-lg bg-slate-950/70 hover:bg-purple-950/40 border border-slate-800 hover:border-purple-500/40 cursor-pointer flex items-center justify-between text-xs transition"
                        >
                          <div>
                            <div className="font-bold text-white">{c.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {c.phone ? `โทร: ${c.phone}` : ''} {c.licensePlate ? `• ทะเบียน: ${c.licensePlate}` : ''}
                            </div>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-semibold">
                            {c.bikeModel || 'Honda'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">ชื่อลูกค้า</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="เช่น คุณสมชาย"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="08X-XXX-XXXX"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">ป้ายทะเบียน</label>
                  <input
                    type="text"
                    value={licensePlate}
                    onChange={(e) => setLicensePlate(e.target.value)}
                    placeholder="เช่น 1กข 1234 กทม."
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">รุ่นรถจักรยานยนต์</label>
                  <input
                    type="text"
                    value={bikeModel}
                    onChange={(e) => setBikeModel(e.target.value)}
                    placeholder="เช่น Honda Wave 110i"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* AI Repair Summary — แปะจากเคส + แชท อัตโนมัติ */}
            {repairSummaryState && (
              <div className="mx-3.5 sm:mx-4 mt-3 p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/30 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    สรุปรายการซ่อม (ดึงจากเคสอัตโนมัติ)
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {lastRefreshedAt && (
                      <span className="text-[10px] font-mono text-slate-400">
                        อัปเดต {lastRefreshedAt}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleRefreshSummary}
                      disabled={isRefreshing}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                      title="ให้ AI สรุปข้อมูลใหม่จากเคสและบทสนทนาล่าสุด"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                      <span>{isRefreshing ? 'กำลังสรุป...' : 'รีเฟรชสรุป AI'}</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-400">
                    แปะลงบิลอัตโนมัติ — ถ้าคุยงานเพิ่มในแชท กดรีเฟรชเพื่อสรุปใหม่
                  </span>
                  <span className="text-[10px] font-mono text-emerald-400">
                    อะไหล่ {repairSummaryState.parts.length} • ค่าแรง {repairSummaryState.labors.length}
                  </span>
                </div>
                {repairSummaryState.packageName && (
                  <div className="text-[11px] font-bold text-amber-300">
                    📦 {repairSummaryState.packageName}
                  </div>
                )}
                <div className="text-slate-300 leading-relaxed">
                  <div>อาการ: <span className="text-white font-medium">{repairSummaryState.symptoms}</span></div>
                  <div>วินิจฉัย: <span className="text-white font-medium">{repairSummaryState.diagnosis}</span></div>
                  {repairSummaryState.warranty && (
                    <div>🛡️ <span className="text-emerald-300 font-medium">{repairSummaryState.warranty}</span></div>
                  )}
                </div>
                {repairSummaryState.toolsToPrepare && repairSummaryState.toolsToPrepare.length > 0 && (
                  <div className="text-[11px] text-slate-300">
                    🧰 เตรียมก่อนรื้อ: <span className="text-amber-200">{repairSummaryState.toolsToPrepare.join(', ')}</span>
                  </div>
                )}
                <div role="note" className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2.5 flex items-start gap-2">
                  <span className="text-lg leading-none text-amber-300" aria-hidden="true">⚠️</span>
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-extrabold leading-tight text-amber-300">กันลืม — เก็บชิ้นส่วนรอประกอบ</div>
                    <p className="mt-0.5 text-xs sm:text-sm font-medium leading-snug text-amber-100">
                      แยกน็อตและชิ้นส่วนที่ถอดใส่ถาด/กล่องติดป้าย เก็บให้ตรงตำแหน่งจนประกอบกลับครบและตรวจงานเสร็จ อย่าปนหรือทำหาย
                    </p>
                  </div>
                </div>
                {repairSummaryState.workDone.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {repairSummaryState.workDone.slice(0, 6).map((w) => (
                      <span
                        key={w}
                        title={w}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700"
                      >
                        {w.length > 60 ? `${w.slice(0, 60).trimEnd()}…` : w}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Line Items List */}
            <div className="p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">
                  รายการอะไหล่และค่าแรง ({items.length} รายการ)
                </span>

                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={handleAutoSuggestParts}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                    title="วิเคราะห์อาการและรุ่นรถ ดึงอะไหล่และค่าแรงลงบิลให้อัตโนมัติ ไม่ต้องกรอกเอง"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span>⚡ ดึงออโต้</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsInventoryPickerOpen(!isInventoryPickerOpen)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>ดึงจากคลัง</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddItem('part')}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-emerald-400" />
                    <span>เพิ่มอะไหล่</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddItem('labor')}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-amber-400" />
                    <span>เพิ่มค่าแรง</span>
                  </button>

                  <select
                    value={quickLaborId}
                    onChange={(e) => {
                      if (e.target.value) handleAddQuickLabor(e.target.value);
                    }}
                    className="px-2 py-1 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-xs font-bold cursor-pointer focus:outline-none focus:border-amber-400 max-w-[150px]"
                    title="เลือกค่าแรงมาตรฐานร้านเติมลงบิลทันที (ราคาตามโหมดร้าน/นำมาเอง)"
                  >
                    <option value="">🛠️ ค่าแรงมาตรฐาน…</option>
                    {laborCategories().map((cat) => (
                      <optgroup key={cat} label={cat}>
                        {LABOR_CATALOG.filter((l) => l.category === cat).map((l) => {
                          const idxPrice = indexedLaborPrice(l.shopPrice);
                          const price = billMode === 'own-parts' ? toOwnPartsPrice(l.name, idxPrice) : idxPrice;
                          return (
                            <option key={l.id} value={l.id}>
                              {l.name.replace(/^ค่าแรง|^ค่าถอด-ใส่|^ค่าล้าง|^ค่าปะ/, '')} ฿{price}
                            </option>
                          );
                        })}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quick Inventory Picker Dropdown */}
              {isInventoryPickerOpen && (
                <div className="p-3 bg-slate-950 border border-sky-500/40 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-sky-400 flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" />
                      <span>เลือกอะไหล่จากสต็อกร้าน (ตัดสต็อกอัตโนมัติเมื่อบันทึก)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsInventoryPickerOpen(false)}
                      className="text-slate-400 hover:text-white text-xs"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="พิมพ์ค้นหาชื่ออะไหล่ หรือรหัสพาร์ท..."
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="max-h-44 overflow-y-auto space-y-1 custom-scrollbar">
                    {filteredInventory.length === 0 ? (
                      <div className="text-center py-4 text-slate-500 text-xs">ไม่พบอะไหล่ที่ค้นหา</div>
                    ) : (
                      filteredInventory.map((inv) => {
                        const hasServicePrice = Number(inv.servicePrice) > 0;
                        return (
                          <div key={inv.id} className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-xs space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-white">{inv.name}</div>
                                <div className="text-[10px] text-slate-400">
                                  รหัส: {inv.partNo} • คงเหลือ {inv.stock} ชิ้น • ทุน ฿{inv.costPrice.toLocaleString()}
                                </div>
                              </div>
                            </div>
                            <div className={`grid gap-1.5 ${hasServicePrice ? 'grid-cols-2' : 'grid-cols-1'}`}>
                              <button
                                type="button"
                                onClick={() => handleAddFromInventory(inv)}
                                className="min-h-10 px-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold transition"
                              >
                                + อะไหล่ ฿{inv.sellPrice.toLocaleString()}
                              </button>
                              {hasServicePrice && (
                                <button
                                  type="button"
                                  onClick={() => handleAddFromInventory(inv, true)}
                                  className="min-h-10 px-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-200 text-[10px] font-bold transition"
                                  title="ราคานี้รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว"
                                >
                                  + พร้อมบริการ ฿{Number(inv.servicePrice).toLocaleString()}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Items List */}
              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 sm:p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:border-slate-700 transition"
                  >
                    <div className="flex-1 flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          item.type === 'part'
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {item.type === 'part' ? 'อะไหล่' : 'ค่าแรง'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                          className="w-full bg-transparent border-b border-transparent hover:border-slate-700 focus:border-emerald-500 focus:outline-none text-white font-medium px-1 py-0.5"
                        />
                        {item.note && <div className="px-1 mt-0.5 text-[10px] text-amber-300">{item.note}</div>}
                        {item.type === 'part' && billMode === 'shop' && stockNotes[item.id] && !stockNotes[item.id].inShop && (
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] px-1">
                            <span className="text-amber-300 font-bold">
                              ในร้าน{stockNotes[item.id].stock > 0 ? `เหลือ ${stockNotes[item.id].stock}` : 'หมด'}
                            </span>
                            {stockNotes[item.id].cheapest ? (
                              <>
                                <span className="text-slate-400">
                                  แนะนำ {stockNotes[item.id].cheapest!.merchant} ฿{stockNotes[item.id].cheapest!.price.toLocaleString()}
                                </span>
                                <a
                                  href={stockNotes[item.id].cheapest!.affiliateUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold transition"
                                  title="เปิดร้านออนไลน์เพื่อสั่งอะไหล่ชิ้นนี้"
                                >
                                  สั่งเลย
                                </a>
                              </>
                            ) : (
                              <span className="text-slate-500">หาราคาออนไลน์ไม่เจอ</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 justify-end">
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-500">จำนวน:</span>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { quantity: Math.max(1, parseInt(e.target.value) || 1) })
                          }
                          className="w-12 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-center text-white"
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-500">ทุน:</span>
                        <input
                          type="number"
                          value={item.cost}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { cost: Math.max(0, parseFloat(e.target.value) || 0) })
                          }
                          className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right text-slate-400"
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-emerald-400 font-bold">ราคาขาย:</span>
                        <input
                          type="number"
                          value={item.price}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { price: Math.max(0, parseFloat(e.target.value) || 0) })
                          }
                          className="w-20 bg-slate-900 border border-emerald-500/40 rounded px-1.5 py-0.5 text-right font-bold text-emerald-400"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 rounded transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Live Customer Slip Preview */}
        {activeTab === 'slip' && (
          <div className="shrink-0 sm:flex-1 sm:min-h-0 sm:overflow-y-auto p-4 bg-slate-950/70 flex flex-col items-center custom-scrollbar">
            {/* Theme Selector Toolbar */}
            <div className="w-full max-w-[440px] mb-3 flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 text-xs">
              <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>ธีมภาพสลิป:</span>
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSlipTheme('clean_white')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    slipTheme === 'clean_white'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ⚪ คลีนคลาสสิก
                </button>
                <button
                  type="button"
                  onClick={() => setSlipTheme('warm_garage')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    slipTheme === 'warm_garage'
                      ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  🟡 โทนทองช่างบอย
                </button>
                <button
                  type="button"
                  onClick={() => setSlipTheme('cute_pastel')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    slipTheme === 'cute_pastel'
                      ? 'bg-rose-400 text-white font-black shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  🌸 พาสเทลน่ารัก
                </button>
              </div>
            </div>

            {/* The Actual Rendered Card */}
            <div className="w-full flex justify-center py-1">
              <CustomerInvoiceSlip
                ref={visibleSlipRef}
                customerName={customerName}
                phone={phone}
                licensePlate={licensePlate}
                bikeModel={bikeModel}
                items={items}
                totalPrice={totalPrice}
                subtotal={subtotal}
                discount={totals.discount}
                deposit={deposit}
                balanceDue={balanceDue}
                paymentMethod={paymentMethod}
                paymentStatus={editingInvoice?.paymentStatus === 'cancelled' ? 'cancelled' : totals.paymentStatus}
                symptoms={repairSummaryState?.symptoms}
                diagnosis={repairSummaryState?.diagnosis}
                workDone={repairSummaryState?.workDone}
                warranty={repairSummaryState?.warranty || (billMode === 'own-parts' ? OWN_PARTS_WARRANTY : undefined)}
                theme={slipTheme}
                invoiceNo={invoiceNo}
                dateStr={invoiceDateStr}
                billMode={billMode}
                paymentUrl={paymentSettings.showOnSlip ? paymentSettings.url : undefined}
                promptPay={paymentSettings.promptPay}
              />
            </div>
          </div>
        )}

        {/* Save Success Linkage Banner */}
        {savedSuccess && (
          <div className="p-3 bg-emerald-950/60 border-t border-emerald-500/30 flex items-center justify-between text-xs animate-in fade-in">
            <div className="flex items-center gap-2 text-emerald-300 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>บันทึกบิลและอัปเดตข้อมูลลูกค้าเรียบร้อยแล้วจ้า!</span>
            </div>

            <div className="flex items-center gap-2">
              {onOpenRepairHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRepairHistory(customerName || licensePlate);
                  }}
                  className="px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>ดูประวัติงานซ่อม</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
              >
                ปิดหน้านี้
              </button>
            </div>
          </div>
        )}

        {/* Totals and Action Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-950 border-t border-slate-800 space-y-3 shrink-0">
          {/* โหมดราคา: อะไหล่ร้าน vs ลูกค้านำมาเอง — คิดเงินเร็ว ไม่ต้องแก้ทีละบรรทัด */}
          <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800">
            <span className="text-[11px] font-bold text-slate-400 shrink-0">โหมดราคา:</span>
            <div className="flex items-center gap-1 flex-1">
              <button
                type="button"
                onClick={() => handleBillModeChange('shop')}
                className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  billMode === 'shop'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                🏪 อะไหล่ร้าน
              </button>
              <button
                type="button"
                onClick={() => handleBillModeChange('own-parts')}
                className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  billMode === 'own-parts'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                🛍️ ลูกค้านำมาเอง
              </button>
            </div>
          </div>
          {billMode === 'own-parts' && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/50 border border-amber-500/30 text-[11px] text-amber-200 font-medium">
              🛍️ ค่าอะไหล่เป็น 0฿ (ของลูกค้า) • เรทนำมาเองอัตโนมัติ (ยาง/โซ่ 60) • {OWN_PARTS_WARRANTY} • ไม่ตัดสต็อก/ไม่สร้างใบสั่งซื้อ
            </div>
          )}
          {/* Parts vs Labor breakdown — แยกชัดเจนตรงตามแชท/เคส */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-sky-950/40 border border-sky-500/30 flex items-center justify-between">
              <span className="font-bold text-sky-300">ค่าอะไหล่ ({repairParts.length})</span>
              <span className="font-mono font-extrabold text-sky-200">฿{repairPartsTotal.toLocaleString()}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 flex items-center justify-between">
              <span className="font-bold text-amber-300">ค่าแรง ({repairLabors.length})</span>
              <span className="font-mono font-extrabold text-amber-200">฿{repairLaborTotal.toLocaleString()}</span>
            </div>
          </div>

          {/* Discount, Deposit & Payment Method Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">วิธีชำระเงิน</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="cash">เงินสด</option>
                <option value="transfer">โอน/พร้อมเพย์</option>
                <option value="card">บัตร/QR เครดิต</option>
                <option value="credit">ค้างจ่าย/ลงบัญชี</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">ส่วนลด (บาท)</label>
              <input
                type="number"
                min={0}
                max={subtotal}
                value={discount || ''}
                placeholder="0"
                onChange={(e) => setDiscount(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-rose-300 font-bold text-right tabular-nums focus:outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                มัดจำ/จ่ายแล้ว (0 = {paymentMethod === 'credit' ? 'ยังไม่จ่าย' : 'จ่ายเต็ม'})
              </label>
              <input
                type="number"
                min={0}
                max={totalPrice}
                value={deposit || ''}
                placeholder={paymentMethod === 'credit' ? '0' : String(totalPrice)}
                onChange={(e) => setDeposit(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-sky-300 font-bold text-right tabular-nums focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* ช่องทางรับเงิน TrueMoney — ปุ่มเดียวพับได้ ไม่กินที่จอจนกว่าจะกาง */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPaymentSheetOpen(!paymentSheetOpen)}
                className="min-h-[48px] px-3 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                title="เปิด/ปิดแผง QR รับเงิน TrueMoney ของร้าน"
              >
                <QrCode className="w-4 h-4" />
                <span>รับเงิน TrueMoney</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${paymentSheetOpen ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleToggleSlipQr}
                className={`min-h-[48px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border ${
                  paymentSettings.showOnSlip
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800/80 text-slate-400 border-slate-700'
                }`}
                title="เปิด/ปิดการประทับ QR รับเงินลงภาพสลิปที่ส่งลูกค้า"
              >
                {paymentSettings.showOnSlip ? '✅ QR บนสลิป' : 'QR บนสลิป'}
              </button>
            </div>
            {paymentSheetOpen && (
              <div className="p-3 rounded-xl bg-slate-900 border border-orange-500/30 flex items-start gap-3">
                <div
                  className="shrink-0 rounded-lg border border-slate-700 overflow-hidden bg-white"
                  dangerouslySetInnerHTML={{ __html: payQrView.svg }}
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="text-[11px] font-bold text-orange-300">{payQrView.caption}</div>
                  <div className="text-[11px] font-mono text-slate-300 break-all">{paymentShortLabel(paymentSettings.url)}</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPaymentLink}
                      className="min-h-[48px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>คัดลอกลิงก์</span>
                    </button>
                    <a
                      href={paymentSettings.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[48px] px-3 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/40 text-[11px] font-bold flex items-center gap-1.5 transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>เปิดหน้ารับเงิน</span>
                    </a>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    ลูกค้าเปิดภาพสลิปในไลน์แล้วสแกน QR จ่ายได้ทันที · แก้ลิงก์/ตั้งเลขพร้อมเพย์ฝังยอดได้ที่ ตั้งค่า → ร้านและระบบ
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Summary stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center p-2.5 sm:p-3 rounded-xl bg-slate-900 border border-slate-800 tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">ต้นทุนรวม</div>
              <div className="text-xs sm:text-sm font-bold text-slate-300">฿{totalCost.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-[10px] text-amber-400 font-bold">กำไรสุทธิ</div>
              <div className="text-xs sm:text-sm font-bold text-amber-400">฿{totalProfit.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-[10px] text-emerald-400 font-bold">ยอดสุทธิหลังลด</div>
              <div className="text-sm sm:text-base font-extrabold text-emerald-400">฿{totalPrice.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-[10px] text-sky-400 font-bold">
                {balanceDue > 0 ? 'ค้างชำระคงเหลือ' : 'สถานะชำระ'}
              </div>
              <div className={`text-xs sm:text-sm font-extrabold ${balanceDue > 0 ? 'text-amber-300' : 'text-sky-300'}`}>
                {balanceDue > 0 ? `฿${balanceDue.toLocaleString()}` : 'ชำระครบ'}
              </div>
            </div>
          </div>

          {/* Main Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-2">
            {/* Ask AI to review invoice */}
            <button
              type="button"
              onClick={() => {
                const partsList = repairParts.map(p => `${p.name} (${p.quantity} ชิ้น x ฿${p.price})`).join(', ') || 'ไม่มี';
                const laborsList = repairLabors.map(l => `${l.name} (฿${l.price})`).join(', ') || 'ไม่มี';
                const prompt = `น้อง Racing MotorBoy (RCMB) ช่วยตรวจเช็คความสมบูรณ์ของบิลนี้ให้หน่อยครับ:
- ลูกค้า: ${customerName || 'หน้าร้าน'} ${licensePlate ? `(ทะเบียน: ${licensePlate})` : ''}
- รุ่นรถ: ${bikeModel || '-'}
- รายการอะไหล่: ${partsList} (รวม ฿${repairPartsTotal.toLocaleString()})
- ค่าแรง: ${laborsList} (รวม ฿${repairLaborTotal.toLocaleString()})
- ส่วนลด: ฿${totals.discount.toLocaleString()} • วิธีชำระ: ${PAYMENT_METHOD_LABELS[paymentMethod]}
- ยอดสุทธิทั้งสิ้น: ฿${totalPrice.toLocaleString()} (กำไรประเมิน: ฿${totalProfit.toLocaleString()})
ช่วยวิเคราะห์: 1) ราคาอะไหล่และค่าแรงเหมาะสมตามมาตรฐานอู่หรือไม่ 2) ขาดอะไหล่สิ้นเปลืองที่ควรทำควบคู่กันหรือไม่ (เช่น น้ำมันเครื่อง ปะเก็น โอริง แหวนรอง) 3) ช่วยร่างข้อความสรุปงานซ่อมสุภาพๆ สั้นกระชับ เพื่อส่งให้ลูกค้าทาง LINE ให้ทีครับ`;
                onSendToChat(prompt);
              }}
              className="py-2.5 px-3 bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer border border-purple-500/30"
              title="ให้ AI ช่วยตรวจความสมบูรณ์ของบิลและร่างข้อความแจ้งลูกค้า"
            >
              <Sparkles className="w-4 h-4 text-purple-400" />
              <span>ให้ AI ตรวจบิล & ร่างข้อความ</span>
            </button>

            {/* Save Bill to Database Button */}
            <button
              onClick={handleSaveInvoice}
              disabled={savedSuccess}
              className="py-2.5 px-3.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-slate-800 text-slate-200 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer border border-slate-700"
            >
              {savedSuccess ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Save className="w-4 h-4 text-emerald-400" />}
              <span>
                {savedSuccess
                  ? editingInvoice
                    ? 'อัปเดตบิลแล้ว'
                    : 'บันทึกแล้ว'
                  : editingInvoice
                    ? 'บันทึกการแก้ไขบิล'
                    : 'บันทึกฐานข้อมูล'}
              </span>
            </button>

            {/* Save as Image Button (Primary Action - USER REQUEST) */}
            <button
              onClick={() => handleSaveAsImage('download')}
              disabled={isExporting}
              className="flex-1 py-2.5 px-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-emerald-950/40 disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-amber-300" />
              <span>{isExporting ? 'กำลังบันทึกภาพ...' : '📸 บันทึกเป็นภาพส่งลูกค้า'}</span>
            </button>

            {/* Quick Copy Image for LINE */}
            <button
              onClick={() => handleSaveAsImage('copy')}
              disabled={isExporting}
              title="คัดลอกรูปภาพเพื่อกดวาง (Paste) ในไลน์ได้ทันที"
              className="py-2.5 px-3.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer border border-amber-500/30"
            >
              <Copy className="w-4 h-4" />
              <span>คัดลอกภาพวางใน LINE</span>
            </button>
          </div>
        </div>
      </div>

      {/* Pop-up Image Preview Modal */}
      {previewModalImg && (
        <div className="fixed inset-0 z-95 flex items-center justify-center p-3 bg-black/85 backdrop-blur-xs">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-4 space-y-3 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>ตัวอย่างภาพสลิปที่พร้อมส่งให้ลูกค้า</span>
              </span>
              <button
                type="button"
                onClick={() => setPreviewModalImg(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-[70dvh] overflow-y-auto rounded-xl border border-slate-800 shadow-inner flex justify-center p-2 bg-slate-950">
              <img src={previewModalImg} alt="ใบเสร็จ บอย อะไหล่ยนต์" className="max-w-full rounded-xl" />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <a
                href={previewModalImg}
                download={`บิล_บอยอะไหล่ยนต์_${customerName || 'ลูกค้า'}.png`}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Download className="w-4 h-4" />
                <span>ดาวน์โหลดรูปนี้</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewModalImg(null)}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
