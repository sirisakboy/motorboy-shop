import React from 'react';
import { AlertTriangle, Check, ChevronDown, EyeOff, Receipt, RefreshCw, Send, Sparkles, ListTree, Volume2, VolumeX, X } from 'lucide-react';
import { isMascotActivityPending, MASCOT_ACTIVITY_PRESENTATION } from './mascot.activity';
import type { MascotActivity, MascotBubbleProps } from './mascot.types';
import { buildQuickRow, splitQuickRow } from '../../lib/approvalQuickRow';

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
  activity,
  activityLabel: activityLabelOverride,
  stats,
  suggestions,
  onPickSuggestion,
  onRefreshSuggestions,
  onOpenPageMenu,
  pageMenuActions = [],
  onClosePageMenu,
  approval,
  onApprovalPress,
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
  const resolvedActivity: MascotActivity = activity ?? (isBusy ? 'working' : 'idle');
  const activityPresentation = MASCOT_ACTIVITY_PRESENTATION[resolvedActivity];
  const activityLabel = activityLabelOverride || activityPresentation.label;
  const showActivityProgress = isBusy || isMascotActivityPending(resolvedActivity);

  // แถวคำถามด่วน + ปุ่มอนุมัติ — กฎ: ปุ่มจริงกินช่องเท่าจำนวนปุ่ม คำถามที่เหลือคงเดิม (src/lib/approvalQuickRow.ts)
  const quickRow = buildQuickRow(suggestions, approval);
  const { approvals, questions } = splitQuickRow(quickRow);
  const hasApproval = approvals.length > 0;
  // 2 ปุ่ม = วางคู่กัน (ประหยัดที่แนวตั้งบนจอแคบ) · 3 ปุ่ม = 2 คอลัมน์ แล้วปุ่มยกเลิกเต็มแถวงดกดพลาด
  const approvalCols = approvals.length >= 3 ? 2 : approvals.length;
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
          {onOpenPageMenu && (
            <button
              type="button"
              onClick={onOpenPageMenu}
              aria-label="แสดงเมนูของหน้าปัจจุบัน"
              title="เมนูหน้านี้"
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--m-line)] bg-white/[0.04] text-[10px] font-bold text-[var(--m-ink-2)] hover:text-[var(--m-ink)] transition-colors"
            >
              <ListTree className="w-3.5 h-3.5 text-[var(--m-accent)]" aria-hidden />
              <span>เมนูหน้านี้</span>
            </button>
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

        {pageMenuActions.length > 0 && (
          <section className="rounded-xl border border-[var(--m-line)] bg-[var(--m-sunken)] p-2.5" aria-label="คีย์ลัดของหน้าปัจจุบัน">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[var(--m-ink)]">คีย์ลัดหน้านี้</div>
                <div className="text-[10px] text-[var(--m-ink-3)]">เปิดฟังก์ชันจริง · ไม่รวมคำสั่งแก้ไขหรือลบข้อมูล</div>
              </div>
              {onClosePageMenu && <button type="button" onClick={onClosePageMenu} className="shrink-0 px-2 py-1 text-[10px] rounded-lg border border-[var(--m-line)] text-[var(--m-ink-2)]">ปิด</button>}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {pageMenuActions.map((action) => (
                <button key={action.id} type="button" onClick={action.onRun} className="min-h-12 min-w-0 px-2 py-2 rounded-lg border border-[var(--m-line)] bg-white/[0.035] text-left text-[11px] text-[var(--m-ink)] hover:border-[var(--m-accent)] transition-colors">
                  <span className="block truncate font-semibold">{action.label}</span>
                  <span className="block truncate text-[9px] text-[var(--m-ink-3)]">{action.kind}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ป้ายระดับเตือน — มีไอคอน+ข้อความ ไม่พึ่งสีอย่างเดียว */}
        {accent !== 'normal' && accentLabel && (
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--m-accent)]">
            <span className={`relative flex w-2 h-2 ${accent === 'critical' ? 'mascot-alert-beacon' : ''}`} aria-hidden>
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

        {resolvedActivity !== 'idle' && (
          <div
            className="mascot-activity-row"
            data-activity={resolvedActivity}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className="mascot-activity-beacon" aria-hidden="true" />
            <span>{activityLabel}</span>
            {showActivityProgress && <span className="mascot-activity-track" aria-hidden="true"><span /></span>}
          </div>
        )}

        {/* 2) ข้อความ */}
        <div
          role="status"
          aria-live="polite"
          className="text-[13px] leading-relaxed text-[var(--m-ink)] whitespace-pre-wrap break-words max-h-44 overflow-y-auto overscroll-contain select-text pr-0.5"
        >
          {message || (isBusy ? '' : '…')}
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

        {/* ทางลัดคำถามของหน้านี้ — ไม่ตายตัว · มีเรื่องรออนุมัติเมื่อไร ปุ่มจริงกินช่องเท่าจำนวนปุ่ม */}
        {quickRow.length > 0 && !isBusy && (
          <div className="flex items-start gap-1">
            <div className="flex-1 min-w-0 flex flex-col gap-2">
              {hasApproval && approval && (
                <div className="flex items-start gap-1.5 text-[11px] font-bold leading-snug text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                  <span className="min-w-0">
                    รออนุมัติ: <span className="text-[var(--m-ink)] font-medium">{approval.title}</span>
                  </span>
                </div>
              )}
              {hasApproval && (
                <div
                  className="grid gap-2"
                  style={{ gridTemplateColumns: `repeat(${approvalCols}, minmax(0, 1fr))` }}
                  role="group"
                  aria-label="ยืนยันหรือยกเลิกการดำเนินการที่ AI เสนอ"
                >
                  {approvals.map((b) => {
                    const Icon = b.tone === 'cancel' ? X : b.tone === 'confirm_invoice' ? Receipt : Check;
                    const skin =
                      b.tone === 'cancel'
                        ? 'bg-rose-600/90 hover:bg-rose-500 border-rose-400/60 text-white'
                        : b.tone === 'confirm_invoice'
                          ? 'bg-amber-500/90 hover:bg-amber-400 border-amber-300/60 text-[#17130a]'
                          : 'bg-emerald-600/90 hover:bg-emerald-500 border-emerald-400/60 text-white';
                    const wide = approvals.length >= 3 && b.tone === 'cancel';
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => onApprovalPress?.(b.buttonId)}
                        title={b.label}
                        aria-label={b.label}
                        className={`${skin} ${wide ? 'col-span-full' : ''} min-h-[48px] px-2 py-2 rounded-xl border text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--m-accent)] active:scale-[0.98]`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden />
                        <span className="truncate">{b.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {questions.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => onPickSuggestion?.(q.label)}
                  title={q.label}
                  className="w-full text-left truncate px-2.5 py-1.5 rounded-[10px] text-[12px] text-[var(--m-ink)] bg-white/[0.04] hover:bg-[color-mix(in_srgb,var(--m-accent)_16%,transparent)] border border-[var(--m-line)] hover:border-[color-mix(in_srgb,var(--m-accent)_50%,transparent)] transition-colors cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>
            {/* ตอนรออนุมัติซ่อนปุ่มสุ่มทางลัด — กันแถวขยับหนีระหว่างนิ้วเปียก/เลอะน้ำมันกำลังจะกดตัดสินใจ */}
            {onRefreshSuggestions && !hasApproval && (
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
            {isBusy ? <span className="mascot-activity-led" aria-hidden="true" /> : <Send className="w-4 h-4" />}
          </button>
        </form>

        {/* 6) แถวล่าง: ฟังเสียง · เงียบ · ซ่อน */}
        <div className="flex items-center justify-between -mb-0.5">
          <button type="button" onClick={onSpeak} disabled={!onSpeak || !message} className={`${footBtn} disabled:opacity-40`}>
            <Volume2 className={`w-3.5 h-3.5 ${isSpeaking ? 'mascot-speaking-icon' : ''}`} aria-hidden />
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
