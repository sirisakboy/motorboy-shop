import React, { useMemo, useState } from 'react';
import {
  ShoppingBag,
  Store,
  Check,
  SkipForward,
  Undo2,
  ExternalLink,
  FileText,
  ImageOff,
  PackageCheck,
  ChevronDown,
} from 'lucide-react';
import type { BigGoPart } from '../../types';
import {
  BigGoPartOfferGroup,
  PartDecision,
  PartDecisions,
  OFFER_SOURCE_LABEL,
  decisionCounts,
  nextPendingGroupIndex,
  summarizeDecision,
} from '../../lib/biggoOfferGroups';

/**
 * ตัวเลือกอะไหล่ในแชทแบบ "ทีละรายการ" (มติลูกพี่ 2026-11-30)
 *
 * หลักการทำงานที่ต่างจากการ์ดอะไหล่แบบเดิม:
 *   - อะไหล่ 1 รายการ แสดงไม่เกิน 4 ร้าน/ตัวเลือก พร้อม **รูปจริงจาก BigGo**
 *   - ถ้ามีหลายรายการ จะเปิดให้ดู **ทีละรายการ** — รายการถัดไปโผล่ก็ต่อเมื่อช่างกด "เลือก" หรือ "ข้าม" แล้ว
 *   - รายการที่ตัดสินใจแล้ว **ยุบเหลือบรรทัดเดียว** → ประวัติแชทไม่ยาวเป็นหางว่าว ย้อนดูงานเก่าได้ง่าย
 *   - ตัวที่เลือกจะถูกส่งเข้าบิล/งานซ่อมจริงผ่าน onPick (ฝั่ง App.tsx ต่อกับ QuickInvoiceModal)
 *
 * จอแคบ 360dp ก่อนเสมอ: การ์ด 2 คอลัมน์, ปุ่มสูง 48dp ขึ้นไป, ตัวหนังสือไม่เล็กกว่า 10px
 */
interface PartOfferPickerProps {
  groups: BigGoPartOfferGroup[];
  decisions?: PartDecisions;
  /** ข้อความตรง ๆ เมื่อค้น BigGo ไม่สำเร็จ (เช่น ร้านยังไม่ได้ตั้งใบรับรอง) — ห้ามเดาว่าพร้อม */
  note?: string;
  addedPartNames?: string[];
  onPick?: (group: BigGoPartOfferGroup, offer: BigGoPart) => void;
  onSkip?: (group: BigGoPartOfferGroup) => void;
  onUndo?: (group: BigGoPartOfferGroup) => void;
  onOpenInvoice?: () => void;
}

