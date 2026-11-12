import { useThemeMode } from '../lib/themeMode';
import { TurboHero } from './turbo/TurboHero';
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
  History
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
  const isTurbo = useThemeMode() === 'turbo';

  return (
    <div className="turbo-stagger p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full">
      {/* Hero Zone: โหมดซิ่งใช้ Party Hero / โหมด Calm ใช้แบนเนอร์เดิม */}
      {isTurbo ? (
        <TurboHero />
      ) : (
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border border-slate-800 rounded-2xl p-5 sm:p-6 relative overflow-hidden shadow-xl">
        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold border border-amber-500/30">
            <Sparkles className="w-3.5 h-3.5" />
            <span>ระบบวิเคราะห์อัจฉริยะ บอย อะไหล่ยนต์ PRO</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">ยินดีต้อนรับสู่ศูนย์ซ่อมฯ</h2>
        </div>
      </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="turbo-lift bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">รายการอะไหล่</div>
          <div className="text-xl font-bold text-white">{inventoryItems.length}</div>
        </div>
        <div className="turbo-lift bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-slate-400 text-xs font-medium mb-1">อะไหล่ใกล้หมด</div>
          <div className={`text-xl font-bold ${lowStockItems.length > 0 ? 'text-amber-400' : 'text-slate-100'}`}>
            {lowStockItems.length}
          </div>
        </div>
      </div>

      {/* Recharts Sales Dashboard Section */}
      <SalesDashboard pendingItems={pendingItems} />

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
