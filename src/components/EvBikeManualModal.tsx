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
  { id: 'spec', label: 'สเปก 350W', icon: Gauge },
  { id: 'diagnose', label: 'ลำดับวินิจฉัย', icon: Wrench },
  { id: 'safety', label: 'ความปลอดภัย', icon: ShieldAlert },
  { id: 'schedule', label: 'เช็คระยะ', icon: CalendarClock },
  { id: 'wiring', label: 'สีสายไฟ EV', icon: Cable },
  { id: 'codes', label: 'โค้ดจอ', icon: MonitorDot },
];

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
              <p className="text-xs text-slate-400">
                รุ่นทั่วไป 350W · ค่ามาตรฐาน + ลำดับวินิจฉัย + ข้อห้ามงานไฟฟ้า (ข้อมูลทั้งหมดในเครื่อง ไม่ต้องต่อเน็ต)
              </p>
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
                <div className="text-sm font-bold text-yellow-300">{spec.className}</div>
                <dl className="space-y-1.5">
                  {specRows.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[110px_1fr] gap-2 text-xs">
                      <dt className="text-slate-500 font-medium">{k}</dt>
                      <dd className="text-slate-200 leading-snug">{v}</dd>
                    </div>
                  ))}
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
                      {tq.note && <span className="text-slate-500"> — {tq.note}</span>}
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
              <p className="text-[11px] text-slate-400">
                หลักคิดงาน EV: ไล่จาก "ของถูกและเจอบ่อย" ไปหา "ของแพง" — สวิตช์ตัดไฟเบรก → มือเร่ง → ฮอลล์เซนเซอร์ →
                สายเฟส/ขั้วแบต → ฟิวส์ → คอนโทรลเลอร์ (สงสัยเป็นลำดับสุดท้าย)
              </p>
              {EV_DIAGNOSTIC_FLOWS.map((f) => (
                <div key={f.id} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="text-sm font-bold text-cyan-300">{f.symptom}</div>
                  <ol className="space-y-1">
                    {f.steps.map((s, i) => (
                      <li key={i} className="text-xs text-slate-300 leading-snug pl-1">
                        {s}
                      </li>
                    ))}
                  </ol>
                  <div className="text-[11px] text-slate-400 pt-1">
                    <span className="text-slate-300 font-medium">สาเหตุที่พบบ่อย: </span>
                    {f.likelyCauses.join(' · ')}
                  </div>
                  <div className="text-[11px] text-red-300/90">⚠️ {f.safety}</div>
                  <AskButton
                    onAskAI={onAskAI}
                    label="ให้ AI วิเคราะห์อาการนี้"
                    prompt={`จักรยานไฟฟ้า ${spec.className} มีอาการ "${f.symptom}" ช่วยวิเคราะห์สาเหตุที่เป็นไปได้มากที่สุด ลำดับการวัดด้วยมิเตอร์พร้อมค่ามาตรฐาน และอะไหล่ที่อาจต้องเปลี่ยนให้หน่อย (ห้ามฟันธงราคาสุดท้าย)`}
                  />
                </div>
              ))}
            </>
          )}

          {tab === 'safety' && (
            <>
              <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/25 space-y-2">
                <div className="text-sm font-bold text-red-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  ข้อห้ามและข้อควรระวังงานรถไฟฟ้า (บังคับอ่านก่อนแตะสายไฟ)
                </div>
                <ul className="space-y-1.5">
                  {EV_SAFETY_RULES.map((r) => (
                    <li key={r} className="text-xs text-red-100/90 leading-snug flex gap-1.5">
                      <span className="text-red-400 shrink-0">•</span>
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="text-sm font-bold text-slate-200">ค่าที่ต้องวัดด้วยมิเตอร์ (ห้ามเดา)</div>
                <ul className="space-y-1 text-xs text-slate-300">
                  <li>• ไฟเลี้ยงมือเร่ง / ไฟเลี้ยงฮอลล์: 4.5 - 5.5V</li>
                  <li>• สัญญาณมือเร่ง: ปล่อย ~0.8 - 1.0V → บิดสุด ~3.5 - 4.2V</li>
                  <li>• สัญญาณฮอลล์: หมุนล้อแล้วต้องสลับ 0V ↔ 5V ครบทั้ง 3 เส้น</li>
                  <li>• โอห์มสายเฟส 3 เส้น: ค่าต่ำและใกล้เคียงกัน (ประมาณ 0.1 - 1.0 โอห์ม) และต้องไม่ลงกราวด์ตัวมอเตอร์</li>
                  <li>• แบตเต็มชาร์จ: ลิเธียม 48V (13S) = 54.6V · ลิเธียม 36V (10S) = 42.0V · ตะกั่ว 48V = 52 - 55V</li>
                  <li>• แรงดันตกขณะมีโหลด: ต่างจากตอนหยุดนิ่งเกิน 3 - 5V = แบตเสื่อมหรือขั้วหลวม</li>
                  <li>• ไฟออกจาก DC-DC (สำหรับไฟหน้า/แตร): 13 - 14.5V</li>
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
              <p className="text-[11px] text-slate-400">
                รถไฟฟ้าไม่มีน้ำมันเครื่อง ไส้กรองน้ำมัน หัวเทียน หรือวาล์วให้ตั้ง — งานดูแลตามระยะคือ
                "ขั้วไฟ + เบรก + ยาง + แรงขัน + สุขภาพแบต"
              </p>
              {EV_MAINTENANCE_SCHEDULE.map((m) => (
                <div key={m.mileage + m.month} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-teal-300">{m.mileage}</span>
                    <span className="text-xs text-slate-400">({m.month})</span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">{m.note}</span>
                  </div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {m.items.map((it) => (
                      <li key={it} className="text-xs text-slate-300 leading-snug flex gap-1.5">
                        <span className="text-teal-400 shrink-0">✓</span>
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
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/25 text-[11px] text-amber-200/90 leading-snug">
                ⚠️ {EV_WIRING_WARNING}
              </div>
              {EV_WIRING_COLORS.map((w) => (
                <div key={w.circuit} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
                  <div className="text-xs font-bold text-slate-100">{w.circuit}</div>
                  <div className="text-xs text-amber-300 font-mono leading-snug">{w.wires}</div>
                  <div className="text-[11px] text-slate-400 leading-snug">
                    <span className="text-slate-300 font-medium">วิธียืนยัน: </span>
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
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/25 text-[11px] text-amber-200/90 leading-snug">
                ⚠️ {EV_ERROR_CODE_WARNING}
              </div>
              <div className="space-y-2">
                {EV_ERROR_CODES.map((c) => (
                  <div key={c.code} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
                    <div className="text-xs font-bold text-cyan-300 font-mono">{c.code}</div>
                    <div className="text-xs text-slate-300">ความหมายที่มักเจอ: {c.usualMeaning}</div>
                    <div className="text-[11px] text-slate-400">ตรวจก่อน: {c.firstCheck}</div>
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
        <div className="p-3 border-t border-slate-800 bg-black/20 text-[11px] text-slate-500 leading-snug">
          ข้อมูลชุดนี้เป็นค่าทั่วไปของจักรยานไฟฟ้ารุ่น 350W ในตลาดไทย ใช้เป็น "ค่าเทียบ" ตอนวัดด้วยมิเตอร์เท่านั้น —
          ยึดค่าบนป้ายมอเตอร์/คอนโทรลเลอร์/แพ็กแบตของลูกค้าเป็นหลักเสมอ และห้ามฟันธงก่อนวัดจริง
        </div>
      </div>
    </div>
  );
};

export default EvBikeManualModal;
