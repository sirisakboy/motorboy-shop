import React, { useState } from 'react';
import {
  X,
  Zap,
  Search,
  ChevronRight,
  Activity,
  BatteryCharging,
  Power,
  Cpu,
  Sparkles
} from 'lucide-react';

interface WiringDiagramModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAskAI?: (prompt: string) => void;
}

interface WireColorCode {
  color: string;
  code: string;
  bgClass: string;
  textClass: string;
  hondaFunction: string;
  yamahaFunction: string;
}

const WIRE_COLORS: WireColorCode[] = [
  {
    color: 'สีแดง (Red)',
    code: 'R',
    bgClass: 'bg-red-600',
    textClass: 'text-white',
    hondaFunction: 'ไฟตรงจากแบตเตอรี่ (+12V ต่อตรงเข้าเมนสวิตช์กุญแจ)',
    yamahaFunction: 'ไฟตรงจากแบตเตอรี่ (+12V ขั้วบวก)',
  },
  {
    color: 'สีดำ (Black)',
    code: 'B',
    bgClass: 'bg-neutral-900 border border-neutral-700',
    textClass: 'text-white',
    hondaFunction: 'ไฟสวิตช์กุญแจ (Key-On +12V จ่ายเลี้ยงกล่อง ECU, รีเลย์, แตร, สวิตช์เบรก)',
    yamahaFunction: 'สายกราวด์ตัวถัง (Ground / ลบ -)',
  },
  {
    color: 'สีเขียว (Green)',
    code: 'G',
    bgClass: 'bg-emerald-600',
    textClass: 'text-white',
    hondaFunction: 'สายกราวด์ตัวถังหลัก (Ground / ขั้วลบ -)',
    yamahaFunction: 'ไฟไฟเลี้ยวขวา (Right Turn Signal)',
  },
  {
    color: 'สีน้ำเงิน/เหลือง (Blue/Yellow)',
    code: 'Bu/Y or L/Y',
    bgClass: 'bg-blue-600 border-l-4 border-l-yellow-400',
    textClass: 'text-white',
    hondaFunction: 'สัญญาณพัลเซอร์คอยล์ (CKP / Pulse Generator เข้ากล่อง ECU)',
    yamahaFunction: 'สัญญาณพัลเซอร์คอยล์ (Pickup Coil Trigger)',
  },
  {
    color: 'สีขาว (White)',
    code: 'W',
    bgClass: 'bg-slate-100 text-slate-900 border border-slate-300',
    textClass: 'text-slate-900',
    hondaFunction: 'ไฟกระแสสลับจากมัดข้าวต้มเข้าแผ่นชาร์จ (AC Charging to Rectifier)',
    yamahaFunction: 'ไฟชาร์จจากสเตเตอร์เข้ารกกูเลเตอร์ (Stator AC Charge)',
  },
  {
    color: 'สีเหลือง (Yellow)',
    code: 'Y',
    bgClass: 'bg-amber-400 text-black',
    textClass: 'text-slate-950 font-bold',
    hondaFunction: 'ไฟส่องสว่างหน้า / ไฟท้าย AC (สำหรับรุ่นที่ไฟหน้าต่อจากมัดไฟ)',
    yamahaFunction: 'ไฟส่องสว่าง / ไฟชาร์จ',
  },
  {
    color: 'สีชมพู (Pink)',
    code: 'P',
    bgClass: 'bg-pink-500',
    textClass: 'text-white',
    hondaFunction: 'สายแตร (Horn Signal switch) หรือสัญญาณเซนเซอร์',
    yamahaFunction: 'สายแตร (Horn switch ground)',
  },
  {
    color: 'สีส้ม (Orange)',
    code: 'O',
    bgClass: 'bg-orange-500',
    textClass: 'text-white',
    hondaFunction: 'ไฟเลี้ยวซ้าย (Left Turn Signal)',
    yamahaFunction: 'ไฟเลี้ยงคอยล์จุดระเบิด (Ignition Coil)',
  },
  {
    color: 'สีฟ้า (Light Blue)',
    code: 'Lb',
    bgClass: 'bg-sky-400 text-black',
    textClass: 'text-slate-950 font-bold',
    hondaFunction: 'ไฟเลี้ยวขวา (Right Turn Signal)',
    yamahaFunction: 'ไฟเกียร์ว่าง (Neutral Switch indicator)',
  },
  {
    color: 'สีดำ/เหลือง (Black/Yellow)',
    code: 'B/Y',
    bgClass: 'bg-neutral-800 border-l-4 border-l-yellow-400',
    textClass: 'text-white',
    hondaFunction: 'ไฟควบคุมคอยล์จุดระเบิด (Ignition Coil Trigger จากกล่อง ECU)',
    yamahaFunction: 'สายตัดสตาร์ท / สวิตช์ขาตั้ง',
  },
];

