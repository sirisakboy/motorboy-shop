import React, { useMemo, useState } from 'react';
import {
  X,
  Zap,
  Gauge,
  ShieldAlert,
  CalendarClock,
  Cable,
  MonitorDot,
  MessageCircleQuestion,
  Wrench,
} from 'lucide-react';
import { EV_BIKE_DATABASE, EV_SAFETY_RULES, type EvBikeSpec } from '../data/evBikeDatabase';
import {
  EV_DIAGNOSTIC_FLOWS,
  EV_ERROR_CODES,
  EV_ERROR_CODE_WARNING,
  EV_MAINTENANCE_SCHEDULE,
  EV_WIRING_COLORS,
  EV_WIRING_WARNING,
} from '../data/evBikeManual';

interface EvBikeManualModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** ส่งคำถามต่อไปยัง AI ในแชท (เหมือนเครื่องมือช่างตัวอื่น) */
  onAskAI?: (prompt: string) => void;
  /** เปิดตอนแท็บใด (AI สั่งเปิดเจาะจงเรื่องได้ เช่น 'safety') */
  initialTab?: EvTabId;
}

type EvTabId = 'spec' | 'diagnose' | 'safety' | 'schedule' | 'wiring' | 'codes';

const TABS: Array<{ id: EvTabId; label: string; icon: React.ElementType }> = [
  { id: 'spec', label: 'สเปกรถ', icon: Gauge },
  { id: 'diagnose', label: 'ลำดับวินิจฉัย', icon: Wrench },
  { id: 'safety', label: 'ความปลอดภัย', icon: ShieldAlert },
  { id: 'schedule', label: 'เช็คระยะ', icon: CalendarClock },
  { id: 'wiring', label: 'สีสายไฟ EV', icon: Cable },
  { id: 'codes', label: 'โค้ดจอ', icon: MonitorDot },
];

const HIGH_RISK_SAFETY_RULE_INDEXES = new Set([0, 1, 4, 5, 6, 7, 8, 9]);

const AskButton: React.FC<{ prompt: string; label?: string; onAskAI?: (p: string) => void }> = ({
  prompt,
  label = 'ถามน้อง RCMB ต่อ',
  onAskAI,
}) => {
  if (!onAskAI) return null;
  return (
    <button
      onClick={() => onAskAI(prompt)}
      className="mt-2 inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-200 hover:bg-cyan-500/20 transition cursor-pointer"
    >
      <MessageCircleQuestion className="w-3.5 h-3.5" />
      <span>{label}</span>
    </button>
  );
};

