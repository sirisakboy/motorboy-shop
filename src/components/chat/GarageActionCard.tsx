import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GarageAction, InventoryItem } from '../../types';
import { coerceInvoiceLineItems } from '../../services/repairSummaryService';
import { applyInventoryMutationOperations, inventoryOperationsFromActionData } from '../../services/inventoryBotActions';
import {
  Wrench,
  FileText,
  Package,
  UserCheck,
  RotateCw,
  Calendar,
  Cloud,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Sparkles,
  Clock,
  Receipt,
  Undo2,
} from 'lucide-react';

interface InvoiceLinePreview {
  name: string;
  price: number;
  quantity: number;
  type: 'part' | 'labor';
  note?: string;
  partNo?: string;
}

function toNum(v: unknown): number {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  return typeof n === 'number' && !Number.isNaN(n) && n > 0 ? n : 0;
}

function getInvoicePreview(data: any): { parts: InvoiceLinePreview[]; labors: InvoiceLinePreview[]; partsTotal: number; laborTotal: number; grandTotal: number } {
  // ใช้ coerce ตัวเดียวกับ repairSummaryService — รับได้ทั้ง object[], string[], JSON string
  const rawLines = coerceInvoiceLineItems(data?.lineItems ?? data?.items);
  const parts: InvoiceLinePreview[] = [];
  const labors: InvoiceLinePreview[] = [];
  for (const r of rawLines) {
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) continue;
    const line: InvoiceLinePreview = {
      name,
      price: toNum(r.price),
      quantity: Math.max(1, Math.round(toNum(r.quantity) || 1)),
      type: r.type === 'labor' ? 'labor' : 'part',
      note: typeof r.note === 'string' ? r.note.slice(0, 80) : undefined,
      partNo: typeof r.partNo === 'string' ? r.partNo : undefined,
    };
    if (line.type === 'labor') labors.push(line);
    else parts.push(line);
  }
  let partsTotal = parts.reduce((s, p) => s + p.price * p.quantity, 0);
  let laborTotal = labors.reduce((s, l) => s + l.price * l.quantity, 0);
  if (parts.length === 0 && toNum(data?.partsTotal) > 0) {
    partsTotal = toNum(data.partsTotal);
  }
  if (labors.length === 0 && toNum(data?.laborFee) > 0) {
    laborTotal = toNum(data.laborFee);
  }
  const explicitTotal = toNum(data?.totalAmount);
  const grandTotal = explicitTotal > 0 ? explicitTotal : partsTotal + laborTotal;
  return { parts, labors, partsTotal, laborTotal, grandTotal };
}

interface GarageActionCardProps {
  action: GarageAction;
  inventoryItems?: InventoryItem[];
  onConfirm?: (action: GarageAction) => void;
  onCancel?: (actionId: string) => void;
  onUndo?: (actionId: string) => void;
  canUndo?: boolean;
  onConfirmAndInvoice?: (action: GarageAction) => void;
  onOpenInvoice?: (data?: any) => void;
  onOpenInventory?: () => void;
  onOpenCustomers?: () => void;
  onOpenHistory?: () => void;
  onUpdateJobStatus?: (status: 'pending' | 'repairing' | 'waiting_for_parts' | 'completed') => void;
}

