/**
 * แผง "ศัพท์ร้าน" — พจนานุกรมฉบับ ช่าง = AI แบบแตะ ไม่ต้องพิมพ์
 * ------------------------------------------------------------------
 * โจทย์ลูกพี่: "ออกแบบเลย แบบที่ใช้งานสะดวกอะ ถ้ายุ่งยากกว่าเดิม ใครจะใช้"
 * ⇒ ทุกอย่างในนี้เป็นปุ่มใหญ่ (≥48px นิ้วเปียกกดถนัด) · แตะ 3 ทีได้ประโยครหัสครบ · พิมพ์เป็นทางเลือกเท่านั้น
 *
 * ลำดับการแตะ: ชนิดรถ (2T / 4T-มือ / 4T-ออโต้) → หมวด → คำ → [ชิ้นเดียว] หรือ [ยกชุด]
 * ผลลัพธ์: ข้อความรหัสถูกใส่ในช่องพิมพ์ให้เลย + โชว์ว่า "AI เข้าใจว่า ..." ก่อนช่างกดส่ง
 *
 * ไม่มี fetch/CDN — ออฟไลน์ล้วน เปิดในร้านเน็ตหลุดก็ใช้ได้ · ไม่กินที่หน้าจอเมื่อพับไว้
 */
import React, { useMemo, useState } from 'react';
import { X, Search, Copy, Check, ArrowRight } from 'lucide-react';
import {
  SHOP_CATEGORIES,
  SHOP_SLANG,
  SHOP_TERMS,
  type ShopSide,
  type ShopTerm,
} from '../../data/shopDictionary';
import { binaryGrouped, binaryTag } from '../../lib/shopBinary';
import { ENGINE_CODE_LABEL, buildPick, goldenRules } from '../../lib/shopSpeak';
import type { EngineKind } from '../../lib/partsKnowledge';

interface ShopDictionaryPanelProps {
  open: boolean;
  onClose: () => void;
  /** ใส่ข้อความรหัสลงช่องพิมพ์ให้ช่าง (แตะทีเดียวจบ ไม่ต้องพิมพ์) */
  onPick: (insert: string, understood: string) => void;
  /** เปิดแถบไหนก่อน (ค่าเริ่มต้น: ข้างนอกเครื่อง) — ไม่บังคับ ใช้ตอนอยากไปหมวดไฟ/คำช่างตรง ๆ */
  initialTab?: TabId;
}

type TabId = ShopSide | 'slang';

const TABS: Array<{ id: TabId; th: string }> = [
  { id: 'outside', th: 'ข้างนอก' },
  { id: 'inside', th: 'ข้างใน' },
  { id: 'electrical', th: 'ไฟ' },
  { id: 'consumable', th: 'สิ้นเปลือง' },
  { id: 'slang', th: 'คำช่าง' },
];

const KIND_ORDER: EngineKind[] = ['2stroke', '4stroke', 'at'];

