import React from 'react';
import {
  ShieldAlert,
  Wrench,
  Zap,
  Cpu,
  Sparkles
} from 'lucide-react';
import { RCMB_MASCOT_AVATAR } from '../../assets/logo';

interface ChatEmptyStateProps {
  onQuickAsk: (prompt: string) => void;
}

export const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({ onQuickAsk }) => {
  const suggestions = [
    {
      title: 'ไฟกระพริบ PGM-FI 7 ครั้ง',
      desc: 'Honda Wave 110i สตาร์ทติดยากตอนเครื่องเย็น',
      prompt: 'Honda Wave 110i ไฟเตือนเครื่องยนต์ PGM-FI กระพริบ 7 ครั้ง เกิดจากเซนเซอร์ EOT/ECT หรือไม่? ช่วยแนะนำ: 1) วิธีวัดค่าโอห์มเซนเซอร์ 2) จุดที่สายไฟมักขาดใน 3) วิธีรีเซ็ตกล่อง ECM หลังแก้ไขเสร็จ และ 4) แนบ action card ```garage_action (open_tool: "wiring") ให้เปิดดูผังสายไฟได้ทันทีครับ',
      icon: <ShieldAlert className="w-4 h-4 text-rose-400" />
    },
    {
      title: 'ไล่วงจรไฟสตาร์ท & รหัสสีสายไฟ',
      desc: 'PCX / Click กดสตาร์ทมือแล้วเงียบกริบ',
      prompt: 'ขอวิธีไล่วงจรไฟสตาร์ทมือและไฟชาร์จ Honda PCX 160 เมื่อกดสวิตช์แล้วเงียบกริบ: 1) วิธีเช็ครีเลย์สตาร์ท สวิตช์ขาตั้งข้าง สวิตช์สต็อปเบรก 2) วิธีต่อตรงเช็คมอเตอร์ไดสตาร์ทแบบรวดเร็ว 3) แนบ action card ```garage_action (open_tool: "wiring") ให้เปิดดูผังสายไฟได้ทันทีครับ',
      icon: <Zap className="w-4 h-4 text-amber-400" />
    },
    {
      title: 'วิธีตั้งระยะห่างวาล์ว Grand Filano',
      desc: 'เบอร์ฟิลเลอร์เกจ ไอดี/ไอเสีย และตำแหน่งมาร์ค',
      prompt: 'ขอสเปกระยะห่างวาล์วไอดี-ไอเสีย Yamaha Grand Filano Hybrid 125: 1) ค่าระยะฟิลเลอร์เกจมาตรฐาน (mm) 2) ตำแหน่งมาร์คจานไฟ TDC 3) ทริคขันล็อกไม่ให้ระยะเพี้ยน และ 4) แนบ action card ```garage_action (open_tool: "valve_specs") ให้เปิดดูสเปกวาล์วได้ทันทีครับ',
      icon: <Wrench className="w-4 h-4 text-sky-400" />
    },
    {
      title: 'คำนวณราคาซ่อม & ค่าแรง',
      desc: 'เปลี่ยนชุดโซ่สเตอร์ + ผ้าเบรก แนะนำราคาลูกค้า',
      prompt: 'ลูกค้าเอารถ Wave 110i มาเปลี่ยนชุดโซ่สเตอร์พระอาทิตย์ 428 และผ้าเบรกหน้า-หลัง ช่วยประเมิน: 1) ต้นทุนอะไหล่มาตรฐาน 2) ราคาขายอะไหล่หน้าร้าน 3) ค่าแรงช่างที่เหมาะสมตามเกณฑ์อู่ 4) แนบ action card ```garage_action (create_invoice) ที่กรอกรายการอะไหล่และค่าแรงครบถ้วน เพื่อให้เปิดบิลได้ทันทีครับ',
      icon: <Cpu className="w-4 h-4 text-emerald-400" />
    },
  ];

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-lg mx-auto">
      <div className="relative mb-4">
        <div className="w-20 h-20 rounded-2xl overflow-hidden border-2 border-amber-500/40 shadow-xl shadow-amber-500/10">
          <img src={RCMB_MASCOT_AVATAR} alt="Racing MotorBoy" className="w-full h-full object-cover" />
        </div>
        <div className="absolute -bottom-2 -right-2 px-2 py-0.5 rounded-full bg-red-600 text-white font-mono text-[9px] font-bold border border-black/40 shadow-sm">
          RCMB
        </div>
      </div>

      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-[var(--border)] text-[10px] text-amber-400 font-geist-mono mb-2">
        <span>MB-33-MASTER-001</span>
        <span>•</span>
        <span>OLD SOUL, MODERN SYSTEM</span>
      </div>

      <h3 className="text-lg font-bold text-white mb-1 font-kanit-display">
        สวัสดีครับลูกพี่! ผมน้อง Racing MotorBoy (RCMB)
      </h3>
      <p className="text-xs text-slate-400 mb-6 leading-relaxed max-w-md">
        พร้อมลุยงานซ่อม วิเคราะห์โค้ดไฟกระพริบ ไดอะแกรมสายไฟ ค้นหาราคาอะไหล่ และคำนวณบิลค่าซ่อมมาตรฐาน
      </p>

      <div className="w-full space-y-2.5 text-left">
        {suggestions.map((item, index) => (
          <button
            key={index}
            onClick={() => onQuickAsk(item.prompt)}
            className="w-full p-3.5 rounded-2xl bg-white/[0.02] border border-[var(--border)] hover:border-amber-500/40 hover:bg-white/[0.05] transition flex items-start gap-3.5 cursor-pointer group shadow-sm"
          >
            <div className="p-2 rounded-xl bg-white/[0.03] border border-[var(--border)] shrink-0 group-hover:scale-105 transition-transform">
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white group-hover:text-amber-300 transition-colors flex items-center justify-between">
                <span>{item.title}</span>
                <span className="text-[10px] text-slate-500 group-hover:text-amber-400 font-geist-mono transition-colors">ถามทันที →</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {item.desc}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