const TOOL_LABELS: Record<string, string> = {
  valve_specs: 'ตารางสเปกตั้งวาล์ว',
  valve: 'ตารางสเปกตั้งวาล์ว',
  parts_diagram: 'ผังระเบิดอะไหล่ (OEM Fiche)',
  diagram: 'ผังระเบิดอะไหล่ (OEM Fiche)',
  fiche: 'ผังระเบิดอะไหล่ (OEM Fiche)',
  wiring: 'ไดอะแกรมวงจรสายไฟ',
  sound_analyzer: 'เครื่องมือบันทึก/ฟังเสียงเครื่องยนต์',
  sound: 'เครื่องมือบันทึก/ฟังเสียงเครื่องยนต์',
  part_inspector: 'กล้องสแกนตรวจสภาพอะไหล่',
  inspector: 'กล้องสแกนตรวจสภาพอะไหล่',
  inventory: 'คลังอะไหล่และสต็อก',
  stock: 'คลังอะไหล่และสต็อก',
  customers: 'ฐานข้อมูลลูกค้า',
  customer: 'ฐานข้อมูลลูกค้า',
  history: 'ประวัติงานซ่อม',
  invoice: 'ระบบออกบิลและใบเสนอราคา',
  bill: 'ระบบออกบิลและใบเสนอราคา',
  notebook: 'สมุดจดงานช่าง',
  voice_call: 'สายด่วนเสียง AI',
  call: 'สายด่วนเสียง AI',
  hands_free: 'โหมดมือเลอะ (Hands-Free)',
  drive: 'สำรองข้อมูล Google Drive',
  backup: 'สำรองข้อมูล Google Drive',
  tool_maintenance: 'การบำรุงรักษาเครื่องมือช่าง',
  ai_memory: 'คลังความจำ AI',
  memory: 'คลังความจำ AI',
};