export const WiringDiagramModal: React.FC<WiringDiagramModalProps> = ({
  isOpen,
  onClose,
  onAskAI,
}) => {
  const [activeTab, setActiveTab] = useState<'colors' | 'charging' | 'starting' | 'ecu'>('colors');
  const [searchColor, setSearchColor] = useState('');

  if (!isOpen) return null;

  const filteredColors = WIRE_COLORS.filter(
    (c) =>
      c.color.toLowerCase().includes(searchColor.toLowerCase()) ||
      c.hondaFunction.toLowerCase().includes(searchColor.toLowerCase()) ||
      c.yamahaFunction.toLowerCase().includes(searchColor.toLowerCase()) ||
      c.code.toLowerCase().includes(searchColor.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-fadeIn">
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--color-border)] flex items-center justify-between bg-[var(--color-surface-2)]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-[var(--color-text-primary)] flex items-center gap-2">
                ⚡ ไดอะแกรมวงจรไฟฟ้าและรหัสสีสายไฟ (Wiring Diagrams)
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                คู่มือมาตรฐานสีสายไฟมอเตอร์ไซค์ Honda / Yamaha และวงจรระบบไฟหลัก
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[var(--color-surface-3)] text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 p-2.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
          <button
            onClick={() => setActiveTab('colors')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'colors'
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>รหัสสีสายไฟ (Honda / Yamaha)</span>
          </button>

          <button
            onClick={() => setActiveTab('charging')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'charging'
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
            }`}
          >
            <BatteryCharging className="w-3.5 h-3.5" />
            <span>วงจรระบบชาร์จไฟ & แผ่นชาร์จ</span>
          </button>

          <button
            onClick={() => setActiveTab('starting')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'starting'
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>วงจรระบบสตาร์ทมือ & รีเลย์</span>
          </button>

          <button
            onClick={() => setActiveTab('ecu')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'ecu'
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>ระบบหัวฉีด PGM-FI & ECU Pinout</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 bg-[var(--color-bg)]">
          {activeTab === 'colors' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="ค้นหาสี หรือหน้าที่ เช่น ดำ, กราวด์, พัลเซอร์, คอยล์..."
                  value={searchColor}
                  onChange={(e) => setSearchColor(e.target.value)}
                  className="w-full bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl pl-9 pr-3 py-1.5 text-xs text-[var(--color-text-primary)] placeholder-slate-500 outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              {/* Warning Callout */}
              <div className="bg-rose-950/30 border border-rose-500/30 rounded-xl p-3 text-xs text-rose-200">
                <p className="font-bold">⚠️ ข้อควรจำสำคัญของช่างมอเตอร์ไซค์:</p>
                <p className="text-[11px] text-rose-300 mt-0.5">
                  • <strong>Honda:</strong> สีเขียว = กราวด์ (ลบ) | สีดำ = ไฟสวิตช์กุญแจ (+12V) <br />
                  • <strong>Yamaha:</strong> สีดำ = กราวด์ (ลบ) | สีแดง = ไฟแบตเตอรี่ (+12V) <br />
                  *ระวังห้ามจำสับสนระหว่างสองค่ายนี้เด็ดขาด เพราะสายดำ Honda มีไฟ 12V แต่ Yamaha เป็นสายดิน!*
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredColors.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-accent)]/40 rounded-xl p-3.5 transition space-y-2.5 shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${item.bgClass} ${item.textClass}`}>
                          {item.code}
                        </span>
                        <span className="font-bold text-xs text-[var(--color-text-primary)]">
                          {item.color}
                        </span>
                      </div>
                      {onAskAI && (
                        <button
                          type="button"
                          onClick={() => {
                            onAskAI(
                              `ขอคำแนะนำวิธีไล่สายไฟสี "${item.color}" (${item.code}): ข้อแตกต่างระหว่าง Honda (${item.hondaFunction}) และ Yamaha (${item.yamahaFunction}), วิธีใช้มิเตอร์วัดค่าไฟ/กราวด์ และจุดที่พบสายขาดหรือสปาร์คบ่อยครับ`
                            );
                            onClose();
                          }}
                          className="text-[10px] text-amber-400 hover:text-amber-300 font-bold px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/20 transition cursor-pointer"
                        >
                          ถาม AI สายนี้
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="bg-[var(--color-surface-2)] p-2 rounded-lg border border-[var(--color-border)]">
                        <span className="text-[10px] font-bold text-rose-400 block uppercase">
                          Honda (ฮอนด้า):
                        </span>
                        <span className="text-slate-200 text-[11px]">
                          {item.hondaFunction}
                        </span>
                      </div>

                      <div className="bg-[var(--color-surface-2)] p-2 rounded-lg border border-[var(--color-border)]">
                        <span className="text-[10px] font-bold text-blue-400 block uppercase">
                          Yamaha (ยามาฮ่า):
                        </span>
                        <span className="text-slate-200 text-[11px]">
                          {item.yamahaFunction}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'charging' && (
            <div className="space-y-4">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
                <h3 className="font-bold text-sm text-[var(--color-warning)] flex items-center gap-2">
                  <BatteryCharging className="w-4 h-4 text-emerald-400" />
                  วงจรระบบชาร์จไฟและแผ่นชาร์จ (Rectifier / Regulator)
                </h3>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                  <strong>หลักการทำงาน:</strong> ขดลวดสเตเตอร์ (มัดไฟ AC) ผลิตไฟกระแสสลับ 30-70V AC ส่งผ่านสายสีขาว/เหลือง เข้าแผ่นชาร์จ แปลงเป็นไฟกระแสตรง (13.8V - 14.5V DC) เพื่อชาร์จเข้าแบตเตอรี่ (สายสีแดง) และจ่ายระบบรถ
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1">
                    <span className="text-[10px] font-bold text-emerald-400">แรงดันไฟปกติ:</span>
                    <p className="font-mono text-slate-200 font-bold">13.8V - 14.8V DC (ที่ 5,000 RPM)</p>
                    <p className="text-[10px] text-slate-400">ถ้าเกิน 15.0V = แผ่นชาร์จพัง แบตบวม/น้ำกรดเดือด</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1">
                    <span className="text-[10px] font-bold text-rose-400">อาการแผ่นชาร์จเสีย:</span>
                    <p className="text-slate-200 text-[11px]">• แบตหมดเร็ว ขี่ไปดับกลางทาง</p>
                    <p className="text-slate-200 text-[11px]">• หลอดไฟหน้าขาดบ่อยเมื่อเร่งเครื่อง</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'starting' && (
            <div className="space-y-4">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
                <h3 className="font-bold text-sm text-[var(--color-warning)] flex items-center gap-2">
                  <Power className="w-4 h-4 text-amber-400" />
                  วงจรระบบสตาร์ทมือและรีเลย์สตาร์ท (Starter Circuit)
                </h3>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                  <strong>ลำดับการทำงาน:</strong> กุญแจ On → สวิตช์เบรกซ้าย/ขวาทำงาน (ไฟเบรกติด จ่ายไฟเลี้ยงรีเลย์) → กดปุ่มสตาร์ท (ต่อกราวด์ลงดิน) → ขดลวดรีเลย์สตาร์ทดูดหน้าสัมผัส → ไฟตรงจากแบตเตอรี่จ่ายเข้าไดสตาร์ทโดยตรง
                </p>

                <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1 text-xs">
                  <span className="text-[10px] font-bold text-amber-400">ขั้นตอนเช็คเมื่อกดสตาร์ทเงียบ:</span>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
                    <li>เช็คสวิตช์ขาตั้งข้าง (Side Stand Switch) มีขี้เกลือหรือค้างหรือไม่</li>
                    <li>เช็คสวิตช์ไฟเบรก (ไฟเบรกต้องสว่างเมื่อกำเบรก)</li>
                    <li>ใช้ไขควงแตะลัดขั้วขารีเลย์สตาร์ท 2 ขั้วใหญ่ หากไดหมุน = รีเลย์หรือสวิตช์แฮนด์เสีย</li>
                    <li>ตรวจแปรงถ่านไดสตาร์ท (Carbon Brushes)</li>
                  </ol>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ecu' && (
            <div className="space-y-4">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
                <h3 className="font-bold text-sm text-[var(--color-warning)] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-sky-400" />
                  ระบบหัวฉีด PGM-FI และขาสัญญาณเซนเซอร์หลัก (Sensor Pinouts)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">CKP Sensor (พัลเซอร์):</span>
                    <p className="text-[11px] text-slate-300">สร้างสัญญาณกระแสสลับ ส่งจังหวะลูกสูบเข้ากล่อง</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">TP Sensor (ตำแหน่งลิ้นเร่ง):</span>
                    <p className="text-[11px] text-slate-300">ไฟเลี้ยง 5V สัญญาณส่งกลับ 0.5V (ปิด) - 4.5V (เปิดสุด)</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">EOT / ECT (อุณหภูมิน้ำมัน/น้ำ):</span>
                    <p className="text-[11px] text-slate-300">เซนเซอร์ NTC ความต้านทานลดลงเมื่อเครื่องร้อน</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">O2 Sensor (ออกซิเจนเซนเซอร์):</span>
                    <p className="text-[11px] text-slate-300">วัดความหนาบางของไอเสีย 0.1V - 0.9V วนสลับกัน</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-[var(--color-border)] bg-[var(--color-surface-2)] flex items-center justify-between flex-wrap gap-2">
          {onAskAI && (
            <button
              onClick={() => {
                const promptByTab = {
                  colors: 'ขอคำแนะนำการไล่สายไฟและตรวจเช็คสัญญาณไฟตามสีสาย (Honda / Yamaha) พร้อมเทคนิคการใช้มัลติมิเตอร์ตรวจจับสายไฟช็อตลงกราวด์หรือสายขาดในให้จบงานไวครับ',
                  charging: 'ขอขั้นตอนการไล่ระบบไฟชาร์จ (มัดไฟ/แผ่นชาร์จเรกูเลเตอร์/แบตเตอรี่) วิธีวัดค่าความต้านทานขดลวดสเตเตอร์ และเช็คแรงดันไฟชาร์จเกิน/ไม่ชาร์จแบบรวดเร็วทีครับ',
                  starting: 'ขอวิธีไล่ระบบสตาร์ทมือ/สตาร์ทเท้า (รีเลย์สตาร์ท/มอเตอร์ไดสตาร์ท/สวิตช์แฮนด์/สวิตช์ขาตั้ง) และวิธีต่อตรงเช็คมอเตอร์ไดสตาร์ททีครับ',
                  ecu: 'ขอเทคนิคการตรวจเช็คระบบไฟหัวฉีดและกล่อง ECU วิธีเช็คไฟเลี้ยง 12V, ขากราวด์เซนเซอร์ และการอ่านรหัสโค้ดไฟกะพริบ MIL ด้วยวิธีจั๊มขั้ว DLC ทีครับ',
                }[activeTab];
                onAskAI(promptByTab);
                onClose();
              }}
              className="bg-gradient-to-r from-amber-500/20 via-sky-500/20 to-sky-500/10 hover:from-amber-500/30 hover:to-sky-500/30 text-amber-300 hover:text-white px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer border border-amber-500/40 shadow-sm active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              <span>ถามช่าง AI เรื่อง{
                activeTab === 'colors' ? 'รหัสสีสายไฟ' :
                activeTab === 'charging' ? 'ระบบไฟชาร์จ' :
                activeTab === 'starting' ? 'ระบบสตาร์ทมือ' : 'กล่อง ECU & หัวฉีด'
              }</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={onClose}
            className="bg-[var(--color-surface-3)] hover:bg-slate-700 text-white text-xs font-bold px-4 py-1.5 rounded-xl transition cursor-pointer border border-[var(--color-border)] ml-auto"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};
