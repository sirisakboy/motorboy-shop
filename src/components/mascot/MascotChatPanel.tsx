import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Maximize2, Minimize2, Receipt, RefreshCw, SquarePen, Sparkles, X } from 'lucide-react';
import { buildQuickRow, splitQuickRow, type ApprovalPrompt } from '../../lib/approvalQuickRow';
import { RCMB_MASCOT_AVATAR } from '../../assets/logo';
import { isMascotActivityPending, MASCOT_ACTIVITY_PRESENTATION } from './mascot.activity';
import { speechService } from '../../services/speechService';
import type { MascotActivity } from './mascot.types';
import type { MascotScreenContext } from '../../services/mascotContext';

export type MascotMode = 'closed' | 'panel' | 'full';

interface MascotChatPanelProps {
  mode: MascotMode;
  onModeChange: (mode: MascotMode) => void;
  /** หน้าจอ/ฟีเจอร์ที่ช่างเปิดอยู่ตอนนี้ */
  screen: MascotScreenContext;
  /** ทางลัดคำถาม (AI คิดเอง + จากข้อมูลร้านสด) */
  suggestions: string[];
  suggestionsFromAI?: boolean;
  /** เรื่องที่ AI ขออนุมัติก่อนลงมือ — ปุ่มจริงกินช่องคำถามด่วนเท่าจำนวนปุ่ม (กฎเดียวกับกล่องข้อความมาสคอต) */
  approval?: ApprovalPrompt | null;
  onApprovalPress?: (buttonId: string) => void;
  onPickSuggestion: (text: string) => void;
  onRefreshSuggestions: () => void;
  onNewChat: () => void;
  busy: boolean;
  activity: MascotActivity;
  activityLabel?: string;
  /** เนื้อแชท + ช่องพิมพ์ ส่งมาจาก App (ใช้ state แชทชุดเดียวกันทั้งแอป) */
  chat: React.ReactNode;
  inputBar: React.ReactNode;
  topSlot?: React.ReactNode;
}

/**
 * หน้าต่างแชทเต็มของมาสคอต — เปิดจากปุ่ม "เปิดแชทเต็ม" ในกล่องข้อความ / เมนูล่าง / Ctrl+K
 * ใช้เมื่อต้องดูคำตอบยาว การ์ดอะไหล่ การ์ดยืนยันรายการ หรือส่งรูป/เสียง
 * (ตัวละครลอย + กล่องข้อความสั้นอยู่ใน MascotOverlay)
 */
