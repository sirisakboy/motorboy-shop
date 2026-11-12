import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Maximize2, Minimize2, RefreshCw, SquarePen, Sparkles, X } from 'lucide-react';
import { RCMB_MASCOT_AVATAR } from '../../assets/logo';
import { speechService } from '../../services/speechService';
import type { MascotScreenContext } from '../../services/mascotContext';

export type MascotMode = 'closed' | 'panel' | 'full';

interface MascotAssistantProps {
  mode: MascotMode;
  onModeChange: (mode: MascotMode) => void;
  /** หน้าจอ/ฟีเจอร์ที่ช่างเปิดอยู่ตอนนี้ */
  screen: MascotScreenContext;
  /** ทางลัดคำถาม (AI คิดเอง + จากข้อมูลร้านสด) */
  suggestions: string[];
  /** true = ชุดนี้มาจาก AI หลังคำตอบล่าสุด */
  suggestionsFromAI?: boolean;
  onPickSuggestion: (text: string) => void;
  onRefreshSuggestions: () => void;
  onNewChat: () => void;
  /** กำลังรอคำตอบ */
  busy: boolean;
  /** ข้อความล่าสุดของ AI (ไว้โชว์ในฟองคำพูดตอนพับอยู่) */
  lastAssistantText?: string;
  lastAssistantId?: string;
  /** ซ่อนทั้งตัว (เช่น ระหว่างโหมดโทร/มือเลอะที่ใช้ไมค์เต็มจอ) */
  hidden?: boolean;
  /** เนื้อแชท + ช่องพิมพ์ ส่งมาจาก App (ใช้ state แชทชุดเดียวกันทั้งแอป) */
  chat: React.ReactNode;
  inputBar: React.ReactNode;
  /** แถบเล็กเหนือแชท (เช่น ตัวติดตามอะไหล่ของเคส) */
  topSlot?: React.ReactNode;
}

type Side = 'left' | 'right';
interface BubblePos {
  side: Side;
  /** ระยะจากขอบล่างของจอ (px) */
  bottom: number;
}

const POS_KEY = 'motorboy:mascot_pos';
const BUBBLE = 60;
const EDGE = 12;

function defaultBottom(): number {
  // มือถือมีแถบเมนูล่าง 56px — ลอยเหนือแถบ
  return typeof window !== 'undefined' && window.innerWidth < 1024 ? 76 : 24;
}

function loadPos(): BubblePos {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if ((p.side === 'left' || p.side === 'right') && typeof p.bottom === 'number') return p;
    }
  } catch {
    // ignore
  }
  return { side: 'right', bottom: defaultBottom() };
}

function clampBottom(bottom: number): number {
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  return Math.min(Math.max(bottom, EDGE), Math.max(EDGE, h - BUBBLE - EDGE));
}

/**
 * มาสคอต AI ลอยอิสระ
 * - พับเป็นตัวมาสคอต ลากย้ายได้ทุกที่ (เกาะขอบซ้าย/ขวา จำตำแหน่งไว้)
 * - กางเป็นหน้าต่างแชท / ขยายเต็มจอ — ลอยทับได้ทุกหน้าต่างของแอป
 * - รู้ว่าตอนนี้อยู่หน้าไหน โชว์ป้ายโฟกัส + ทางลัดคำถามของหน้านั้น (ไม่ตายตัว)
 */
