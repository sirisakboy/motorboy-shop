import React, { useState } from 'react';
import { X, Wrench, Search, Info, CheckCircle2, ChevronRight, HelpCircle } from 'lucide-react';

interface ValveSpecsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAskAI?: (prompt: string) => void;
}

interface ValveSpecItem {
  id: string;
  brand: 'Honda' | 'Yamaha' | 'Kawasaki' | 'Suzuki';
  model: string;
  inletClearance: string; // e.g. "0.10 ± 0.02 mm"
  exhaustClearance: string; // e.g. "0.10 ± 0.02 mm"
  lockNutTorque: string; // e.g. "14 N.m (1.4 kgf.m)"
  engineType: string;
  notes: string;
}

const VALVE_SPECS: ValveSpecItem[] = [
  {
    id: 'v1',
    brand: 'Honda',
    model: 'Wave 110i (ทุกโฉม ตั้งแต่ 2009-2024)',
    inletClearance: '0.10 ± 0.02 mm',
    exhaustClearance: '0.10 ± 0.02 mm',
    lockNutTorque: '14 N.m (1.4 kgf.m)',
    engineType: 'SOHC 2 วาล์ว 109.17cc',
    notes: 'ตั้งขณะเครื่องเย็น (อุณหภูมิต่ำกว่า 35°C) จัดมาร์ค T บนจานไฟให้ตรงขีดที่แคร้ง',
  },
  {
    id: 'v2',
    brand: 'Honda',
    model: 'Wave 125i (ปลาวาฬ / LED / หัวฉีด)',
    inletClearance: '0.10 ± 0.02 mm',
    exhaustClearance: '0.10 ± 0.02 mm',
    lockNutTorque: '14 N.m (1.4 kgf.m)',
    engineType: 'SOHC 2 วาล์ว 124.9cc',
    notes: 'เช็คโซ่ราวลิ้นและกระเดื่องวาล์วแบบโรลเลอร์ให้อยู่ในตำแหน่งศูนย์ตายบน (TDC)',
  },
  {
    id: 'v3',
    brand: 'Honda',
    model: 'Click 125i / Click 150i / PCX 150',
    inletClearance: '0.16 ± 0.02 mm',
    exhaustClearance: '0.25 ± 0.02 mm',
    lockNutTorque: '10 N.m (1.0 kgf.m)',
    engineType: 'eSP 2 วาล์ว หม้อน้ำ',
    notes: 'วาล์วไอเสียมีความร้อนสูงกว่า ระยะห่างจึงต้องกว้างกว่าไอดี',
  },
  {
    id: 'v4',
    brand: 'Honda',
    model: 'PCX 160 / Click 160 / ADV 160 / Lead 125 4V',
    inletClearance: '0.16 ± 0.02 mm',
    exhaustClearance: '0.25 ± 0.02 mm',
    lockNutTorque: '10 N.m (1.0 kgf.m)',
    engineType: 'eSP+ 4 วาล์ว หม้อน้ำ',
    notes: 'ใช้ฟิลเลอร์เกจสอดพร้อมกัน 2 ฝั่งเพื่อความสมดุลของกระเดื่องวาล์วคู่',
  },
  {
    id: 'v5',
    brand: 'Yamaha',
    model: 'NMAX 155 / Aerox 155 / WR155R (VVA)',
    inletClearance: '0.10 - 0.14 mm',
    exhaustClearance: '0.21 - 0.25 mm',
    lockNutTorque: '14 N.m (1.4 kgf.m)',
    engineType: 'Liquid-Cooled 4V VVA',
    notes: 'ต้องตรวจเช็คตอนระบบ VVA ไม่ทำงาน (ลูกเบี้ยวรอบต่ำ)',
  },
  {
    id: 'v6',
    brand: 'Yamaha',
    model: 'Grand Filano Hybrid / Fazzio 125 / GT125',
    inletClearance: '0.08 - 0.12 mm',
    exhaustClearance: '0.22 - 0.26 mm',
    lockNutTorque: '10 N.m (1.0 kgf.m)',
    engineType: 'Blue Core 2 วาล์ว ระบายความร้อนด้วยอากาศ',
    notes: 'ตั้งวาล์วเมื่อได้ยินเสียงเคาะแกร๊กๆ หรือเครื่องอืดสตาร์ทยากเมื่อเครื่องร้อน',
  },
  {
    id: 'v7',
    brand: 'Honda',
    model: 'CBR 150R (DOHC 4 วาล์ว)',
    inletClearance: '0.16 ± 0.03 mm',
    exhaustClearance: '0.25 ± 0.03 mm',
    lockNutTorque: 'ชิมวาล์ว (Valve Shim)',
    engineType: 'DOHC 4 วาล์ว ใช้ชิมวาล์ว',
    notes: 'รุ่นนี้ใช้แผ่นชิมวาล์ว ต้องถอดเพลาลูกเบี้ยวเพื่อเปลี่ยนเบอร์ชิม',
  },
  {
    id: 'v8',
    brand: 'Kawasaki',
    model: 'Ninja 400 / Z400',
    inletClearance: '0.13 - 0.19 mm',
    exhaustClearance: '0.22 - 0.31 mm',
    lockNutTorque: 'ชิมวาล์ว (Valve Shim)',
    engineType: 'DOHC 2 สูบ 8 วาล์ว',
    notes: 'วัดค่าขณะเย็น คำนวณเบอร์ชิมใหม่: Shim = T + (M - S)',
  },
];

