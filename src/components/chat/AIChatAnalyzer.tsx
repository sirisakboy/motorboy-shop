import React, { useRef, useEffect, useState } from 'react';
import { ChatMessage, BigGoPart } from '../../types';
import {
  Volume2,
  ShoppingBag,
  Brain,
  Plus,
  FileText
} from 'lucide-react';
import { AnimatedEmoji } from '../ui/AnimatedEmoji';
import { BigGoPartCard } from './BigGoPartCard';
import { GarageActionCard } from './GarageActionCard';
import { MOTORBOY_LOGO, RCMB_MASCOT_AVATAR, RCMB_LOGO } from '../../assets/logo';
import { speechService } from '../../services/speechService';
const motorboyLogo = RCMB_MASCOT_AVATAR;

interface AIChatAnalyzerProps {
  messages: ChatMessage[];
  loading: boolean;
  onSpeak: (text: string, messageId?: string) => void;
  onAddToInvoice?: (part: BigGoPart) => void;
  onAddAllToInvoice?: (parts: BigGoPart[]) => void;
  addedPartNames?: string[];
  onConfirmAction?: (action: any) => void;
  onCancelAction?: (actionId: string) => void;
  onConfirmAndInvoice?: (action: any) => void;
  onOpenInvoice?: (data?: any) => void;
  onOpenInventory?: () => void;
  onOpenCustomers?: () => void;
  onOpenHistory?: () => void;
  onOpenCalendar?: () => void;
  onUpdateJobStatus?: (status: 'pending' | 'repairing' | 'waiting_for_parts' | 'completed') => void;
}

export const AIChatAnalyzer: React.FC<AIChatAnalyzerProps> = ({
  messages,
  loading,
  onSpeak,
  onAddToInvoice,
  onAddAllToInvoice,
  addedPartNames = [],
  onConfirmAction,
  onCancelAction,
  onConfirmAndInvoice,
  onOpenInvoice,
  onOpenInventory,
  onOpenCustomers,
  onOpenHistory,
  onOpenCalendar,
  onUpdateJobStatus,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [activeSpeakingMsgId, setActiveSpeakingMsgId] = useState<string | null>(null);

  // Sync with global speechService
  useEffect(() => {
    const unsubscribe = speechService.subscribeSpeaking((isSpeaking, msgId) => {
      setActiveSpeakingMsgId(isSpeaking ? msgId : null);
    });
    return () => unsubscribe();
  }, []);

  // Auto-scroll to bottom whenever messages change or during streaming
  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior, block: 'end' });
    }
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom('smooth');
    const timer = setTimeout(() => scrollToBottom('auto'), 100);
    return () => clearTimeout(timer);
  }, [messages, loading]);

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

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6 bg-[var(--color-bg)] custom-scrollbar"
    >
      {messages.map((msg) => (
        <div
          key={msg.id}
          className={`max-w-[95%] sm:max-w-[620px] p-4 sm:p-6 rounded-[24px] text-xs sm:text-sm leading-relaxed shadow-xl animate-fadeIn ${
            msg.role === 'user'
              ? 'bg-amber-500/15 border border-amber-500/30 text-amber-100 self-end ml-auto rounded-br-[4px]'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)] self-start mr-auto rounded-bl-[4px] backdrop-blur-md'
          }`}
        >
          {msg.role === 'assistant' && (
            <div className="bubble-header flex items-center justify-between gap-2 mb-3 pb-2 border-b border-[var(--border)] font-geist-mono text-[0.7rem] text-amber-400">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full overflow-hidden border border-amber-400/50 shrink-0 shadow-sm">
                  <img
                    src={RCMB_MASCOT_AVATAR}
                    alt="Racing MotorBoy"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold tracking-wider text-amber-300">RACING_MOTORBOY_AI</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-600/20 text-red-400 font-mono font-bold">RCMB</span>
                </div>
                <span className="opacity-40">•</span>
                <span className="opacity-60 text-slate-400">{msg.timestamp || '18:46'}</span>
              </div>
              {msg.provider && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-[var(--border)]">
                  {msg.provider === 'public' ? 'Public AI' : 'Gemini'}
                </span>
              )}
            </div>
          )}

          {/* Diagnostic Image preview */}
          {msg.image && (
            <div className="mb-3 space-y-1">
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 bg-amber-950/40 border border-amber-800/40 px-2 py-0.5 rounded-md">
                <span>📸 รูปภาพวิเคราะห์อาการเสียหาย</span>
              </div>
              <img
                src={msg.image}
                alt="รูปภาพแนบวิเคราะห์"
                className="max-w-full sm:max-w-[320px] max-h-[260px] rounded-xl border border-[var(--color-border)] object-cover shadow-md"
              />
            </div>
          )}

          {/* Main message text */}
          <div className="whitespace-pre-wrap break-words space-y-1.5 text-[var(--color-text-primary)]/90 leading-relaxed font-sans">
            {renderContent(msg.content)}
          </div>

          {/* AI Learned Memory Card */}
          {msg.learnedMemory && (
            <div className="mt-3 p-3 rounded-xl bg-purple-950/40 border border-purple-500/40 text-purple-200 text-xs flex items-start gap-2.5 animate-in fade-in slide-in-from-top-1 shadow-sm">
              <div className="w-6 h-6 rounded-lg bg-purple-500/20 border border-purple-500/40 flex items-center justify-center shrink-0 text-purple-400">
                <Brain className="w-3.5 h-3.5 animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-purple-300 flex items-center gap-1.5 flex-wrap">
                  <span>🧠 AI บันทึกลงความจำ Google Drive ของร้านแล้ว!</span>
                  <span className="px-1.5 py-0.2 rounded bg-purple-500/30 text-[10px] text-purple-200 font-mono">
                    {msg.learnedMemory.title}
                  </span>
                </div>
                <p className="text-[11px] text-purple-200/80 mt-1 leading-relaxed">
                  {msg.learnedMemory.content}
                </p>
              </div>
            </div>
          )}

          {/* AI Garage Action Card */}
          {msg.action && (
            <GarageActionCard
              action={msg.action}
              onConfirm={onConfirmAction}
              onCancel={onCancelAction}
              onConfirmAndInvoice={onConfirmAndInvoice}
              onOpenInvoice={onOpenInvoice}
              onOpenInventory={onOpenInventory}
              onOpenCustomers={onOpenCustomers}
              onOpenHistory={onOpenHistory}
              onOpenCalendar={onOpenCalendar}
              onUpdateJobStatus={onUpdateJobStatus}
            />
          )}

          {/* BigGo Part Recommendations Cards */}
          {msg.parts && msg.parts.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[var(--color-border)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-warning)]">
                  <ShoppingBag className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>อะไหล่แนะนำตรงรุ่นและราคาเปรียบเทียบจาก BigGo TH:</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {onAddAllToInvoice && (
                    <button
                      type="button"
                      onClick={() => onAddAllToInvoice(msg.parts!)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                      title="เพิ่มอะไหล่ทั้งหมดนี้ลงในบิลคิดเงินทันที"
                    >
                      <Plus className="w-3 h-3 text-emerald-400" />
                      <span>⚡ ดึงลงบิลทั้งหมด ({msg.parts.length})</span>
                    </button>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
  );
};
