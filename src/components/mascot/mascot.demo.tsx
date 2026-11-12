import React, { useState } from 'react';
import { MascotOverlay } from './MascotOverlay';
import type { MascotAccent, MascotPose, MascotVisualState } from './mascot.types';
import { RCMB_MASCOT_CHARACTER, RCMB_MASCOT_POSES } from '../../assets/logo';

/**
 * หน้า demo ของมาสคอต — เปิดด้วย /?mascot-demo
 * ป้อน state ปลอมเพื่อดูทุกสถานะโดยไม่ต้องต่อ backend (ข้อมูลในหน้านี้เป็นตัวอย่างเท่านั้น)
 */
type Preset = 'idle' | 'talking' | 'busy' | 'minimized' | 'quiet' | 'hidden' | 'warning' | 'critical';

const PRESETS: Array<{ id: Preset; label: string; note: string }> = [
  { id: 'idle', label: 'idle', note: 'ยืนลอยเฉยๆ ไม่มีกล่องข้อความ' },
  { id: 'talking', label: 'talking', note: 'เปิดกล่องข้อความ + ทางลัดของหน้า' },
  { id: 'busy', label: 'busy', note: 'กำลังคิด — spinner แทนจุดสถานะ' },
  { id: 'minimized', label: 'minimized', note: 'ย่อตัวเล็ก กล่องพับ' },
  { id: 'quiet', label: 'quiet', note: 'เหลือชิป "AI · เงียบ" กดเพื่อเรียกกลับ' },
  { id: 'hidden', label: 'hidden', note: 'ไม่เรนเดอร์อะไรเลย' },
  { id: 'warning', label: 'warning', note: 'ออฟไลน์ — ขอบส้ม + ป้ายข้อความ' },
  { id: 'critical', label: 'critical', note: 'ส่งไม่สำเร็จ — ขอบเตือน + จุดกระพริบ' },
];

const MascotDemo: React.FC = () => {
  const [preset, setPreset] = useState<Preset>('talking');
  const [input, setInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [seed, setSeed] = useState(0);
  const [pose, setPose] = useState<MascotPose | 'auto'>('auto');
  const [log, setLog] = useState<string[]>([]);
  const say = (t: string) => setLog((l) => [t, ...l].slice(0, 6));

  const state: MascotVisualState =
    preset === 'idle' ? 'idle' : preset === 'minimized' ? 'minimized' : preset === 'quiet' ? 'quiet' : preset === 'hidden' ? 'hidden' : 'talking';
  const accent: MascotAccent = preset === 'warning' ? 'warning' : preset === 'critical' ? 'critical' : 'normal';
  const pool = [
    'ควรสั่ง ผ้าเบรกหน้า Wave เพิ่มกี่ชิ้น',
    'จัดลำดับของใกล้หมด 4 รายการ',
    'ของตัวไหนจมทุนนานสุด',
    'อะไหล่สิ้นเปลือง Click 125i ควรมีติดร้านอะไรบ้าง',
    'ตั้งราคาขายให้ได้กำไรเท่าไหร่ดี',
  ];
  const suggestions = [0, 1, 2].map((i) => pool[(seed + i) % pool.length]);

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
            onClick={() => setPreset(p.id)}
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
      <h2 className="font-kanit-display text-base mt-6">ท่าทาง</h2>
      <p className="text-xs text-[#A7A4B8] mt-0.5">auto = เลือกจากสถานะ (คิด → think, ผิดพลาด → alert, ออฟไลน์ → tired, คุย → explain, มีคำตอบใหม่ → happy)</p>
      <div className="mt-2 flex flex-wrap gap-2 max-w-xl">
        {(['auto', 'idle', 'explain', 'think', 'alert', 'tired', 'happy'] as const).map((k) => (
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
        name="RCMB"
        focusTitle="คลังอะไหล่"
        accent={accent}
        accentLabel={accent === 'warning' ? 'ออฟไลน์ — ตอบจากความรู้ในเครื่อง' : accent === 'critical' ? 'ส่งข้อความไม่สำเร็จ' : undefined}
        isBusy={preset === 'busy'}
        message={
          preset === 'busy'
            ? ''
            : preset === 'critical'
            ? 'ส่งข้อความเมื่อกี้ไม่ผ่านครับ ลองกดส่งใหม่อีกครั้ง'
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
        onToggleBubble={() => setPreset((p) => (p === 'talking' || p === 'busy' || p === 'warning' || p === 'critical' ? 'idle' : 'talking'))}
        onMinimize={() => setPreset('minimized')}
        onHide={() => setPreset('quiet')}
        onRestore={() => setPreset('idle')}
      />
    </div>
  );
};

export default MascotDemo;
