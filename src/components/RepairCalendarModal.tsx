/**
 * ปฏิทินนัดหมายงานซ่อม (คิวงานของร้าน) — เก็บในเครื่องร้านเอง ไม่พึ่ง Google Calendar
 *
 * ทำอะไรได้บ้าง:
 *  - จดคิว: วัน/เวลา, ลูกค้า, เบอร์, ทะเบียน, รุ่นรถ, ประเภทนัด, หมายเหตุ
 *  - เห็นทันทีว่าอะไร "เลยนัด" (สีแดง) อะไร "วันนี้" (สีเหลือง)
 *  - โทรหาลูกค้าได้จากการ์ด (มือถือกดแล้วโทรออกเลย), ทำเสร็จ, เลื่อนนัด +1/+7 วัน, ยกเลิก, แก้ไข, ลบ
 *  - รับ prefill จาก AI: ช่างสั่ง "นัดคุณสมชายมารับรถพรุ่งนี้บ่ายสอง" → AI แนบการ์ด → ช่างกดยืนยัน → ฟอร์มถูกเติมมาให้เลย
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X, CalendarDays, Plus, Phone, CheckCircle2, XCircle, Trash2, Pencil,
  Clock, ChevronRight, AlertTriangle, Bike, User, FileText,
} from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import {
  APPOINTMENT_KIND_ICONS, APPOINTMENT_KIND_LABELS,
  createAppointment, deleteAppointment, formatThaiDate, getAppointmentStats,
  isOverdue, listAppointments, relativeDayLabel, thaiNowTime, thaiToday, updateAppointment,
  type AppointmentKind, type AppointmentStats,
} from '../services/appointmentService';
import type { RepairAppointmentRecord } from '../lib/db';

interface RepairCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** AI เสนอมาให้ (ผ่านการ์ดยืนยัน) — เติมฟอร์มให้ช่างตรวจก่อนบันทึก */
  prefill?: CalendarPrefill | null;
  onPrefillConsumed?: () => void;
}

export interface CalendarPrefill {
  date?: string;
  time?: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
  kind?: AppointmentKind;
  note?: string;
  source?: 'ai_confirmed' | 'manual';
}

type FilterKey = 'today' | 'upcoming' | 'all' | 'closed';

interface FormState {
  date: string;
  time: string;
  customerName: string;
  phone: string;
  licensePlate: string;
  bikeModel: string;
  kind: AppointmentKind;
  note: string;
}

const emptyForm = (): FormState => ({
  date: thaiToday(),
  time: '',
  customerName: '',
  phone: '',
  licensePlate: '',
  bikeModel: '',
  kind: 'drop_off',
  note: '',
});

const KINDS = Object.keys(APPOINTMENT_KIND_LABELS) as AppointmentKind[];

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'today', label: 'วันนี้ + ค้างนัด' },
  { key: 'upcoming', label: 'คิวที่จะถึง' },
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'closed', label: 'เสร็จ/ยกเลิก' },
];

const inputClass =
  'w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 transition';

