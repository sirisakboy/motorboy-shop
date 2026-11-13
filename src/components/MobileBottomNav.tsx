import React from 'react';
import { MessageSquare, LayoutDashboard, Package, PhoneCall, Settings } from 'lucide-react';

interface MobileBottomNavProps {
  activeTab: string;
  onNavigate: (tab: string) => void;
  lowStockCount: number;
  onOpenVoiceCall: () => void;
  onOpenHandsFree: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onNavigate,
  lowStockCount,
  onOpenVoiceCall,
}) => {
  return (
    <nav className="lg:hidden h-14 border-t border-slate-800 bg-slate-900/95 backdrop-blur-md flex items-center justify-around px-2 z-30 shrink-0">
      <button
        onClick={() => onNavigate('chat')}
        className={`flex flex-col items-center justify-center gap-1 w-16 py-1 transition cursor-pointer ${
          activeTab === 'chat' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <MessageSquare className="w-4 h-4" />
        <span className="text-[10px]">ผู้ช่วย AI</span>
      </button>

      <button
        onClick={() => onNavigate('dashboard')}
        className={`flex flex-col items-center justify-center gap-1 w-16 py-1 transition cursor-pointer ${
          activeTab === 'dashboard' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <LayoutDashboard className="w-4 h-4" />
        <span className="text-[10px]">หน้าร้าน</span>
      </button>

      {/* Center Action Button: Call AI */}
      <button
        onClick={onOpenVoiceCall}
        className="-mt-5 w-12 h-12 rounded-full bg-gradient-to-tr from-amber-500 to-amber-600 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/25 border-2 border-slate-900 transition hover:scale-105 cursor-pointer"
        title="โทรสายด่วน AI"
      >
        <PhoneCall className="w-5 h-5" />
      </button>

      <button
        onClick={() => onNavigate('inventory')}
        className="relative flex flex-col items-center justify-center gap-1 w-16 py-1 text-slate-400 hover:text-slate-200 transition cursor-pointer"
      >
        <Package className="w-4 h-4" />
        <span className="text-[10px]">คลังอะไหล่</span>
        {lowStockCount > 0 && (
          <span className="absolute top-1 right-3 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-slate-900" />
        )}
      </button>

      <button
        onClick={() => onNavigate('settings')}
        className="flex flex-col items-center justify-center gap-1 w-16 py-1 text-slate-400 hover:text-slate-200 transition cursor-pointer"
      >
        <Settings className="w-4 h-4" />
        <span className="text-[10px]">ตั้งค่า</span>
      </button>
    </nav>
  );
};
