import React, { useState } from 'react';
import {
  Package,
  FileText,
  Wrench,
  Calendar,
  Sparkles,
  Layers,
  Activity,
  Users,
  PlusCircle,
  History,
  Camera
} from 'lucide-react';
import { InventoryItem, PendingSyncItem, ActiveJob } from '../types';
import { MOTORBOY_LOGO } from '../assets/logo';
import { SalesDashboard } from './SalesDashboard';

interface DashboardProps {
  inventoryItems: InventoryItem[];
  pendingItems: PendingSyncItem[];
  onOpenInvoice: () => void;
  onOpenInventory: () => void;
  onOpenMaintenance: () => void;
  onOpenPartInspector: () => void;
  onOpenSoundAnalyzer: () => void;
  onOpenPartsLibrary: () => void;
  onOpenVoiceCall: () => void;
  onOpenHandsFree: () => void;
  onOpenCalendar: () => void;
  onOpenToolMaintenance?: () => void;
  onOpenAuthModal?: (tab?: 'login' | 'access') => void;
  onNewCase?: () => void;
  onOpenCustomers?: () => void;
  onOpenHistory?: () => void;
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
  onOpenPartsLibrary,
  onOpenVoiceCall,
  onOpenHandsFree,
  onOpenCalendar,
  onOpenToolMaintenance,
  onOpenAuthModal,
  onNewCase,
  onOpenCustomers,
  onOpenHistory,
  activeCase,
  activeJob,
}) => {
  const lowStockItems = inventoryItems.filter((i) => i.stock <= i.minThreshold);
  const pendingSync = pendingItems.filter((i) => i.status === 'sync_pending');

  const totalStockValue = inventoryItems.reduce((acc, item) => acc + item.stock * item.sellPrice, 0);

  const [showFullMenu, setShowFullMenu] = useState(false);

  return (
    <div className="neo-enter p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full">
      {/* หัวหน้า: ชื่อหน้า + วันที่ (Neo Professional — ไม่มีแบนเนอร์สีจัด) */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <p className="nav-label">Dashboard</p>
          <h2 className="neo-heading text-2xl sm:text-3xl text-white leading-tight">ภาพรวมร้านวันนี้</h2>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={onOpenPartInspector}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm shadow-lg shadow-amber-500/20 transition cursor-pointer active:scale-95"
          >
            <Camera className="w-4 h-4" />
            <span>สแกนอะไหล่ด่วน</span>
          </button>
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
            {onNewCase && <button onClick={onNewCase} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><PlusCircle className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">เปิดเคสใหม่</div></button>}
            <button onClick={onOpenInvoice} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-emerald-500/50"><FileText className="w-5 h-5 text-emerald-400 mb-2" /><div className="font-bold text-sm text-white">สร้างบิล</div></button>
            {onOpenCustomers && <button onClick={onOpenCustomers} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-purple-500/50"><Users className="w-5 h-5 text-purple-400 mb-2" /><div className="font-bold text-sm text-white">ฐานข้อมูลลูกค้า</div></button>}
            {onOpenHistory && <button onClick={onOpenHistory} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-indigo-500/50"><History className="w-5 h-5 text-indigo-400 mb-2" /><div className="font-bold text-sm text-white">ประวัติงานซ่อม</div></button>}
            <button onClick={onOpenInventory} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-sky-500/50"><Package className="w-5 h-5 text-sky-400 mb-2" /><div className="font-bold text-sm text-white">คลังอะไหล่</div></button>
            <button onClick={onOpenPartInspector} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><Wrench className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">สแกนชิ้นส่วน</div></button>
            <button onClick={onOpenSoundAnalyzer} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-rose-500/50"><Activity className="w-5 h-5 text-rose-400 mb-2" /><div className="font-bold text-sm text-white">วิเคราะห์เสียง</div></button>
            <button onClick={onOpenPartsLibrary} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-amber-500/50"><Layers className="w-5 h-5 text-amber-400 mb-2" /><div className="font-bold text-sm text-white">ไดอะแกรม & ผังอะไหล่</div></button>
            <button onClick={onOpenMaintenance} className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-left transition hover:border-teal-500/50"><Calendar className="w-5 h-5 text-teal-400 mb-2" /><div className="font-bold text-sm text-white">เช็คระยะ</div></button>
          </div>
        )}
      </div>
    </div>
  );
};