export const RepairCalendarModal: React.FC<RepairCalendarModalProps> = ({
  isOpen, onClose, prefill, onPrefillConsumed,
}) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<RepairAppointmentRecord[]>([]);
  const [stats, setStats] = useState<AppointmentStats | null>(null);
  const [filter, setFilter] = useState<FilterKey>('today');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [isLoading, setIsLoading] = useState(false);
  // 'ai_confirmed' = ฟอร์มนี้ AI เตรียมมาให้ (โชว์ป้าย "AI เตรียมให้" และบันทึกที่มาไว้) — prefill prop จะถูกเคลียร์ทันทีที่เติมฟอร์มเสร็จ
  const [formSource, setFormSource] = useState<'ai_confirmed' | 'manual'>('manual');
  const [nowTick, setNowTick] = useState(() => thaiNowTime());

  const reload = useCallback(async () => {
    setIsLoading(true);
    try {
      const [all, s] = await Promise.all([listAppointments(500), getAppointmentStats()]);
      setItems(all);
      setStats(s);
    } catch (err) {
      console.warn('โหลดคิวงานไม่ได้:', err);
      showToast('⚠️ อ่านคิวงานจากเครื่องไม่ได้ ลองปิด-เปิดหน้าต่างนี้อีกครั้ง', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!isOpen) return;
    void reload();
    // นาฬิกาเดินทุก 30 วิ — ให้ป้าย "เลยนัด" อัปเดตเองระหว่างเปิดหน้าต่างค้างไว้
    const timer = setInterval(() => setNowTick(thaiNowTime()), 30_000);
    return () => clearInterval(timer);
  }, [isOpen, reload]);

  // รับ prefill จาก AI → เปิดฟอร์มให้เลย (ช่างยังต้องกดบันทึกเอง = ยืนยันสองชั้น)
  useEffect(() => {
    if (!isOpen || !prefill) return;
    setForm({
      ...emptyForm(),
      date: prefill.date || thaiToday(),
      time: prefill.time || '',
      customerName: prefill.customerName || '',
      phone: prefill.phone || '',
      licensePlate: prefill.licensePlate || '',
      bikeModel: prefill.bikeModel || '',
      kind: prefill.kind || 'drop_off',
      note: prefill.note || '',
    });
    setEditingId(null);
    setFormSource(prefill.source === 'manual' ? 'manual' : 'ai_confirmed');
    setIsFormOpen(true);
    onPrefillConsumed?.();
    showToast('📅 AI เตรียมคิวไว้ให้แล้ว ตรวจข้อมูลแล้วกด "บันทึกคิว" ได้เลยจ้า', 'info');
  }, [isOpen, prefill, onPrefillConsumed, showToast]);

  const visible = useMemo(() => {
    const today = thaiToday();
    void nowTick; // ให้คำนวณใหม่ทุกครั้งที่นาฬิกาขยับ
    const list = [...items].sort((a, b) => {
      const ka = `${a.date}T${a.time || '00:00'}`;
      const kb = `${b.date}T${b.time || '00:00'}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    if (filter === 'today') {
      return list.filter((a) => a.status === 'scheduled' && (a.date === today || isOverdue(a)));
    }
    if (filter === 'upcoming') return list.filter((a) => a.status === 'scheduled' && a.date >= today);
    if (filter === 'closed') return list.filter((a) => a.status !== 'scheduled');
    return list;
  }, [items, filter, nowTick]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async () => {
    if (!form.customerName.trim()) {
      showToast('⚠️ ใส่ชื่อลูกค้าก่อนจ้า (หรือพิมพ์ "ลูกค้าหน้าร้าน" ก็ได้)', 'warning');
      return;
    }
    if (editingId) {
      await updateAppointment(editingId, {
        date: form.date,
        time: form.time,
        customerName: form.customerName.trim(),
        phone: form.phone.trim() || undefined,
        licensePlate: form.licensePlate.trim() || undefined,
        bikeModel: form.bikeModel.trim() || undefined,
        kind: form.kind,
        note: form.note.trim() || undefined,
      });
      showToast('✏️ แก้ไขคิวเรียบร้อยแล้ว', 'success');
    } else {
      await createAppointment({ ...form, source: formSource });
      showToast(`✅ บันทึกคิว${APPOINTMENT_KIND_LABELS[form.kind]} ${formatThaiDate(form.date)}${form.time ? ` เวลา ${form.time} น.` : ''} แล้ว`, 'success');
    }
    setForm(emptyForm());
    setEditingId(null);
    setFormSource('manual');
    setIsFormOpen(false);
    await reload();
  };

  const startEdit = (a: RepairAppointmentRecord) => {
    setEditingId(a.id);
    setFormSource(a.source === 'ai_confirmed' ? 'ai_confirmed' : 'manual');
    setForm({
      date: a.date,
      time: a.time,
      customerName: a.customerName,
      phone: a.phone || '',
      licensePlate: a.licensePlate || '',
      bikeModel: a.bikeModel || '',
      kind: a.kind,
      note: a.note || '',
    });
    setIsFormOpen(true);
  };

  const markDone = async (a: RepairAppointmentRecord) => {
    await updateAppointment(a.id, { status: 'done', completedAt: new Date().toISOString() });
    showToast(`🎉 งานของ ${a.customerName} เสร็จแล้ว — อย่าลืมออกบิลให้ครบนะจ้า`, 'success');
    await reload();
  };

  const postpone = async (a: RepairAppointmentRecord, days: number) => {
    const target = thaiToday(0);
    // เลื่อนจากวันนัดเดิม ไม่ใช่จากวันนี้ (กันคิวโดดไปข้างหน้าเกินตั้งใจ)
    const [y, m, d] = a.date.split('-').map(Number);
    const base = new Date(Date.UTC(y || new Date().getFullYear(), (m || 1) - 1, d || 1));
    base.setUTCDate(base.getUTCDate() + days);
    const next = base.toISOString().slice(0, 10);
    await updateAppointment(a.id, { date: next < target ? target : next, status: 'scheduled' });
    showToast(`🗓️ เลื่อนคิวของ ${a.customerName} ไปเป็น ${formatThaiDate(next < target ? target : next)} แล้ว`, 'info');
    await reload();
  };

  const cancel = async (a: RepairAppointmentRecord) => {
    await updateAppointment(a.id, { status: 'cancelled' });
    showToast(`🚫 ยกเลิกคิวของ ${a.customerName} แล้ว (ยังดูย้อนหลังได้ในแท็บ "เสร็จ/ยกเลิก")`, 'info');
    await reload();
  };

  const remove = async (a: RepairAppointmentRecord) => {
    await deleteAppointment(a.id);
    showToast('🗑️ ลบคิวออกจากรายการแล้ว', 'info');
    await reload();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden neo-enter">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/25 shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base text-white truncate">ปฏิทินนัดหมายงานซ่อม</h3>
              <p className="text-xs text-slate-400 truncate">เวลาปัจจุบัน {nowTick} น.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm());
                setFormSource('manual');
                setIsFormOpen((v) => !v);
              }}
              className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-md"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">จดคิวใหม่</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* สรุปยอด */}
        <div className="px-4 pt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <StatChip label="วันนี้" value={stats?.today ?? 0} tone="amber" icon={<Clock className="w-3.5 h-3.5" />} />
          <StatChip label="ค้างนัด" value={stats?.overdue ?? 0} tone="rose" icon={<AlertTriangle className="w-3.5 h-3.5" />} />
          <StatChip label="7 วันข้างหน้า" value={stats?.next7Days ?? 0} tone="sky" icon={<ChevronRight className="w-3.5 h-3.5" />} />
          <StatChip label="เสร็จ (7 วัน)" value={stats?.doneThisWeek ?? 0} tone="emerald" icon={<CheckCircle2 className="w-3.5 h-3.5" />} />
        </div>

        {/* ตัวกรอง */}
        <div className="px-4 pt-3 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition cursor-pointer border ${
                filter === f.key
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:border-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* ฟอร์มจดคิว */}
        {isFormOpen && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-slate-800/50 border border-slate-700">
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                {editingId ? 'แก้ไขคิวเดิม' : formSource === 'ai_confirmed' ? 'คิวที่ AI เตรียมให้ — ตรวจก่อนบันทึก' : 'จดคิวใหม่'}
              </h4>
              <button
                onClick={() => { setIsFormOpen(false); setEditingId(null); }}
                className="text-[11px] text-slate-400 hover:text-white transition cursor-pointer"
              >
                ปิดฟอร์ม
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="col-span-1">
                <span className="text-[10px] text-slate-400 font-semibold">วันที่นัด</span>
                <input type="date" value={form.date} onChange={(e) => setField('date', e.target.value)} className={inputClass} />
              </label>
              <label className="col-span-1">
                <span className="text-[10px] text-slate-400 font-semibold">เวลา (ไม่บังคับ)</span>
                <input type="time" value={form.time} onChange={(e) => setField('time', e.target.value)} className={inputClass} />
              </label>
              <label className="col-span-2 sm:col-span-2">
                <span className="text-[10px] text-slate-400 font-semibold">ชื่อลูกค้า *</span>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={form.customerName}
                    onChange={(e) => setField('customerName', e.target.value)}
                    placeholder="เช่น สมชาย ใจดี"
                    className={`${inputClass} pl-8`}
                  />
                </div>
              </label>
              <label className="col-span-1">
                <span className="text-[10px] text-slate-400 font-semibold">เบอร์โทร</span>
                <input value={form.phone} onChange={(e) => setField('phone', e.target.value)} placeholder="08x-xxx-xxxx" className={inputClass} />
              </label>
              <label className="col-span-1">
                <span className="text-[10px] text-slate-400 font-semibold">ทะเบียนรถ</span>
                <input value={form.licensePlate} onChange={(e) => setField('licensePlate', e.target.value)} placeholder="1กข 1234" className={inputClass} />
              </label>
              <label className="col-span-2">
                <span className="text-[10px] text-slate-400 font-semibold">รุ่นรถ</span>
                <div className="relative">
                  <Bike className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={form.bikeModel} onChange={(e) => setField('bikeModel', e.target.value)} placeholder="เช่น Honda Wave 110i" className={`${inputClass} pl-8`} />
                </div>
              </label>
            </div>

            <div className="mt-2.5">
              <span className="text-[10px] text-slate-400 font-semibold">ประเภทนัด</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {KINDS.map((k) => (
                  <button
                    key={k}
                    onClick={() => setField('kind', k)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                      form.kind === k
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/45'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-600'
                    }`}
                  >
                    {APPOINTMENT_KIND_ICONS[k]} {APPOINTMENT_KIND_LABELS[k]}
                  </button>
                ))}
              </div>
            </div>

            <label className="block mt-2.5">
              <span className="text-[10px] text-slate-400 font-semibold">หมายเหตุ / งานที่ต้องทำ</span>
              <textarea
                value={form.note}
                onChange={(e) => setField('note', e.target.value)}
                rows={2}
                placeholder="เช่น รออะไหล่ผ้าเบรกมาส่งช่วงบ่าย / นัดส่งรถหลังเปลี่ยนน้ำมันเครื่อง"
                className={`${inputClass} resize-none`}
              />
            </label>

            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={handleSubmit}
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition cursor-pointer shadow-md flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {editingId ? 'บันทึกการแก้ไข' : 'บันทึกคิว'}
              </button>
              <button
                onClick={() => { setForm(emptyForm()); setEditingId(null); setFormSource('manual'); }}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
              >
                ล้างฟอร์ม
              </button>
            </div>
          </div>
        )}

        {/* รายการคิว */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
          {isLoading && items.length === 0 && (
            <p className="text-xs text-slate-400 text-center py-8">กำลังอ่านคิวงานจากเครื่อง...</p>
          )}

          {!isLoading && visible.length === 0 && (
            <div className="text-center py-10 px-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800/70 border border-slate-700 flex items-center justify-center mb-3">
                <CalendarDays className="w-6 h-6 text-slate-500" />
              </div>
              <p className="text-sm font-bold text-slate-200">
                {filter === 'today' ? 'วันนี้ยังไม่มีคิวค้าง' : filter === 'closed' ? 'ยังไม่มีงานที่ปิดแล้ว' : 'ยังไม่มีคิวในมุมมองนี้'}
              </p>
            </div>
          )}

          {visible.map((a) => {
            const overdue = isOverdue(a);
            const isToday = a.date === thaiToday();
            const tone =
              a.status === 'done'
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : a.status === 'cancelled'
                ? 'border-slate-700 bg-slate-800/30 opacity-70'
                : overdue
                ? 'border-rose-500/45 bg-rose-500/8'
                : isToday
                ? 'border-amber-500/40 bg-amber-500/6'
                : 'border-slate-700 bg-slate-800/40';
            return (
              <div key={a.id} className={`p-3 rounded-xl border ${tone}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-black text-white tabular-nums">
                        {a.time ? `${a.time} น.` : 'ไม่ระบุเวลา'}
                      </span>
                      <span className="text-[10px] text-slate-400">•</span>
                      <span className="text-[11px] font-bold text-slate-200">{formatThaiDate(a.date)}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold border ${
                        overdue
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : isToday && a.status === 'scheduled'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-slate-700/40 text-slate-300 border-slate-600/50'
                      }`}>
                        {a.status === 'done' ? 'เสร็จแล้ว' : a.status === 'cancelled' ? 'ยกเลิก' : overdue ? 'เลยนัด' : relativeDayLabel(a.date)}
                      </span>
                      {a.source === 'ai_confirmed' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold">
                          AI เตรียมให้
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-white mt-1 truncate">
                      {APPOINTMENT_KIND_ICONS[a.kind]} {a.customerName}
                      <span className="text-[11px] font-semibold text-slate-400 ml-1.5">
                        {APPOINTMENT_KIND_LABELS[a.kind]}
                      </span>
                    </p>
                    {(a.bikeModel || a.licensePlate) && (
                      <p className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        {a.bikeModel && <span className="flex items-center gap-1"><Bike className="w-3 h-3 text-slate-500" />{a.bikeModel}</span>}
                        {a.licensePlate && <span className="font-mono text-amber-300/90">{a.licensePlate}</span>}
                      </p>
                    )}
                    {a.note && (
                      <div className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                        <p className="text-sm font-semibold leading-snug text-amber-100">
                          <span className="text-amber-300 font-extrabold">หมายเหตุ:</span> {a.note}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* ปุ่มจัดการ */}
                <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                  {a.phone && (
                    <a
                      href={`tel:${a.phone.replace(/[^0-9+]/g, '')}`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-[11px] font-bold text-emerald-300 hover:border-emerald-500/50 transition flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" /> {a.phone}
                    </a>
                  )}
                  {a.status === 'scheduled' && (
                    <>
                      <ActionBtn onClick={() => markDone(a)} tone="emerald" icon={<CheckCircle2 className="w-3 h-3" />} label="เสร็จแล้ว" />
                      <ActionBtn onClick={() => postpone(a, 1)} tone="slate" icon={<Clock className="w-3 h-3" />} label="เลื่อน +1 วัน" />
                      <ActionBtn onClick={() => postpone(a, 7)} tone="slate" icon={<CalendarDays className="w-3 h-3" />} label="+7 วัน" />
                      <ActionBtn onClick={() => cancel(a)} tone="rose" icon={<XCircle className="w-3 h-3" />} label="ยกเลิก" />
                    </>
                  )}
                  {a.status !== 'scheduled' && (
                    <ActionBtn
                      onClick={async () => { await updateAppointment(a.id, { status: 'scheduled' }); showToast('↩️ เปิดคิวกลับมาเป็น "นัดไว้" แล้ว', 'info'); await reload(); }}
                      tone="sky"
                      icon={<Clock className="w-3 h-3" />}
                      label="เปิดคิวกลับมา"
                    />
                  )}
                  <ActionBtn onClick={() => startEdit(a)} tone="slate" icon={<Pencil className="w-3 h-3" />} label="แก้ไข" />
                  <ActionBtn onClick={() => remove(a)} tone="rose" icon={<Trash2 className="w-3 h-3" />} label="ลบ" />
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-black/20 flex items-center justify-between gap-2 text-xs sm:text-sm text-amber-100">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            คิวงานมีชื่อ/เบอร์ลูกค้า — เก็บในเครื่องร้านเท่านั้น ไม่ถูกส่งขึ้นคลาวด์
          </span>
          <span className="tabular-nums shrink-0">ทั้งหมด {stats?.total ?? items.length} คิว</span>
        </div>
      </div>
    </div>
  );
};

function StatChip({ label, value, tone, icon }: { label: string; value: number; tone: 'amber' | 'rose' | 'sky' | 'emerald'; icon: React.ReactNode }) {
  const tones: Record<string, string> = {
    amber: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
    rose: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
    sky: 'bg-sky-500/10 border-sky-500/30 text-sky-300',
    emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
  };
  return (
    <div className={`px-2.5 py-2 rounded-xl border ${tones[tone]} flex items-center justify-between gap-2`}>
      <span className="text-[10px] font-bold flex items-center gap-1 truncate">
        {icon} {label}
      </span>
      <span className="text-sm font-black tabular-nums">{value}</span>
    </div>
  );
}

function ActionBtn({ onClick, tone, icon, label }: { onClick: () => void; tone: 'slate' | 'emerald' | 'rose' | 'sky'; icon: React.ReactNode; label: string }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-900/70 border-slate-700 text-slate-300 hover:border-slate-500',
    emerald: 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300 hover:border-emerald-400',
    rose: 'bg-rose-500/10 border-rose-500/35 text-rose-300 hover:border-rose-400',
    sky: 'bg-sky-500/10 border-sky-500/35 text-sky-300 hover:border-sky-400',
  };
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${tones[tone]}`}
    >
      {icon} {label}
    </button>
  );
}