export const ValveSpecsModal: React.FC<ValveSpecsModalProps> = ({
  isOpen,
  onClose,
  onAskAI,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');

  if (!isOpen) return null;

  const filteredSpecs = VALVE_SPECS.filter((spec) => {
    const matchesSearch =
      spec.model.toLowerCase().includes(searchTerm.toLowerCase()) ||
      spec.engineType.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesBrand = selectedBrand === 'all' || spec.brand === selectedBrand;
    return matchesSearch && matchesBrand;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-fadeIn">
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--color-border)] flex items-center justify-between bg-[var(--color-surface-2)]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-[var(--color-warning)] border border-amber-500/30">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-[var(--color-text-primary)] flex items-center gap-2">
                ⚙️ ระบบตั้งระยะห่างวาล์ว (Valve Clearance Specs)
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                ตารางค่าระยะห่างวาล์วไอดี-ไอเสีย และขั้นตอนการตั้งวาล์วมาตรฐานโรงงาน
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

        {/* Filter & Search Bar */}
        <div className="p-3 sm:p-4 border-b border-[var(--color-border)] bg-[var(--color-surface)] flex flex-wrap gap-2.5 items-center justify-between">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="ค้นหารุ่นรถ เช่น Wave 110i, NMAX, Click..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl pl-9 pr-3 py-1.5 text-xs text-[var(--color-text-primary)] placeholder-slate-500 outline-none focus:border-[var(--color-accent)]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {['all', 'Honda', 'Yamaha', 'Kawasaki'].map((brand) => (
              <button
                key={brand}
                onClick={() => setSelectedBrand(brand)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer shrink-0 ${
                  selectedBrand === brand
                    ? 'bg-[var(--color-accent)] text-white'
                    : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-3)] border border-[var(--color-border)]'
                }`}
              >
                {brand === 'all' ? 'ทุกยี่ห้อ' : brand}
              </button>
            ))}
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 bg-[var(--color-bg)]">
          {/* Quick Guide Card */}
          <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-200 space-y-2">
            <h4 className="font-bold flex items-center gap-1.5 text-[var(--color-warning)]">
              <Info className="w-4 h-4" /> 4 ขั้นตอนสำคัญในการตั้งวาล์วมอเตอร์ไซค์:
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-xs text-amber-100/90 leading-relaxed">
              <li>ตั้งขณะ <strong>เครื่องเย็นสนิท (ต่ำกว่า 35°C)</strong> เท่านั้น</li>
              <li>เปิดฝาจานไฟ หมุนเพลาข้อเหวี่ยงทวนเข็มนาฬิกาจน <strong>ขีดมาร์ค T ตรงกับรอยบาก</strong> (ศูนย์ตายบน TDC จังหวะอัด)</li>
              <li>ตรวจดูกระเดื่องวาล์วทั้ง 2 ตัว ต้องมีระยะขยับดิ้นได้อิสระ</li>
              <li>สอดแผ่น <strong>ฟิลเลอร์เกจ (Feeler Gauge)</strong> ต้องมีความรู้สึกหนืดพอดี (ไม่หลวม ไม่ฟิตจนงอ)</li>
            </ol>
          </div>

          {/* Specs List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredSpecs.map((spec) => (
              <div
                key={spec.id}
                className="bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-accent)]/50 rounded-xl p-4 transition space-y-3 shadow-xs"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="bg-[var(--color-surface-2)] text-[var(--color-warning)] text-[10px] font-bold px-2 py-0.5 rounded-full border border-[var(--color-border)]">
                      {spec.brand}
                    </span>
                    <h3 className="font-bold text-sm text-[var(--color-text-primary)] mt-1">
                      {spec.model}
                    </h3>
                    <p className="text-[11px] text-[var(--color-text-muted)] font-mono">
                      {spec.engineType}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 bg-[var(--color-surface-2)] p-2.5 rounded-lg border border-[var(--color-border)] text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-medium">วาล์วไอดี (IN):</span>
                    <span className="text-emerald-400 font-bold font-mono text-sm">
                      {spec.inletClearance}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-medium">วาล์วไอเสีย (EX):</span>
                    <span className="text-amber-400 font-bold font-mono text-sm">
                      {spec.exhaustClearance}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--color-text-secondary)] space-y-1">
                  <p className="flex items-center gap-1 font-mono text-[10px] text-slate-400">
                    <CheckCircle2 className="w-3 h-3 text-sky-400" /> แรงขันน็อตล็อค: {spec.lockNutTorque}
                  </p>
                  <p className="text-[11px] text-slate-300 italic">
                    💡 {spec.notes}
                  </p>
                </div>

                {onAskAI && (
                  <button
                    onClick={() => {
                      onAskAI(
                        `ขอขั้นตอนการตั้งวาล์ว ${spec.model} (${spec.engineType}) อย่างละเอียด:\n- ค่าระยะห่างมาตรฐาน: ไอดี ${spec.inletClearance}, ไอเสีย ${spec.exhaustClearance}\n- ขอคำแนะนำ: 1) ตำแหน่งมาร์คจานไฟและตำแหน่งแคมชาร์ฟ 2) ฟิลเลอร์เกจและเครื่องมือที่ต้องใช้ 3) อาการวาล์วยัน/วาล์วห่าง และเทคนิคขันน็อตล็อกกระเดื่องไม่ให้ระยะเพี้ยนครับ`
                      );
                      onClose();
                    }}
                    className="w-full bg-[var(--color-surface-2)] hover:bg-[var(--color-accent)] text-[var(--color-text-primary)] hover:text-white py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border border-[var(--color-border)]"
                  >
                    <span>ถามวิธีตั้งวาล์วรุ่นนี้กับ AI</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {filteredSpecs.length === 0 && (
            <div className="text-center py-10 text-slate-400 space-y-2">
              <HelpCircle className="w-8 h-8 mx-auto text-slate-500" />
              <p className="text-xs">ไม่พบสเปกรุ่นที่ค้นหา</p>
              {onAskAI && (
                <button
                  onClick={() => {
                    onAskAI(
                      `ขอค่าสเปกระยะห่างวาล์วไอดี-ไอเสีย, สเปกเครื่องยนต์ และตำแหน่งมาร์คตั้งวาล์วสำหรับรถรุ่น "${searchTerm}" หน่อยครับ Racing MotorBoy (RCMB)`
                    );
                    onClose();
                  }}
                  className="text-xs text-[var(--color-warning)] underline cursor-pointer"
                >
                  คลิกที่นี่เพื่อให้ AI ค้นหาสเปกวาล์วของ "{searchTerm}" ทันที
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-[var(--color-border)] bg-[var(--color-surface-2)] flex items-center justify-between">
          <span className="text-[11px] text-slate-400 font-mono">
            * สเปกอ้างอิงจากคู่มือซ่อมบำรุงศูนย์บริการ
          </span>
          <button
            onClick={onClose}
            className="bg-[var(--color-surface-3)] hover:bg-slate-700 text-white text-xs font-bold px-4 py-1.5 rounded-xl transition cursor-pointer border border-[var(--color-border)]"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};
