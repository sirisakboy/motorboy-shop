import React, { useCallback, useEffect, useState } from 'react';
import {
  Package,
  FileText,
  Wrench,
  Calendar,
  Sparkles,
  Layers,
  Activity,
  Users,
  History,
  Camera,
  Bluetooth,
  CalendarDays,
  PhoneCall,
} from 'lucide-react';
import { InventoryItem, PendingSyncItem, ActiveJob } from '../types';
import { MOTORBOY_LOGO } from '../assets/logo';
import { SalesDashboard } from './SalesDashboard';
import {
  APPOINTMENT_KIND_ICONS,
  formatThaiDate,
  getAppointmentStats,
  listUpcoming,
  relativeDayLabel,
  type AppointmentStats,
} from '../services/appointmentService';
import type { RepairAppointmentRecord } from '../lib/db';

interface DashboardProps {
  inventoryItems: InventoryItem[];
  pendingItems: PendingSyncItem[];
  onOpenInvoice: () => void;
  onOpenInventory: () => void;
  onOpenMaintenance: () => void;
  onOpenPartInspector: () => void;
  onOpenSoundAnalyzer: () => void;
  onOpenObdScanner?: () => void;
  onOpenPartsLibrary: () => void;
  onOpenVoiceCall: () => void;
  onOpenHandsFree: () => void;
  onOpenToolMaintenance?: () => void;
  onOpenCustomers?: () => void;
  onOpenHistory?: () => void;
  /** เปิดปฏิทินนัดหมายงานซ่อม (คิวงานเก็บในเครื่องร้าน — ไม่ผูกกับ Google Calendar แล้ว) */
  onOpenCalendar?: () => void;
  activeCase?: string;
  activeJob?: ActiveJob | null;
}

