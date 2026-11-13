import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Maximize2, Minimize2, RefreshCw, SquarePen, Sparkles, X } from 'lucide-react';
import { RCMB_MASCOT_AVATAR } from '../../assets/logo';
import { speechService } from '../../services/speechService';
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
  onPickSuggestion: (text: string) => void;
  onRefreshSuggestions: () => void;
  onNewChat: () => void;
  busy: boolean;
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
  onPickSuggestion,
  onRefreshSuggestions,
  onNewChat,
  busy,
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
                <span className="text-[10px] text-slate-400 shrink-0">
                  {state === 'thinking' ? 'กำลังคิด…' : state === 'speaking' ? 'กำลังพูด…' : 'พร้อมช่วย'}
                </span>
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

          {/* ทางลัดคำถาม — ไม่ตายตัว: AI คิดเองหลังตอบ / สร้างจากข้อมูลร้านสด */}
          {suggestions.length > 0 && !busy && (
            <div className="shrink-0 flex items-center gap-1.5 px-2.5 pt-2 border-t border-white/[0.06]">
              <div className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onPickSuggestion(s)}
                    className="shrink-0 max-w-[260px] truncate px-3 py-1.5 rounded-full text-xs text-slate-100 bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 hover:border-amber-500/50 transition cursor-pointer"
                    title={s}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onRefreshSuggestions}
                title={suggestionsFromAI ? 'ทางลัดจาก AI — แตะเพื่อดูชุดอื่น' : 'สุ่มทางลัดชุดใหม่'}
                aria-label="สุ่มทางลัดชุดใหม่"
                className="shrink-0 p-1.5 rounded-full text-slate-400 hover:text-amber-300 hover:bg-white/10 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Input */}
          <div className="shrink-0 pb-[env(safe-area-inset-bottom,0px)]">{inputBar}</div>
        </div>
  );
};
