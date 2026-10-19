import React, { useState, useEffect } from 'react';
import { MOTORBOY_LOGO } from '../assets/logo';
import { 
  Wrench, 
  Menu, 
  X, 
  PlusCircle, 
  Package, 
  Users, 
  FileText, 
  History, 
  Cloud, 
  CloudOff, 
  Settings, 
  RotateCw, 
  HardDrive, 
  Calendar, 
  PhoneCall, 
  Mic, 
  LayoutDashboard,
  ShieldCheck,
  Zap,
  Sparkles,
  Search,
  KeyRound,
  Shield,
  Activity,
  Sliders,
  Volume2,
  Camera,
  Layers
} from 'lucide-react';
import { InventoryItem, PendingSyncItem, ActiveJob } from '../types';
import { authService } from '../services/authService';
import { AuthUser } from '../types/auth';

interface GarageLayoutProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onCloseSidebar: () => void;
  onNewCase: () => void;
  onQuickAsk: (prompt: string) => void;
  onOpenInventory: () => void;
  onOpenCustomers: () => void;
  onOpenHistory: () => void;
  onOpenInvoice: () => void;
  onOpenDrive: () => void;
  onOpenMaintenance: () => void;
  onOpenDashboard: () => void;
  onOpenSettings: () => void;
  onOpenSyncModal: () => void;
  onSyncAll: () => void;
  activeCase: string;
  setActiveCase: (c: string) => void;
  activeJob?: ActiveJob | null;
  isOnline: boolean;
  lowStockCount: number;
  inventoryItems: InventoryItem[];
  pendingItems: PendingSyncItem[];
  onOpenVoiceCall: () => void;
  onOpenHandsFree: () => void;
  onOpenToolMaintenance?: () => void;
  onOpenValveSpecs?: () => void;
  onOpenWiringDiagram?: () => void;
  onOpenSoundAnalyzer?: () => void;
  onOpenPartInspector?: () => void;
  onOpenPartsLibrary?: () => void;
  onOpenAuthModal?: (tab?: 'login' | 'access') => void;
  onOpenGoogleContacts?: () => void;
  children: React.ReactNode;
}

