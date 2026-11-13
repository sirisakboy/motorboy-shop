import React from 'react';
import {
  Wrench,
  FileText,
  Package,
  UserPlus,
  AlertTriangle,
  RotateCw,
  Sparkles,
  Bot,
  Brain,
} from 'lucide-react';

interface AIGarageManagerBarProps {
  onExecuteCommand: (commandText: string) => void;
  onOpenMemory?: () => void;
}

export const AIGarageManagerBar: React.FC<AIGarageManagerBarProps> = ({ onExecuteCommand, onOpenMemory }) => {
  const quickActions = [
    {
      label: 'สอนความจำ AI',
      icon: <Brain className="w-3.5 h-3.5 text-purple-400" />,
      template: 'จำไว้ว่า: นโยบายร้านเรา น้ำมันเครื่องเกรด 10W-40 เปลี่ยนฟรีค่าแรง และรับประกันงานซ่อม 30 วัน',
      color: 'hover:border-purple-500/50 hover:bg-purple-500/10 text-purple-300',
    },
    {
      label: 'เปิดเคสรับรถ',
      icon: <Wrench className="w-3.5 h-3.5 text-emerald-400" />,
      template: 'รับรถ Honda Wave 110i ลูกค้า คุณสมชาย ทะเบียน 1กข 1234 อาการ: สตาร์ทไม่ติด ช่วยวิเคราะห์สาเหตุและสร้างเคสงานซ่อมในระบบให้ที',
      color: 'hover:border-emerald-500/50 hover:bg-emerald-500/10 text-emerald-300',
    },
    {
      label: 'วินิจฉัยด่วน',
      icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" />,
      template: 'วินิจฉัยด่วน: รถเครื่องดับกลางอากาศ มีไฟหัวเทียนแต่น้ำมันไม่ฉีด ช่วยวิเคราะห์ 3 สาเหตุหลัก ลำดับการไล่วงจร และแนะนำเครื่องมือตรวจเช็คที่เหมาะสม',
      color: 'hover:border-amber-500/50 hover:bg-amber-500/10 text-amber-300',
    },
    {
      label: 'ออกบิลคิดเงิน',
      icon: <FileText className="w-3.5 h-3.5 text-amber-400" />,
      template: 'ช่วยออกบิลคิดเงิน: ลูกค้า คุณวิชัย รุ่น Wave 110i ค่าน้ำมันเครื่อง 140 บาท, ค่าแรงเปลี่ยนถ่าย 60 บาท รวม 200 บาท ช่วยสร้างบิลพร้อมตัดสต็อก',
      color: 'hover:border-amber-500/50 hover:bg-amber-500/10 text-amber-300',
    },
    {
      label: 'จดงาน',
      icon: <FileText className="w-3.5 h-3.5 text-emerald-400" />,
      template: 'ขอเปิดสมุดโน๊ตช่าง เพื่อจดบันทึกงานด้วยเสียงหรือพิมพ์บันทึกรายการอะไหล่',
      color: 'hover:border-emerald-500/50 hover:bg-emerald-500/10 text-emerald-300',
    },
    {
      label: 'บิลนำมาเอง',
      icon: <FileText className="w-3.5 h-3.5 text-orange-400" />,
      template: 'ช่วยออกบิลกรณีลูกค้านำอะไหล่มาเอง: ลูกค้า คุณสมชาย งานเปลี่ยนโซ่สเตอร์ ลูกค้านำของมาเอง คิดค่าแรงช่าง 120 บาท (ไม่คิดค่าอะไหล่และไม่รับประกันอะไหล่ภายนอก)',
      color: 'hover:border-orange-500/50 hover:bg-orange-500/10 text-orange-300',
    },
    {
      label: 'ตัดสต็อกอะไหล่',
      icon: <Package className="w-3.5 h-3.5 text-sky-400" />,
      template: 'ช่วยตัดสต็อกอะไหล่: หัวเทียน NGK จำนวน 2 ชิ้น สรุปยอดคงเหลือและตรวจสอบว่าถึงจุดสั่งซื้อขั้นต่ำหรือไม่',
      color: 'hover:border-sky-500/50 hover:bg-sky-500/10 text-sky-300',
    },
    {
      label: 'สแกนของใกล้หมด',
      icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />,
      template: 'ช่วยสแกนสต็อกอะไหล่ทั้งหมดในร้าน ตรวจสอบรายการที่ต่ำกว่าเกณฑ์ขั้นต่ำ พร้อมสรุปคำแนะนำสั่งซื้อเติมสต็อกและงบประมาณที่ต้องเตรียม',
      color: 'hover:border-rose-500/50 hover:bg-rose-500/10 text-rose-300',
    },
    {
      label: 'บันทึกลูกค้าใหม่',
      icon: <UserPlus className="w-3.5 h-3.5 text-indigo-400" />,
      template: 'ช่วยบันทึกข้อมูลลูกค้าใหม่เข้าสู่ระบบ: คุณเกรียงไกร เบอร์ 0891234567 ทะเบียน 1กม 555 รถมอเตอร์ไซค์ Honda Wave 110i',
      color: 'hover:border-indigo-500/50 hover:bg-indigo-500/10 text-indigo-300',
    },
    {
      label: 'ซิงค์ข้อมูลร้าน',
      icon: <RotateCw className="w-3.5 h-3.5 text-cyan-400" />,
      template: 'ช่วยตรวจสอบและซิงค์ข้อมูลร้านทั้งหมด (งานซ่อม ลูกค้า สต็อกอะไหล่ และบันทึกหน้างาน) ให้เป็นปัจจุบัน',
      color: 'hover:border-cyan-500/50 hover:bg-cyan-500/10 text-cyan-300',
    },
  ];

  return (
    <div className="px-3 sm:px-4 py-2 bg-[var(--color-surface)]/70 border-b border-[var(--color-border)] flex items-center gap-2 overflow-x-auto custom-scrollbar shrink-0">
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-black shrink-0 uppercase tracking-wider">
        <Bot className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
        <span>สั่ง AI จัดการร้านแทน:</span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {quickActions.map((action, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onExecuteCommand(action.template)}
            className={`px-2.5 py-1 rounded-lg bg-[var(--color-surface-2)] border border-[var(--color-border)] text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-2xs ${action.color}`}
            title={`คลิกเพื่อให้ AI จัดการ: "${action.template}"`}
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
