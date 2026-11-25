import React from 'react';
import { AlertTriangle, ChevronDown, EyeOff, Loader2, RefreshCw, Send, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { MascotBubbleProps } from './mascot.types';

/**
 * กล่องข้อความของมาสคอต — UI ล้วน
 * เรียงจากบนลงล่าง: หัว → ข้อความ → ตัวเลขของหน้า → ทางลัด → ปุ่มหลัก → ช่องพิมพ์ → ฟัง/เงียบ/ซ่อน
 * ขนาดตัวอักษรปรับให้อ่านง่ายหน้างานช่าง (ข้อความ 13px, ปุ่ม 11px, ขั้นต่ำ 10px)
 */
export const MascotBubble: React.FC<MascotBubbleProps> = ({
  name,
  focusTitle,
  message,
  accent,
  accentLabel,
  sourceNotice,
  isBusy,
  stats,
  suggestions,
  onPickSuggestion,
  onRefreshSuggestions,
  primaryAction,
  inputValue,
  onInputChange,
  onSend,
  inputPlaceholder = 'ถามอะไรก็ได้...',
  onSpeak,
  isSpeaking,
  muted,
  onToggleMute,
  onMinimize,
  onHide,
  side,
  tail,
  maxHeight,
}) => {
  const canSend = inputValue.trim().length > 0 && !isBusy;
  const footBtn =
    'inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-bold text-[var(--m-ink-3)] hover:text-[var(--m-ink)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--m-accent)]';

  return (
    <div className="relative pointer-events-auto">
      <div
        className="mascot-bubble-card flex flex-col gap-2 p-3 overflow-y-auto overscroll-contain"
        style={maxHeight ? { maxHeight } : undefined}
      >
        {/* 1) หัว: ชื่อ + หน้าที่โฟกัส + ปุ่มย่อ */}
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3 h-3 shrink-0 text-[var(--m-accent)]" aria-hidden />
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--m-accent)] shrink-0">{name}</span>
          {focusTitle && (
            <span className="text-[10px] text-[var(--m-ink-2)] truncate" title={`กำลังโฟกัส: ${focusTitle}`}>
              · {focusTitle}
            </span>
          )}
          <button
            type="button"
            onClick={onMinimize}
            aria-label="ย่อมาสคอต"
            title="ย่อ"
            className="ml-auto shrink-0 p-1 -m-1 rounded-lg text-[var(--m-ink-3)] hover:text-[var(--m-ink)] transition-colors cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>

        {/* ป้ายระดับเตือน — มีไอคอน+ข้อความ ไม่พึ่งสีอย่างเดียว */}
        {accent !== 'normal' && accentLabel && (
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--m-accent)]">
            <span className={`relative flex w-2 h-2 ${accent === 'critical' ? 'animate-pulse' : ''}`} aria-hidden>
              <span className="w-2 h-2 rounded-full bg-[var(--m-accent)]" />
            </span>
            <AlertTriangle className="w-3 h-3" aria-hidden />
            <span>{accentLabel}</span>
          </div>
        )}

        {sourceNotice && (
          <div className="text-[11px] font-medium text-amber-300/95 border-l-2 border-amber-400/70 pl-2 py-0.5 leading-snug">
            {sourceNotice}
          </div>
        )}

        {/* 2) ข้อความ */}
        <div
          role="status"
          aria-live="polite"
          className="text-[13px] leading-relaxed text-[var(--m-ink)] whitespace-pre-wrap break-words max-h-44 overflow-y-auto overscroll-contain select-text pr-0.5"
        >
          {message || (isBusy ? '' : '…')}
          {isBusy && (
            <span className="inline-flex items-center gap-1.5 text-[var(--m-ink-2)]">
              {message ? ' ' : ''}
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
              {!message && <span>กำลังคิด…</span>}
            </span>
          )}
        </div>

        {/* 3) ตัวเลขของหน้านี้ (ค่าจริงที่ได้รับเท่านั้น) */}
        {stats && stats.length > 0 && (
          <div
            className="grid gap-1.5 rounded-xl bg-[var(--m-sunken)] border border-[var(--m-line)] px-2.5 py-2"
            style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 3)}, minmax(0, 1fr))` }}
          >
            {stats.slice(0, 3).map((s) => (
              <div key={s.label} className="min-w-0">
                <div className="text-[10px] text-[var(--m-ink-3)] truncate">{s.label}</div>
                <div className="font-mono text-[12px] font-bold text-[var(--m-ink)] truncate">{s.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* ทางลัดคำถามของหน้านี้ — ไม่ตายตัว */}
        {suggestions && suggestions.length > 0 && !isBusy && (
          <div className="flex items-start gap-1">
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              {suggestions.slice(0, 3).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onPickSuggestion?.(s)}
                  title={s}
                  className="w-full text-left truncate px-2.5 py-1.5 rounded-[10px] text-[12px] text-[var(--m-ink)] bg-white/[0.04] hover:bg-[color-mix(in_srgb,var(--m-accent)_16%,transparent)] border border-[var(--m-line)] hover:border-[color-mix(in_srgb,var(--m-accent)_50%,transparent)] transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
            {onRefreshSuggestions && (
              <button
                type="button"
                onClick={onRefreshSuggestions}
                aria-label="สุ่มทางลัดชุดใหม่"
                title="สุ่มทางลัดชุดใหม่"
                className="shrink-0 p-1.5 rounded-lg text-[var(--m-ink-3)] hover:text-[var(--m-ink)] transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* 4) ปุ่มหลัก */}
        {primaryAction && (
          <button
            type="button"
            onClick={primaryAction.onClick}
            className="w-full h-8 rounded-[14px] text-[11px] font-bold text-[#17130a] bg-[var(--m-accent)] hover:brightness-110 transition cursor-pointer"
          >
            {primaryAction.label}
          </button>
        )}

        {/* 5) ช่องพิมพ์ + ส่ง */}
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSend) onSend();
          }}
        >
          <input
            type="text"
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder={inputPlaceholder}
            aria-label={`พิมพ์ถาม ${name}`}
            enterKeyHint="send"
            className="flex-1 min-w-0 h-9 px-2.5 rounded-xl bg-[var(--m-sunken)] border border-[var(--m-line)] text-base sm:text-[13px] text-[var(--m-ink)] placeholder:text-[var(--m-ink-3)] placeholder:text-[13px] outline-none focus:border-[var(--m-accent)] transition-colors select-text"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label="ส่ง"
            className="shrink-0 w-9 h-9 grid place-items-center rounded-xl bg-[var(--m-accent)] text-[#17130a] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
          >
            {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>

        {/* 6) แถวล่าง: ฟังเสียง · เงียบ · ซ่อน */}
        <div className="flex items-center justify-between -mb-0.5">
          <button type="button" onClick={onSpeak} disabled={!onSpeak || !message} className={`${footBtn} disabled:opacity-40`}>
            {isSpeaking ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Volume2 className="w-3.5 h-3.5" aria-hidden />}
            {isSpeaking ? 'กำลังพูด (กดหยุด)' : 'ให้ AI พูด'}
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-pressed={muted}
              title={muted ? 'เปิดเสียงตอบอัตโนมัติ' : 'ปิดเสียงตอบอัตโนมัติ'}
              className={footBtn}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" aria-hidden /> : <Volume2 className="w-3.5 h-3.5" aria-hidden />}
              {muted ? 'เงียบอยู่' : 'เสียงเปิด'}
            </button>
            <button type="button" onClick={onHide} title="ซ่อนมาสคอต (เหลือชิปเล็กไว้เรียกกลับ)" className={footBtn}>
              <EyeOff className="w-3.5 h-3.5" aria-hidden />
              ซ่อน
            </button>
          </div>
        </div>
      </div>

      {/* หางชี้ไปหาตัวละคร */}
      {tail !== 'none' && (
      <span
        aria-hidden
        className="mascot-bubble-tail"
        style={{
          [side === 'left' ? 'right' : 'left']: -5,
          [tail]: 26,
          ...(side === 'left'
            ? { borderLeft: 'none', borderBottom: 'none' }
            : { borderRight: 'none', borderTop: 'none' }),
        }}
      />
      )}
    </div>
  );
};
