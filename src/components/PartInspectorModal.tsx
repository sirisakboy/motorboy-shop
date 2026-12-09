import { apiUrl } from '../lib/apiUrl';
import React, { useState, useRef, useEffect } from 'react';
import { X, Camera, Upload, Sparkles, Video, Loader2, AlertTriangle } from 'lucide-react';
import {
  compressImageFile,
  extractVideoKeyFrames,
  type ExtractedVideoResult,
} from '../lib/mediaExtractor';

interface PartInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendToChat: (prompt: string, image?: string | null) => void;
  onSendVideoToChat?: (prompt: string, video: ExtractedVideoResult) => void;
}

export const PartInspectorModal: React.FC<PartInspectorModalProps> = ({
  isOpen,
  onClose,
  onSendToChat,
  onSendVideoToChat,
}) => {
  const [image, setImage] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<ExtractedVideoResult | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [visionWarning, setVisionWarning] = useState<string | null>(null);
  const [inspectFocus, setInspectFocus] = useState<string>('wear');
  const [customNote, setCustomNote] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const checkVisionAvailability = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!cancelled) {
          setVisionWarning('ขณะนี้เครื่องออฟไลน์ — AI Vision วิเคราะห์รูปภาพและวิดีโออัตโนมัติไม่ได้ชั่วคราว');
        }
        return;
      }

      try {
        const res = await fetch(apiUrl('/api/health'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        if (data?.ai?.geminiAuthBlocked || !data?.ai?.geminiKeyConfigured) {
          setVisionWarning(
            'ระบบ Gemini Vision ไม่พร้อมใช้งานในขณะนี้ (ยังไม่ได้ตั้งค่าคีย์หรือติดจำกัดสิทธิ์) — แนะนำส่งข้อความอธิบายอาการแทน'
          );
        } else if (data?.freeTierOptimization?.geminiRateCooldownActive) {
          setVisionWarning(
            'โควต้า Gemini Vision เต็มชั่วคราว — รอสักครู่หรือส่งข้อความอธิบายอาการแทน'
          );
        } else {
          setVisionWarning(null);
        }
      } catch {
        if (!cancelled) {
          setVisionWarning('ไม่สามารถตรวจสอบสถานะเซิร์ฟเวอร์ AI Vision ได้ — หากส่งภาพไม่ผ่าน แนะนำพิมพ์อธิบายอาการแทน');
        }
      }
    };

    checkVisionAvailability();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    setIsExtracting(true);
    try {
      const compressed = await compressImageFile(file);
      setVideoResult(null);
      setImage(compressed);
    } catch (err: any) {
      setMediaError(err?.message || 'ไม่สามารถอ่านไฟล์รูปภาพได้');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleVideoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    setIsExtracting(true);
    try {
      const extracted = await extractVideoKeyFrames(file, 4);
      setImage(null);
      setVideoResult(extracted);
    } catch (err: any) {
      setMediaError(err?.message || 'ไม่สามารถดึงภาพจากวิดีโอได้');
    } finally {
      setIsExtracting(false);
    }
  };

  const focusOptions = [
    { id: 'wear', label: 'ตรวจความสึกหรอทั่วไป', desc: 'วิเคราะห์การกินข้าง สึกหรอ หรือหมดสภาพ' },
    { id: 'spark', label: 'อ่านสีหัวเทียน/การเผาไหม้', desc: 'น้ำมันหนา-บาง, ไฟแก่-อ่อน, คราบเขม่า' },
    { id: 'cvt', label: 'ตรวจชาม/สายพาน/คลัตช์', desc: 'ร่องชามสึก, สายพานแตกแตกลาย, คลัตช์ไหม้' },
    { id: 'damage', label: 'ตรวจรอยร้าว/แตกลาย/ไหม้', desc: 'ประเมินความเสี่ยงและสาเหตุที่พัง' },
  ];

  const handleAnalyze = () => {
    if (!image && !videoResult) return;
    const focusLabel = focusOptions.find(f => f.id === inspectFocus)?.label || 'ตรวจความสึกหรอทั่วไป';
    const noteText = customNote.trim() ? `\n- ข้อมูลเพิ่มเติมจากหน้างาน: "${customNote.trim()}"` : '';
    const mediaTypeLabel = videoResult
      ? `วิดีโออาการชิ้นส่วน (${videoResult.fileName} ความยาว ~${videoResult.durationSec} วินาที, ดึงภาพสำคัญ ${videoResult.frames.length} เฟรม)`
      : 'ภาพถ่ายชิ้นส่วนอะไหล่';

    const promptText = `ช่วยวิเคราะห์${mediaTypeLabel}นี้ด้วยระบบ AI Vision ช่างมอเตอร์ไซค์ (เน้นหัวข้อ: ${focusLabel}):${noteText}
1) ชื่อชิ้นส่วนและตำแหน่งติดตั้งในระบบ
2) สภาพความสึกหรอและจุดผิดปกติที่ตรวจพบ (เช่น คราบไหม้, รอยแตกร้าว, การกินข้าง, การสั่นคลอน หรือคราบเขม่า)
3) สาเหตุหลักที่ทำให้เกิดความเสียหายในลักษณะนี้ (Root Cause จากการใช้งานจริง)
4) การตัดสินใจ: ควรฟื้นฟู/ล้างทำความสะอาด หรือจำเป็นต้องเปลี่ยนใหม่ทันที
5) สเปกสำคัญและทริคการประกอบติดตั้ง (แรงขันปอนด์ N.m, จาระบี/น้ำยาที่ต้องใช้)
6) ประเมินราคาค่าอะไหล่และค่าแรงเบื้องต้นเป็นช่วง (฿ต่ำสุด–฿สูงสุด) พร้อมหมายเหตุ "เป็นการประเมินเบื้องต้น ต้องตรวจเช็คหน้างานจริงก่อนตกลงราคา" และแนบกล่อง action \`\`\`garage_action (เช่น open_tool: 'parts_diagram', 'inventory' หรือ create_invoice) ให้ช่างกดเปิดต่อได้ทันทีครับ`;

    if (videoResult && onSendVideoToChat) {
      onSendVideoToChat(promptText, videoResult);
    } else if (videoResult) {
      onSendToChat(promptText, videoResult.thumbnail);
    } else {
      onSendToChat(promptText, image);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-90 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] min-h-0 flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-bold text-base text-white break-words">วิเคราะห์ชิ้นส่วนอะไหล่ด้วย AI Vision</h3>
              <p className="text-xs text-slate-400 break-words">ถ่ายรูป อัปโหลดภาพ หรือคลิปวิดีโอเพื่อตรวจสภาพและประเมินราคาเบื้องต้น</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-5 space-y-4">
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
          <input
            type="file"
            accept="video/*"
            ref={videoInputRef}
            onChange={handleVideoChange}
            className="hidden"
          />

          {visionWarning && (
            <div className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{visionWarning}</span>
            </div>
          )}

          {mediaError && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span>{mediaError}</span>
              <button onClick={() => setMediaError(null)} className="text-rose-300 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isExtracting ? (
            <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-4 sm:p-8 flex flex-col items-center justify-center gap-2 text-xs text-amber-300">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>กำลังเตรียมภาพและเฟรมวิดีโอสำหรับวิเคราะห์...</span>
            </div>
          ) : image ? (
            <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-black max-h-64 flex items-center justify-center">
              <img src={image} alt="อะไหล่ที่ต้องการตรวจ" className="max-h-64 object-contain" />
              <button
                onClick={() => setImage(null)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-slate-900/80 text-white hover:bg-rose-600 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : videoResult ? (
            <div className="relative rounded-xl overflow-hidden border border-amber-500/40 bg-slate-950 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300 min-w-0">
                  <Video className="w-4 h-4 shrink-0" />
                  <span className="truncate">{videoResult.fileName}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {videoResult.durationSec}s · {videoResult.frames.length} เฟรม
                  </span>
                  <button
                    onClick={() => setVideoResult(null)}
                    className="p-1 rounded-full bg-slate-800 text-slate-300 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {videoResult.frames.map((frame, i) => (
                  <img
                    key={i}
                    src={frame}
                    alt={`เฟรมที่ ${i + 1}`}
                    className="w-full h-16 object-cover rounded-lg border border-slate-800"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-amber-500/60 rounded-xl p-3 sm:p-4 cursor-pointer transition bg-slate-950/40 hover:bg-slate-950/70 min-h-[56px] sm:min-h-0 flex flex-row sm:flex-col items-center justify-center gap-2.5 sm:gap-2 text-left sm:text-center"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                  <Camera className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs text-slate-200">ถ่ายรูปทันที</div>
                  <span className="text-[10px] text-slate-500">กล้องมือถือ</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-amber-500/60 rounded-xl p-3 sm:p-4 cursor-pointer transition bg-slate-950/40 hover:bg-slate-950/70 min-h-[56px] sm:min-h-0 flex flex-row sm:flex-col items-center justify-center gap-2.5 sm:gap-2 text-left sm:text-center"
              >
                <div className="w-9 h-9 rounded-xl bg-sky-500/10 text-sky-400 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs text-slate-200">เลือกรูปภาพ</div>
                  <span className="text-[10px] text-slate-500">หัวเทียน, สายพาน</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-amber-500/60 rounded-xl p-3 sm:p-4 cursor-pointer transition bg-slate-950/40 hover:bg-slate-950/70 min-h-[56px] sm:min-h-0 flex flex-row sm:flex-col items-center justify-center gap-2.5 sm:gap-2 text-left sm:text-center"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                  <Video className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs text-slate-200">อัปโหลดวิดีโอ</div>
                  <span className="text-[10px] text-slate-500">ดึง 4 เฟรม+เสียง</span>
                </div>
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
            disabled={(!image && !videoResult) || isExtracting}
            className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition ${
              (image || videoResult) && !isExtracting
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>วิเคราะห์สภาพและประเมินราคาเบื้องต้นด้วย AI</span>
          </button>
        </div>
      </div>
    </div>
  );
};

