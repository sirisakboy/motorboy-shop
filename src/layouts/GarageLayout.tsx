import { setThemeMode, useThemeMode } from '../lib/themeMode';
import React, { useState, useEffect } from 'react';
import { MOTORBOY_LOGO, RCMB_LOGO, RCMB_MASCOT_AVATAR, RCMB_MASCOT_FULL } from '../assets/logo';
import {
  Wrench,
  Menu,
  X,
  PlusCircle,
  Package,
  Users,
  FileText,
  History,
  Settings,
  RotateCw,
  HardDrive,
  Calendar,
  PhoneCall,
  Mic,
  LayoutDashboard,
  ShieldCheck,
  Zap,
  Sliders,
  Volume2,
  Camera,
  Layers,
  ChevronRight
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
  // โหมดดีไซน์ (Turbo / Calm) — เก็บรวมที่ themeMode เพื่อให้ทั้งแอปเปลี่ยนผิวพร้อมกัน
  const isTurboMode = useThemeMode() === 'turbo';
  const handleToggleTurbo = (enabled: boolean) => setThemeMode(enabled ? 'turbo' : 'calm');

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

  const NavItem = ({
    onClick,
    icon: Icon,
    label,
    badge,
    badgeColor = 'rose',
    active = false,
  }: {
    onClick: () => void;
    icon?: any;
    label: string;
    badge?: string | number;
    badgeColor?: 'rose' | 'amber' | 'emerald';
    active?: boolean;
  }) => (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs sm:text-[0.85rem] transition cursor-pointer ${
        active
          ? 'bg-[var(--accent)] text-[#0f1118] font-semibold shadow-sm'
          : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {Icon && (typeof Icon === 'function' ? <Icon /> : <Icon className="w-4 h-4 shrink-0" />)}
        <span className="truncate">{label}</span>
      </div>
      {badge !== undefined && (
        <span
          className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full border ${
            badgeColor === 'rose'
              ? 'bg-rose-500/20 text-rose-400 border-rose-500/30'
              : badgeColor === 'amber'
              ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
              : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[var(--bg)] text-[var(--ink)] font-sans">
      {/* Mobile Drawer Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseSidebar}
        />
      )}

      {/* Glass Sidebar (Width: 280px) */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-[280px] bg-[var(--surface)] backdrop-blur-2xl border-r border-[var(--border)] flex flex-col transition-transform duration-300 ease-in-out shrink-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isTurboMode ? (
              /* ไอคอน Turbo: สายฟ้า Lime — ไม่ใช้ไอคอนสีแดง ไม่กะพริบ ไม่สั่น */
              <div className="w-12 h-12 rounded-2xl bg-[var(--mb-turbo-bg-bottom)] border border-white/10 shrink-0 grid place-items-center" aria-hidden>
                <Zap className="w-6 h-6 text-[var(--mb-turbo-lime)]" fill="currentColor" />
              </div>
            ) : (
            <div className="w-12 h-12 rounded-2xl overflow-hidden bg-slate-900 border-2 border-red-500/50 shadow-[0_0_24px_rgba(255,0,51,0.4)] shrink-0 p-0.5">
              <img
                src={RCMB_LOGO}
                alt="MotorBoy RCMB"
                className="w-full h-full object-cover rounded-xl animate-brand-logo"
                referrerPolicy="no-referrer"
              />
            </div>
            )}
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className={`font-kanit-display text-2xl font-black tracking-tight text-white leading-tight ${isTurboMode ? 'turbo-wordmark' : ''}`}>
                  MotorBoy
                </h1>
                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded border ${isTurboMode ? 'bg-white/5 text-[var(--mb-turbo-violet-soft)] border-white/10' : 'bg-red-600/30 text-red-400 border-red-500/40'}`}>
                  RCMB
                </span>
              </div>
              <p className="text-[11px] text-slate-300 font-medium">
                Racing MotorBoy AI Studio
              </p>
            </div>
          </div>
          <button
            onClick={onCloseSidebar}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Style Mode Switcher: Turbo vs Calm */}
        <div className="px-4 pt-3 pb-1">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-white/[0.04] border border-[var(--border)] text-xs">
            <button
              onClick={() => handleToggleTurbo(true)}
              className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition flex items-center justify-center gap-1 cursor-pointer ${
                isTurboMode
                  ? 'bg-gradient-to-r from-purple-600 via-pink-600 to-cyan-500 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="โหมดซิ่ง TURBO: เร็ว แรง สีสดสะใจ Hero 30%"
            >
              <Zap className="w-3 h-3 text-[var(--mb-turbo-lime)]" />
              <span>TURBO</span>
            </button>
            <button
              onClick={() => handleToggleTurbo(false)}
              className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition flex items-center justify-center gap-1 cursor-pointer ${
                !isTurboMode
                  ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="โหมดสงบ CALM: สะอาด ชัดเจน เน้นงานซ่อมและเอกสาร"
            >
              <span>🛡️ CALM</span>
            </button>
          </div>
        </div>

        {/* Action Button: New Case */}
        <div className="p-4 pb-2">
          <button
            onClick={() => {
              onNewCase();
              onCloseSidebar();
            }}
            className={`${
              isTurboMode ? 'pill-btn-turbo' : 'pill-btn'
            } w-full h-[46px] flex items-center justify-center gap-2 text-sm font-semibold`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ เปิดเคสซ่อมใหม่</span>
          </button>
        </div>

        {/* Navigation Container */}
        <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 space-y-4 py-2">
          {/* Main Services */}
          <div>
            <div className="nav-label px-2 pt-2 pb-1 text-slate-400">Main Services</div>
            <div className="space-y-0.5 mt-1">
              <NavItem onClick={() => { onOpenDashboard(); onCloseSidebar(); }} icon={LayoutDashboard} label="สรุปงานร้าน" />
              <NavItem onClick={() => { onOpenInventory(); onCloseSidebar(); }} icon={Package} label="คลังอะไหล่" badge={lowStockCount > 0 ? `(${lowStockCount})` : undefined} />
              <NavItem onClick={() => { onOpenInvoice(); onCloseSidebar(); }} icon={FileText} label="สร้างบิล & ประเมินราคา" />
              <NavItem onClick={() => { onOpenCustomers(); onCloseSidebar(); }} icon={Users} label="ฐานข้อมูลลูกค้า" />
              <NavItem onClick={() => { onOpenGoogleContacts?.(); onCloseSidebar(); }} icon={() => <svg className="w-4 h-4 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z" /></svg>} label="Google Contacts" />
              <NavItem onClick={() => { onOpenHistory(); onCloseSidebar(); }} icon={History} label="ประวัติงานซ่อมบันทึก" />
              <NavItem onClick={() => { onOpenMaintenance(); onCloseSidebar(); }} icon={Calendar} label="ตารางเช็คระยะบำรุงรักษา" />
            </div>
          </div>

          {/* Mechanical Tools */}
          <div>
            <div className="nav-label px-2 pt-3 pb-1 text-slate-400">Mechanical Tools</div>
            <div className="space-y-0.5 mt-1">
              <NavItem onClick={() => { onOpenValveSpecs?.(); onCloseSidebar(); }} icon={Sliders} label="ระยะวาล์ว" />
              <NavItem onClick={() => { onOpenWiringDiagram?.(); onCloseSidebar(); }} icon={Zap} label="วงจรสีสายไฟ" />
              <NavItem onClick={() => { onOpenSoundAnalyzer?.(); onCloseSidebar(); }} icon={Volume2} label="วิเคราะห์เสียงเครื่อง" />
              <NavItem onClick={() => { onOpenPartInspector?.(); onCloseSidebar(); }} icon={Camera} label="ตรวจสอบสภาพอะไหล่" />
              <NavItem onClick={() => { onOpenPartsLibrary?.(); onCloseSidebar(); }} icon={Layers} label="ผังอะไหล่แท้" />
              <NavItem onClick={() => { onOpenToolMaintenance?.(); onCloseSidebar(); }} icon={Wrench} label="บำรุงเครื่องมือ" />
            </div>
          </div>

          {/* Special Modes & System */}
          <div>
            <div className="nav-label px-2 pt-3 pb-1 text-slate-400">Special Modes & System</div>
            <div className="space-y-0.5 mt-1">
              <NavItem onClick={() => { onOpenVoiceCall(); onCloseSidebar(); }} icon={PhoneCall} label="โทรคุยกับน้อง Racing MotorBoy" />
              <NavItem onClick={() => { onOpenHandsFree(); onCloseSidebar(); }} icon={Mic} label="โหมดมือเลอะ (Hands-Free)" />
              <NavItem onClick={() => { onOpenAuthModal?.('access'); onCloseSidebar(); }} icon={ShieldCheck} label="สิทธิ์เข้าถึง (Access)" />
              <NavItem onClick={() => { onOpenDrive(); onCloseSidebar(); }} icon={HardDrive} label="สำรองข้อมูล Drive" />
            </div>
          </div>
        </nav>

        {/* Footer Status */}
        <div className="mt-auto p-4 border-t border-[var(--border)] bg-black/20 space-y-2.5">
          <button
            onClick={onOpenSyncModal}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-white/[0.03] border border-[var(--border)] hover:bg-white/[0.06] transition cursor-pointer text-xs"
          >
            <div className="flex items-center gap-2">
              <RotateCw className={`w-3.5 h-3.5 ${pendingCount > 0 ? 'text-cyan-400 animate-spin' : 'text-slate-400'}`} />
              <span className="text-slate-300">คิวซิงค์ออฟไลน์</span>
            </div>
            <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${pendingCount > 0 ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30' : 'text-slate-400'}`}>
              {pendingCount} รายการ
            </span>
          </button>

          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2 font-geist-mono text-[0.7rem] text-slate-400">
              <span className="text-red-400 font-bold">RCMB v4.4</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
              <span className="text-emerald-400 font-semibold">{isOnline ? 'Online' : 'Offline'}</span>
            </div>

            <button
              onClick={onOpenSettings}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-white/5 rounded-lg transition cursor-pointer"
              title="ตั้งค่าระบบ"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace (Middle Section) */}
      <main className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden relative">
        {/* Workspace Header (Height: 64px - Central v4.4 spec) */}
        <header className={`h-[64px] px-4 sm:px-8 flex items-center justify-between border-b border-[var(--border)] backdrop-blur-xl shrink-0 z-20 transition-all ${
          isTurboMode
            ? 'bg-gradient-to-r from-[#0F1117] via-[#171226] to-[#0d1624] border-purple-500/30 shadow-[0_4px_24px_rgba(139,92,255,0.08)]'
            : 'bg-[var(--glass)]'
        }`}>
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={onToggleSidebar}
              aria-label="เปิดเมนู"
              className="lg:hidden p-2 -ml-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/5 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-geist-mono text-[0.68rem] tracking-wider text-cyan-400 flex items-center gap-1.5 uppercase whitespace-nowrap">
                  <span>RCMB ASSISTANT</span>
                  <span className="hidden sm:inline text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono">
                    MB-33-MASTER-001
                  </span>
                </p>
                {isTurboMode && (
                  <span className="turbo-tag text-[9px] hidden md:inline-block">
                    TURBO 130%
                  </span>
                )}
              </div>
              <h2 className="font-bold text-white text-sm sm:text-base tracking-tight flex items-center gap-2 whitespace-nowrap">
                <span className="font-kanit-display truncate">Racing MotorBoy</span>
                <span className="text-[11px] text-slate-400 font-normal hidden md:inline">
                  (ช่างบอย หนองตาไก้ AI)
                </span>
                {activeJob?.bikeModel && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 font-mono border border-red-500/30 hidden sm:inline-block">
                    {activeJob.bikeModel}
                  </span>
                )}
              </h2>
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            {/* ทางออกของโหมดซิ่ง — เห็นชัดทุกหน้า */}
            {isTurboMode && (
              <button type="button" onClick={() => handleToggleTurbo(false)} className="turbo-exit" title="กลับโหมด Calm">
                <span className="hidden sm:inline">[ ปิดโหมดซิ่ง ]</span>
                <span className="sm:hidden">ปิดโหมดซิ่ง</span>
              </button>
            )}
            {/* Quick Voice Call */}
            <button
              onClick={onOpenVoiceCall}
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                isTurboMode
                  ? 'bg-gradient-to-r from-purple-500/20 to-pink-500/20 border border-pink-500/40 text-pink-300 hover:brightness-110 shadow-sm'
                  : 'bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>โทรคุยกับ RCMB</span>
            </button>

            {/* User Profile Capsule */}
            {currentUser ? (
              <button
                type="button"
                onClick={() => onOpenAuthModal?.('access')}
                title="บัญชีและสิทธิ์เข้าถึง"
                className="user-profile flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] px-2.5 sm:px-3.5 py-1.5 rounded-full cursor-pointer hover:border-amber-500/40 transition"
              >
                <div className="w-6 h-6 rounded-full overflow-hidden bg-slate-700 border border-amber-500/60 shrink-0">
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
                <span className="text-xs font-medium text-white max-w-[72px] sm:max-w-[110px] truncate">
                  {currentUser.name.split(' ')[0]}
                </span>
              </button>
            ) : (
              <button
                onClick={() => onOpenAuthModal?.('login')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs transition cursor-pointer shadow-xs"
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
                <span>เข้าสู่ระบบ Google</span>
              </button>
            )}
          </div>
        </header>

        {/* Active Case Banner */}
        <div className="bg-[var(--surface)] border-b border-[var(--border)] px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 z-10">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/30 text-[11px] shrink-0">
              <Wrench className="w-3 h-3 text-amber-400" />
              <span>เคสที่กำลังตรวจเช็ค:</span>
            </span>

            <span className="font-bold text-white shrink-0">
              {activeJob?.bikeModel || activeCase || 'ยังไม่เลือกรุ่น'}
            </span>

            {activeJob?.customerName && (
              <span className="text-purple-300 font-medium truncate max-w-[150px] sm:max-w-none flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> {activeJob.customerName}
              </span>
            )}

            {activeJob?.licensePlate && (
              <span className="px-1.5 py-0.2 rounded bg-slate-800 border border-[var(--border)] text-[10px] font-mono text-slate-300 shrink-0">
                {activeJob.licensePlate}
              </span>
            )}

            {activeJob?.status && (activeJob.id || activeJob.bikeModel) && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  activeJob.status === 'completed'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                    : activeJob.status === 'waiting_for_parts'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                    : 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                }`}
              >
                {activeJob.status === 'completed'
                  ? 'ซ่อมเสร็จ'
                  : activeJob.status === 'waiting_for_parts'
                  ? 'รออะไหล่'
                  : activeJob.status === 'pending'
                  ? 'รอตรวจเช็ค'
                  : 'กำลังซ่อม'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <button
              onClick={onOpenHandsFree}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 transition cursor-pointer"
            >
              <Mic className="w-3 h-3" />
              <span>โหมดมือเลอะ</span>
            </button>
          </div>
        </div>

        {/* Children (Chat area) */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
          {children}
        </div>
      </main>

      {/* Floating Details / Right Tool Panel (Width: 320px) */}
      <div className="floating-details hidden xl:flex flex-col w-[300px] 2xl:w-[320px] bg-[var(--surface)] border-l border-[var(--border)] p-6 space-y-6 shrink-0 h-screen overflow-y-auto custom-scrollbar">
        {/* Vehicle Details */}
        <div>
          <div className="nav-label mb-2 text-slate-400">Vehicle Details</div>
          <select
            value={activeCase}
            onChange={(e) => setActiveCase(e.target.value)}
            className="model-select w-full bg-[#1a1d24] border border-[var(--border)] text-white text-xs rounded-xl p-3.5 focus:outline-none focus:border-amber-500 cursor-pointer"
          >
            {popularModels.map((m) => (
              <option key={m} value={m} className="bg-slate-900 text-slate-100">
                {m === '' ? '-- (ว่าง / ยังไม่เลือกรุ่น) --' : m}
              </option>
            ))}
          </select>

          {activeJob && (
            <div className="mt-3 p-3 rounded-xl bg-white/[0.02] border border-[var(--border)] text-xs space-y-1">
              <div className="font-semibold text-amber-300 flex items-center justify-between">
                <span>{activeJob.bikeModel}</span>
                <span className="text-[10px] text-slate-400 font-mono">{activeJob.licensePlate || '-'}</span>
              </div>
              {activeJob.customerName && (
                <div className="text-[11px] text-slate-300">ลูกค้า: {activeJob.customerName}</div>
              )}
              {activeJob.symptoms && (
                <div className="text-[10px] text-slate-400 truncate">อาการ: {activeJob.symptoms}</div>
              )}
            </div>
          )}
        </div>

        {/* Active Intelligence */}
        <div className="stat-item pt-4 border-t border-[var(--border)]">
          <div className="nav-label mb-1 text-slate-400">Active Intelligence</div>
          <div className="stat-value">
            {activeJob?.status === 'repairing' ? 'Active Case' : 'Automated'}
          </div>
          <button
            onClick={onOpenInvoice}
            className="pill-btn w-full mt-3 flex items-center justify-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
          >
            <Zap className="w-4 h-4" />
            <span>⚡ ดึงอะไหล่อัตโนมัติ</span>
          </button>
        </div>

        {/* Sync Status */}
        <div className="stat-item pt-4 border-t border-[var(--border)]">
          <div className="nav-label mb-2 text-slate-400">Sync Status</div>
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400 text-xs">Offline Queue</span>
            <span className="sync-tag">
              {pendingCount > 0 ? `${pendingCount} ITEM${pendingCount > 1 ? 'S' : ''}` : 'SYNCED'}
            </span>
          </div>
        </div>

        {/* Mechanical Quick Tools */}
        <div className="stat-item pt-4 border-t border-[var(--border)] space-y-2">
          <div className="nav-label mb-2 text-slate-400">Quick Diagnostics</div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={onOpenValveSpecs}
              className="p-2.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-[var(--border)] text-left text-xs text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400" />
              <span>ระยะวาล์ว</span>
            </button>
            <button
              onClick={onOpenWiringDiagram}
              className="p-2.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-[var(--border)] text-left text-xs text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-yellow-400" />
              <span>วงจรไฟ</span>
            </button>
            <button
              onClick={onOpenPartsLibrary}
              className="p-2.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-[var(--border)] text-left text-xs text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <span>ผังอะไหล่</span>
            </button>
            <button
              onClick={onOpenSoundAnalyzer}
              className="p-2.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-[var(--border)] text-left text-xs text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5 text-rose-400" />
              <span>เสียงเครื่อง</span>
            </button>
          </div>
        </div>

        {/* Mascot Spotlight Card (Central v4.4 & Turbo v1.0) */}
        <div className="stat-item pt-4 border-t border-[var(--border)]">
          <div className="p-3.5 rounded-2xl bg-gradient-to-br from-white/[0.04] to-amber-500/[0.04] border border-[var(--border)] relative overflow-hidden">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-amber-500/30 shadow-md shadow-amber-500/10 shrink-0">
                <img src={RCMB_MASCOT_AVATAR} alt="Racing MotorBoy" className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-xs text-white truncate">Racing MotorBoy</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-600/20 text-red-400 font-mono font-bold">RCMB</span>
                </div>
                <div className="text-[10px] text-amber-400 font-mono">Face ID: MB-33-MASTER-001</div>
                <div className="text-[10px] text-slate-400 truncate">Old Soul, Modern System</div>
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-white/[0.05] flex items-center justify-between text-[10px]">
              <span className="text-slate-400">ระบบ AI ซ่อมบำรุง</span>
              <span className={`font-mono ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isOnline ? '● ONLINE' : '● OFFLINE'}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="mt-auto pt-2">
          <button
            onClick={onOpenVoiceCall}
            className="w-full border border-amber-500/30 hover:border-amber-400/60 p-3.5 rounded-xl text-white bg-gradient-to-r from-amber-500/10 to-red-500/10 hover:from-amber-500/20 hover:to-red-500/20 transition flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer shadow-sm group"
          >
            <PhoneCall className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
            <span>📞 โทรคุยสด Racing MotorBoy</span>
          </button>
        </div>
      </div>
    </div>
  );
};
