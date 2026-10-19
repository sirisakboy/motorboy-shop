import React, { useState } from 'react';
import { X, Mic, MicOff, PhoneCall, Volume2, Sparkles, HelpCircle, ShieldCheck, NotebookPen } from 'lucide-react';
import { speechService } from '../services/speechService';

interface HandsFreeDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenVoiceCall: () => void;
  onOpenNotebook: () => void;
}

export const HandsFreeDashboardModal: React.FC<HandsFreeDashboardModalProps> = ({
  isOpen,
  onClose,
  onOpenVoiceCall,
  onOpenNotebook,
}) => {
  const [isListening, setIsListening] = useState(false);

  if (!isOpen) return null;

  const handleStartListening = () => {
    setIsListening(true);
    speechService.speak('ระบบสั่งงานด้วยเสียงสำหรับช่างพร้อมแล้วจ้า ลองพูดชื่อรุ่นรถหรือรหัสโค้ดได้เลยนะจ๊ะ');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden p-6 space-y-5 text-center">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sky-400 font-bold text-sm">
            <Mic className="w-5 h-5" />
            <span>โหมดช่างมือเลอะ (Hands-Free Voice Mode)</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-6 flex flex-col items-center space-y-4">
          <button
            onClick={isListening ? () => setIsListening(false) : handleStartListening}
            className={`w-28 h-28 rounded-full border-4 flex items-center justify-center transition shadow-2xl cursor-pointer ${
              isListening
                ? 'bg-sky-500/20 border-sky-400 text-sky-300 animate-pulse ring-8 ring-sky-500/10'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-sky-500/50 hover:text-white'
            }`}
          >
            <Mic className="w-12 h-12" />
          </button>

          <div>
            <div className="text-base font-bold text-white">
              {isListening ? 'กำลังรับฟังคำสั่งเสียงช่าง...' : 'แตะไมโครโฟนเพื่อเปิดระบบสั่งงานด้วยเสียง'}
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-sm">
              เหมาะสำหรับช่างที่มือเปื้อนน้ำมันเครื่อง ไม่สะดวกพิมพ์ ตอบกลับด้วยเสียงอ่านไทยทันที
            </p>
          </div>
        </div>

        <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-2xl text-left space-y-2 text-xs">
          <div className="font-bold text-amber-400">💡 ตัวอย่างคำสั่งเสียงที่รองรับ:</div>
          <ul className="space-y-1 text-slate-300">
            <li>• "น้องซิ่ง เปิดผังอะไหล่ Wave 110i ให้ที"</li>
            <li>• "ไฟโค้ด 7 กระพริบ เกิดจากอะไร"</li>
            <li>• "ระยะห่างวาล์ว Grand Filano เบอร์อะไร"</li>
            <li>• "จดงาน" → เปิดสมุดโน๊ตแล้วอัดเสียงทันที (พูด "หุบปากค่ะ" เพื่อหยุด)</li>
          </ul>
        </div>

        <div className="flex gap-2">
          <button
            onClick={onOpenNotebook}
            className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md"
          >
            <NotebookPen className="w-4 h-4" />
            <span>📓 สมุดโน๊ตจดงาน</span>
          </button>
          <button
            onClick={onOpenVoiceCall}
            className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md"
          >
            <PhoneCall className="w-4 h-4" />
            <span>สลับเป็นโหมดโทรสายด่วน AI สด</span>
          </button>
        </div>
      </div>
    </div>
  );
};