export const GarageActionCard: React.FC<GarageActionCardProps> = ({
  action,
  inventoryItems = [],
  onConfirm,
  onCancel,
  onUndo,
  canUndo = false,
  onConfirmAndInvoice,
}) => {
  const [decision, setDecision] = useState<'pending' | 'confirmed' | 'cancelled'>(
    action.status === 'executed' ? 'confirmed' : action.status === 'cancelled' ? 'cancelled' : 'pending'
  );
  const decisionRef = useRef(decision);
  const [inventoryPreviewSnapshot, setInventoryPreviewSnapshot] = useState<ReturnType<typeof applyInventoryMutationOperations> | null>(null);
  const lastPendingInventoryPreviewRef = useRef<ReturnType<typeof applyInventoryMutationOperations> | null>(null);
  const { type, title, summary, data, timestamp } = action;
  const inventoryOperations = useMemo(
    () => type === 'update_stock' ? inventoryOperationsFromActionData(data) : [],
    [type, data],
  );
  const effectiveDecision = action.status === 'executed'
    ? 'confirmed'
    : action.status === 'cancelled'
      ? 'cancelled'
      : decision;
  const currentInventoryPreview = useMemo(() => {
    if (type !== 'update_stock') return null;
    const isPendingPreview = action.status === 'pending_confirmation' && effectiveDecision === 'pending';
    const isCancelledPreview = action.status === 'cancelled' && effectiveDecision === 'cancelled';
    if (!isPendingPreview && !isCancelledPreview) return null;
    let previewId = 0;
    return applyInventoryMutationOperations(inventoryItems, inventoryOperations, {
      now: 'preview',
      idFactory: () => `preview-${previewId++}`,
    });
  }, [type, action.status, effectiveDecision, inventoryItems, inventoryOperations]);

  useEffect(() => {
    const nextDecision = action.status === 'executed'
      ? 'confirmed'
      : action.status === 'cancelled'
        ? 'cancelled'
        : 'pending';
    decisionRef.current = nextDecision;
    setDecision(nextDecision);
  }, [action.id, action.status]);

  useEffect(() => {
    if (action.status === 'pending_confirmation' && effectiveDecision === 'pending' && currentInventoryPreview) {
      lastPendingInventoryPreviewRef.current = currentInventoryPreview;
    }
  }, [action.status, effectiveDecision, currentInventoryPreview]);

  const inventoryPreview = inventoryPreviewSnapshot
    ?? (action.status === 'executed' ? lastPendingInventoryPreviewRef.current : currentInventoryPreview ?? lastPendingInventoryPreviewRef.current);
  const isPending = effectiveDecision === 'pending';
  const isInvoiceAction = type === 'create_invoice';
  const isOpenToolAction = type === 'open_tool';
  const isCompletedJob = type === 'update_job_status' && (data as { status?: string })?.status === 'completed';
  const canInvoice = (isInvoiceAction || isCompletedJob) && !!onConfirmAndInvoice;
  const preview = isInvoiceAction ? getInvoicePreview(data) : null;
  const hasDetailedLines = !!preview && (preview.parts.length > 0 || preview.labors.length > 0);

  const handleConfirm = () => {
    if (action.status !== 'pending_confirmation' || decisionRef.current !== 'pending') return;
    decisionRef.current = 'confirmed';
    setDecision('confirmed');
    if (type === 'update_stock') setInventoryPreviewSnapshot(currentInventoryPreview);
    onConfirm?.(action);
  };

  const handleConfirmAndInvoice = () => {
    if (action.status !== 'pending_confirmation' || decisionRef.current !== 'pending') return;
    decisionRef.current = 'confirmed';
    setDecision('confirmed');
    onConfirmAndInvoice?.(action);
  };

  const handleCancel = () => {
    if (action.status !== 'pending_confirmation' || decisionRef.current !== 'pending') return;
    decisionRef.current = 'cancelled';
    setDecision('cancelled');
    if (type === 'update_stock') setInventoryPreviewSnapshot(currentInventoryPreview);
    onCancel?.(action.id);
  };

  const renderIcon = () => {
    switch (type) {
      case 'create_job':
        return <Wrench className="w-4 h-4 text-emerald-400" />;
      case 'create_invoice':
        return <FileText className="w-4 h-4 text-amber-400" />;
      case 'update_stock':
      case 'scan_low_stock':
        return <Package className="w-4 h-4 text-sky-400" />;
      case 'add_customer':
        return <UserCheck className="w-4 h-4 text-indigo-400" />;
      case 'update_job_status':
        return <RotateCw className="w-4 h-4 text-purple-400" />;
      case 'schedule_calendar':
        return <Calendar className="w-4 h-4 text-rose-400" />;
      case 'sync_store':
        return <Cloud className="w-4 h-4 text-cyan-400" />;
      case 'open_tool':
        return <Sparkles className="w-4 h-4 text-amber-400" />;
      default:
        return <Sparkles className="w-4 h-4 text-amber-400" />;
    }
  };

  const getBorderColor = () => {
    if (effectiveDecision === 'cancelled') return 'border-slate-500/40 bg-slate-950/20 opacity-60';
    if (effectiveDecision === 'confirmed') {
      switch (type) {
        case 'create_job': return 'border-emerald-500/40 bg-emerald-950/20';
        case 'create_invoice': return 'border-amber-500/40 bg-amber-950/20';
        case 'update_stock': case 'scan_low_stock': return 'border-sky-500/40 bg-sky-950/20';
        case 'add_customer': return 'border-indigo-500/40 bg-indigo-950/20';
        case 'update_job_status': return 'border-purple-500/40 bg-purple-950/20';
        case 'schedule_calendar': return 'border-rose-500/40 bg-rose-950/20';
        case 'open_tool': return 'border-amber-500/40 bg-amber-950/20';
        default: return 'border-cyan-500/40 bg-cyan-950/20';
      }
    }
    // pending - pulsing border
    return 'border-amber-500/60 bg-amber-950/30 ring-1 ring-amber-500/20';
  };

  return (
    <div className={`mt-3 p-3.5 sm:p-4 rounded-2xl border text-xs sm:text-sm shadow-md transition-all ${getBorderColor()}`}>
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]/60">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[var(--color-surface-2)] border border-[var(--color-border)]">
            {renderIcon()}
          </div>
          <div>
            <div className="font-bold text-[var(--color-text-primary)] text-xs sm:text-sm flex items-center gap-1.5">
              <span>{title}</span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
              {isPending ? (
                <>
                  <Clock className="w-3 h-3 text-amber-400 animate-pulse" />
                  <span className="text-amber-300">AI เสนอรายการนี้ - รอการยืนยันจากลูกพี่</span>
                </>
              ) : effectiveDecision === 'confirmed' ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>ยืนยันแล้ว • {timestamp}</span>
                </>
              ) : (
                <>
                  <XCircle className="w-3 h-3 text-slate-500" />
                  <span className="text-slate-500">ยกเลิกโดยลูกพี่</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Status Badge */}
        {isPending ? (
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1 shrink-0 animate-pulse">
            <Clock className="w-3 h-3" />
            รอยืนยัน
          </span>
        ) : effectiveDecision === 'confirmed' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 shrink-0">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            ดำเนินการแล้ว
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-slate-500/20 text-slate-400 border border-slate-500/30 flex items-center gap-1 shrink-0">
            <XCircle className="w-3 h-3" />
            ยกเลิก
          </span>
        )}
      </div>

      {/* Summary note */}
      {summary && (
        <p className="mt-2 text-xs text-[var(--color-text-primary)]/80 leading-relaxed font-sans">
          {summary}
        </p>
      )}

      {/* Detailed Action Payload View */}
      {type === 'create_job' && data && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] space-y-1.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] text-slate-400 block">รุ่นรถ:</span>
              <span className="font-bold text-amber-400">{data.bikeModel || 'ไม่ระบุ'}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">ลูกค้า:</span>
              <span className="font-bold text-slate-200">{data.customerName || 'ลูกค้าหน้าร้าน'}</span>
            </div>
          </div>
          {data.licensePlate && (
            <div>
              <span className="text-[10px] text-slate-400 block">ป้ายทะเบียน:</span>
              <span className="font-mono font-bold text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded text-[11px]">
                {data.licensePlate}
              </span>
            </div>
          )}
          {data.symptoms && (
            <div>
              <span className="text-[10px] text-slate-400 block">อาการเสีย:</span>
              <span className="text-slate-300 italic">{data.symptoms}</span>
            </div>
          )}
        </div>
      )}

      {type === 'open_tool' && data?.tool && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] flex items-center justify-between text-xs">
          <div>
            <span className="text-[10px] text-slate-400 block">เครื่องมือที่ AI ขอเปิดใช้งาน:</span>
            <span className="font-bold text-amber-300">{TOOL_LABELS[String(data.tool)] || String(data.tool)}</span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">{String(data.tool)}</span>
        </div>
      )}

      {type === 'create_invoice' && data && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">ลูกค้า: <strong className="text-slate-200">{data.customerName || 'ลูกค้าหน้าร้าน'}</strong></span>
            {(preview && preview.grandTotal > 0) || data.totalAmount ? (
              <span className="font-mono tabular-nums font-bold text-amber-400 text-sm">
                ฿{Number(preview && preview.grandTotal > 0 ? preview.grandTotal : data.totalAmount || 0).toLocaleString()}
              </span>
            ) : null}
          </div>
          {data.billMode === 'own-parts' && (
            <div className="text-[11px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2 py-1">
              ลูกค้านำอะไหล่มาเอง · เรทนำมาเอง · รับประกันเฉพาะงานติดตั้ง
            </div>
          )}
          {hasDetailedLines && preview ? (
            <div className="space-y-1.5">
              {preview.parts.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-sky-300 uppercase tracking-wider">อะไหล่ ({preview.parts.length})</div>
                  {preview.parts.slice(0, 4).map((p, i) => (
                    <div key={i} className="flex justify-between text-[11px] text-slate-300">
                      <span className="truncate pr-2">• {p.name}{p.quantity > 1 ? ` x${p.quantity}` : ''}</span>
                      <span className="font-mono tabular-nums font-bold text-slate-200 shrink-0">฿{(p.price * p.quantity).toLocaleString()}</span>
                    </div>
                  ))}
                  {preview.parts.length > 4 && (
                    <div className="text-[10px] text-slate-500">+ อีก {preview.parts.length - 4} รายการในบิล</div>
                  )}
                </div>
              )}
              {preview.labors.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-amber-300 uppercase tracking-wider">ค่าแรง ({preview.labors.length})</div>
                  {preview.labors.slice(0, 4).map((l, i) => (
                    <div key={i} className="flex justify-between text-[11px] text-slate-300">
                      <span className="truncate pr-2">• {l.name}</span>
                      <span className="font-mono tabular-nums font-bold text-slate-200 shrink-0">฿{(l.price * l.quantity).toLocaleString()}</span>
                    </div>
                  ))}
                  {preview.labors.length > 4 && (
                    <div className="text-[10px] text-slate-500">+ อีก {preview.labors.length - 4} รายการในบิล</div>
                  )}
                </div>
              )}
              <div className="pt-1.5 mt-1 border-t border-[var(--color-border)]/60 space-y-0.5 text-[11px]">
                <div className="flex justify-between text-slate-400">
                  <span>รวมค่าอะไหล่</span>
                  <span className="font-mono tabular-nums font-bold text-sky-300">฿{preview.partsTotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>รวมค่าแรง</span>
                  <span className="font-mono tabular-nums font-bold text-amber-300">฿{preview.laborTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {data.laborFee !== undefined && (
                <div className="text-[11px] text-slate-300 flex justify-between">
                  <span>ค่าบริการ/ค่าแรง:</span>
                  <span className="font-mono tabular-nums font-bold text-slate-200">฿{Number(data.laborFee).toLocaleString()}</span>
                </div>
              )}
              {data.partsTotal !== undefined && (
                <div className="text-[11px] text-slate-300 flex justify-between">
                  <span>ค่าอะไหล่:</span>
                  <span className="font-mono tabular-nums font-bold text-slate-200">฿{Number(data.partsTotal).toLocaleString()}</span>
                </div>
              )}
            </>
          )}
          {(data.symptoms || data.diagnosis) && (
            <div className="text-[11px] text-slate-400 leading-relaxed border-t border-[var(--color-border)]/60 pt-1.5">
              {data.symptoms && <div>อาการ: <span className="text-slate-300">{data.symptoms}</span></div>}
              {data.diagnosis && <div>วินิจฉัย: <span className="text-slate-300">{data.diagnosis}</span></div>}
            </div>
          )}
        </div>
      )}

      {type === 'update_stock' && data && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] text-slate-400 block">รายการที่จะตรวจและปรับ ({inventoryOperations.length})</span>
              <span className="text-[10px] text-amber-200">ยังไม่เปลี่ยนข้อมูลจนกว่าจะกดยืนยัน</span>
            </div>
            <span className="text-[10px] text-slate-400">ต้นทุนจริงจะไม่ถูกแก้จากคำสั่งนี้</span>
          </div>

          {inventoryOperations.length > 0 ? (
            <div className="space-y-2">
              {inventoryOperations.map((operation, index) => {
                const change = inventoryPreview?.changes.find((entry) => entry.operationIndex === index);
                const issue = inventoryPreview?.issues.find((entry) => entry.operationIndex === index);
                const before = change?.before || issue?.before;
                const after = change?.after || issue?.before;
                const amount = (value: number | undefined) => value === undefined ? '—' : `฿${value.toLocaleString()}`;
                const stockLabel = operation.stockMode === 'add'
                  ? `เพิ่ม ${operation.quantity ?? 0}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
                  : operation.stockMode === 'deduct'
                    ? `ตัด ${operation.quantity ?? 0}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
                    : operation.stockMode === 'set'
                      ? `ตั้งคงเหลือ ${operation.quantity ?? 0}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
                      : 'ไม่เปลี่ยนจำนวน';
                return (
                  <div key={`${operation.partName}-${index}`} className="min-w-0 rounded-xl border border-slate-700/80 bg-slate-950/70 p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="font-bold text-sky-200 break-words">{after?.name || operation.partName}</div>
                        {after?.partNo && <div className="text-[10px] text-slate-500 font-mono">Part No. {after.partNo}</div>}
                      </div>
                      {change?.created && <span className="shrink-0 rounded-full px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-200">สร้างรายการใหม่</span>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-slate-300">
                      <div>สต็อก: {before ? `${before.stock} → ${after?.stock}` : after ? `สร้างใหม่ ${after.stock}` : stockLabel}</div>
                      <div>หมวด: {before?.category || '—'} → {after?.category || operation.category || '—'}</div>
                      <div>ราคาขาย: {amount(before?.sellPrice)} → {amount(after?.sellPrice ?? operation.sellPrice)}</div>
                      <div>พร้อมบริการ: {amount(before?.servicePrice)} → {amount(after?.servicePrice ?? operation.servicePrice)}</div>
                    </div>
                    {operation.autoPrice && <div className="text-[10px] text-amber-200">ราคา/หมวดจากตารางร้าน: {operation.autoPrice === 'catalog' ? 'ใช้แทนตามคำขอ' : 'เติมเฉพาะช่องว่าง'}</div>}
                    {issue && <div className="text-[10px] leading-relaxed text-rose-200">ยังไม่ดำเนินการ: {issue.message}</div>}
                    {change?.shortfall && <div className="text-[10px] text-amber-200">คงเหลือหลังตัด: 0 · ขอ {change.shortfall.requested} แต่มี {change.shortfall.available} หน่วย</div>}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[11px] text-rose-200">ไม่พบข้อมูลรายการที่จะปรับในคำสั่งนี้</div>
          )}

          {!!inventoryPreview?.warnings.length && (
            <div className="space-y-1 border-t border-slate-700 pt-2 text-[10px] leading-relaxed text-amber-200">
              {inventoryPreview.warnings.map((warning, index) => <div key={index}>• {warning}</div>)}
            </div>
          )}
        </div>
      )}

      {type === 'scan_low_stock' && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-yellow-400 shrink-0" />
            <span className="text-slate-300 font-medium">ตรวจเกณฑ์ขั้นต่ำและยอดตัดจากบิลในเครื่อง เพื่อแนะนำรายการที่ควรตรวจเติม</span>
          </div>
          <p className="mt-1 ml-6 text-[10px] text-slate-500">ไม่แก้จำนวนสต็อกและไม่สร้างใบสั่งซื้ออัตโนมัติ</p>
        </div>
      )}

      {type === 'add_customer' && data && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] flex items-center justify-between text-xs">
          <div>
            <span className="font-bold text-indigo-300 block">{data.name}</span>
            <span className="text-[11px] text-slate-400">{data.phone || 'ไม่มีเบอร์'} • {data.licensePlate || 'ไม่มีทะเบียน'}</span>
          </div>
        </div>
      )}

      {type === 'schedule_calendar' && data && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--color-surface)]/80 border border-[var(--color-border)] flex items-center justify-between text-xs">
          <div>
            <span className="font-bold text-rose-300 block">{data.title || 'นัดหมายงานซ่อม'}</span>
            <span className="text-[11px] text-slate-400">{data.date || 'วันนี้'} {data.time ? `• ${data.time}` : ''}</span>
          </div>
        </div>
      )}

      {/* Confirmation Buttons - Always manual confirmation */}
      {isPending && (
        <div className="mt-3 pt-3 border-t border-[var(--color-border)]/60 space-y-2">
          <div className="text-[11px] text-amber-300/90">
            ต้องกดยืนยันด้วยมือก่อนระบบจะแก้ไขข้อมูลหรือเปิดหน้าต่างนี้
          </div>
          {canInvoice && (
            <button
              onClick={handleConfirmAndInvoice}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-600 hover:from-amber-400 hover:to-emerald-500 text-white font-black text-xs sm:text-sm transition cursor-pointer shadow-lg shadow-emerald-900/40 active:scale-95"
              title="ยืนยันรายการแล้วเปิดบิลทันที ข้อมูลกรอกไว้ให้ครบ"
            >
              <Receipt className="w-4 h-4" />
              ยืนยันและออกบิล
              {preview && preview.grandTotal > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-white/20 font-mono tabular-nums text-[11px]">
                  ฿{preview.grandTotal.toLocaleString()}
                </span>
              )}
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={handleConfirm}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm transition cursor-pointer shadow-lg shadow-emerald-900/30 active:scale-95"
            >
              <CheckCircle2 className="w-4 h-4" />
              {canInvoice ? 'ยืนยันอย่างเดียว' : isOpenToolAction ? 'ยืนยันเปิดเครื่องมือนี้' : 'ยืนยันดำเนินการ'}
            </button>
            <button
              onClick={handleCancel}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--color-surface-2)] hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm transition cursor-pointer border border-[var(--color-border)] active:scale-95"
            >
              <XCircle className="w-4 h-4" />
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {/* Undo Trigger for recent executed mutation */}
      {!isPending && effectiveDecision === 'confirmed' && canUndo && onUndo && (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--color-border)]/60 flex justify-end">
          <button
            type="button"
            onClick={() => onUndo(action.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 text-xs font-semibold transition cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>ย้อนกลับรายการล่าสุด (Undo)</span>
          </button>
        </div>
      )}
    </div>
  );
};