/** รูปอะไหล่: ถ้าโหลดไม่ได้ (เน็ตร้านล่ม/ลิงก์หมดอายุ) แสดงกล่องบอกตรง ๆ ไม่ใช่รูปพัง */
const OfferImage: React.FC<{ offer: BigGoPart }> = ({ offer }) => {
  const [failed, setFailed] = useState(false);
  if (!offer.imageUrl || failed) {
    return (
      <div className="w-full aspect-square rounded-lg bg-slate-900/70 border border-slate-800 flex flex-col items-center justify-center gap-1 text-slate-500 shrink-0">
        <ImageOff className="w-5 h-5" />
        <span className="text-[9px] font-bold leading-none">ไม่มีรูปในระบบ</span>
      </div>
    );
  }
  return (
    <img
      src={offer.imageUrl}
      alt={offer.name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full aspect-square rounded-lg object-contain bg-white border border-slate-700 shrink-0"
    />
  );
};

/** การ์ดตัวเลือก 1 ใบ = 1 ร้าน/1 รายการ (มีรูป ราคา ป้ายของพร้อมส่ง และปุ่มเลือกเข้าบิล) */
const OfferTile: React.FC<{
  offer: BigGoPart;
  isAdded?: boolean;
  onPick?: (offer: BigGoPart) => void;
}> = ({ offer, isAdded, onPick }) => {
  const hasPrice = Number(offer.price) > 0;
  return (
    <div className="bg-[var(--color-surface-2)] border border-[var(--color-border)] hover:border-[var(--color-accent)]/60 rounded-xl p-2.5 flex flex-col gap-2 shadow-xs transition">
      <OfferImage offer={offer} />

      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-1 text-[10px] font-bold text-amber-300 min-w-0">
          <Store className="w-3 h-3 shrink-0" />
          <span className="truncate" title={offer.merchant}>{offer.merchant || 'ไม่ระบุร้าน'}</span>
        </div>
        <h4 className="font-bold text-[11px] leading-tight text-[var(--color-text-primary)] line-clamp-2 min-h-[28px]">
          {offer.name}
        </h4>
        {offer.partNo && (
          <p className="text-[9px] font-mono text-[var(--color-text-muted)] truncate">เบอร์: {offer.partNo}</p>
        )}
      </div>

      <div className="flex items-baseline gap-1.5 flex-wrap">
        <span className={`text-sm font-black font-mono ${hasPrice ? 'text-[var(--color-accent)]' : 'text-slate-400'}`}>
          {hasPrice ? `฿${Number(offer.price).toLocaleString('th-TH')}` : 'ไม่มีราคาในระบบ'}
        </span>
        {offer.originalPrice && hasPrice && offer.originalPrice > Number(offer.price) && (
          <span className="text-[9px] text-slate-500 line-through font-mono">
            ฿{offer.originalPrice.toLocaleString('th-TH')}
          </span>
        )}
        {offer.inStock !== false && (
          <span className="text-[9px] font-bold text-emerald-400 flex items-center gap-0.5">
            <PackageCheck className="w-3 h-3" /> มีของ
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-auto">
        <button
          type="button"
          onClick={() => onPick?.(offer)}
          disabled={!onPick}
          className={`flex-1 min-h-[48px] px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer border ${
            isAdded
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : 'bg-[var(--color-surface-3)] hover:bg-[var(--color-accent)] text-[var(--color-text-primary)] hover:text-white border-[var(--color-border)]'
          } ${!onPick ? 'opacity-50 cursor-not-allowed' : ''}`}
          title={
            isAdded
              ? 'รายการนี้อยู่ในบิลแล้ว'
              : hasPrice
                ? 'เลือกร้านนี้ แล้วดึงอะไหล่ชิ้นจริงเข้าบิล/งานซ่อม'
                : 'เลือกรายการนี้ แล้วไประบุราคาจริงในบิล (ระบบไม่เดาราคาให้)'
          }
        >
          {isAdded ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ShoppingBag className="w-3.5 h-3.5" />}
          <span>{isAdded ? 'ในบิลแล้ว' : hasPrice ? 'เลือกเข้าบิล' : 'เลือก (ระบุราคา)'}</span>
        </button>
        <a
          href={offer.affiliateUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[48px] w-11 shrink-0 rounded-lg bg-[var(--color-warning)] hover:bg-amber-400 text-slate-950 flex items-center justify-center transition shadow-xs cursor-pointer"
          title="เปิดดูรายการนี้ที่ร้านจริง (BigGo)"
        >
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
};

export const PartOfferPicker: React.FC<PartOfferPickerProps> = ({
  groups,
  decisions = {},
  note,
  addedPartNames = [],
  onPick,
  onSkip,
  onUndo,
  onOpenInvoice,
}) => {
  // กลุ่มที่กำลังเปิดให้ดู = กลุ่มแรกที่ยังไม่ได้ตัดสินใจ (หัวใจของ "ทีละรายการ")
  const activeIndex = useMemo(() => nextPendingGroupIndex(groups, decisions), [groups, decisions]);
  const counts = useMemo(() => decisionCounts(groups, decisions), [groups, decisions]);
  const [expandedMore, setExpandedMore] = useState<Record<string, boolean>>({});

  if (!Array.isArray(groups) || groups.length === 0) {
    if (!note) return null;
    return (
      <div className="mt-4 pt-3 border-t border-[var(--color-border)] text-[11px] text-slate-400 leading-relaxed">
        {note}
      </div>
    );
  }

  const activeGroup = activeIndex >= 0 ? groups[activeIndex] : null;
  const allDone = counts.pending === 0;

  return (
    <div className="mt-4 pt-3 border-t border-[var(--color-border)] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-warning)]">
          <ShoppingBag className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span>
            เลือกอะไหล่เข้าบิล
            {counts.total > 1 && !allDone && ` · รายการที่ ${activeIndex + 1}/${counts.total}`}
          </span>
        </div>
        {onOpenInvoice && (
          <button
            type="button"
            onClick={onOpenInvoice}
            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
            title="เปิดดูบิลคิดเงินและใบเสนอราคา"
          >
            <FileText className="w-3 h-3" />
            <span>เปิดบิล</span>
          </button>
        )}
      </div>

      {note && (
        <p className="text-[10px] leading-relaxed text-slate-400 bg-slate-900/60 border border-slate-800 rounded-lg px-2.5 py-2">
          {note}
        </p>
      )}

      {/* รายการที่ตัดสินใจแล้ว: ยุบเหลือบรรทัดเดียว (ประวัติแชทจะได้สั้น ย้อนดูง่าย) */}
      {groups.map((group, index) => {
        const decision: PartDecision | undefined = decisions[group.id];
        if (!decision || index === activeIndex) return null;
        const summary = summarizeDecision(group, decision);
        return (
          <div
            key={group.id}
            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[10px] sm:text-[11px] border ${
              decision.status === 'chosen'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-slate-900/60 border-slate-800 text-slate-400'
            }`}
          >
            <span className="truncate min-w-0" title={summary}>
              {decision.status === 'chosen' ? '✅ ' : '⏭️ '}
              {summary}
            </span>
            {onUndo && (
              <button
                type="button"
                onClick={() => onUndo(group)}
                className="min-h-[36px] px-2 shrink-0 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--color-border)] text-[var(--color-text-primary)] font-bold flex items-center gap-1 transition cursor-pointer"
                title="เลือกใหม่ (เปิดรายการนี้กลับมาให้ดูตัวเลือกอีกครั้ง)"
              >
                <Undo2 className="w-3 h-3" />
                <span>เลือกใหม่</span>
              </button>
            )}
          </div>
        );
      })}

      {/* รายการที่กำลังเปิดอยู่: แสดงตัวเลือกไม่เกิน 4 ร้าน พร้อมรูปจริง */}
      {activeGroup && (
        <div className="rounded-xl border border-[var(--color-accent)]/40 bg-[var(--color-surface-1)]/60 p-2.5 space-y-2.5">
          <div className="space-y-1">
            <h4 className="font-bold text-xs sm:text-sm text-[var(--color-text-primary)] leading-tight">
              {activeGroup.label}
            </h4>
            <p className="text-[10px] text-[var(--color-text-muted)] leading-relaxed">
              {OFFER_SOURCE_LABEL[activeGroup.source]} · แสดง {activeGroup.offers.length} ตัวเลือกจากที่เจอ{' '}
              {activeGroup.totalFound} รายการ
              {activeGroup.totalFound > 1 && ' — กดเลือก 1 ร้าน แล้วรายการถัดไปจะเปิดให้อัตโนมัติ'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {activeGroup.offers.map((offer) => (
              <OfferTile
                key={offer.id}
                offer={offer}
                isAdded={addedPartNames.some(
                  (name) => name && offer.name && name.toLowerCase() === offer.name.trim().toLowerCase(),
                )}
                onPick={onPick ? (o) => onPick(activeGroup, o) : undefined}
              />
            ))}
            {expandedMore[activeGroup.id] &&
              (activeGroup.moreOffers || []).map((offer) => (
                <OfferTile
                  key={offer.id}
                  offer={offer}
                  isAdded={addedPartNames.some(
                    (name) => name && offer.name && name.toLowerCase() === offer.name.trim().toLowerCase(),
                  )}
                  onPick={onPick ? (o) => onPick(activeGroup, o) : undefined}
                />
              ))}
          </div>

          {Array.isArray(activeGroup.moreOffers) && activeGroup.moreOffers.length > 0 && (
            <button
              type="button"
              onClick={() => setExpandedMore((prev) => ({ ...prev, [activeGroup.id]: !prev[activeGroup.id] }))}
              className="w-full min-h-[48px] rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-[var(--color-border)] text-[11px] font-bold text-[var(--color-text-primary)] flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="ดูร้านอื่นของอะไหล่รายการเดียวกัน (ไม่ข้ามไปรายการถัดไป)"
            >
              <ChevronDown className={`w-3.5 h-3.5 transition ${expandedMore[activeGroup.id] ? 'rotate-180' : ''}`} />
              <span>
                {expandedMore[activeGroup.id]
                  ? 'ซ่อนร้านเพิ่มเติม'
                  : `ดูร้านเพิ่มอีก ${activeGroup.moreOffers.length} ร้าน (รายการเดียวกัน)`}
              </span>
            </button>
          )}

          {onSkip && (
            <button
              type="button"
              onClick={() => onSkip(activeGroup)}
              className="w-full min-h-[48px] rounded-lg bg-slate-800/70 hover:bg-slate-700/70 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="ยังไม่เอาอะไหล่รายการนี้เข้าบิล — ข้ามเพื่อเปิดรายการถัดไป"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>ข้ามรายการนี้{counts.total > 1 ? ' (เปิดรายการถัดไป)' : ''}</span>
            </button>
          )}
        </div>
      )}

      {/* สรุปตอนเลือกครบทุกรายการ */}
      {allDone && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-2 text-[10px] sm:text-[11px] text-emerald-200 font-bold flex items-center justify-between gap-2">
          <span>
            เลือกครบทั้ง {counts.total} รายการแล้ว · เข้าบิล {counts.chosen} · ข้าม {counts.skipped}
          </span>
          {onOpenInvoice && counts.chosen > 0 && (
            <button
              type="button"
              onClick={onOpenInvoice}
              className="min-h-[36px] px-2.5 shrink-0 rounded-md bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/50 text-emerald-100 font-bold flex items-center gap-1 transition cursor-pointer"
              title="เปิดบิลเพื่อตรวจราคาและออกลูกค้า"
            >
              <FileText className="w-3 h-3" />
              <span>ตรวจบิล</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default PartOfferPicker;
