import React, { useState } from 'react';
import { X, Calendar, CheckCircle2, Clock, Wrench } from 'lucide-react';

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

export const MaintenanceScheduleModal: React.FC<MaintenanceScheduleModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [selectedModel, setSelectedModel] = useState('รถจักรยานยนต์ 4 จังหวะทั่วไป (Honda / Yamaha)');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">ตารางตรวจเช็คระยะบำรุงรักษา</h3>
              <p className="text-xs text-slate-400">คู่มือมาตรฐานระยะกิโลเมตรและรายการที่ต้องดูแล</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Schedule List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {SCHEDULES.map((item, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-teal-300">{item.mileage}</span>
                  <span className="text-xs text-slate-400">({item.month})</span>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                  {item.note}
                </span>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                {item.items.map((sub, sIdx) => (
                  <li key={sIdx} className="flex items-center gap-2 text-xs text-slate-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span>{sub}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
