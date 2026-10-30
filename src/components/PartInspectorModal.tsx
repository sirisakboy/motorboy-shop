import React, { useState, useRef } from 'react';
import { X, Camera, Upload, Sparkles, Send, RefreshCw } from 'lucide-react';

interface PartInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendToChat: (prompt: string, image?: string | null) => void;
}

export const PartInspectorModal: React.FC<PartInspectorModalProps> = ({
  isOpen,
  onClose,
  onSendToChat,
}) => {
  const [image, setImage] = useState<string | null>(null);
  const [inspectFocus, setInspectFocus] = useState<string>('wear');
  const [customNote, setCustomNote] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const focusOptions = [
    { id: 'wear', label: 'ตรวจความสึกหรอทั่วไป', desc: 'วิเคราะห์การกินข้าง สึกหรอ หรือหมดสภาพ' },
    { id: 'spark', label: 'อ่านสีหัวเทียน/การเผาไหม้', desc: 'น้ำมันหนา-บาง, ไฟแก่-อ่อน, คราบเขม่า' },
    { id: 'cvt', label: 'ตรวจชาม/สายพาน/คลัตช์', desc: 'ร่องชามสึก, สายพานแตกแตกลาย, คลัตช์ไหม้' },
    { id: 'damage', label: 'ตรวจรอยร้าว/แตกลาย/ไหม้', desc: 'ประเมินความเสี่ยงและสาเหตุที่พัง' },
  ];

  const handleAnalyze = () => {
    if (!image) return;
    const focusLabel = focusOptions.find(f => f.id === inspectFocus)?.label || 'ตรวจความสึกหรอทั่วไป';
    const noteText = customNote.trim() ? `\n- ข้อมูลเพิ่มเติมจากหน้างาน: "${customNote.trim()}"` : '';

    const promptText = `ช่วยวิเคราะห์ภาพอะไหล่ชิ้นส่วนนี้ด้วยระบบ AI Vision ช่างมอเตอร์ไซค์ (เน้นหัวข้อ: ${focusLabel}):${noteText}
1) ชื่อชิ้นส่วนและตำแหน่งติดตั้งในระบบ
2) สภาพความสึกหรอและจุดผิดปกติที่ตรวจพบในภาพ (เช่น คราบไหม้, รอยแตกร้าว, การกินข้าง, หรือคราบเขม่า)
3) สาเหตุหลักที่ทำให้เกิดความเสียหายในลักษณะนี้ (Root Cause จากการใช้งานจริง)
4) การตัดสินใจ: ควรฟื้นฟู/ล้างทำความสะอาด หรือจำเป็นต้องเปลี่ยนใหม่ทันที
5) สเปกสำคัญและทริคการประกอบติดตั้ง (แรงขันปอนด์ N.m, จาระบี/น้ำยาที่ต้องใช้)
6) หากแนะนำให้เปลี่ยนอะไหล่หรือเปิดผังดูชิ้นส่วนเกี่ยวเนื่อง กรุณาแนบกล่อง action \`\`\`garage_action (เช่น open_tool: 'parts_diagram' หรือ 'inventory' หรือ update_stock) ให้ด้วยครับ`;

    onSendToChat(promptText, image);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">วิเคราะห์ชิ้นส่วนอะไหล่ด้วย AI Vision</h3>
              <p className="text-xs text-slate-400">อัปโหลดหรือถ่ายภาพอะไหล่เพื่อตรวจเช็คความสึกหรอ</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            type="file"
            accept="image/*"
            capture="environment"
            ref={cameraInputRef}
            onChange={handleFileChange}
            className="hidden"
          />

          {image ? (
            <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-black max-h-64 flex items-center justify-center">
              <img src={image} alt="อะไหล่ที่ต้องการตรวจ" className="max-h-64 object-contain" />
              <button
                onClick={() => setImage(null)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-slate-900/80 text-white hover:bg-rose-600 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-amber-500/60 rounded-xl p-5 text-center cursor-pointer transition bg-slate-950/40 hover:bg-slate-950/70 flex flex-col items-center justify-center gap-2"
              >
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="font-bold text-xs text-slate-200">
                  ถ่ายรูปทันที (กล้องมือถือ)
                </div>
                <span className="text-[10px] text-slate-500">จ่อถ่ายระยะใกล้</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-amber-500/60 rounded-xl p-5 text-center cursor-pointer transition bg-slate-950/40 hover:bg-slate-950/70 flex flex-col items-center justify-center gap-2"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-400 flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="font-bold text-xs text-slate-200">
                  เลือกรูปจากเครื่อง/คลังภาพ
                </div>
                <span className="text-[10px] text-slate-500">หัวเทียน, ผ้าเบรก, สายพาน</span>
              </button>
            </div>
          )}

          {/* Focus Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">เลือกหัวข้อที่ต้องการให้ AI เน้นเป็นพิเศษ:</label>
            <div className="grid grid-cols-2 gap-2">
              {focusOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setInspectFocus(opt.id)}
                  className={`p-2 rounded-xl border text-left transition text-xs cursor-pointer ${
                    inspectFocus === opt.id
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-300 font-bold'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div>{opt.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <input
              type="text"
              placeholder="ระบุเพิ่มเติม เช่น 'ถอดมาจาก Wave 110i ลูกค้าบอกรถอืด' (ไม่บังคับ)"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-500/50"
            />
          </div>

          <button
            onClick={handleAnalyze}
            disabled={!image}
            className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition ${
              image
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>เริ่มการวิเคราะห์สภาพอะไหล่ด้วย AI</span>
          </button>
        </div>
      </div>
    </div>
  );
};