export const ShopDictionaryPanel: React.FC<ShopDictionaryPanelProps> = ({ open, onClose, onPick, initialTab }) => {
  const [tab, setTab] = useState<TabId>(initialTab || 'outside');
  const [kind, setKind] = useState<EngineKind | ''>('');
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState('');
  const [note, setNote] = useState('');

  const terms = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return SHOP_TERMS.filter((t) => {
      if (tab !== 'slang' && t.category !== tab) return false;
      if (!needle) return true;
      return (
        t.th.toLowerCase().includes(needle)
        || t.en.toLowerCase().includes(needle)
        || t.group.toLowerCase().includes(needle)
        || (t.alias || []).some((a) => a.toLowerCase().includes(needle))
      );
    });
  }, [tab, q]);

  const groups = useMemo(() => {
    const out: Array<{ group: string; items: ShopTerm[] }> = [];
    for (const t of terms) {
      const last = out[out.length - 1];
      if (last && last.group === t.group) last.items.push(t);
      else out.push({ group: t.group, items: [t] });
    }
    return out;
  }, [terms]);

  if (!open) return null;

  const handlePick = (term: ShopTerm, mode: 'single' | 'set', led = false) => {
    const r = buildPick({ termId: term.id, mode, led, engineCode: kind ? ENGINE_CODE_LABEL[kind].code : '' });
    if (r.reason) {
      setNote(r.reason);
      return;
    }
    setNote('');
    // ส่งทั้ง "AI เข้าใจว่า" + คำเตือนกฎทอง + คำถามกลับ ให้ช่างเห็นก่อนกดส่ง (ไม่มีเงียบ)
    const full = [r.understood, ...(r.warnings || []), r.askMore].filter(Boolean).join(' · ');
    onPick(r.insert, full);
    onClose();
  };

  const handleCopy = async (term: ShopTerm) => {
    const code = binaryTag(term);
    try {
      await navigator.clipboard.writeText(code);
      setCopied(term.id);
      setNote(`คัดลอกรหัส ${code} แล้ว — วางในแชทได้เลย`);
      setTimeout(() => setCopied(''), 1200);
    } catch {
      setNote('เครื่องนี้ไม่ให้คัดลอกอัตโนมัติครับ — กดค้างที่รหัสแล้วคัดลอกเองได้เลย');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0b1020] border border-white/10 shadow-2xl overflow-hidden">
        {/* หัวแผง */}
        <div className="shrink-0 px-3 pt-3 pb-2 border-b border-white/10 bg-white/[0.03]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15px] font-black text-amber-300 leading-tight">ศัพท์ร้าน (ช่าง = AI)</h2>
              <p className="text-[10px] text-slate-400 font-mono truncate">
                แตะเลย ไม่ต้องพิมพ์ · {SHOP_TERMS.length} คำ · รหัสไบนารีคงที่
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดแผงศัพท์ร้าน"
              className="min-h-[48px] min-w-[48px] rounded-2xl bg-white/[0.06] hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-200 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* ชนิดรถ — แตะก่อนเลย กฎทอง 1 กับ 2 ทำงานจากตรงนี้ */}
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setKind('')}
              className={`min-h-[48px] px-3 rounded-xl text-[11px] font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                kind === '' ? 'bg-amber-400/20 border-amber-300/60 text-amber-200' : 'bg-white/[0.04] border-white/10 text-slate-300'
              }`}
            >
              ยังไม่ระบุรถ
            </button>
            {KIND_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                title={ENGINE_CODE_LABEL[k].th}
                className={`min-h-[48px] px-3 rounded-xl text-[11px] font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                  kind === k ? 'bg-amber-400/20 border-amber-300/60 text-amber-200' : 'bg-white/[0.04] border-white/10 text-slate-300'
                }`}
              >
                {ENGINE_CODE_LABEL[k].code}
                <span className="block text-[9px] font-mono opacity-70">{ENGINE_CODE_LABEL[k].aiReads}</span>
              </button>
            ))}
          </div>

          {/* ค้น (ทางเลือก — จะไม่พิมพ์ก็ได้) */}
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/10 px-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ค้น เช่น เบรก / ลูกสูบ / LED (เว้นว่างก็แตะเลือกได้)"
              className="min-h-[48px] flex-1 bg-transparent text-[12px] text-slate-100 placeholder:text-slate-500 outline-none font-mono"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="ล้างคำค้น"
                className="min-h-[48px] px-2 text-[11px] font-bold text-slate-300 cursor-pointer"
              >
                ล้าง
              </button>
            )}
          </div>

          {/* แถบหมวด */}
          <div className="mt-1.5 flex gap-1.5 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[48px] px-3 rounded-xl text-[12px] font-black whitespace-nowrap border transition cursor-pointer shrink-0 ${
                  tab === t.id ? 'bg-amber-400 text-slate-900 border-amber-300' : 'bg-white/[0.04] border-white/10 text-slate-300'
                }`}
              >
                {t.th}
              </button>
            ))}
          </div>
        </div>

        {/* เนื้อหา */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-2 custom-scrollbar">
          {note && (
            <div className="rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200 font-mono">
              {note}
            </div>
          )}

          {tab === 'slang' ? (
            <>
              <p className="px-1 text-[11px] text-slate-300 font-mono">
                คำที่ช่าง/ลูกค้าชอบเว้า → AI ต้องเข้าใจแบบนี้ (แตะเพื่อใส่ในช่องพิมพ์)
              </p>
              {SHOP_SLANG.map((sl) => (
                <div key={sl.says} className="rounded-2xl border border-white/10 bg-white/[0.03] p-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-black text-slate-100">{sl.says}</p>
                      <p className="text-[10px] text-slate-400 font-mono">ลูกค้าเว้า: {sl.customerSays}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-amber-300 shrink-0 mt-1" />
                  </div>
                  <p className="mt-1 text-[12px] font-bold text-emerald-300">AI เข้าใจ: {sl.means}</p>
                  <p className="text-[10px] font-mono text-rose-300">ห้ามแปลเป็น: {sl.neverSay}</p>
                  <div className="mt-1.5 flex gap-1.5 flex-wrap">
                    {sl.termIds.map((id) => {
                      const term = SHOP_TERMS.find((t) => t.id === id);
                      if (!term) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handlePick(term, 'set')}
                          className="min-h-[48px] px-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/40 text-[11px] font-bold text-amber-200 cursor-pointer"
                        >
                          {term.th} → ชุด
                        </button>
                      );
                    })}
                  </div>
                  {sl.askMore && (
                    <p className="mt-1 text-[10px] font-mono text-slate-400">ถามกลับ: {sl.askMore}</p>
                  )}
                </div>
              ))}

              <div className="rounded-2xl border border-amber-300/30 bg-amber-400/[0.07] p-2">
                <p className="text-[12px] font-black text-amber-200">กฎทอง 4 ข้อ (AI กับช่างจำตรงกัน)</p>
                <ol className="mt-1 space-y-1">
                  {goldenRules().map((r, i) => (
                    <li key={r} className="text-[11px] text-amber-100/90 font-mono leading-snug">
                      {i + 1}. {r}
                    </li>
                  ))}
                </ol>
              </div>
            </>
          ) : terms.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-slate-400 font-mono">
              ไม่เจอคำที่ค้นครับ — ลองคำสั้นลง (เช่น "เบรก" แทน "ผ้าเบรกหลัง") หรือแตะหมวดอื่น
            </p>
          ) : (
            groups.map((g) => (
              <div key={g.group}>
                <p className="px-1 pb-1 text-[10px] font-black text-slate-400 uppercase tracking-wide font-mono">{g.group}</p>
                <div className="space-y-1.5">
                  {g.items.map((t) => (
                    <div key={t.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[14px] font-black text-slate-100 leading-tight">{t.th}</p>
                          <p className="text-[10px] text-slate-400 font-mono truncate">{t.en}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(t)}
                          title={`คัดลอกรหัสไบนารี ${binaryTag(t)}`}
                          className="min-h-[48px] px-2 rounded-xl bg-white/[0.05] border border-white/10 flex items-center gap-1 text-[9px] font-mono text-slate-300 cursor-pointer shrink-0"
                        >
                          {copied === t.id ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                          {binaryGrouped(t)}
                        </button>
                      </div>

                      {t.category === 'electrical' && (t.old || t.led) && (
                        <p className="mt-1 text-[10px] font-mono text-slate-400 leading-snug">
                          เก่า: {t.old} · LED: {t.led}
                          {t.enLed ? ` · EN(LED): ${t.enLed}` : ''}
                        </p>
                      )}

                      {/* ไฟมี 3 ทาง: หลอดเก่า / LED / ชุดครบ — อย่างอื่นมี 2 ทาง: ชิ้นเดียว / ยกชุด */}
                      <div className={`mt-1.5 grid gap-1.5 ${t.category === 'electrical' && t.led ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        <button
                          type="button"
                          onClick={() => handlePick(t, 'single')}
                          className="min-h-[48px] rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 px-2 text-left cursor-pointer transition"
                        >
                          <span className="block text-[11px] font-black text-slate-100">
                            {t.category === 'electrical' && t.old ? 'หลอดเก่า' : 'ชิ้นเดียว'}
                          </span>
                          <span className="block text-[9px] font-mono text-slate-400 truncate">{t.old || t.single}</span>
                        </button>
                        {t.category === 'electrical' && t.led && (
                          <button
                            type="button"
                            onClick={() => handlePick(t, 'single', true)}
                            className="min-h-[48px] rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-300/40 px-2 text-left cursor-pointer transition"
                          >
                            <span className="block text-[11px] font-black text-sky-200">LED</span>
                            <span className="block text-[9px] font-mono text-sky-100/70 truncate">{t.led}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePick(t, 'set')}
                          className="min-h-[48px] rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/40 px-2 text-left cursor-pointer transition"
                        >
                          <span className="block text-[11px] font-black text-amber-200">ยกชุด</span>
                          <span className="block text-[9px] font-mono text-amber-100/70 truncate">{t.set}</span>
                        </button>
                      </div>

                      {t.rule && (
                        <p className="mt-1 text-[10px] font-mono text-amber-200/80 leading-snug">หมายเหตุร้าน: {t.rule}</p>
                      )}
                      {t.scopeAlias?.length ? (
                        <p className="text-[9px] font-mono text-slate-500">
                          เรียกได้ทั้ง {t.scope === 'out' ? 'นอก' : 'ใน'} และ {t.scopeAlias.map((s) => (s === 'out' ? 'นอก' : 'ใน')).join('/')} — ระบบชี้คำเดียวกัน
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* ท้ายแผง: ปุ่มปิดใหญ่ ๆ */}
        <div className="shrink-0 border-t border-white/10 p-2 bg-white/[0.03]">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] rounded-2xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[13px] font-black text-slate-100 cursor-pointer transition"
          >
            ปิด (กลับไปช่องพิมพ์)
          </button>
        </div>
      </div>
    </div>
  );
};
