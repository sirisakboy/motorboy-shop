import React, { useRef, useEffect, useState } from 'react';
import { ChatMessage, BigGoPart, BigGoPartOfferGroup, InventoryItem } from '../../types';
import {
  Volume2,
  ShoppingBag,
  Brain,
  Plus,
  FileText,
  Trash2,
  ExternalLink,
  ArrowUpDown
} from 'lucide-react';
import { AnimatedEmoji } from '../ui/AnimatedEmoji';
import { BigGoPartCard } from './BigGoPartCard';
import { PartOfferPicker } from './PartOfferPicker';
import { AiSourceBadge } from './AiSourceBadge';
import { GarageActionCard } from './GarageActionCard';
import { MOTORBOY_LOGO, RCMB_MASCOT_AVATAR, RCMB_LOGO } from '../../assets/logo';
import { speechService } from '../../services/speechService';
import {
  loadChatOrderSettings,
  saveChatOrderSettings,
  orderMessages,
  type ChatOrderSettings,
} from '../../lib/chatOrder';
import type { MemoryCategory } from '../../services/aiMemoryService';
const motorboyLogo = RCMB_MASCOT_AVATAR;

const MEMORY_CATEGORY_LABELS: Record<string, string> = {
  shop_rule: 'กฎ & นโยบายร้าน',
  repair_style: 'สไตล์งานช่างบอย',
  learned_solution: 'วิธีซ่อมแก้จบ',
  customer_bike: 'สเปกรถลูกค้า',
  part_pricing: 'ราคา & ค่าแรงร้าน',
  technician_tip: 'ทริคช่างหน้างาน',
};

interface AIChatAnalyzerProps {
  messages: ChatMessage[];
  inventoryItems?: InventoryItem[];
  loading: boolean;
  onSpeak: (text: string, messageId?: string) => void;
  onAddToInvoice?: (part: BigGoPart, includeService?: boolean) => void;
  onAddAllToInvoice?: (parts: BigGoPart[], includeService?: boolean) => void;
  /**
   * ตัวเลือกอะไหล่แบบทีละรายการ (มติลูกพี่ 2026-11-30):
   * ช่างกดเลือกร้าน/รายการจริง 1 ใบ → เข้าบิล แล้วแชทค่อยเปิดรายการอะไหล่ถัดไป
   */
  onPickPartOffer?: (messageId: string, group: BigGoPartOfferGroup, offer: BigGoPart) => void;
  onSkipPartGroup?: (messageId: string, group: BigGoPartOfferGroup) => void;
  onUndoPartGroup?: (messageId: string, group: BigGoPartOfferGroup) => void;
  addedPartNames?: string[];
  onConfirmAction?: (action: any) => void;
  onCancelAction?: (actionId: string) => void;
  onUndoAction?: (actionId: string) => void;
  undoableActionId?: string | null;
  onConfirmAndInvoice?: (action: any) => void;
  onOpenInvoice?: (data?: any) => void;
  onOpenInventory?: () => void;
  onOpenCustomers?: () => void;
  onOpenHistory?: () => void;
  onUpdateJobStatus?: (status: 'pending' | 'repairing' | 'waiting_for_parts' | 'completed') => void;
  onUpdateMemoryCategory?: (memoryId: string, category: MemoryCategory) => void;
  onDeleteMemory?: (memoryId: string) => void;
  onOpenAIMemory?: () => void;
}

