import React, { useState } from 'react';
import { ActiveJob, JobPartItem, JobLaborItem } from '../../types/job';
import {
  Package,
  Wrench,
  Trash2,
  Calculator,
  ChevronDown,
  ChevronUp,
  ShoppingCart,
  Clock,
  Sparkles
} from 'lucide-react';
import { createAutoBill } from '../../services/autoBillService';

interface JobPartsTrackerProps {
  job: ActiveJob;
  onAddPart: (part: { name: string; partNo?: string; partId?: string; price: number; cost?: number; note?: string; source: 'biggo' | 'inventory' | 'manual' }) => void;
  onRemovePart: (partId: string) => void;
  onAddLabor: (name: string, price: number, note?: string) => void;
  onRemoveLabor: (laborId: string) => void;
  onOpenInvoice?: () => void;
}

export const JobPartsTracker: React.FC<JobPartsTrackerProps> = ({
  job,
  onAddPart,
  onRemovePart,
  onAddLabor,
  onRemoveLabor,
  onOpenInvoice,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showAddLabor, setShowAddLabor] = useState(false);
  const [showAddPart, setShowAddPart] = useState(false);
  const [laborName, setLaborName] = useState('');
  const [laborPrice, setLaborPrice] = useState('');
  const [laborNote, setLaborNote] = useState('');
  const [partName, setPartName] = useState('');
  const [partPrice, setPartPrice] = useState('');
  const [partNo, setPartNo] = useState('');

  const partsUsed = job.partsUsed || [];
  const laborItems = job.laborItems || [];
  const totalParts = partsUsed.reduce((sum, p) => sum + (p.price * p.quantity), 0);
  const totalLabor = laborItems.reduce((sum, l) => sum + l.price, 0);
  const grandTotal = totalParts + totalLabor;
  const itemCount = partsUsed.length + laborItems.length;

  const handleAddLabor = () => {
    if (!laborName.trim() || !laborPrice) return;
    onAddLabor(laborName.trim(), Math.max(0, Number(laborPrice) || 0), laborNote.trim() || undefined);
    setLaborName('');
    setLaborPrice('');
    setLaborNote('');
    setShowAddLabor(false);
  };

  const handleAddPart = () => {
    if (!partName.trim() || !partPrice) return;
    onAddPart({
      name: partName.trim(),
      partNo: partNo.trim() || undefined,
      price: Math.max(0, Number(partPrice) || 0),
      source: 'manual',
    });
    setPartName('');
    setPartPrice('');
    setPartNo('');
    setShowAddPart(false);
  };

  const handleAutoFillParts = () => {
    const query = [job.symptoms, job.bikeModel].filter(Boolean).join(' ');
    const autoDraft = createAutoBill(query || 'ตรวจเช็คตามระยะ', 'motorcycle', job.customerName, job.bikeModel);
    if (autoDraft.items.length > 0) {
      const existingPartNames = new Set((job.partsUsed || []).map((p) => p.name.trim().toLowerCase()));
      const existingLaborNames = new Set((job.laborItems || []).map((l) => l.name.trim().toLowerCase()));

      autoDraft.items.forEach((it) => {
        if (it.kind === 'part' && !existingPartNames.has(it.name.trim().toLowerCase())) {
          onAddPart({
            name: it.name,
            partNo: it.partNo,
            price: it.unitPrice,
            source: 'inventory',
          });
          existingPartNames.add(it.name.trim().toLowerCase());
        } else if (it.kind === 'labor' && !existingLaborNames.has(it.name.trim().toLowerCase())) {
          onAddLabor(it.name, it.unitPrice, it.note);
          existingLaborNames.add(it.name.trim().toLowerCase());
        }
      });
      setIsExpanded(true);
    }
  };

  if (itemCount === 0 && !isExpanded) {
    return (
      <div className="mx-3 sm:mx-6 mb-3 flex items-center gap-2">
        <button
          onClick={handleAutoFillParts}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold hover:bg-emerald-500/20 transition cursor-pointer shadow-xs"
          title="ดึงรายการอะไหล่และค่าแรงที่ต้องใช้ตามอาการและรุ่นรถนี้ให้อัตโนมัติ"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          <span>⚡ ดึงอะไหล่อัตโนมัติ ({job.bikeModel || 'ตรงรุ่น'})</span>
        </button>
        <button
          onClick={() => setIsExpanded(true)}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--color-surface)] border border-dashed border-[var(--color-border)] text-[var(--color-text-muted)] text-xs font-medium hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] transition cursor-pointer"
        >
          <Package className="w-3.5 h-3.5" />
          <span>เพิ่มเอง</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-3 sm:mx-6 mb-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden shadow-sm">
      {/* Header - Collapsed Summary */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 hover:bg-[var(--color-surface-2)] transition cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-lg bg-amber-500/20 border border-amber-500/30">
            <Calculator className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <span className="text-xs font-bold text-[var(--color-text-primary)]">
            สรุปอะไหล่/ค่าแรง งานนี้
          </span>
          {itemCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold font-mono">
              {itemCount} รายการ
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {grandTotal > 0 && (
            <span className="text-xs font-bold font-mono text-amber-400">
              ฿{grandTotal.toLocaleString()}
            </span>
          )}
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-[var(--color-text-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--color-text-muted)]" />
          )}
        </div>
      </button>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="px-3.5 pb-3 space-y-3 border-t border-[var(--color-border)]">
          {/* Parts List */}
          {partsUsed.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-sky-400 uppercase tracking-wider">
                <Package className="w-3 h-3" />
                อะไหล่ที่ใช้ ({partsUsed.length})
              </div>
              {partsUsed.map((part) => (
                <div key={part.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-[var(--color-surface-2)] text-xs group">
                  <div className="flex-1 min-w-0">
                    <span className="text-[var(--color-text-primary)] font-medium truncate block">{part.name}</span>
                    {part.partNo && (
                      <span className="text-[10px] text-slate-500 font-mono">{part.partNo}</span>
                    )}
                    {part.note && <span className="block text-[10px] text-amber-300">{part.note}</span>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {part.quantity > 1 && (
                      <span className="font-mono text-[10px] font-bold text-sky-300 bg-sky-500/15 border border-sky-500/30 rounded px-1.5 py-0.5">
                        x{part.quantity}
                      </span>
                    )}
                    <span className="font-mono font-bold text-amber-400">฿{(part.price * (part.quantity || 1)).toLocaleString()}</span>
                    <button
                      onClick={() => onRemovePart(part.id)}
                      className="opacity-0 group-hover:opacity-100 max-sm:opacity-100 p-1 rounded hover:bg-red-500/20 text-slate-500 hover:text-red-400 transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Labor List */}
          {laborItems.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-purple-400 uppercase tracking-wider">
                <Wrench className="w-3 h-3" />
                ค่าแรง ({laborItems.length})
              </div>
              {laborItems.map((labor) => (
                <div key={labor.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-[var(--color-surface-2)] text-xs group">
                  <div className="flex-1 min-w-0">
                    <span className="text-[var(--color-text-primary)] font-medium truncate block">{labor.name}</span>
                    {labor.note && (
                      <span className="text-[10px] text-slate-500">{labor.note}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-purple-400">฿{labor.price.toLocaleString()}</span>
                    <button
                      onClick={() => onRemoveLabor(labor.id)}
                      className="opacity-0 group-hover:opacity-100 max-sm:opacity-100 p-1 rounded hover:bg-red-500/20 text-slate-500 hover:text-red-400 transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Add Buttons */}
          <div className="flex gap-1.5">
            <button
              onClick={() => { setShowAddPart(!showAddPart); setShowAddLabor(false); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 text-[11px] font-bold transition cursor-pointer border border-sky-500/30"
            >
              <ShoppingCart className="w-3 h-3" />
              เพิ่มอะไหล่
            </button>
            <button
              onClick={() => { setShowAddLabor(!showAddLabor); setShowAddPart(false); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 text-[11px] font-bold transition cursor-pointer border border-purple-500/30"
            >
              <Clock className="w-3 h-3" />
              เพิ่มค่าแรง
            </button>
            <button
              onClick={handleAutoFillParts}
              className="px-2.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-[11px] font-bold transition cursor-pointer border border-emerald-500/30 flex items-center justify-center gap-1"
              title="ดึงรายการอะไหล่แนะนำตามอาการและรุ่นรถลงงานซ่อมนี้อัตโนมัติ"
            >
              <Sparkles className="w-3 h-3 text-emerald-400" />
              <span>ดึงออโต้</span>
            </button>
          </div>

          {/* Add Part Form */}
          {showAddPart && (
            <div className="p-3 rounded-xl bg-[var(--color-surface-2)] border border-sky-500/30 space-y-2">
              <input
                type="text"
                placeholder="ชื่ออะไหล่"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-sky-500"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="รหัสอะไหล่"
                  value={partNo}
                  onChange={(e) => setPartNo(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-sky-500"
                />
                <input
                  type="number"
                  placeholder="ราคา (฿)"
                  value={partPrice}
                  onChange={(e) => setPartPrice(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex gap-2">
                <button onClick={handleAddPart} className="flex-1 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition cursor-pointer">
                  เพิ่ม
                </button>
                <button onClick={() => setShowAddPart(false)} className="px-3 py-1.5 rounded-lg bg-[var(--color-surface)] text-slate-400 text-xs font-bold transition cursor-pointer">
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          {/* Add Labor Form */}
          {showAddLabor && (
            <div className="p-3 rounded-xl bg-[var(--color-surface-2)] border border-purple-500/30 space-y-2">
              <input
                type="text"
                placeholder="รายการค่าแรง (เช่น ถอดประกอบเครื่อง)"
                value={laborName}
                onChange={(e) => setLaborName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="ราคา (฿)"
                  value={laborPrice}
                  onChange={(e) => setLaborPrice(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                />
                <input
                  type="text"
                  placeholder="หมายเหตุ (ไม่บังคับ)"
                  value={laborNote}
                  onChange={(e) => setLaborNote(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-purple-500"
                />
              </div>
              <div className="flex gap-2">
                <button onClick={handleAddLabor} className="flex-1 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition cursor-pointer">
                  เพิ่ม
                </button>
                <button onClick={() => setShowAddLabor(false)} className="px-3 py-1.5 rounded-lg bg-[var(--color-surface)] text-slate-400 text-xs font-bold transition cursor-pointer">
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          {/* Grand Total + Open Invoice */}
          {grandTotal > 0 && (
            <div className="pt-2.5 border-t border-[var(--color-border)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">รวมทั้งหมด:</span>
                <span className="font-bold font-mono text-amber-400 text-sm">฿{grandTotal.toLocaleString()}</span>
              </div>
              {onOpenInvoice && (
                <button
                  onClick={onOpenInvoice}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-emerald-900/30 active:scale-95"
                >
                  🧾 เปิดบิลจากข้อมูลนี้ ({partsUsed.length} อะไหล่ + {laborItems.length} ค่าแรง)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