export const Dashboard: React.FC<DashboardProps> = ({
  inventoryItems,
  pendingItems,
  onOpenInvoice,
  onOpenInventory,
  onOpenMaintenance,
  onOpenPartInspector,
  onOpenSoundAnalyzer,
  onOpenObdScanner,
  onOpenPartsLibrary,
  onOpenVoiceCall,
  onOpenHandsFree,
  onOpenToolMaintenance,
  onOpenCustomers,
  onOpenHistory,
  onOpenCalendar,
  activeCase,
  activeJob,
}) => {
  const lowStockItems = inventoryItems.filter((i) => i.stock <= i.minThreshold);
  const pendingSync = pendingItems.filter((i) => i.status === 'sync_pending');

  const totalStockValue = inventoryItems.reduce((acc, item) => acc + item.stock * item.sellPrice, 0);

  const [showFullMenu, setShowFullMenu] = useState(false);

  // คิวนัดหมายงานซ่อมของร้าน (IndexedDB ในเครื่อง) — แสดงบนแดชบอร์ดให้ช่างเห็นงานค้างก่อนเริ่มวัน
  const [aptStats, setAptStats] = useState<AppointmentStats | null>(null);
  const [aptNext, setAptNext] = useState<RepairAppointmentRecord[]>([]);

  const loadAppointments = useCallback(async () => {
    try {
      const [stats, upcoming] = await Promise.all([getAppointmentStats(), listUpcoming()]);
      setAptStats(stats);
      setAptNext(upcoming.slice(0, 3));
    } catch {
      // IndexedDB/localStorage ไม่พร้อม — ซ่อนการ์ดดีกว่าโชว์ตัวเลขผิด
      setAptStats(null);
      setAptNext([]);
    }
  }, []);

  useEffect(() => {
    void loadAppointments();
    const timer = setInterval(() => { void loadAppointments(); }, 60_000);
    return () => clearInterval(timer);
  }, [loadAppointments]);

  // ปิดหน้าต่างปฏิทินแล้วดึงข้อมูลใหม่ทันที (App เด้ง activeCase/activeJob มาให้ไม่ได้ จึงใช้ visibility เป็นตัวช่วยเสริม)
  useEffect(() => {
    const onFocus = () => { void loadAppointments(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [loadAppointments]);

  return (
    <div className="neo-enter p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full">
      {/* หัวหน้า: ชื่อหน้า + วันที่ (Neo Professional — ไม่มีแบนเนอร์สีจัด) */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="neo-heading text-2xl sm:text-3xl text-white leading-tight">ภาพรวมร้านวันนี้</h2>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {/* ปุ่ม "สแกนอะไหล่ด่วน" ถอดออกจากการ์ดนี้แล้ว — หัวจอมีปุ่มสแกนอยู่แล้วปุ่มเดียวทุกหน้า
              (กติกาหนึ่งการกระทำ = ปุ่มเดียวต่อจอ: เดิมจอแดชบอร์ดเห็นปุ่มสแกน 2 ปุ่มพร้อมกัน)
              ทางเข้าอื่นยังครบในเมนู → ตรวจสอบสภาพอะไหล่ */}
          <span className="neo-num text-xs text-slate-400">
            {new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">รายการอะไหล่</div>
          <div className="text-xl font-bold text-white tabular-nums">{inventoryItems.length}</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">อะไหล่ใกล้หมด</div>
          <div className={`text-xl font-bold tabular-nums ${lowStockItems.length > 0 ? 'text-amber-400' : 'text-slate-100'}`}>
            {lowStockItems.length}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">มูลค่าสต็อกหน้าร้าน</div>
          <div className="text-xl font-bold text-cyan-300 tabular-nums">฿{totalStockValue.toLocaleString()}</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">รอซิงค์ขึ้นคลาวด์</div>
          <div className={`text-xl font-bold tabular-nums ${pendingSync.length > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
            {pendingSync.length}
          </div>
        </div>
      </div>

      {/* Recharts Sales Dashboard Section */}
      <SalesDashboard pendingItems={pendingItems} onOpenInvoice={onOpenInvoice} />

      {/* คิวนัดหมายงานซ่อมวันนี้ (เครื่องร้านเก็บเอง — ไม่ซิงค์ชื่อ/เบอร์ลูกค้าขึ้นคลาวด์) */}
      {onOpenCalendar && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-amber-400" />
              <div>
                <div className="font-bold text-sm text-white">คิวงานนัดหมาย</div>
                <div className="text-[11px] text-slate-500">เก็บข้อมูลในเครื่องร้าน</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenCalendar}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer active:scale-95"
            >
              <CalendarDays className="w-4 h-4" />
              <span>เปิดปฏิทินนัดหมาย</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
            <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-3">
              <div className="text-slate-400 text-[11px] font-medium mb-1">วันนี้</div>
              <div className="text-lg font-bold text-white tabular-nums">{aptStats?.today ?? '-'}</div>
            </div>
            <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-3">
              <div className="text-slate-400 text-[11px] font-medium mb-1">เลยนัดยังไม่ปิดงาน</div>
              <div className={`text-lg font-bold tabular-nums ${(aptStats?.overdue ?? 0) > 0 ? 'text-yellow-400' : 'text-slate-100'}`}>
                {aptStats?.overdue ?? '-'}
              </div>
            </div>
            <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-3">
              <div className="text-slate-400 text-[11px] font-medium mb-1">7 วันข้างหน้า</div>
              <div className="text-lg font-bold text-cyan-300 tabular-nums">{aptStats?.next7Days ?? '-'}</div>
            </div>
          </div>

          {aptNext.length > 0 && (
            <ul className="space-y-2">
              {aptNext.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 bg-slate-950/40 border border-slate-800 rounded-lg px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      <span className="mr-1">{APPOINTMENT_KIND_ICONS[a.kind] || '📌'}</span>
                      {a.customerName || 'ลูกค้าหน้าร้าน'}
                      {a.bikeModel ? <span className="text-slate-400 font-medium"> · {a.bikeModel}</span> : null}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {formatThaiDate(a.date)}{a.time ? ` เวลา ${a.time} น.` : ' (ยังไม่ระบุเวลา)'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-bold whitespace-nowrap ${relativeDayLabel(a.date).startsWith('เลยนัด') ? 'text-yellow-400' : 'text-slate-400'}`}>
                      {relativeDayLabel(a.date)}
                    </span>
                    {a.phone && (
                      <a
                        href={`tel:${a.phone}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 text-[11px] text-slate-300 hover:text-white hover:border-amber-500/50 transition"
                      >
                        <PhoneCall className="w-3 h-3" />
                        <span>โทร</span>
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {aptStats && aptStats.total === 0 && (
            <p className="text-[11px] text-slate-500">ยังไม่มีคิวนัด</p>
          )}
        </div>
      )}

      {/* Collapsible Action Grid */}
      <div className="space-y-3">
        <button
          onClick={() => setShowFullMenu(!showFullMenu)}
          className="flex items-center justify-between w-full p-4 bg-slate-900 border border-slate-800 rounded-xl text-sm font-bold text-slate-300 hover:text-white transition"
        >
          <span>เครื่องมือจัดการงานซ่อม</span>
          <span>{showFullMenu ? '▼' : '▶'}</span>
        </button>
        
        {showFullMenu && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 animate-in fade-in slide-in-from-top-2">
            {/* ปุ่ม "เปิดเคสใหม่" ย้ายไปอยู่ป้าย "เคสที่กำลังตรวจเช็ค" ด้านบนสุดของทุกจอแล้ว (มติลูกพี่ 2026-11-30)
                เพราะของเดิมซ่อนอยู่ในเมนูที่ต้องกดกางก่อน — ป้ายนั้นกดเปิดเคส+เลือกรุ่นรถได้ทันทีและเห็นตลอดเวลา */}
            <button onClick={onOpenInvoice} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-emerald-500/50"><FileText className="w-5 h-5 text-emerald-400 mb-2" /><div className="font-bold text-sm text-white">สร้างบิล</div></button>
            {onOpenCustomers && <button onClick={onOpenCustomers} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-purple-500/50"><Users className="w-5 h-5 text-purple-400 mb-2" /><div className="font-bold text-sm text-white">ฐานข้อมูลลูกค้า</div></button>}
            {onOpenHistory && <button onClick={onOpenHistory} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-indigo-500/50"><History className="w-5 h-5 text-indigo-400 mb-2" /><div className="font-bold text-sm text-white">ประวัติงานซ่อม</div></button>}
            <button onClick={onOpenInventory} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-sky-500/50"><Package className="w-5 h-5 text-sky-400 mb-2" /><div className="font-bold text-sm text-white">คลังอะไหล่</div></button>
            {onOpenObdScanner && <button onClick={onOpenObdScanner} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-cyan-400/50"><Bluetooth className="w-5 h-5 text-cyan-300 mb-2" /><div className="font-bold text-sm text-white">สแกน ECU · OBD-II</div><div className="text-[10px] text-slate-500 mt-1">BLE · DTC · ประวัติรถ</div></button>}
            <button onClick={onOpenPartInspector} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><Wrench className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">สแกนชิ้นส่วน</div></button>
            <button onClick={onOpenSoundAnalyzer} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-rose-500/50"><Activity className="w-5 h-5 text-rose-400 mb-2" /><div className="font-bold text-sm text-white">บันทึก/ฟังเสียง</div></button>
            <button onClick={onOpenPartsLibrary} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><Layers className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">ไดอะแกรม & ผังอะไหล่</div></button>
            <button onClick={onOpenMaintenance} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-teal-500/50"><Calendar className="w-5 h-5 text-teal-400 mb-2" /><div className="font-bold text-sm text-white">เช็คระยะ</div></button>
            {onOpenCalendar && <button onClick={onOpenCalendar} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><CalendarDays className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">ปฏิทินนัดคิวงาน</div></button>}
          </div>
        )}
      </div>
    </div>
  );
};
