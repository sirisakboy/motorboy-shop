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
  CalendarDays,
  PhoneCall,
  Mic,
  LayoutDashboard,
  MessageSquare,
  Zap,
  BatteryCharging,
  Sliders,
  Volume2,
  Camera,
  Layers,
  Bluetooth,
  ChevronRight
} from 'lucide-react';
import { InventoryItem, PendingSyncItem, ActiveJob } from '../types';

/** ปุ่มในแถบเมนูด้านล่างมือถือ: พื้นที่แตะ ≥48dp ตัวหนังสืออ่านออกที่จอ 360dp */
const MobileTab: React.FC<{
  icon: any;
  label: string;
  onClick: () => void;
  primary?: boolean;
  badge?: number;
  active?: boolean;
}> = ({ icon: Icon, label, onClick, primary = false, badge, active = false }) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative flex flex-col items-center justify-center gap-0.5 h-[3.75rem] cursor-pointer transition active:scale-95 ${
      primary ? 'text-amber-300' : active ? 'text-[color:var(--secondary)] font-bold' : 'text-slate-300 hover:text-white'
    }`}
  >
    {primary ? (
      <span className="absolute -top-3 w-11 h-11 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/30 border-2 border-[var(--bg)]">
        <Icon className="w-5 h-5" />
      </span>
    ) : (
      <Icon className="w-5 h-5" />
    )}
    <span className={`text-[10px] font-semibold leading-none ${primary ? 'mt-6' : ''}`}>{label}</span>
    {badge !== undefined && badge > 0 ? (
      <span className="absolute top-1.5 right-[18%] min-w-[16px] h-4 px-1 rounded-full bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[9px] font-bold flex items-center justify-center">
        {badge}
      </span>
    ) : null}
  </button>
);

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
  onOpenBackup: () => void;
  onOpenCalendar?: () => void;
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
  /** แท็บที่เลือกอยู่บนมือถือ (chat/dashboard/inventory) — แถบล่างมีแถวเดียวแล้วต้องไฮไลต์ให้ถูก */
  activeTab: string;
  /** สลับมุมมองจากแถบล่างมือถือ — ใช้ตัวเดียวกับที่ App ใช้เสมอ กันมีlogicสองชุด */
  onNavigate: (tab: string) => void;
  onOpenToolMaintenance?: () => void;
  onOpenValveSpecs?: () => void;
  onOpenEvManual?: () => void;
  onOpenWiringDiagram?: () => void;
  onOpenSoundAnalyzer?: () => void;
  onOpenObdScanner?: () => void;
  onOpenPartInspector?: () => void;
  onOpenPartsLibrary?: () => void;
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
  onOpenBackup,
  onOpenCalendar,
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
  activeTab,
  onNavigate,
  onOpenToolMaintenance,
  onOpenValveSpecs,
  onOpenEvManual,
  onOpenWiringDiagram,
  onOpenSoundAnalyzer,
  onOpenObdScanner,
  onOpenPartInspector,
  onOpenPartsLibrary,
  children,
}) => {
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
    'จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)',
    'จักรยานไฟฟ้า 350W 36V (รุ่นทั่วไป)',
    'E-Bike / จักรยานไฟฟ้า',
    'สกู๊ตเตอร์ไฟฟ้า 60V-72V',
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
      className={`w-full flex items-center justify-between px-3 py-2 min-h-[44px] rounded-lg text-left text-xs sm:text-[0.85rem] transition cursor-pointer active:bg-white/[0.08] ${
        active
          ? 'neo-nav-active font-semibold'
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
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-[min(280px,86vw)] pb-[calc(3.75rem+env(safe-area-inset-bottom,0px))] lg:pb-0 bg-[var(--surface)] backdrop-blur-2xl border-r border-[var(--border)] flex flex-col transition-transform duration-300 ease-in-out shrink-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="neo-logo-tile w-12 h-12 overflow-hidden shrink-0 p-0.5">
              <img
                src={RCMB_LOGO}
                alt="MotorBoy RCMB"
                className="w-full h-full object-cover rounded-[11px]"
                referrerPolicy="no-referrer"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="neo-heading neo-wordmark text-2xl font-bold tracking-tight leading-tight">
                  MotorBoy
                </h1>
                <span className="neo-num text-[10px] font-semibold px-1.5 py-0.5 rounded border border-[var(--border)] text-slate-400">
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

        {/* Action Button: New Case */}
        <div className="p-4 pb-2">
          <button
            onClick={() => {
              onNewCase();
              onCloseSidebar();
            }}
            className={`pill-btn w-full h-[46px] flex items-center justify-center gap-2 text-sm font-semibold`}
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
              <NavItem onClick={() => { onOpenHistory(); onCloseSidebar(); }} icon={History} label="ประวัติงานซ่อมบันทึก" />
              <NavItem onClick={() => { onOpenMaintenance(); onCloseSidebar(); }} icon={Calendar} label="ตารางเช็คระยะบำรุงรักษา" />
              <NavItem onClick={() => { onOpenCalendar?.(); onCloseSidebar(); }} icon={CalendarDays} label="ปฏิทินนัดหมายงานซ่อม" />
            </div>
          </div>

          {/* Mechanical Tools */}
          <div>
            <div className="nav-label px-2 pt-3 pb-1 text-slate-400">Mechanical Tools</div>
            <div className="space-y-0.5 mt-1">
              <NavItem onClick={() => { onOpenObdScanner?.(); onCloseSidebar(); }} icon={Bluetooth} label="สแกน ECU ด้วย OBD-II" />
              <NavItem onClick={() => { onOpenValveSpecs?.(); onCloseSidebar(); }} icon={Sliders} label="ระยะวาล์ว" />
              <NavItem onClick={() => { onOpenWiringDiagram?.(); onCloseSidebar(); }} icon={Zap} label="วงจรสีสายไฟ" />
              <NavItem onClick={() => { onOpenSoundAnalyzer?.(); onCloseSidebar(); }} icon={Volume2} label="บันทึก/ฟังเสียงเครื่อง" />
              <NavItem onClick={() => { onOpenPartInspector?.(); onCloseSidebar(); }} icon={Camera} label="ตรวจสอบสภาพอะไหล่" />
              <NavItem onClick={() => { onOpenPartsLibrary?.(); onCloseSidebar(); }} icon={Layers} label="ผังอะไหล่แท้" />
              <NavItem onClick={() => { onOpenEvManual?.(); onCloseSidebar(); }} icon={BatteryCharging} label="คู่มือซ่อมจักรยานไฟฟ้า" />
              <NavItem onClick={() => { onOpenToolMaintenance?.(); onCloseSidebar(); }} icon={Wrench} label="บำรุงเครื่องมือ" />
            </div>
          </div>

          {/* Special Modes & System */}
          <div>
            <div className="nav-label px-2 pt-3 pb-1 text-slate-400">Special Modes & System</div>
            <div className="space-y-0.5 mt-1">
              <NavItem onClick={() => { onOpenVoiceCall(); onCloseSidebar(); }} icon={PhoneCall} label="โทรคุยกับน้อง Racing MotorBoy" />
              <NavItem onClick={() => { onOpenHandsFree(); onCloseSidebar(); }} icon={Mic} label="โหมดมือเลอะ (Hands-Free)" />
              <NavItem onClick={() => { onOpenBackup(); onCloseSidebar(); }} icon={HardDrive} label="สำรองข้อมูลร้าน" />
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
        <header className={`h-[64px] px-4 sm:px-8 flex items-center justify-between border-b border-[var(--border)] shrink-0 z-20 bg-[var(--bg-1)]`}>
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* มือถือเปิดเมนูจากปุ่ม "เมนู" ในแถบล่างแล้ว — หัวจอจึงเหลือแฮมเบอร์เกอร์เฉพาะจอใหญ่
                (กติกาหนึ่งการกระทำ = ปุ่มเดียวต่อจอ: เดิมมือถือมีทั้งแฮมเบอร์เกอร์หัวจอและปุ่มเมนูแถบล่าง = ซ้ำ) */}
            <button
              onClick={onToggleSidebar}
              aria-label="เปิดเมนู"
              className="hidden lg:flex p-2 -ml-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/5 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <p title="RCMB ASSISTANT · MB-33-MASTER-001" className="min-w-0 font-geist-mono text-[0.68rem] tracking-wider text-cyan-400 flex items-center gap-1.5 uppercase whitespace-nowrap">
                  <span className="min-w-0 truncate">RCMB ASSISTANT</span>
                  <span className="hidden sm:inline text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono">
                    MB-33-MASTER-001
                  </span>
                </p>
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
            {/* Quick Part Scan */}
            <button
              type="button"
              onClick={() => onOpenPartInspector?.()}
              title="สแกนสภาพอะไหล่ด่วน"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition"
            >
              <Camera className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">สแกนอะไหล่ด่วน</span>
              <span className="sm:hidden">สแกน</span>
            </button>

            {/* Quick Voice Call — มือถือ/แท็บเล็ตเล็กโทรจากปุ่มกลมกลางแถบล่างแล้ว จึงโชว์ปุ่มนี้เฉพาะจอใหญ่
                (กันปุ่มโทรโผล่สองปุ่มจอเดียวกันช่วง sm–lg) */}
            <button
              onClick={onOpenVoiceCall}
              className={`hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer neo-btn-secondary`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>โทรคุยกับ RCMB</span>
            </button>

            {/* Shop Identity Capsule — เวอร์ชันนี้ไม่มีระบบล็อกอิน (ข้อมูลอยู่ในเครื่องร้าน + ซิงค์ผ่านคลาวด์ของร้านเอง) */}
            <button
              type="button"
              onClick={onOpenBackup}
              title="สำรองข้อมูลร้าน (สแนปช็อต/ย้อนคืนในเครื่อง)"
              className="user-profile flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] px-2.5 sm:px-3.5 py-1.5 rounded-full cursor-pointer hover:border-amber-500/40 transition"
            >
              <div className="w-6 h-6 rounded-full bg-slate-700 border border-amber-500/60 shrink-0 flex items-center justify-center">
                <Wrench className="w-3 h-3 text-amber-400" />
              </div>
              <span className="text-xs font-medium text-white max-w-[72px] sm:max-w-[130px] truncate">
                ช่างประจำเครื่อง
              </span>
            </button>
          </div>
        </header>

        {/* ===================== Active Case Banner (อัปเกรด 2026-11-30 ตามมติลูกพี่) =====================
            เดิม: เป็นแค่ "ป้ายโชว์สถานะ" และปุ่มเปิดเคสใหม่ไปซ่อนอยู่ในเมนูแดชบอร์ดที่ต้องกดกางก่อน
            ใหม่: ป้ายนี้กลายเป็นแผงควบคุมเคสที่เห็นอยู่ทุกจอ —
              · ปุ่ม "เปิดเคส · เลือกรุ่นรถ" ย้ายมาอยู่ที่นี่ (กดแล้วเข้าหน้าเลือกรุ่นรถทันที)
              · ไม่มีเคส → ป้ายเปลี่ยนเป็นปุ่มเชิญให้เปิดเคส ไม่ใช่ข้อความตาย "ยังไม่เลือกรุ่น"
              · มีเคส → กดที่ชื่อรุ่น/แถบสรุปงานเพื่อเปิดบิลของเคสนั้นได้เลย
              · โชว์ตัวเลขงานจริงของเคส (อะไหล่/ค่าแรง/ยอดรวม) จาก activeJob — ไม่มีการเดาตัวเลข
            กติกาทัช: ปุ่มหลัก ≥48dp ปุ่มรอง ≥44dp (มือเปียก/เลอะน้ำมันหน้างาน) */}
        <div className="bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-8 py-2 flex flex-col gap-1.5 text-xs shrink-0 z-10">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/30 text-[11px] shrink-0">
              <Wrench className="w-3 h-3 text-amber-400" />
              <span>เคสที่กำลังตรวจเช็ค:</span>
            </span>

            {/* มีเคส: ชื่อรุ่นเป็น "ข้อมูล" ไม่ใช่ปุ่ม — ปุ่มเปิดบิลของทั้งจอมีปุ่มเดียวคือแถบสรุปงานข้างล่าง
                (เดิมชื่อรุ่นก็เปิดบิล แถบสรุปก็เปิดบิล ปุ่มเปิดบิลก็เปิดบิล = 3 ปุ่มทำการเดียวกันจอเดียว)
                ไม่มีเคส: แถวนี้เหลือแค่ป้ายสถานะ — ปุ่มเปิดเคสปุ่มเดียวของจอไปอยู่แถว 2 เต็มความกว้าง */}
            {activeJob?.bikeModel || activeCase ? (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-[var(--border)] shrink-0">
                <span className="font-bold text-white">{activeJob?.bikeModel || activeCase}</span>
              </span>
            ) : null}

            {activeJob?.customerName && (
              <span className="text-purple-300 font-medium truncate max-w-[120px] sm:max-w-[220px] flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> {activeJob.customerName}
              </span>
            )}

            {activeJob?.licensePlate && (
              <span className="px-1.5 py-px rounded bg-slate-800 border border-[var(--border)] text-[10px] font-mono text-slate-300 shrink-0">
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

          {/* จอแคบ 360dp: ปุ่มหลักกินเต็มแถว ปุ่มรองย่อเป็นไอคอน (ยังมี title บอกชื่อ) — ไม่กินความสูงจอแชท */}
          <div className="flex items-center gap-1.5 text-xs w-full sm:w-auto">
            {/* ปุ่มเปิดเคส "ปุ่มเดียว" ของจอนี้ — ไม่มีเคส: ปุ่มประเต็มแถว (ตัวที่ลูกพี่มาร์ค ✓)
                มีเคส: ปุ่มสีเข้มสำหรับเปิดเคสถัดไป (แท็บ "เปิดเคส" กลางแถบล่างถูกลบแล้วเพราะซ้ำกับป้ายนี้) */}
            {(activeJob?.id || activeJob?.bikeModel) ? (
              <button
                type="button"
                onClick={onNewCase}
                className="min-h-[48px] flex-1 sm:flex-none justify-center flex items-center gap-1.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black border border-amber-400 shadow-xs transition cursor-pointer"
                title="เปิดเคสซ่อมใหม่ — เข้าหน้าเลือกรุ่นรถ/ลูกค้า/อาการทันที"
              >
                <PlusCircle className="w-4 h-4" />
                <span>เปิดเคส · เลือกรุ่นรถ</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onNewCase}
                className="min-h-[48px] flex-1 justify-center flex items-center gap-1.5 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-dashed border-amber-500/50 text-amber-200 font-bold transition cursor-pointer"
                title="ยังไม่มีเคส — กดเพื่อเปิดเคสใหม่แล้วเลือกรุ่นรถ"
              >
                <PlusCircle className="w-4 h-4" />
                <span>ยังไม่มีเคส — กดเปิดเคสแล้วเลือกรุ่นรถ</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenHandsFree}
              className="min-h-[44px] w-11 sm:w-auto shrink-0 justify-center flex items-center gap-1 px-2.5 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 transition cursor-pointer"
              title="โหมดมือเลอะ: สั่งงานด้วยเสียงโดยไม่ต้องจับจอ (มือเปียก/เลอะน้ำมัน)"
            >
              <Mic className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
              <span className="hidden sm:inline">โหมดมือเลอะ</span>
            </button>
          </div>
          </div>

          {/* ปุ่มเปิดบิล "ปุ่มเดียว" ของจอนี้ = แถบสรุปงานของเคส (มีคำใบ้ "ดูบิล ›" ชัด ๆ ไม่ใช่ซ่อนไว้)
              มีเคสแต่บิลยังว่างก็ยังโชว์ปุ่มนี้ (เปลี่ยนข้อความชวนเพิ่มอะไหล่/ค่าแรง) — ไม่งั้นจอจะไม่มีทางเข้าบิลเลย */}
          {(activeJob?.id || activeJob?.bikeModel) &&
            (() => {
              const partsCount = activeJob?.partsUsed?.length || 0;
              const laborCount = activeJob?.laborItems?.length || 0;
              const total = (Number(activeJob?.totalPartsCost) || 0) + (Number(activeJob?.totalLaborCost) || 0);
              const empty = partsCount === 0 && laborCount === 0 && total === 0;
              return (
                <button
                  type="button"
                  onClick={onOpenInvoice}
                  className="w-full min-h-[44px] flex items-center justify-between gap-2 px-2.5 rounded-lg bg-slate-900/60 hover:bg-slate-800/70 border border-[var(--border)] hover:border-emerald-500/40 transition cursor-pointer text-left"
                  title="เปิดบิลของเคสนี้ — ทั้งจอมีปุ่มเปิดบิลปุ่มเดียวตรงนี้ (ไม่ซ้ำกับชื่อรุ่น/แถบล่าง/การ์ดอื่น)"
                >
                  <span className="text-[11px] text-slate-300 font-medium truncate">
                    {empty
                      ? 'บิลของเคสนี้ยังว่าง — แตะเพื่อเพิ่มอะไหล่/ค่าแรง'
                      : `อะไหล่ ${partsCount} รายการ · ค่าแรง ${laborCount} รายการ${activeJob.symptoms ? ` · ${activeJob.symptoms}` : ''}`}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {!empty && (
                      <span className="text-[13px] font-black font-mono text-amber-300">
                        รวม ฿{total.toLocaleString('th-TH')}
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-0.5">
                      ดูบิล <ChevronRight className="w-3 h-3" />
                    </span>
                  </span>
                </button>
              );
            })()}
        </div>

        {/* Children (Chat area) — เว้นล่างเท่ากับแถบเมนูมือถือ + safe-area */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative pb-[calc(3.75rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
          {children}
        </div>
      </main>

      {/* ---------- แถบเมนูด้านล่างสำหรับมือถือ (ต่ำกว่า lg) ----------
          เดิมทุกฟังก์ชันซ่อนอยู่หลังปุ่มแฮมเบอร์เกอร์ (17 รายการใน drawer) — บนจอ 360dp ช่างต้องเปิด-ปิดเมนู
          ทุกครั้งที่จะสลับงาน จึงยก 5 ช่องที่ใช้บ่อยที่สุดมาไว้ปลายนิ้ว — และหลังมติลูกพี่ 2026-11-30
          เหลือแถบล่าง "แถวเดียว" (เดิมมี MobileBottomNav ซ้อนอีกแถว = 10 ปุ่มจอเดียว) โดยแต่ละการกระทำ
          มีปุ่มเดียวต่อจอ: เปิดเคส/เปิดบิล/มือเลอะ = ป้ายเคสข้างบน · โทร AI = ปุ่มกลมกลางแถวนี้
          · ผังอะไหล่/ตั้งค่า/สร้างบิล/อื่น ๆ = ใน "เมนู" (ลิ้นชักรวมทุกอย่างไว้ที่เดียวอยู่แล้ว) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-[30] grid grid-cols-5 bg-[var(--surface)]/97 backdrop-blur-xl border-t border-[var(--border)] shadow-[0_-4px_20px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        aria-label="เมนูหลักบนมือถือ"
      >
        <MobileTab icon={MessageSquare} label="ผู้ช่วย AI" onClick={() => onNavigate('chat')} active={activeTab === 'chat'} />
        <MobileTab icon={LayoutDashboard} label="หน้าร้าน" onClick={() => onNavigate('dashboard')} active={activeTab === 'dashboard'} />
        <MobileTab icon={PhoneCall} label="โทร AI" onClick={onOpenVoiceCall} primary />
        <MobileTab
          icon={Package}
          label="คลังอะไหล่"
          onClick={() => onNavigate('inventory')}
          active={activeTab === 'inventory'}
          badge={lowStockCount > 0 ? lowStockCount : undefined}
        />
        <MobileTab icon={Menu} label="เมนู" onClick={onToggleSidebar} badge={pendingCount > 0 ? pendingCount : undefined} />
      </nav>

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