export const EvBikeManualModal: React.FC<EvBikeManualModalProps> = ({
  isOpen,
  onClose,
  onAskAI,
  initialTab,
}) => {
  const [specId, setSpecId] = useState<string>(EV_BIKE_DATABASE[0]?.id || 'ev-350w-48v');
  const [tab, setTab] = useState<EvTabId>(initialTab || 'spec');

  const spec: EvBikeSpec | undefined = useMemo(
    () => EV_BIKE_DATABASE.find((s) => s.id === specId) || EV_BIKE_DATABASE[0],
    [specId],
  );

  if (!isOpen || !spec) return null;

  const specRows: Array<[string, string]> = [
    ['มอเตอร์', spec.motor],
    ['แรงดันระบบ', spec.voltage],
    ['แบตเตอรี่', spec.battery.join(' | ')],
    ['คอนโทรลเลอร์', spec.controller],
    ['ที่ชาร์จ', spec.charger],
    ['มือเร่ง', spec.throttle],
    ['ระบบเบรก', spec.brakeSystem],
    ['ยาง/ลมยาง', spec.tireSize],
    ['สมรรถนะ', spec.performance],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">คู่มือซ่อมจักรยานไฟฟ้า (E-Bike)</h3>
              <p className="text-xs text-slate-400">คู่มือในเครื่อง · ใช้งานออฟไลน์ได้</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Class + tab selectors */}
        <div className="px-4 pt-3 space-y-2 border-b border-slate-800/70 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {EV_BIKE_DATABASE.map((s) => (
              <button
                key={s.id}
                onClick={() => setSpecId(s.id)}
                className={`text-[11px] px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                  s.id === specId
                    ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-200'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.className}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                    tab === t.id
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {tab === 'spec' && (
            <>
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                <dl className="space-y-2">
                  {specRows.map(([k, v]) => {
                    const isHighVoltage = k === 'แรงดันระบบ' && spec.id === 'ev-generic-60v';
                    return (
                      <div key={k} className="grid grid-cols-[110px_1fr] gap-2 text-sm">
                        <dt className="text-slate-400 font-medium">{k}</dt>
                        <dd className={`${isHighVoltage ? 'text-base font-extrabold text-rose-300' : 'text-sm text-slate-200'} leading-snug`}>{v}</dd>
                      </div>
                    );
                  })}
                </dl>
                <AskButton
                  onAskAI={onAskAI}
                  prompt={`ลูกพี่ถามเรื่องจักรยานไฟฟ้า ${spec.className} ครับ ช่วยอธิบายสเปกและจุดที่ต้องวัดด้วยมิเตอร์ก่อนเริ่มงานให้หน่อย`}
                />
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="text-sm font-bold text-teal-300">แรงขัน (Torque Specs)</div>
                <ul className="space-y-1.5">
                  {spec.torqueSpecs.map((tq) => (
                    <li key={tq.item} className="text-xs text-slate-300 leading-snug">
                      <span className="font-mono text-amber-300">{tq.value}</span>
                      <span className="text-slate-200"> · {tq.item}</span>
                      {tq.note && <span className="text-xs text-amber-200"> — {tq.note}</span>}
                    </li>
                  ))}
                </ul>
                <AskButton
                  onAskAI={onAskAI}
                  prompt={`จักรยานไฟฟ้า ${spec.className} ต้องขันน็อตแกนมอเตอร์และคาลิปเปอร์เท่าไหร่ครับ ขอแรงขันครบทุกจุดพร้อมวิธีใส่แหวนกันหมุน`}
                />
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="text-sm font-bold text-rose-300">อาการเสียที่พบบ่อยของคลาสนี้</div>
                <ul className="space-y-1">
                  {spec.commonIssues.map((c) => (
                    <li key={c} className="text-xs text-slate-300 leading-snug flex gap-1.5">
                      <span className="text-rose-400 shrink-0">•</span>
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {tab === 'diagnose' && (
            <>
              {EV_DIAGNOSTIC_FLOWS.map((f) => {
                const isHazard = ['ev-power-no-drive', 'ev-weak-short-range', 'ev-no-charge', 'ev-throttle-runaway'].includes(f.id);
                return (
                  <div key={f.id} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                    <div className="text-base font-bold text-cyan-300">{f.symptom}</div>
                    <div
                      role={isHazard ? 'alert' : 'note'}
                      className={`rounded-xl border-2 p-3 sm:p-4 space-y-1 text-base leading-relaxed ${
                        isHazard
                          ? 'bg-rose-950/50 border-rose-500/70 text-rose-100'
                          : 'bg-amber-950/40 border-amber-500/50 text-amber-100'
                      }`}
                    >
                      <p className={`font-extrabold text-lg ${isHazard ? 'text-rose-300' : 'text-amber-300'}`}>
                        {isHazard ? 'อันตราย —' : 'ข้อควรระวัง —'}
                      </p>
                      <p>{f.safety}</p>
                    </div>
                    <ol className="space-y-2">
                      {f.steps.map((s, i) => (
                        <li key={i} className="text-sm text-slate-200 leading-relaxed pl-1">
                          {s}
                        </li>
                      ))}
                    </ol>
                    <div className="text-sm text-slate-300 pt-1 leading-relaxed">
                      <span className="font-semibold text-slate-100">สาเหตุที่พบบ่อย: </span>
                      {f.likelyCauses.join(' · ')}
                    </div>
                    <AskButton
                      onAskAI={onAskAI}
                      label="ให้ AI วิเคราะห์อาการนี้"
                      prompt={`จักรยานไฟฟ้า ${spec.className} มีอาการ "${f.symptom}" ช่วยวิเคราะห์สาเหตุที่เป็นไปได้มากที่สุด ลำดับการวัดด้วยมิเตอร์พร้อมค่ามาตรฐาน และอะไหล่ที่อาจต้องเปลี่ยนให้หน่อย (ห้ามฟันธงราคาสุดท้าย)`}
                    />
                  </div>
                );
              })}
            </>
          )}

          {tab === 'safety' && (
            <>
              <div className="p-4 rounded-xl bg-rose-950/50 border-2 border-rose-500/70 space-y-3">
                <div className="text-lg font-extrabold text-rose-300 flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5" />
                  ข้อห้ามสำคัญก่อนเริ่มงาน EV
                </div>
                <ul className="space-y-2">
                  {EV_SAFETY_RULES.map((r, index) => {
                    const isHazard = HIGH_RISK_SAFETY_RULE_INDEXES.has(index);
                    return (
                      <li
                        key={r}
                        className={`rounded-lg border p-3 text-base leading-relaxed ${
                          isHazard
                            ? 'bg-rose-950/70 border-rose-500/50 text-rose-100'
                            : 'bg-amber-950/50 border-amber-500/40 text-amber-100'
                        }`}
                      >
                        <span className={`font-extrabold ${isHazard ? 'text-rose-300' : 'text-amber-300'}`}>
                          {isHazard ? '⛔ อันตราย: ' : '⚠️ ข้อควรระวัง: '}
                        </span>
                        {r}
                      </li>
                    );
                  })}
                </ul>
                <div role="note" className="bg-amber-950/70 border-2 border-amber-400/60 rounded-xl p-3 text-base text-amber-100 leading-relaxed">
                  <span className="font-extrabold text-amber-300">อย่าลืม:</span> เก็บชิ้นส่วนและน็อตที่ถอดในถาดหรือถุงแยก ติดป้ายตำแหน่ง และเก็บให้ปลอดภัยจนประกอบกลับครบ เพื่อป้องกันสลับหรือสูญหาย
                </div>
              </div>
              <div role="note" className="p-4 rounded-xl bg-amber-950/40 border-2 border-amber-500/50 space-y-2">
                <div className="text-lg font-bold text-amber-300">ค่าทั่วไปสำหรับเทียบกับมิเตอร์</div>
                <ul className="space-y-2 text-sm text-amber-100 leading-relaxed">
                  <li>• ไฟเลี้ยงมือเร่ง / ไฟเลี้ยงฮอลล์: 4.5–5.5V</li>
                  <li>• สัญญาณมือเร่ง: ปล่อย ~0.8–1.0V → บิดสุด ~3.5–4.2V</li>
                  <li>• สัญญาณฮอลล์: หมุนล้อแล้วต้องสลับ 0V ↔ 5V ครบทั้ง 3 เส้น</li>
                  <li>• โอห์มสายเฟส 3 เส้น: ค่าต่ำและใกล้เคียงกัน (~0.1–1.0Ω) และต้องไม่ลงกราวด์ตัวมอเตอร์</li>
                  <li>• แบตเต็มชาร์จ: ลิเธียม 48V (13S) = 54.6V · ลิเธียม 36V (10S) = 42.0V · ตะกั่ว 48V = 52–55V</li>
                  <li>• แรงดันตกขณะมีโหลด: ต่างจากตอนหยุดนิ่งเกิน 3–5V อาจบ่งชี้แบตเสื่อมหรือขั้วหลวม</li>
                  <li>• ไฟออกจาก DC-DC (สำหรับไฟหน้า/แตร): 13–14.5V</li>
                </ul>
                <AskButton
                  onAskAI={onAskAI}
                  label="ขอเช็คลิสต์ความปลอดภัยงานนี้"
                  prompt={`ขอเช็คลิสต์ความปลอดภัยก่อนเริ่มงานซ่อมจักรยานไฟฟ้า ${spec.className} ในร้าน พร้อมขั้นตอนทดสอบก่อนส่งรถให้ลูกค้า`}
                />
              </div>
            </>
          )}

          {tab === 'schedule' && (
            <>
              {EV_MAINTENANCE_SCHEDULE.map((m) => (
                <div key={m.mileage + m.month} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-teal-300">{m.mileage}</span>
                    <span className="text-xs text-slate-400">({m.month})</span>
                  </div>
                  <p role="note" className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2 leading-relaxed">{m.note}</p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {m.items.map((it) => (
                      <li key={it} className="text-sm text-slate-200 leading-relaxed flex gap-1.5">
                        <span className="text-teal-300 shrink-0">✓</span>
                        <span>{it}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <AskButton
                onAskAI={onAskAI}
                label="เปิดคิวเช็คระยะ EV"
                prompt={`ช่วยสรุปงานเช็คระยะจักรยานไฟฟ้า ${spec.className} ที่ร้านควรทำ พร้อมนัดคิวลูกค้าในปฏิทินงานซ่อมให้หน่อย (อย่าเพิ่งบันทึก ให้ลูกพี่ยืนยันก่อน)`}
              />
            </>
          )}

          {tab === 'wiring' && (
            <>
              <div role="note" className="bg-amber-950/50 border-2 border-amber-500/60 rounded-xl p-4 text-base text-amber-100 leading-relaxed">
                <p className="font-extrabold text-lg text-amber-300">⚠️ ตรวจด้วยมิเตอร์ก่อนต่อสาย</p>
                <p className="mt-1">{EV_WIRING_WARNING}</p>
              </div>
              {EV_WIRING_COLORS.map((w) => (
                <div key={w.circuit} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="text-sm font-bold text-slate-100">{w.circuit}</div>
                  <div className="text-sm text-amber-200 font-mono leading-relaxed">{w.wires}</div>
                  <div className="text-sm text-slate-200 leading-relaxed">
                    <span className="font-semibold text-amber-300">ยืนยันด้วยการวัด: </span>
                    {w.howToVerify}
                  </div>
                </div>
              ))}
              <AskButton
                onAskAI={onAskAI}
                label="ถามเรื่องสายไฟ EV"
                prompt={`ช่วยอธิบายวิธีวัดและต่อสายไฟจักรยานไฟฟ้า ${spec.className} ทีละเส้น พร้อมค่ามาตรฐานที่ต้องได้ และข้อควรระวังตอนถอดปลั๊ก`}
              />
            </>
          )}

          {tab === 'codes' && (
            <>
              <div role="note" className="bg-amber-950/50 border-2 border-amber-500/60 rounded-xl p-4 text-base text-amber-100 leading-relaxed">
                ⚠️ {EV_ERROR_CODE_WARNING}
              </div>
              <div className="space-y-2">
                {EV_ERROR_CODES.map((c) => (
                  <div key={c.code} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                    <div className="text-sm font-bold text-cyan-300 font-mono">{c.code}</div>
                    <div className="text-sm text-slate-200">ความหมายที่พบบ่อย: {c.usualMeaning}</div>
                    <div className="text-sm text-amber-200">ตรวจยืนยัน: {c.firstCheck}</div>
                  </div>
                ))}
              </div>
              <AskButton
                onAskAI={onAskAI}
                label="ถามโค้ดที่หน้าจอลูกค้า"
                prompt={`จักรยานไฟฟ้า ${spec.className} ขึ้นโค้ดที่หน้าจอ ช่วยบอกความเป็นไปได้ของสาเหตุและลำดับการวัดเพื่อยืนยันว่าเสียที่จุดไหน (อย่าฟันธงจากโค้ดอย่างเดียว)`}
              />
            </>
          )}
        </div>

        {/* Footer */}
        <div role="note" className="p-3 border-t border-amber-500/40 bg-amber-950/40 text-sm text-amber-100 leading-relaxed">
          ⚠️ ค่าอ้างอิงทั่วไปเท่านั้น — ตรวจป้ายรถและคู่มือ ยืนยันแรงดัน/ชนิดแบตก่อนวัดและสรุปงาน
        </div>
      </div>
    </div>
  );
};

export default EvBikeManualModal;