export const MascotChatPanel: React.FC<MascotChatPanelProps> = ({
  mode,
  onModeChange,
  screen,
  suggestions,
  suggestionsFromAI,
  approval,
  onApprovalPress,
  onPickSuggestion,
  onRefreshSuggestions,
  onNewChat,
  busy,
  activity,
  activityLabel,
  chat,
  inputBar,
  topSlot,
}) => {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const isOpen = mode !== 'closed';

  useEffect(() => speechService.subscribeSpeaking((speaking) => setIsSpeaking(speaking)), []);

  // คีย์ลัด: Ctrl/⌘+K เปิด-ปิด, Esc พับ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onModeChange(isOpen ? 'closed' : 'panel');
      } else if (e.key === 'Escape' && isOpen) {
        onModeChange('closed');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onModeChange]);

  // กางบนจอใหญ่ → โฟกัสช่องพิมพ์ทันที (มือถือไม่โฟกัส กันคีย์บอร์ดเด้งบังจอ)
  useLayoutEffect(() => {
    if (isOpen && window.matchMedia('(min-width: 640px) and (pointer: fine)').matches) {
      panelRef.current?.querySelector('textarea')?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const state: 'thinking' | 'speaking' | 'idle' = busy ? 'thinking' : isSpeaking ? 'speaking' : 'idle';

  // แถวคำถามด่วน: ปุ่มอนุมัติ (ถ้ามี) กินช่องแรกเท่าจำนวนปุ่มจริง · คำถามที่เหลือคงเดิม · เพดาน = ทั้งชุดที่มี
  const quickRow = buildQuickRow(suggestions, approval, Math.max(suggestions.length, approval?.buttons.length ?? 0, 1));
  const { approvals, questions } = splitQuickRow(quickRow);
  const hasApproval = approvals.length > 0;

  return (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="ผู้ช่วย AI Racing MotorBoy"
          className={`mascot-panel fixed z-[90] flex flex-col overflow-hidden bg-[#0e1119] border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.7)] ${
            mode === 'full'
              ? 'inset-0 sm:inset-4 lg:inset-x-[12%] lg:inset-y-6 sm:rounded-3xl'
              : `inset-x-0 bottom-0 h-[82dvh] rounded-t-3xl sm:inset-x-auto sm:bottom-4 sm:h-[min(700px,calc(100dvh-2rem))] sm:w-[430px] sm:rounded-3xl sm:right-4`
          }`}
        >
          {/* Header */}
          <div className="shrink-0 flex items-center gap-2.5 pl-3 pr-2 py-2.5 border-b border-white/10 bg-gradient-to-r from-[#171226] via-[#121622] to-[#0e1119]">
            <img src={RCMB_MASCOT_AVATAR} alt="" className="w-10 h-10 rounded-full shrink-0 object-cover border-2 border-amber-400/70" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-kanit-display text-sm text-white truncate">Racing MotorBoy</span>
                <span className="text-[10px] text-slate-400 shrink-0" aria-live="polite">
                  {state === 'speaking' ? 'กำลังพูด…' : activityLabel || MASCOT_ACTIVITY_PRESENTATION[activity].label}
                </span>
                {(busy || isMascotActivityPending(activity)) && <span className="mascot-activity-track" aria-hidden="true"><span /></span>}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-amber-300 min-w-0" title={screen.focus}>
                <Sparkles className="w-3 h-3 shrink-0" />
                <span className="truncate">โฟกัส: {screen.title}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onNewChat}
              title="เริ่มแชทใหม่"
              aria-label="เริ่มแชทใหม่"
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              <SquarePen className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onModeChange(mode === 'full' ? 'panel' : 'full')}
              title={mode === 'full' ? 'ย่อหน้าต่าง' : 'ขยายเต็มจอ'}
              aria-label={mode === 'full' ? 'ย่อหน้าต่าง' : 'ขยายเต็มจอ'}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              {mode === 'full' ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onModeChange('closed')}
              title="พับเก็บ (Esc)"
              aria-label="พับเก็บผู้ช่วย"
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              <ChevronDown className="w-5 h-5 sm:hidden" />
              <X className="w-4 h-4 hidden sm:block" />
            </button>
          </div>

          {topSlot}

          {/* Chat body */}
          <div className="mascot-chat flex-1 min-h-0 flex flex-col">{chat}</div>

          {/* ทางลัดคำถาม — ไม่ตายตัว: AI คิดเองหลังตอบ / สร้างจากข้อมูลร้านสด
              มีเรื่องรออนุมัติเมื่อไร: ปุ่ม ยืนยัน / ยกเลิก กินช่องคำถามด่วนเท่าจำนวนปุ่มจริง
              คำถามที่เหลือคงไว้ พอกดปุ่มแล้วแถวคืนเป็นคำถามด่วนชุดเดิม */}
          {(quickRow.length > 0 || hasApproval) && !busy && (
            <div className="shrink-0 px-2.5 pt-2 border-t border-white/[0.06]">
              {hasApproval && approval && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 pb-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span className="truncate">รออนุมัติ: <span className="text-slate-200 font-medium">{approval.title}</span></span>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <div className="flex-1 min-w-0 flex gap-2 overflow-x-auto no-scrollbar py-0.5">
                  {approvals.map((b) => {
                    const Icon = b.tone === 'cancel' ? X : b.tone === 'confirm_invoice' ? Receipt : Check;
                    const skin =
                      b.tone === 'cancel'
                        ? 'bg-rose-600/90 hover:bg-rose-500 border-rose-400/60 text-white'
                        : b.tone === 'confirm_invoice'
                          ? 'bg-amber-500/90 hover:bg-amber-400 border-amber-300/60 text-[#17130a]'
                          : 'bg-emerald-600/90 hover:bg-emerald-500 border-emerald-400/60 text-white';
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => onApprovalPress?.(b.buttonId)}
                        title={b.label}
                        aria-label={b.label}
                        className={`${skin} shrink-0 min-h-[48px] min-w-[104px] px-4 py-2 rounded-2xl border text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden />
                        <span className="truncate">{b.label}</span>
                      </button>
                    );
                  })}
                  {questions.map((q) => (
                    <button
                      key={q.key}
                      type="button"
                      onClick={() => onPickSuggestion(q.label)}
                      className={`shrink-0 max-w-[260px] truncate px-3 rounded-full text-xs text-slate-100 bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 hover:border-amber-500/50 transition cursor-pointer ${hasApproval ? 'min-h-[44px] py-2' : 'py-1.5'}`}
                      title={q.label}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                {/* ตอนรออนุมัติซ่อนปุ่มสุ่มทางลัด — กันแถวขยับหนีตอนกำลังจะกดตัดสินใจ */}
                {!hasApproval && (
                  <button
                    type="button"
                    onClick={onRefreshSuggestions}
                    title={suggestionsFromAI ? 'ทางลัดจาก AI — แตะเพื่อดูชุดอื่น' : 'สุ่มทางลัดชุดใหม่'}
                    aria-label="สุ่มทางลัดชุดใหม่"
                    className="shrink-0 p-1.5 rounded-full text-slate-400 hover:text-amber-300 hover:bg-white/10 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Input */}
          <div className="shrink-0 pb-[env(safe-area-inset-bottom,0px)]">{inputBar}</div>
        </div>
  );
};