export const AIChatAnalyzer: React.FC<AIChatAnalyzerProps> = ({
  messages,
  inventoryItems = [],
  loading,
  onSpeak,
  onAddToInvoice,
  onAddAllToInvoice,
  onPickPartOffer,
  onSkipPartGroup,
  onUndoPartGroup,
  addedPartNames = [],
  onConfirmAction,
  onCancelAction,
  onUndoAction,
  undoableActionId = null,
  onConfirmAndInvoice,
  onOpenInvoice,
  onOpenInventory,
  onOpenCustomers,
  onOpenHistory,
  onUpdateJobStatus,
  onUpdateMemoryCategory,
  onDeleteMemory,
  onOpenAIMemory,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [activeSpeakingMsgId, setActiveSpeakingMsgId] = useState<string | null>(null);
  // ลำดับแชทแบบกลับด้าน (มติร้าน: ท้ายขึ้นบน อ่านล่าง→บน) — ค่าเริ่มต้นตามวิธีอ่านของลูกพี่
  const [chatOrder, setChatOrder] = useState<ChatOrderSettings>(() => loadChatOrderSettings());
  const [orderNote, setOrderNote] = useState('');

  // Sync with global speechService
  useEffect(() => {
    const unsubscribe = speechService.subscribeSpeaking((isSpeaking, msgId) => {
      setActiveSpeakingMsgId(isSpeaking ? msgId : null);
    });
    return () => unsubscribe();
  }, []);

  // Auto-scroll ไป "ปลายล่าสุด" ของลำดับที่เลือก: โหมดกลับด้าน = บนสุด · โหมดปกติ = ล่างสุด
  const scrollFor = (reversed: boolean, behavior: ScrollBehavior = 'smooth') => {
    if (reversed) {
      if (containerRef.current) containerRef.current.scrollTo({ top: 0, behavior });
      return;
    }
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior, block: 'end' });
    }
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollFor(chatOrder.reversed, 'smooth');
    const timer = setTimeout(() => scrollFor(chatOrder.reversed, 'auto'), 100);
    return () => clearTimeout(timer);
  }, [messages, loading, chatOrder.reversed]);

  const handleToggleChatOrder = () => {
    const next = { reversed: !chatOrder.reversed };
    const res = saveChatOrderSettings(next);
    if (res.ok === false) {
      setOrderNote(res.reason);
      return;
    }
    setOrderNote('');
    setChatOrder(next);
    setTimeout(() => scrollFor(next.reversed, 'smooth'), 0);
  };

  // Simple markdown renderer for AI responses
  const renderMarkdown = (text: string): React.ReactNode[] => {
    const lines = text.split('\n');
    const elements: React.ReactNode[] = [];

    lines.forEach((line, i) => {
      const trimmed = line.trim();

      // Skip empty lines but add spacing
      if (!trimmed) {
        elements.push(<div key={i} className="h-1.5" />);
        return;
      }

      // Header lines: 🔍 **1. ...** or ⚙️ **2. ...**
      const headerMatch = trimmed.match(/^(🔍|⚙️|📦|🛠️|💰|💡|⚡|📌|🚨)\s*\*\*(.+?)\*\*/);
      if (headerMatch) {
        elements.push(
          <div key={i} className="flex items-center gap-2 mt-3 mb-1.5 first:mt-0">
            <AnimatedEmoji emoji={headerMatch[1]} className="inline-block text-base" />
            <span className="font-bold text-sm text-[var(--color-warning)]">{headerMatch[2]}</span>
          </div>
        );
        return;
      }

      // Bold text with **...**
      if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
        elements.push(
          <div key={i} className="font-bold text-[var(--color-text-primary)] mt-2">
            {trimmed.slice(2, -2)}
          </div>
        );
        return;
      }

      // Bullet points: - **text** or - text
      if (trimmed.startsWith('- ')) {
        const content = trimmed.slice(2);
        const boldMatch = content.match(/^\*\*(.+?)\*\*[:：]?\s*(.*)/);
        if (boldMatch) {
          elements.push(
            <div key={i} className="flex gap-2 ml-1 my-0.5">
              <span className="text-[var(--color-accent)] shrink-0 mt-0.5">•</span>
              <span>
                <span className="font-bold text-[var(--color-text-primary)]">{boldMatch[1]}</span>
                {boldMatch[2] && <span className="text-[var(--color-text-primary)]/80">: {boldMatch[2]}</span>}
              </span>
            </div>
          );
        } else {
          // Check for inline bold
          const parts = content.split(/\*\*(.+?)\*\*/g);
          elements.push(
            <div key={i} className="flex gap-2 ml-1 my-0.5">
              <span className="text-[var(--color-accent)] shrink-0 mt-0.5">•</span>
              <span className="text-[var(--color-text-primary)]/80">
                {parts.map((part, j) =>
                  j % 2 === 1 ? <strong key={j} className="text-[var(--color-text-primary)]">{part}</strong> : part
                )}
              </span>
            </div>
          );
        }
        return;
      }

      // Numbered lines: 1. text
      const numMatch = trimmed.match(/^(\d+)\.\s+(.+)/);
      if (numMatch) {
        elements.push(
          <div key={i} className="flex gap-2 ml-1 my-0.5">
            <span className="font-bold text-[var(--color-accent)] shrink-0 w-5 text-right">{numMatch[1]}.</span>
            <span className="text-[var(--color-text-primary)]/80">{numMatch[2]}</span>
          </div>
        );
        return;
      }

      // Lines with inline bold: some **bold** text
      if (trimmed.includes('**')) {
        const parts = trimmed.split(/\*\*(.+?)\*\*/g);
        elements.push(
          <div key={i} className="text-[var(--color-text-primary)]/80 my-0.5">
            {parts.map((part, j) =>
              j % 2 === 1 ? <strong key={j} className="text-[var(--color-text-primary)]">{part}</strong> : part
            )}
          </div>
        );
        return;
      }

      // Regular text with emoji animation
      const emojiParts = trimmed.split(/([🛠️⚠️💰💡⚡📌🔍🛒🚨])/g);
      elements.push(
        <div key={i} className="text-[var(--color-text-primary)]/80 my-0.5">
          {emojiParts.map((part, j) => {
            if (['🛠️', '⚠️', '💰', '💡', '⚡', '📌', '🔍', '🛒', '🚨'].includes(part)) {
              return <AnimatedEmoji key={j} emoji={part} className="inline-block" />;
            }
            return part;
          })}
        </div>
      );
    });

    return elements;
  };

  const renderContent = (content: string | React.ReactNode) => {
    if (typeof content !== 'string') return content;
    return renderMarkdown(content);
  };

  const ordered = orderMessages(messages, chatOrder.reversed);

  return (
    <>
      {/* แถบสลับลำดับแชท — กติการ้าน: วิธีอ่านของลูกพี่คือซ้าย→ขวา ล่าง→บน (ท้ายขึ้นบน) */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 pt-2 pb-1">
        <span className="text-[10px] text-slate-500 font-mono min-w-0 truncate" title={orderNote}>
          {orderNote || `ลำดับแชท: ${chatOrder.reversed ? 'ท้ายขึ้นบน (อ่านล่าง→บน)' : 'ปกติ (หัวขึ้นบน)'}`}
        </span>
        <button
          type="button"
          onClick={handleToggleChatOrder}
          title="สลับลำดับแชท: ท้ายขึ้นบน (วิธีอ่านของลูกพี่) / ปกติ — ข้อความใหม่เด้งมาที่ปลายล่าสุดเอง ไม่ต้องเลื่อนกลับจุดเดิม"
          aria-label="สลับลำดับแชท"
          className="min-h-[48px] px-3 rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 transition cursor-pointer shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>กลับลำดับ</span>
        </button>
      </div>
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 custom-scrollbar"
      >
      {ordered.map((msg, idx) => (
        <div
          key={msg.id}
          className={`w-fit max-w-[94%] p-3.5 rounded-2xl text-sm leading-relaxed shadow-lg animate-fadeIn ${
            msg.role === 'user'
              ? 'bg-amber-500/15 border border-amber-500/30 text-amber-100 self-end ml-auto rounded-br-[4px]'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)] self-start mr-auto rounded-bl-[4px] backdrop-blur-md'
          }`}
        >
          {msg.role === 'assistant' && (
            <div className="bubble-header flex items-center justify-between gap-2 mb-3 pb-2 border-b border-[var(--border)] font-mono text-[11px] text-amber-400">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-full overflow-hidden border border-amber-400/50 shrink-0 shadow-sm">
                  <img
                    src={RCMB_MASCOT_AVATAR}
                    alt="Racing MotorBoy"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <span className="font-semibold text-amber-300 truncate">Racing MotorBoy (RCMB)</span>
                {msg.timestamp && (
                  <>
                    <span className="opacity-40" aria-hidden="true">·</span>
                    <span className="opacity-60 text-slate-400 tabular-nums">{msg.timestamp}</span>
                  </>
                )}
              </div>
              <AiSourceBadge
                source={msg.aiSource}
                model={msg.aiModel}
                department={msg.aiDepartmentName}
                mediaAnalyzed={msg.mediaAnalyzed}
                notice={msg.aiNotice}
                probing={loading && idx === messages.length - 1 && !msg.aiSource}
              />
            </div>
          )}

          {msg.role === 'assistant' && msg.motozmoReferences?.length ? (
            <aside className="mb-3 rounded-lg border border-sky-500/30 bg-sky-950/20 px-3 py-2 text-[11px] leading-snug" aria-label="แหล่งอ้างอิงเสริมจาก Motozmo">
              <div className="font-bold text-sky-200">แหล่งเสริมจาก Motozmo · บทความภายนอก</div>
              <div className="mt-0.5 text-slate-400">ไม่ใช่ข้อมูลร้านหรือคู่มือ OEM ที่ยืนยันสเปก</div>
              <ul className="mt-1.5 space-y-1">
                {msg.motozmoReferences.slice(0, 3).map((reference, referenceIndex) => (
                  <li key={`${reference.url}-${referenceIndex}`}>
                    <a
                      href={reference.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[28px] items-center gap-1 text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-100"
                    >
                      <span>{reference.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </aside>
          ) : null}

          {msg.role === 'assistant' && msg.mediaAnalyzed === false && (
            <div className="mb-3 px-2.5 py-2 rounded-lg bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200 leading-snug">
              ⚠️ Local-0.1 ยังไม่ได้วิเคราะห์รูปภาพ/เฟรมวิดีโอที่แนบมา
              {msg.aiNotice && msg.aiSource !== 'offline_isan' && msg.aiSource !== 'offline_fallback' ? ` (${msg.aiNotice})` : ''}
            </div>
          )}

          {/* Diagnostic Image preview */}
          {msg.image && (
            <div className="mb-3 space-y-1">
              <div className="text-[11px] font-medium text-amber-300">
                ภาพแนบ · Gemini Vision เมื่อ server key พร้อม
              </div>
              <img
                src={msg.image}
                alt="รูปภาพแนบวิเคราะห์"
                className="max-w-full sm:max-w-[320px] max-h-[260px] rounded-xl border border-[var(--color-border)] object-cover shadow-md"
              />
            </div>
          )}

          {/* Extracted Video Frames preview */}
          {msg.videoFrames && msg.videoFrames.length > 0 && (
            <div className="mb-3 space-y-1.5">
              <div className="text-[11px] font-medium text-sky-300">
                ภาพเฟรมจากวิดีโอ (ไม่รวมเสียง) {msg.videoName ? `· ${msg.videoName}` : ''} ({msg.videoFrames.length} เฟรม)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-w-[360px]">
                {msg.videoFrames.map((frame, fIdx) => (
                  <img
                    key={fIdx}
                    src={frame}
                    alt={`เฟรมวิดีโอ ${fIdx + 1}`}
                    className="w-full h-16 rounded-lg border border-sky-500/30 object-cover"
                  />
                ))}
              </div>
            </div>
          )}

          {/* Attached Audio Player */}
          {msg.audio && (
            <div className="mb-3 space-y-1">
              <div className="text-[11px] font-medium text-rose-300">ไฟล์เสียงในเครื่อง · ไม่ได้ส่งให้แชทวิเคราะห์</div>
              <audio controls src={msg.audio} className="h-8 max-w-full sm:w-72" />
            </div>
          )}

          {/* Main message text */}
          <div className="whitespace-pre-wrap break-words space-y-1.5 text-[var(--color-text-primary)]/90 leading-relaxed font-sans select-text">
            {renderContent(msg.content)}
          </div>

          {/* AI Memory Mapping Card */}
          {msg.learnedMemory && (
            <div className="mt-3 p-3 rounded-xl bg-purple-950/35 border border-purple-500/35 text-purple-200 text-xs flex items-start gap-2.5 animate-in fade-in slide-in-from-top-1">
              <div className="w-7 h-7 rounded-lg bg-purple-500/20 border border-purple-500/40 flex items-center justify-center shrink-0 text-purple-300 mt-0.5">
                <Brain className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-purple-300">
                      {msg.learnedMemory.isUpdated ? 'อัปเดตฐานความรู้แล้ว:' : 'จัดเก็บลง Local Memory แล้ว:'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/20 border border-purple-400/30 text-[10px] font-bold text-purple-200">
                      {MEMORY_CATEGORY_LABELS[msg.learnedMemory.category || 'learned_solution'] || 'ความรู้ร้าน'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {onUpdateMemoryCategory && (
                      <select
                        value={msg.learnedMemory.category || 'learned_solution'}
                        onChange={(e) => onUpdateMemoryCategory(msg.learnedMemory!.id, e.target.value as MemoryCategory)}
                        aria-label="เปลี่ยนหมวดหมู่ความจำ"
                        className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-purple-500/30 text-[10px] text-purple-200 focus:outline-none cursor-pointer"
                      >
                        {Object.entries(MEMORY_CATEGORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    )}
                    {onOpenAIMemory && (
                      <button
                        type="button"
                        onClick={onOpenAIMemory}
                        className="p-1 rounded text-purple-300 hover:text-white hover:bg-purple-500/20 transition cursor-pointer"
                        title="เปิดดูคลัง AI Memory Mapping"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDeleteMemory && (
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(msg.learnedMemory!.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        title="ลบความจำนี้ออก"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="font-bold text-white text-xs">{msg.learnedMemory.title}</div>
                <p className="text-[11px] text-purple-100/85 leading-relaxed">
                  {msg.learnedMemory.content}
                </p>
                {(msg.learnedMemory.bikeModel || (msg.learnedMemory.tags && msg.learnedMemory.tags.length > 0)) && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {msg.learnedMemory.bikeModel && (
                      <span className="px-1.5 py-px rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-300">
                        {msg.learnedMemory.bikeModel}
                      </span>
                    )}
                    {msg.learnedMemory.tags?.slice(0, 4).map((tag, tIdx) => (
                      <span
                        key={tIdx}
                        className="px-1.5 py-px rounded bg-slate-900/70 border border-slate-700 text-[10px] text-slate-300"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AI Garage Action Card */}
          {msg.action && (
            <GarageActionCard
              action={msg.action}
              inventoryItems={inventoryItems}
              onConfirm={onConfirmAction}
              onCancel={onCancelAction}
              onUndo={onUndoAction}
              canUndo={Boolean(undoableActionId && msg.action.id === undoableActionId)}
              onConfirmAndInvoice={onConfirmAndInvoice}
              onOpenInvoice={onOpenInvoice}
              onOpenInventory={onOpenInventory}
              onOpenCustomers={onOpenCustomers}
              onOpenHistory={onOpenHistory}
              onUpdateJobStatus={onUpdateJobStatus}
            />
          )}

          {/* ตัวเลือกอะไหล่แบบทีละรายการ: 1 รายการ = ไม่เกิน 4 ร้าน พร้อมรูปจริงจาก BigGo
              (รายการที่เลือก/ข้ามแล้วจะยุบเหลือบรรทัดเดียว → ประวัติแชทไม่ยาวจนย้อนดูยาก) */}
          {(msg.partGroups?.length || msg.partGroupsNote) && (
            <PartOfferPicker
              groups={msg.partGroups || []}
              decisions={msg.partDecisions}
              note={msg.partGroupsNote}
              addedPartNames={addedPartNames}
              onPick={onPickPartOffer ? (group, offer) => onPickPartOffer(msg.id, group, offer) : undefined}
              onSkip={onSkipPartGroup ? (group) => onSkipPartGroup(msg.id, group) : undefined}
              onUndo={onUndoPartGroup ? (group) => onUndoPartGroup(msg.id, group) : undefined}
              onOpenInvoice={onOpenInvoice ? () => onOpenInvoice() : undefined}
            />
          )}

          {/* BigGo Part Recommendations Cards (ทางเก่า: ใช้เฉพาะข้อความที่ยังไม่มีกลุ่มตัวเลือก) */}
          {!msg.partGroups?.length && msg.parts && msg.parts.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[var(--color-border)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-warning)]">
                  <ShoppingBag className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>อะไหล่แนะนำตรงรุ่นและราคาเปรียบเทียบจาก BigGo TH:</span>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {onAddAllToInvoice && (
                    <>
                      <button
                        type="button"
                        onClick={() => onAddAllToInvoice(msg.parts!)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                        title="เพิ่มอะไหล่ทั้งหมดนี้ลงในบิลคิดเงินทันที"
                      >
                        <Plus className="w-3 h-3 text-emerald-400" />
                        <span>⚡ ดึงลงบิลทั้งหมด ({msg.parts.length})</span>
                      </button>
                      {msg.parts.some((part) => Number(part.servicePrice) > 0) && (
                        <button
                          type="button"
                          onClick={() => onAddAllToInvoice(msg.parts!, true)}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border border-amber-500/30 text-[10px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                          title="ใช้ราคาพร้อมบริการกับรายการคลังที่มีราคาชุด รายการอื่นใช้ราคาปกติ"
                        >
                          <Plus className="w-3 h-3" />
                          <span>⚡ ทั้งหมดพร้อมบริการ</span>
                        </button>
                      )}
                    </>
                  )}
                  {onOpenInvoice && (
                    <button
                      type="button"
                      onClick={() => onOpenInvoice()}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                      title="เปิดดูบิลคิดเงินและใบเสนอราคา"
                    >
                      <FileText className="w-3 h-3 text-amber-400" />
                      <span>เปิดบิล</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {msg.parts.map((part) => {
                  const isAdded = addedPartNames.some(
                    (name) => name && part.name && name.toLowerCase() === part.name.trim().toLowerCase()
                  );
                  return (
                    <BigGoPartCard
                      key={part.id}
                      part={part}
                      isAdded={isAdded}
                      onAddToInvoice={onAddToInvoice}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {msg.role === 'assistant' && msg.content && (
            <div className="mt-3 pt-2.5 border-t border-[var(--color-border)] flex items-center justify-between">
              <button
                type="button"
                onClick={() => typeof msg.content === 'string' && onSpeak(msg.content, msg.id)}
                className={`pill-btn mt-2 bg-white/[0.04] hover:bg-white/[0.08] text-amber-400 border border-[var(--border)] text-xs flex items-center gap-2 py-2 px-4 font-medium transition cursor-pointer ${
                  activeSpeakingMsgId === msg.id ? 'ring-2 ring-amber-500/50 bg-amber-500/10' : ''
                }`}
                title={
                  activeSpeakingMsgId === msg.id
                    ? 'กำลังอ่านเสียงตอบกลับ (คลิกเพื่อหยุดเสียง)'
                    : 'ฟังเสียงตอบกลับจาก Racing MotorBoy (RCMB)'
                }
              >
                {activeSpeakingMsgId === msg.id ? (
                  <>
                    <div className="flex items-end gap-0.5 h-3.5 px-0.5">
                      <span className="w-1 bg-amber-300 rounded-full h-3 audio-bar-1" />
                      <span className="w-1 bg-amber-300 rounded-full h-3.5 audio-bar-2" />
                      <span className="w-1 bg-amber-300 rounded-full h-2 audio-bar-3" />
                    </div>
                    <span>กำลังอ่านเสียง... (กดหยุด)</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>🔊 ฟังเสียงตอบกลับ</span>
                  </>
                )}
              </button>
              <span className="text-[10px] text-[var(--color-text-muted)] font-mono">{msg.timestamp}</span>
            </div>
          )}
        </div>
      ))}

      {loading && (
        <div className="flex items-center gap-2.5 bg-[var(--color-surface)] border border-[var(--color-accent)]/40 text-[var(--color-warning)] text-xs font-bold px-4 py-3 rounded-2xl w-fit shadow-md animate-pulse">
          <div className="w-4 h-4 border-2 border-[var(--color-accent)] border-b-transparent rounded-full animate-spin" />
          <span>Racing MotorBoy (RCMB) กำลังวิเคราะห์ข้อมูลและค้นหาอะไหล่...</span>
        </div>
      )}
      <div ref={messagesEndRef} className="h-1" />
      </div>
      {/* พจนานุกรมถูกย้ายไปทำงานเบื้องหลังใน shopKnowledgeBridge.ts */}
    </>
  );
};
