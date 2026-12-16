import React, { useMemo, useState } from 'react';
import { MascotOverlay } from './MascotOverlay';
import { MASCOT_ACTIVITY_ORDER, MASCOT_ACTIVITY_PRESENTATION } from './mascot.activity';
import type { MascotActivity, MascotAccent, MascotPose, MascotVisualState } from './mascot.types';
import { RCMB_MASCOT_CHARACTER, RCMB_MASCOT_POSES } from '../../assets/logo';
import { approvalPromptForAction, pressQuickRowApproval, quickRowState } from '../../lib/approvalQuickRow';
import type { GarageAction } from '../../types/chat';

/**
 * หน้า demo ของมาสคอต — เปิดด้วย /?mascot-demo
 * ป้อน state ปลอมเพื่อดูทุกสถานะโดยไม่ต้องต่อ backend (ข้อมูลในหน้านี้เป็นตัวอย่างเท่านั้น)
 */
type Preset = 'idle' | 'talking' | 'busy' | 'minimized' | 'quiet' | 'hidden' | 'warning' | 'critical' | 'approval' | 'approval_invoice';

const PRESETS: Array<{ id: Preset; label: string; note: string }> = [
  { id: 'idle', label: 'idle', note: 'ยืนลอยเฉยๆ ไม่มีกล่องข้อความ' },
  { id: 'talking', label: 'talking', note: 'เปิดกล่องข้อความ + ทางลัดของหน้า' },
  { id: 'busy', label: 'busy', note: 'กำลังคิด — spinner แทนจุดสถานะ' },
  { id: 'minimized', label: 'minimized', note: 'ย่อตัวเล็ก กล่องพับ' },
  { id: 'quiet', label: 'quiet', note: 'เหลือชิป "AI · เงียบ" กดเพื่อเรียกกลับ' },
  { id: 'hidden', label: 'hidden', note: 'ไม่เรนเดอร์อะไรเลย' },
  { id: 'warning', label: 'warning', note: 'ออฟไลน์ — ขอบส้ม + ป้ายข้อความ' },
  { id: 'critical', label: 'critical', note: 'ส่งไม่สำเร็จ — ขอบเตือน + จุดกระพริบ' },
  { id: 'approval', label: 'approval (2 ปุ่ม)', note: 'AI ขออนุมัติ — ปุ่มกินช่องคำถามด่วน 2 ช่อง เหลือคำถาม 1 ข้อ' },
  { id: 'approval_invoice', label: 'approval (3 ปุ่ม)', note: 'งานออกบิล/ปิดงาน — ปุ่มกิน 3 ช่อง คำถามด่วนหลบครบ แล้วคืนหลังกด' },
];

// action ตัวอย่างสำหรับเดโมเท่านั้น (ของจริงมาจากคำตอบ AI ใน App แล้วกรองเอาเฉพาะ pending_confirmation)
const DEMO_ACTION_STOCK: GarageAction = {
  id: 'demo-stock', type: 'update_stock', title: 'ตัดสต็อก: ผ้าเบรกหน้า Wave 110i (-2)',
  status: 'pending_confirmation', data: {}, timestamp: '09:41',
};
const DEMO_ACTION_INVOICE: GarageAction = {
  id: 'demo-invoice', type: 'create_invoice', title: 'ออกบิลคิดเงิน: คุณ สมชาย (Wave 110i)',
  status: 'pending_confirmation', data: {}, timestamp: '09:42',
};