export const GarageLayout: React.FC<GarageLayoutProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  onCloseSidebar,
  onNewCase,
  onQuickAsk,
  onOpenInventory,
  onOpenCustomers,
  onOpenHistory,
  onOpenInvoice,
  onOpenDrive,
  onOpenMaintenance,
  onOpenDashboard,
  onOpenSettings,
  onOpenSyncModal,
  onSyncAll,
  activeCase,
  setActiveCase,
  activeJob,
  isOnline,
  lowStockCount,
  pendingItems,
  onOpenVoiceCall,
  onOpenHandsFree,
  onOpenToolMaintenance,
  onOpenValveSpecs,
  onOpenWiringDiagram,
  onOpenSoundAnalyzer,
  onOpenPartInspector,
  onOpenPartsLibrary,
  onOpenAuthModal,
  onOpenGoogleContacts,
  children,
}) => {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(authService.getCurrentUser());
  const [openSections, setOpenSections] = useState({ ops: true, tools: true, modes: false });

  const NavButton = ({ onClick, icon: Icon, label, className = "", badge }: { onClick: () => void, icon: any, label: string, className?: string, badge?: string }) => (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition text-left cursor-pointer ${className}`}
    >
      <div className="flex items-center gap-3">
        {typeof Icon === 'function' ? <Icon /> : <Icon className="w-4 h-4" />}
        <span>{label}</span>
      </div>
      {badge && (
        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30">
          {badge}
        </span>
      )}
    </button>
  );

  useEffect(() => {
    const unsub = authService.subscribeUser(setCurrentUser);
    return () => unsub();
  }, []);

  const pendingCount = pendingItems.filter((i) => i.status === 'sync_pending').length;

  const popularModels = [
    '',
    'Honda Wave 110i',
    'Honda Wave 125i',
    'Honda PCX 160',
    'Honda Click 160',
    'Honda Scoopy-i',
    'Yamaha Grand Filano',
    'Yamaha NMAX 155',
    'Yamaha Aerox 155',
    'E-Bike / จักรยานไฟฟ้า',
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans">
      {/* Mobile Drawer Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseSidebar}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-72 bg-slate-900/95 border-r border-slate-800 flex flex-col transition-transform duration-300 ease-in-out ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 border border-amber-500/40 shadow-lg shadow-amber-500/20 shrink-0">
              <img
                src={MOTORBOY_LOGO}
                alt="บอย อะไหล่ยนต์"
                className="w-full h-full object-cover animate-brand-logo"
                referrerPolicy="no-referrer"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-base tracking-tight text-white">บอย อะไหล่ยนต์</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold border border-amber-500/30">PRO</span>
              </div>
              <p className="text-xs text-slate-400">ช่างบอย หนองตาไก้ AI Assist</p>
            </div>
          </div>
          <button
            onClick={onCloseSidebar}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Button: New Case */}
        <div className="p-3">
          <button
            onClick={() => {
              onNewCase();
              onCloseSidebar();
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-xl shadow-md shadow-amber-500/10 transition cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>เปิดเคสซ่อมใหม่</span>
          </button>
        </div>

        {/* Model Selector Case */}
        <div className="px-3 pb-2">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 block">
            เลือกรุ่นรถที่กำลังตรวจเช็ค
          </label>
          <select
            value={activeCase}
            onChange={(e) => setActiveCase(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 text-amber-300 text-xs font-semibold rounded-lg px-2.5 py-2 focus:outline-none focus:border-amber-500 cursor-pointer"
          >
            {popularModels.map((m) => (
              <option key={m} value={m} className="bg-slate-900 text-slate-100">
                {m === '' ? '-- (ว่าง / ยังไม่เลือกรุ่น) --' : m}
              </option>
            ))}
          </select>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 space-y-4 py-4 text-sm">
          {/* Main Operations */}
          <div className="space-y-1">
            <button
              onClick={() => setOpenSections(prev => ({ ...prev, ops: !prev.ops }))}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300"
            >
              <span>ระบบงานซ่อม & ลูกค้า</span>
              <span className="text-[10px]">{openSections.ops ? '▼' : '▶'}</span>
            </button>
            {openSections.ops && (
              <div className="space-y-0.5 animate-in fade-in slide-in-from-top-2">
                <NavButton onClick={() => { onOpenDashboard(); onCloseSidebar(); }} icon={LayoutDashboard} label="แดชบอร์ดสรุปงานร้าน" />
                <NavButton onClick={() => { onOpenInventory(); onCloseSidebar(); }} icon={Package} label="คลังอะไหล่ & เช็คสต็อก" badge={lowStockCount > 0 ? `${lowStockCount} เตือน` : undefined} />
                <NavButton onClick={() => { onOpenInvoice(); onCloseSidebar(); }} icon={FileText} label="สร้างบิล & ประเมินราคา" />
                <NavButton onClick={() => { onOpenCustomers(); onCloseSidebar(); }} icon={Users} label="ฐานข้อมูลลูกค้า" />
                <NavButton onClick={() => { onOpenGoogleContacts?.(); onCloseSidebar(); }} icon={() => <svg className="w-4 h-4 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z" /></svg>} label="Google Contacts" />
                <NavButton onClick={() => { onOpenHistory(); onCloseSidebar(); }} icon={History} label="ประวัติงานซ่อมบันทึก" />
                <NavButton onClick={() => { onOpenMaintenance(); onCloseSidebar(); }} icon={Calendar} label="ตารางเช็คระยะบำรุงรักษา" />
              </div>
            )}
          </div>

          {/* AI Tools */}
          <div className="space-y-1">
            <button
              onClick={() => setOpenSections(prev => ({ ...prev, tools: !prev.tools }))}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300"
            >
              <span>เครื่องมือผู้ช่วย AI</span>
              <span className="text-[10px]">{openSections.tools ? '▼' : '▶'}</span>
            </button>
            {openSections.tools && (
              <div className="space-y-0.5 animate-in fade-in slide-in-from-top-2">
                <NavButton onClick={() => { onOpenValveSpecs?.(); onCloseSidebar(); }} icon={Sliders} label="ระยะวาล์ว (Clearance)" />
                <NavButton onClick={() => { onOpenWiringDiagram?.(); onCloseSidebar(); }} icon={Zap} label="วงจร & สีสายไฟ" />
                <NavButton onClick={() => { onOpenSoundAnalyzer?.(); onCloseSidebar(); }} icon={Volume2} label="วิเคราะห์เสียงเครื่อง" />
                <NavButton onClick={() => { onOpenPartInspector?.(); onCloseSidebar(); }} icon={Camera} label="ตรวจสอบสภาพอะไหล่" />
                <NavButton onClick={() => { onOpenPartsLibrary?.(); onCloseSidebar(); }} icon={Layers} label="ไดอะแกรม & ผังอะไหล่แท้" />
                <NavButton onClick={() => { onOpenToolMaintenance?.(); onCloseSidebar(); }} icon={Wrench} label="โหมดบำรุงเครื่องมือ" />
              </div>
            )}
          </div>

          {/* System/Modes */}
          <div className="space-y-1">
            <button
              onClick={() => setOpenSections(prev => ({ ...prev, modes: !prev.modes }))}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300"
            >
              <span>โหมดพิเศษ & ระบบ</span>
              <span className="text-[10px]">{openSections.modes ? '▼' : '▶'}</span>
            </button>
            {openSections.modes && (
              <div className="space-y-0.5 animate-in fade-in slide-in-from-top-2">
                <NavButton onClick={() => { onOpenVoiceCall(); onCloseSidebar(); }} icon={PhoneCall} label="สายด่วน AI น้องซิ่ง" className="text-amber-300 hover:text-amber-200" />
                <NavButton onClick={() => { onOpenHandsFree(); onCloseSidebar(); }} icon={Mic} label="โหมดมือเลอะ (Hands-Free)" className="text-sky-300 hover:text-sky-200" />
                <NavButton onClick={() => { onOpenAuthModal?.('access'); onCloseSidebar(); }} icon={ShieldCheck} label="สิทธิ์เข้าถึง (Access)" />
                <NavButton onClick={() => { onOpenDrive(); onCloseSidebar(); }} icon={HardDrive} label="สำรองข้อมูล Drive" />
              </div>
            )}
          </div>
        </nav>


        {/* Footer Status & Sync */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/60 space-y-2">
          {/* Sync status button */}
          <button
            onClick={onOpenSyncModal}
            className="w-full flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 transition cursor-pointer text-xs"
          >
            <div className="flex items-center gap-2">
              <RotateCw className={`w-3.5 h-3.5 ${pendingCount > 0 ? 'text-amber-400 animate-spin' : 'text-slate-400'}`} />
              <span className="text-slate-300">คิวซิงค์ออฟไลน์</span>
            </div>
            <span className={`px-1.5 py-0.2 rounded-full font-bold text-[11px] ${pendingCount > 0 ? 'bg-amber-500/20 text-amber-400' : 'text-slate-400'}`}>
              {pendingCount} รายการ
            </span>
          </button>

          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500 ring-2 ring-emerald-500/30' : 'bg-rose-500'}`} />
              <span className="text-[11px] text-slate-400 font-medium">
                {isOnline ? 'ออนไลน์' : 'ออฟไลน์ (Local)'}
              </span>
            </div>

            <button
              onClick={onOpenSettings}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
              title="ตั้งค่าระบบ"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden bg-[#0b0f19]">
        {/* Top App Header */}
        <header className="h-14 border-b border-slate-800 bg-slate-900/90 backdrop-blur-md px-3 sm:px-4 flex items-center justify-between shrink-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={onToggleSidebar}
              className="lg:hidden p-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5">
              <img
                src={MOTORBOY_LOGO}
                alt="MotorBoy"
                className="w-8 h-8 rounded-lg object-cover border border-amber-500/40 shadow-sm shrink-0 animate-brand-logo"
                referrerPolicy="no-referrer"
              />
              <div>
                <h1 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <span></span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30 hidden sm:inline-block">
                    {activeCase}
                  </span>
                </h1>
                <p className="text-[10px] text-slate-400 hidden sm:block">
                  ระบบวิเคราะห์ซ่อมและไดอะแกรมอัจฉริยะ
                </p>
              </div>
            </div>
          </div>

          {/* Quick Header Tools */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Google Account Profile & Access Control Button */}
            {currentUser ? (
              <button
                onClick={() => onOpenAuthModal?.('access')}
                className="flex items-center gap-2 py-1 px-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 border border-slate-700/80 hover:border-amber-500/50 transition cursor-pointer text-xs group shadow-xs"
                title="People and groups with access / จัดการบัญชี Google"
              >
                <div className="w-6 h-6 rounded-full overflow-hidden border border-amber-500/60 bg-slate-700 shrink-0">
                  {currentUser.picture ? (
                    <img
                      src={currentUser.picture}
                      alt={currentUser.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-bold text-[10px] text-amber-400">
                      {currentUser.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="hidden md:flex flex-col text-left leading-tight">
                  <span className="text-[11px] font-bold text-white max-w-[100px] truncate">
                    {currentUser.name.split(' ')[0]}
                  </span>
                  <span className="text-[9px] text-amber-400 font-mono">
                    {currentUser.role === 'owner' ? 'เจ้าของร้าน' : currentUser.roleTitle.split(' ')[0]}
                  </span>
                </div>
                <Users className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-400 shrink-0" />
              </button>
            ) : (
              <button
                onClick={() => onOpenAuthModal?.('login')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs transition cursor-pointer shadow-xs"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                  />
                </svg>
                <span className="hidden sm:inline">เข้าสู่ระบบ Google</span>
              </button>
            )}

            {/* Sync Status Button */}
            <button
              onClick={onOpenSyncModal}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                pendingCount > 0
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                  : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
              }`}
              title="ตรวจเช็คการซิงค์ข้อมูลและฐานข้อมูลออฟไลน์"
            >
              <RotateCw className={`w-3.5 h-3.5 ${pendingCount > 0 ? 'text-amber-400 animate-spin' : isOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
              <span className="hidden sm:inline">
                {pendingCount > 0 ? `ซิงค์ (${pendingCount})` : isOnline ? 'ซิงค์แล้ว' : 'ออฟไลน์'}
              </span>
              {pendingCount > 0 && (
                <span className="sm:hidden w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              )}
            </button>

            <button
              onClick={onOpenVoiceCall}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-xs font-bold transition cursor-pointer"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">โทรคุยกับน้องซิ่ง</span>
            </button>

            <button
              onClick={onOpenSettings}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
              title="ตั้งค่า"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Active Case Workflow Status Banner */}
        <div className="bg-slate-900/95 border-b border-amber-500/20 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 z-10 shadow-xs">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 text-[11px] shrink-0">
              <Wrench className="w-3 h-3 text-amber-400" />
              <span>เคสที่กำลังตรวจเช็ค:</span>
            </span>

            <span className="font-bold text-white shrink-0">
              {activeJob?.bikeModel || activeCase}
            </span>

            {activeJob?.customerName && (
              <span className="text-purple-300 font-medium truncate max-w-[150px] sm:max-w-none flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> {activeJob.customerName}
              </span>
            )}

            {activeJob?.licensePlate && (
              <span className="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300 shrink-0">
                {activeJob.licensePlate}
              </span>
            )}

            {activeJob?.symptoms && (
              <span className="text-slate-400 truncate max-w-[200px] hidden md:inline text-[11px]">
                อาการ: {activeJob.symptoms}
              </span>
            )}
            {activeJob?.status && (activeJob?.bikeModel || activeCase) && (
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold border ${
                activeJob.status === 'pending' ? 'bg-slate-800 text-slate-300 border-slate-700' :
                activeJob.status === 'repairing' ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' :
                activeJob.status === 'waiting_for_parts' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' :
                'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}>
                {activeJob.status === 'pending' ? 'ว่าง' :
                 activeJob.status === 'repairing' ? 'กำลังซ่อม' :
                 activeJob.status === 'waiting_for_parts' ? 'รออะไหล่' : 'ซ่อมเสร็จ'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {/* The quick action buttons here were removed for UI cleanliness */}
          </div>
        </div>

        {/* Children: Chat + Quick Diagnostic Bar */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
          {children}
        </div>
      </div>
    </div>
  );
};