export const MascotAssistant: React.FC<MascotAssistantProps> = ({
  mode,
  onModeChange,
  screen,
  suggestions,
  suggestionsFromAI,
  onPickSuggestion,
  onRefreshSuggestions,
  onNewChat,
  busy,
  lastAssistantText,
  lastAssistantId,
  hidden,
  chat,
  inputBar,
  topSlot,
}) => {
  const [pos, setPos] = useState<BubblePos>(loadPos);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; offX: number; offY: number; moved: boolean } | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const isOpen = mode !== 'closed';

  useEffect(() => speechService.subscribeSpeaking((speaking) => setIsSpeaking(speaking)), []);

  // จอหมุน/ย่อขยาย — ดึงมาสคอตกลับเข้าจอ
  useEffect(() => {
    const onResize = () => setPos((p) => ({ ...p, bottom: clampBottom(p.bottom) }));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const showPeek = useCallback((text: string, ms = 6000) => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    setPeek(text);
    peekTimer.current = setTimeout(() => setPeek(null), ms);
  }, []);

  useEffect(() => () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
  }, []);

  // เปลี่ยนหน้า → มาสคอตทักเรื่องของหน้านั้น (เฉพาะตอนพับอยู่)
  const firstScreen = useRef(true);
  useEffect(() => {
    if (firstScreen.current) {
      firstScreen.current = false;
      const t = setTimeout(() => showPeek(screen.hint, 7000), 1200);
      return () => clearTimeout(t);
    }
    if (!isOpen && screen.hint) showPeek(screen.hint);
    // ตั้งใจฟังเฉพาะการเปลี่ยนหน้า ไม่ใช่ทุกครั้งที่ข้อมูลในหน้าขยับ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.id]);

  // มีคำตอบใหม่ตอนพับอยู่ → ขึ้นจุดแจ้งเตือน + ฟองคำพูดย่อ
  const seenAssistantId = useRef(lastAssistantId);
  useEffect(() => {
    if (!lastAssistantId || lastAssistantId === seenAssistantId.current || busy) return;
    seenAssistantId.current = lastAssistantId;
    if (!isOpen && lastAssistantText) {
      setUnread(true);
      const flat = lastAssistantText.replace(/[*#`>\-]/g, '').replace(/\s+/g, ' ').trim();
      showPeek(flat.length > 90 ? `${flat.slice(0, 88)}…` : flat, 9000);
    }
  }, [lastAssistantId, lastAssistantText, busy, isOpen, showPeek]);

  useEffect(() => {
    if (isOpen) {
      setUnread(false);
      setPeek(null);
    }
  }, [isOpen]);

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

  // ---- ลากย้ายมาสคอต ----
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, offX: e.clientX - rect.left, offY: e.clientY - rect.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    d.moved = true;
    setPeek(null);
    const x = Math.min(Math.max(e.clientX - d.offX, 0), window.innerWidth - BUBBLE);
    const y = Math.min(Math.max(e.clientY - d.offY, 0), window.innerHeight - BUBBLE);
    setDrag({ x, y });
  };
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (d?.moved && drag) {
      const side: Side = drag.x + BUBBLE / 2 < window.innerWidth / 2 ? 'left' : 'right';
      const next = { side, bottom: clampBottom(window.innerHeight - drag.y - BUBBLE) };
      setPos(next);
      setDrag(null);
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return;
    }
    setDrag(null);
    onModeChange('panel');
  };

  if (hidden) return null;

  const state: 'thinking' | 'speaking' | 'idle' = busy ? 'thinking' : isSpeaking ? 'speaking' : 'idle';

  const bubbleStyle: React.CSSProperties = drag
    ? { left: drag.x, top: drag.y }
    : { [pos.side]: EDGE, bottom: `calc(${pos.bottom}px + env(safe-area-inset-bottom, 0px))` } as React.CSSProperties;

  return (
    <>
      {/* ---------- พับ: ตัวมาสคอตลอย ---------- */}
      {!isOpen && (
        <div className="fixed z-[90] select-none" style={bubbleStyle}>
          {peek && !drag && (
            <button
              type="button"
              onClick={() => onModeChange('panel')}
              className={`mascot-peek absolute bottom-[calc(100%+10px)] ${pos.side === 'right' ? 'right-0 origin-bottom-right' : 'left-0 origin-bottom-left'} w-max max-w-[min(260px,calc(100vw-32px))] text-left px-3.5 py-2.5 rounded-2xl ${pos.side === 'right' ? 'rounded-br-md' : 'rounded-bl-md'} bg-[#151925] border border-amber-500/40 shadow-2xl shadow-black/60 cursor-pointer`}
            >
              <span className="flex items-center gap-1.5 text-[10px] font-bold text-amber-400 mb-0.5">
                <Sparkles className="w-3 h-3" />
                {screen.title}
              </span>
              <span className="block text-xs leading-snug text-slate-100">{peek}</span>
            </button>
          )}

          <button
            type="button"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              dragRef.current = null;
              setDrag(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onModeChange('panel');
              }
            }}
            aria-label={`เปิดผู้ช่วย AI — กำลังโฟกัส ${screen.title}`}
            title="แตะเพื่อคุย • ลากเพื่อย้าย • Ctrl+K"
            className={`mascot-bubble mascot-${state} relative block rounded-full touch-none ${drag ? 'cursor-grabbing scale-110' : 'cursor-grab'} transition-transform`}
            style={{ width: BUBBLE, height: BUBBLE }}
          >
            <span className="mascot-ring absolute -inset-1 rounded-full" aria-hidden />
            <img
              src={RCMB_MASCOT_AVATAR}
              alt=""
              draggable={false}
              className="relative w-full h-full rounded-full object-cover border-2 border-amber-400/80 shadow-xl shadow-black/60 pointer-events-none"
            />
            {state !== 'idle' && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 flex items-end gap-[3px] px-1.5 py-1 rounded-full bg-[#0b0d12] border border-amber-500/50" aria-hidden>
                <span className="mascot-dot" />
                <span className="mascot-dot" style={{ animationDelay: '0.15s' }} />
                <span className="mascot-dot" style={{ animationDelay: '0.3s' }} />
              </span>
            )}
            {unread && state === 'idle' && (
              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 ring-2 ring-[#0b0d12]" aria-label="มีคำตอบใหม่" />
            )}
          </button>
        </div>
      )}

      {/* ---------- กาง: หน้าต่างแชทลอย ---------- */}
      {isOpen && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="ผู้ช่วย AI Racing MotorBoy"
          className={`mascot-panel fixed z-[90] flex flex-col overflow-hidden bg-[#0e1119] border border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.7)] ${
            mode === 'full'
              ? 'inset-0 sm:inset-4 lg:inset-x-[12%] lg:inset-y-6 sm:rounded-3xl'
              : `inset-x-0 bottom-0 h-[82dvh] rounded-t-3xl sm:inset-x-auto sm:bottom-4 sm:h-[min(700px,calc(100dvh-2rem))] sm:w-[430px] sm:rounded-3xl ${
                  pos.side === 'left' ? 'sm:left-4' : 'sm:right-4'
                }`
          }`}
        >
          {/* Header */}
          <div className="shrink-0 flex items-center gap-2.5 pl-3 pr-2 py-2.5 border-b border-white/10 bg-gradient-to-r from-[#171226] via-[#121622] to-[#0e1119]">
            <div className={`mascot-bubble mascot-${state} relative w-10 h-10 rounded-full shrink-0`}>
              <span className="mascot-ring absolute -inset-0.5 rounded-full" aria-hidden />
              <img src={RCMB_MASCOT_AVATAR} alt="" className="relative w-full h-full rounded-full object-cover border border-amber-400/70" />
            </div>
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
      )}
    </>
  );
};
