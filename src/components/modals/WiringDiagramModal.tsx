import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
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
          {activeTab !== 'colors' && (
            <div role="note" className="bg-amber-950/40 border border-amber-500/50 rounded-xl p-3 sm:p-4 text-sm text-amber-100">
              <p className="font-extrabold text-base text-amber-300">⚠️ ตรวจผังและค่าตามรุ่น/ปีก่อนลงมือ</p>
              <p className="mt-1 leading-relaxed">สีสาย ขา ECU และค่าแรงดันอาจต่างกัน ใช้คู่มือซ่อมของรุ่นและมัลติมิเตอร์ยืนยัน ห้ามต่อหรือลัดวงจรโดยอาศัยสีสายหรือค่าทั่วไปเพียงอย่างเดียว</p>
            </div>
          )}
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
              <div role="alert" className="bg-rose-950/50 border-2 border-rose-500/70 rounded-xl p-4 text-base text-rose-100">
                <p className="font-extrabold flex items-center gap-2 text-lg text-rose-300"><AlertTriangle className="w-5 h-5 shrink-0" /> อันตราย — ตรวจรุ่นรถและวัดยืนยันก่อนต่อสาย</p>
                <p className="text-sm sm:text-base text-rose-100 mt-1 leading-relaxed">
                  Honda: สีเขียว = กราวด์ (−), สีดำ = ไฟหลังสวิตช์กุญแจ (+12V) · Yamaha: สีดำ = กราวด์ (−), สีแดง = ไฟแบตเตอรี่ (+12V)
                  <br /><strong>ห้ามอาศัยสีสายเพียงอย่างเดียว — ผังอาจต่างตามรุ่น/ปี และสายดำของ Honda กับ Yamaha ทำหน้าที่ต่างกัน</strong> ใช้ผังรถและมัลติมิเตอร์ยืนยันก่อนจ่ายไฟ เพื่อป้องกันช็อตหรือทำให้อุปกรณ์เสียหาย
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
                  แผ่นชาร์จ (Rectifier / Regulator)
                </h3>
                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                  สเตเตอร์ผลิตไฟ AC ส่งเข้าแผ่นชาร์จเพื่อแปลงเป็น DC สำหรับชาร์จแบตเตอรี่และจ่ายให้ระบบรถ
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1">
                    <span className="text-sm font-bold text-emerald-300">ค่าอ้างอิง:</span>
                    <p className="font-mono text-base text-slate-100 font-bold">13.8V–14.8V DC ที่ 5,000 RPM</p>
                    <p className="text-xs text-amber-200">ค่าจริงขึ้นกับรุ่นรถและวิธีวัด — ตรวจคู่มือประจำรุ่น</p>
                  </div>
                  <div role="alert" className="bg-rose-950/50 border-2 border-rose-500/70 p-3 rounded-xl space-y-1 text-sm text-rose-100">
                    <span className="font-extrabold text-base text-rose-300">อันตราย — แรงดันเกิน 15.0V</span>
                    <p>อาจทำให้แบตเตอรี่บวมหรือเกิดน้ำกรดเดือด อย่าชาร์จต่อ ให้ตรวจระบบชาร์จตามคู่มือรถ</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1">
                    <span className="text-sm font-bold text-[var(--color-text-secondary)]">อาการที่อาจพบเมื่อระบบชาร์จขัดข้อง:</span>
                    <p className="text-sm text-slate-200">แบตหมดเร็ว หรือไฟหน้าขาดบ่อยเมื่อเร่งเครื่อง</p>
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
                  การทำงานและตรวจระบบสตาร์ท
                </h3>
                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                  เมื่อวงจรนิรภัยพร้อม ปุ่มสตาร์ทสั่งรีเลย์จ่ายไฟจากแบตเตอรี่ไปยังมอเตอร์สตาร์ท ลำดับวงจรอาจต่างกันตามรุ่น
                </p>

                <div role="alert" className="bg-rose-950/50 border-2 border-rose-500/70 rounded-xl p-3 sm:p-4 text-base text-rose-100">
                  <p className="font-extrabold text-lg text-rose-300">อันตราย — ห้ามใช้ไขควงหรือโลหะลัดขั้วรีเลย์/แบตเตอรี่</p>
                  <p className="mt-1 leading-relaxed">กระแสสูงอาจทำให้เกิดประกายไฟ ไฟไหม้ หรืออุปกรณ์เสียหาย ให้ช่างที่มีเครื่องมือและขั้นตอนตามคู่มือเป็นผู้ทดสอบ</p>
                </div>

                <div className="bg-[var(--color-surface-2)] p-3 rounded-xl border border-[var(--color-border)] space-y-1 text-sm">
                  <span className="text-base font-bold text-amber-300">เช็กเบื้องต้นเมื่อกดสตาร์ทแล้วเงียบ:</span>
                  <ol className="list-decimal list-inside space-y-1.5 text-sm text-slate-200">
                    <li>ตรวจสวิตช์ขาตั้งข้างว่าค้างหรือมีคราบกัดกร่อน</li>
                    <li>ตรวจว่าไฟเบรกติดเมื่อกำเบรก และฟังว่ารีเลย์มีเสียงคลิกหรือไม่</li>
                    <li>วัดแบตเตอรี่และตรวจสาย/ขั้วต่อกับคู่มือประจำรุ่น หากไม่ชำนาญให้ช่างตรวจ</li>
                    <li>หากมอเตอร์หมุนช้า ให้ช่างตรวจแปรงถ่านไดสตาร์ทและวงจรที่เกี่ยวข้อง</li>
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
                  ขาสัญญาณเซนเซอร์หลัก (Sensor Pinouts)
                </h3>
                <div role="alert" className="bg-rose-950/50 border-2 border-rose-500/70 rounded-xl p-3 sm:p-4 text-base text-rose-100">
                  <p className="font-extrabold text-lg text-rose-300">อันตราย — ห้ามจ่าย 12V หรือลัดขาเซนเซอร์/ECU</p>
                  <p className="mt-1 leading-relaxed">อาจทำให้เซนเซอร์หรือกล่อง ECU เสียหาย ตรวจ pinout และใช้เครื่องมือวัดตามคู่มือซ่อมของรุ่นเท่านั้น</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">CKP Sensor (พัลเซอร์):</span>
                    <p className="text-sm text-slate-200">ส่งสัญญาณตำแหน่งและจังหวะการหมุนของเครื่องยนต์ไปยังกล่องควบคุม</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">TP Sensor (ตำแหน่งลิ้นเร่ง):</span>
                    <p className="text-sm text-slate-200">แรงดันสัญญาณโดยทั่วไปประมาณ 0.5–4.5V; ค่าขึ้นกับรุ่น</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">EOT / ECT (อุณหภูมิเครื่องยนต์):</span>
                    <p className="text-sm text-slate-200">เทอร์มิสเตอร์ NTC: ความต้านทานลดลงเมื่ออุณหภูมิสูงขึ้น</p>
                  </div>
                  <div className="bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)]">
                    <span className="font-bold text-sky-400">O2 Sensor (ออกซิเจนเซนเซอร์):</span>
                    <p className="text-sm text-slate-200">แรงดันของเซนเซอร์ narrowband โดยทั่วไปแกว่งประมาณ 0.1–0.9V</p>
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