const MascotDemo: React.FC = () => {
  const [preset, setPreset] = useState<Preset>('talking');
  const [input, setInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [seed, setSeed] = useState(0);
  const [pose, setPose] = useState<MascotPose | 'auto'>('auto');
  const [activity, setActivity] = useState<MascotActivity | 'auto'>('auto');
  const [log, setLog] = useState<string[]>([]);
  const say = (t: string) => setLog((l) => [t, ...l].slice(0, 6));
  /** กดปุ่มอนุมัติแล้ว = ตัดสินใจจบ → แถวคืนเป็นคำถามด่วนชุดเดิม (เลือก preset เดิมอีกครั้งเพื่อขอดูใหม่) */
  const [decision, setDecision] = useState<string | null>(null);

  const state: MascotVisualState =
    preset === 'idle' ? 'idle' : preset === 'minimized' ? 'minimized' : preset === 'quiet' ? 'quiet' : preset === 'hidden' ? 'hidden' : 'talking';
  const activityAccent: MascotAccent = activity === 'error' ? 'critical' : activity === 'alert' || activity === 'tired' ? 'warning' : 'normal';
  const presetAccent: MascotAccent = preset === 'warning' ? 'warning' : preset === 'critical' ? 'critical' : 'normal';
  const accent: MascotAccent = presetAccent !== 'normal' ? presetAccent : activity === 'auto' ? 'normal' : activityAccent;
  const isBusyActivity = activity !== 'auto' && ['think', 'working', 'scanning', 'connecting', 'waiting'].includes(activity);
  const pool = [
    'ควรสั่ง ผ้าเบรกหน้า Wave เพิ่มกี่ชิ้น',
    'จัดลำดับของใกล้หมด 4 รายการ',
    'ของตัวไหนจมทุนนานสุด',
    'อะไหล่สิ้นเปลือง Click 125i ควรมีติดร้านอะไรบ้าง',
    'ตั้งราคาขายให้ได้กำไรเท่าไหร่ดี',
  ];
  const suggestions = [0, 1, 2].map((i) => pool[(seed + i) % pool.length]);

  // เรื่องรออนุมัติของเดโม (ใช้ตัวสร้างปุ่มชุดเดียวกับของจริง → จำนวนปุ่มตรงตามชนิดงาน)
  const approval = useMemo(() => {
    if (decision) return null;
    if (preset === 'approval') return approvalPromptForAction(DEMO_ACTION_STOCK);
    if (preset === 'approval_invoice') return approvalPromptForAction(DEMO_ACTION_INVOICE);
    return null;
  }, [preset, decision]);

  const onApprovalPress = (buttonId: string) => {
    const res = pressQuickRowApproval(quickRowState(suggestions, approval), buttonId);
    say(res.pressed
      ? `approval: ${res.pressed.label} → คืนคำถามด่วน ${res.state.questions.length} ข้อ`
      : 'approval: id ไม่ตรงปุ่มจริง → ไม่ทำอะไร (กันกดซ้ำ/กดพลาด)');
    if (res.pressed) setDecision(buttonId);
  };

  return (
    <div className="min-h-dvh bg-[#0F1117] text-[#ECEAF4] p-5 sm:p-8 overflow-y-auto">
      <h1 className="font-kanit-display text-xl">Mascot UI — ทุกสถานะ</h1>
      <p className="text-sm text-[#A7A4B8] mt-1 max-w-xl">
        หน้านี้ใช้ข้อมูลตัวอย่างเพื่อดูหน้าตาเท่านั้น ลากตัวละครไปมุมต่างๆ เพื่อดูกล่องข้อความสลับฝั่ง ใช้ Tab + ลูกศรเพื่อย้ายด้วยคีย์บอร์ด
      </p>
      <div className="mt-5 grid gap-2 max-w-xl">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => { setPreset(p.id); setDecision(null); }}
            aria-pressed={preset === p.id}
            className={`text-left px-3.5 py-2.5 rounded-[14px] border transition cursor-pointer ${
              preset === p.id ? 'border-amber-400/70 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
            }`}
          >
            <span className="font-mono text-sm font-bold">{p.label}</span>
            <span className="block text-xs text-[#A7A4B8]">{p.note}</span>
          </button>
        ))}
      </div>
      <h2 className="font-kanit-display text-base mt-6">สถานะมาสคอต</h2>
      <p className="text-xs text-[#A7A4B8] mt-0.5 max-w-xl">
        RCMB ใช้ภาพท่ามาตรฐาน 12 poses; Success ค้าง 2 วินาทีแล้วกลับ Idle, Alert/Error สลับภาพ 150 ms และเคารพ prefers-reduced-motion
      </p>
      <div className="mt-2 flex flex-wrap gap-2 max-w-xl" role="group" aria-label="เลือกสถานะมาสคอตสำหรับ preview">
        {(['auto', ...MASCOT_ACTIVITY_ORDER] as const).map((id) => {
          const label = id === 'auto' ? 'Auto · จากสถานะจริง' : `${id} · ${MASCOT_ACTIVITY_PRESENTATION[id].label}`;
          return (
            <button
              key={id}
              type="button"
              onClick={() => { setActivity(id); setPose('auto'); }}
              aria-pressed={activity === id}
              className={`px-3 py-1.5 rounded-full border font-mono text-xs transition cursor-pointer ${
                activity === id ? 'border-amber-400/70 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <h2 className="font-kanit-display text-base mt-6">ภาพท่า</h2>
      <p className="text-xs text-[#A7A4B8] mt-0.5">เลือกภาพท่ามาตรฐาน 12 poses เพื่อทดสอบ; auto จะเลือก pose ตาม activity</p>
      <div className="mt-2 flex flex-wrap gap-2 max-w-xl">
        {(['auto', 'idle', 'welcome', 'explain', 'think', 'working', 'scanning', 'connecting', 'waiting', 'success', 'alert', 'error', 'tired_happy'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setPose(k)}
            aria-pressed={pose === k}
            className={`px-3 py-1.5 rounded-full border font-mono text-xs transition cursor-pointer ${
              pose === k ? 'border-amber-400/70 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
            }`}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="mt-5 max-w-xl rounded-[14px] border border-white/10 bg-[#141725] p-3 font-mono text-xs text-[#A7A4B8] min-h-24">
        <div className="text-[#8B88A0] mb-1">event log</div>
        {log.length === 0 ? '— กดปุ่มในกล่องข้อความเพื่อดู event —' : log.map((l, i) => <div key={i}>{l}</div>)}
      </div>

      <MascotOverlay
        storageKey="motorboy:mascot_pos_demo"
        state={state}
        characterSrc={RCMB_MASCOT_CHARACTER}
        poses={RCMB_MASCOT_POSES}
        pose={pose === 'auto' ? undefined : pose}
        activity={activity === 'auto' ? undefined : activity}
        name="RCMB"
        focusTitle="คลังอะไหล่"
        accent={accent}
        accentLabel={accent === 'warning' ? 'ออฟไลน์ — ตอบจากความรู้ในเครื่อง' : accent === 'critical' ? 'ส่งข้อความไม่สำเร็จ' : undefined}
        isBusy={preset === 'busy' || isBusyActivity}
        message={
          preset === 'busy'
            ? ''
            : preset === 'critical'
            ? 'ส่งข้อความเมื่อกี้ไม่ผ่านครับ ลองกดส่งใหม่อีกครั้ง'
            : approval
            ? 'ผมเตรียมรายการไว้ให้แล้วครับ — ยังไม่แตะข้อมูลร้านจนกว่าลูกพี่จะกดยืนยัน'
            : decision
            ? `เรียบร้อยครับ กด "${decision === 'cancel' ? 'ยกเลิก' : 'ยืนยัน'}" แล้ว คำถามด่วนกลับคืนชุดเดิม`
            : 'ผ้าเบรกหน้า Wave เหลือ 2 ชิ้น ให้ช่วยคิดยอดสั่งไหมครับ'
        }
        stats={[
          { label: 'ทั้งหมด', value: '78' },
          { label: 'ใกล้หมด', value: '4' },
          { label: 'หมด', value: '1' },
        ]}
        suggestions={suggestions}
        onPickSuggestion={(s) => say(`pick: ${s}`)}
        onRefreshSuggestions={() => setSeed((n) => n + 1)}
        approval={approval}
        onApprovalPress={onApprovalPress}
        primaryAction={{ label: 'เปิดแชทเต็ม', onClick: () => say('primary action') }}
        inputValue={input}
        onInputChange={setInput}
        onSend={() => {
          say(`send: ${input}`);
          setInput('');
        }}
        onSpeak={() => say('speak')}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        hasUnread={preset === 'idle' || preset === 'quiet'}
        onToggleBubble={() => setPreset((p) => (p === 'talking' || p === 'busy' || p === 'warning' || p === 'critical' || p === 'approval' || p === 'approval_invoice' ? 'idle' : 'talking'))}
        onMinimize={() => setPreset('minimized')}
        onHide={() => setPreset('quiet')}
        onRestore={() => setPreset('idle')}
      />
    </div>
  );
};

export default MascotDemo;
