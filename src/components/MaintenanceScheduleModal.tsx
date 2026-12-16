import React, { useState } from 'react';
import { X, Calendar, CheckCircle2, Zap } from 'lucide-react';
import { EV_MAINTENANCE_SCHEDULE } from '../data/evBikeManual';

interface MaintenanceScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ScheduleItem {
  mileage: string;
  month: string;
  items: string[];
  note: string;
}

const SCHEDULES: ScheduleItem[] = [
  {
    mileage: '1,000 กม.',
    month: '1 เดือน',
    items: ['เปลี่ยนถ่ายน้ำมันเครื่อง', 'ทำความสะอาดตะแกรงกรองน้ำมัน', 'ตรวจรอบเดินเบาและระยะคันเร่ง', 'เช็คความตึงโซ่สเตอร์/ลมยาง'],
    note: 'ตรวจเช็คพ้นระยะรันอิน (Run-in Period)',
  },
  {
    mileage: '4,000 กม. / 6,000 กม.',
    month: '6 เดือน',
    items: ['เปลี่ยนถ่ายน้ำมันเครื่อง', 'เป่าทำความสะอาดไส้กรองอากาศ', 'ตรวจเช็คผ้าเบรกหน้า-หลัง', 'ตั้งระยะห่างวาล์ว (ถ้ามีเสียงดัง)'],
    note: 'ระยะตรวจเช็คทั่วไปตามรอบการขับขี่',
  },
  {
    mileage: '8,000 กม.',
    month: '12 เดือน',
    items: ['เปลี่ยนหัวเทียน', 'เปลี่ยนถ่ายน้ำมันเครื่อง', 'ตรวจเช็คน้ำมันเบรกและสายเบรก', 'หล่อลื่นจุดหมุนและขาตั้ง'],
    note: 'เปลี่ยนหัวเทียนเพื่อการจุดระเบิดที่สมบูรณ์และประหยัดน้ำมัน',
  },
  {
    mileage: '12,000 กม. / 16,000 กม.',
    month: '18-24 เดือน',
    items: ['เปลี่ยนไส้กรองอากาศใหม่ (ห้ามเป่าลม)', 'ตรวจเช็คสายพาน CVT / เม็ดตุ้มถ่วง', 'เปลี่ยนถ่ายน้ำมันเฟืองท้าย (รถออโต้)', 'ล้างทำความสะอาดเรือนลิ้นเร่ง'],
    note: 'บำรุงรักษาใหญ่ระบบส่งกำลังและไอดี',
  },
  {
    mileage: '24,000 กม.',
    month: '24-30 เดือน',
    items: ['เปลี่ยนสายพาน CVT (รถออโตเมติกทุกรุ่น)', 'เปลี่ยนชุดลูกปืนพูลเลย์หลังและจารบีทอร์กแคม', 'เปลี่ยนน้ำยาหม้อน้ำหล่อเย็น', 'ตรวจเช็คปั๊มน้ำและท่อยาง'],
    note: 'สายพานมีอายุขัยจำกัด ควรเปลี่ยนป้องกันสายพานขาดกลางทาง',
  }
];

const ENGINE_CLASSES = [
  {
    id: 'combustion',
    label: 'รถจักรยานยนต์ 4 จังหวะทั่วไป (Honda / Yamaha)',
    short: 'เครื่องยนต์น้ำมัน',
    schedules: SCHEDULES,
    note: 'งานดูแลหลัก: น้ำมันเครื่อง ไส้กรอง หัวเทียน วาล์ว และชุดขับ (โซ่/สายพาน CVT)',
  },
  {
    id: 'ebike',
    label: 'จักรยานไฟฟ้า / รถไฟฟ้า (E-Bike) รุ่นทั่วไป 350W',
    short: 'รถไฟฟ้า 350W',
    // แปลงตาราง EV จากฐานความรู้กลางให้อยู่รูปเดียวกับตารางเครื่องยนต์
    schedules: EV_MAINTENANCE_SCHEDULE.map((m) => ({
      mileage: m.mileage,
      month: m.month,
      items: m.items,
      note: m.note,
    })),
    note: 'รถไฟฟ้าไม่มีน้ำมันเครื่อง/ไส้กรอง/หัวเทียน/วาล์ว — งานดูแลคือ ขั้วไฟ เบรก ยาง แรงขัน และสุขภาพแบตเตอรี่',
  },
];

export const MaintenanceScheduleModal: React.FC<MaintenanceScheduleModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [selectedModel, setSelectedModel] = useState(ENGINE_CLASSES[0].id);

  if (!isOpen) return null;

  const activeClass = ENGINE_CLASSES.find((c) => c.id === selectedModel) || ENGINE_CLASSES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">ตารางตรวจเช็คระยะบำรุงรักษา</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* กลุ่มรถ: เครื่องยนต์สันดาป หรือ รถไฟฟ้า (E-Bike 350W) */}
        <div className="px-4 pt-3 pb-3 border-b border-slate-800/70 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {ENGINE_CLASSES.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedModel(c.id)}
                className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                  c.id === selectedModel
                    ? c.id === 'ebike'
                      ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-200'
                      : 'bg-teal-500/15 border-teal-500/40 text-teal-200'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {c.id === 'ebike' ? <Zap className="w-3.5 h-3.5" /> : <Calendar className="w-3.5 h-3.5" />}
                {c.short}
              </button>
            ))}
          </div>
          <p className={`text-xs sm:text-sm leading-snug ${activeClass.id === 'ebike' ? 'text-amber-100 font-semibold' : 'text-slate-400'}`}>
            <span className={`font-bold ${activeClass.id === 'ebike' ? 'text-amber-300' : 'text-slate-200'}`}>{activeClass.label}</span> — {activeClass.note}
          </p>
        </div>

        {/* Schedule List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {activeClass.schedules.map((item, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-bold ${activeClass.id === 'ebike' ? 'text-yellow-300' : 'text-teal-300'}`}>{item.mileage}</span>
                  <span className="text-xs text-slate-400">({item.month})</span>
                </div>
                <span className="max-w-full whitespace-normal text-xs px-2 py-1 rounded bg-amber-500/10 text-amber-200 border border-amber-500/30 font-semibold">
                  {item.note}
                </span>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                {item.items.map((sub, sIdx) => {
                  const isProhibition = sub.includes('ห้าม');
                  return (
                    <li key={sIdx} className="flex items-center gap-2">
                      {isProhibition ? (
                        <span className="text-sm text-amber-300 shrink-0" aria-hidden="true">⚠️</span>
                      ) : (
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${activeClass.id === 'ebike' ? 'text-yellow-400' : 'text-teal-400'}`} />
                      )}
                      <span className={isProhibition ? 'text-sm font-bold text-amber-200' : 'text-xs text-slate-300'}>{sub}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
