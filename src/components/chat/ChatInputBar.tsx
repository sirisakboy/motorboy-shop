import React, { useRef, useState, useEffect } from 'react';
import {
  Send,
  Camera,
  Volume2,
  VolumeX,
  X,
  Loader2,
  Sparkles
} from 'lucide-react';
import { WalkieTalkieButton } from './WalkieTalkieButton';
import { speechService } from '../../services/speechService';
import { DialectMode } from '../../types';

interface ChatInputBarProps {
  input: string;
  setInput: (val: string) => void;
  selectedImage: string | null;
  setSelectedImage: (img: string | null) => void;
  onSend: () => void;
  loading: boolean;
  ttsEnabled: boolean;
  setTtsEnabled: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  partsCost: string;
  setPartsCost: (val: string) => void;
  laborFee: string;
  setLaborFee: (val: string) => void;
  onOpenValveSpecs?: () => void;
  onOpenWiringDiagram?: () => void;
  /** โหมดกะทัดรัดสำหรับหน้าต่างมาสคอต — ซ่อนแถวเครื่องมือ (ทางลัดของมาสคอตทำหน้าที่แทน) */
  compact?: boolean;
}

export const ChatInputBar: React.FC<ChatInputBarProps> = ({
  input,
  setInput,
  selectedImage,
  setSelectedImage,
  onSend,
  loading,
  ttsEnabled,
  setTtsEnabled,
  partsCost,
  setPartsCost,
  laborFee,
  setLaborFee,
  onOpenValveSpecs,
  onOpenWiringDiagram,
  compact = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showTools, setShowTools] = useState(false);
  const [showEstimator, setShowEstimator] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [dialect, setDialect] = useState<DialectMode>(speechService.getDialect());

  // Synchronize audio speaking state and dialect
  useEffect(() => {
    const unsubSpeaking = speechService.subscribeSpeaking((speaking) => {
      setIsSpeaking(speaking);
    });
    const unsubDialect = speechService.subscribeDialect((d) => {
      setDialect(d);
    });
    return () => {
      unsubSpeaking();
      unsubDialect();
    };
  }, []);

  const handleToggleDialect = () => {
    const next: DialectMode = dialect === 'isan' ? 'central' : dialect === 'central' ? 'auto' : 'isan';
    speechService.setDialect(next);
    if (ttsEnabled) {
      if (next === 'isan') {
        speechService.speak('สลับเป็นโหมดภาษาอีสานแล้วเด้อครับลูกพี่ เว้ามาได้เลย');
      } else if (next === 'central') {
        speechService.speak('สลับเป็นโหมดภาษาไทยกลางเรียบร้อยแล้วจ้า');
      } else {
        speechService.speak('สลับเป็นโหมดตรวจจับภาษาอัตโนมัติแล้วจ้า');
      }
    }
  };

  const handleAudioButtonClick = () => {
    if (isSpeaking) {
      // If audio is actively speaking, stopping it syncs both buttons
      speechService.stopSpeaking();
    } else {
      // Toggle auto-read mode
      setTtsEnabled((prev) => !prev);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setSelectedImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // isComposing: กัน Enter ตอนกำลังเลือกคำจาก IME (คีย์บอร์ดไทย/จีน/ญี่ปุ่น) หลุดเป็นการส่งข้อความ
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSend();
    }
  };

  const handleVoiceTranscript = (transcript: string) => {
    setInput(input ? `${input} ${transcript}` : transcript);
  };


  return (
    <div className={compact ? 'px-2.5 pt-2 pb-2.5 shrink-0 space-y-2' : 'p-3 sm:p-5 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/90 to-transparent shrink-0 space-y-2'}>
      {/* --- REVISED: Compact Action Row --- */}
      <div className={compact ? 'hidden' : 'flex items-center justify-between pb-1 px-2'}>
        <button
          type="button"
          onClick={() => setShowTools(!showTools)}
          className={`flex items-center gap-1.5 text-[10px] font-bold font-geist-mono transition cursor-pointer ${
            showTools
              ? 'text-[var(--primary)]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>{showTools ? 'ซ่อนเครื่องมือ' : 'เครื่องมือช่วยช่าง'}</span>
        </button>

        {/* Dialect Switcher (Simplified) */}
        <button
          type="button"
          onClick={handleToggleDialect}
          className="text-[10px] font-geist-mono font-bold text-slate-400 hover:text-amber-400 transition cursor-pointer"
        >
          {dialect === 'isan' ? '🌾 ภาษาอีสาน' : dialect === 'central' ? '🇹🇭 ไทยกลาง' : '🔄 อัตโนมัติ'}
        </button>
      </div>

      {/* --- REVISED: Collapsible Tool Drawer --- */}
      {showTools && (
        <div className="flex flex-wrap gap-2 pb-2 px-2 animate-in fade-in slide-in-from-top-1 border-b border-[var(--border)] mb-1">
          {onOpenValveSpecs && (
            <button type="button" onClick={onOpenValveSpecs} className="text-[10px] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1 rounded-full border border-[var(--border)] text-slate-300 transition cursor-pointer">⚙️ ตั้งวาล์ว</button>
          )}
          {onOpenWiringDiagram && (
            <button type="button" onClick={onOpenWiringDiagram} className="text-[10px] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1 rounded-full border border-[var(--border)] text-slate-300 transition cursor-pointer">⚡ วงจรไฟฟ้า</button>
          )}
          <button
            type="button"
            onClick={() => setShowEstimator(!showEstimator)}
            className={`text-[10px] px-3 py-1 rounded-full border transition cursor-pointer ${showEstimator ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'bg-white/[0.04] hover:bg-white/[0.08] border-[var(--border)] text-slate-300'}`}
          >
            💰 คำนวณราคา
          </button>
        </div>
      )}

      {/* Image Preview Thumbnail with Diagnostic Label */}
      {selectedImage && (
        <div className="relative inline-flex items-center gap-2 bg-white/[0.04] p-2 rounded-xl border border-[var(--border)] mx-2">
          <img src={selectedImage} alt="ภาพอาการเสีย" className="h-16 w-16 object-cover rounded-lg" />
          <div className="text-left pr-4">
            <span className="text-[11px] font-bold text-amber-400 block">
              📸 แนบภาพวิเคราะห์อาการพังแล้ว
            </span>
            <span className="text-[10px] text-slate-400 block">
              AI Vision จะช่วยตรวจหาจุดผิดปกติให้อัตโนมัติ
            </span>
          </div>
          <button
            onClick={() => setSelectedImage(null)}
            className="absolute -top-2 -right-2 bg-rose-600 text-white rounded-full p-1 shadow-md hover:bg-rose-700 transition cursor-pointer"
            title="ลบรูปภาพ"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Input Bar: Frosted Glass Floating Capsule */}
      <div className="input-bar bg-white/[0.04] border border-[var(--border)] rounded-[20px] p-1.5 sm:p-2.5 shadow-2xl shadow-black/40 flex items-center gap-1 sm:gap-2">
        {/* Camera Upload Button */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2.5 text-slate-400 hover:text-amber-400 hover:bg-white/[0.05] rounded-xl transition cursor-pointer shrink-0"
          aria-label="แนบรูปถ่าย"
          title="แนบรูปถ่ายอาการเสียเพื่อวิเคราะห์ด้วย AI Vision"
        >
          <Camera className="w-5 h-5" />
        </button>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleImageUpload}
          accept="image/*"
          className="hidden"
        />

        {/* Text Input Field */}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            compact
              ? (dialect === 'isan' ? "ถามหยังกะได้..." : "ถามอะไรก็ได้...")
              : dialect === 'isan'
              ? "พิมพ์อาการ รถเป็นหยังมา..."
              : "พิมพ์อาการ หรือกดไมค์พูด..."
          }
          rows={1}
          aria-label="ข้อความถึง AI"
          className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[var(--ink)] placeholder:text-slate-500 placeholder:text-sm outline-none resize-none max-h-24 py-1.5 px-1.5 sm:px-2 select-text"
        />

        {/* Walkie-Talkie Speech Recognition Button */}
        <WalkieTalkieButton
          onTranscript={handleVoiceTranscript}
          onSendVoiceMessage={onSend}
        />

        {/* TTS Audio Toggle Button */}
        <button
          type="button"
          onClick={handleAudioButtonClick}
          className={`p-2.5 rounded-xl transition cursor-pointer shrink-0 border ${
            isSpeaking
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 ring-2 ring-amber-500/30'
              : ttsEnabled
              ? 'bg-white/[0.05] text-amber-400 border-[var(--border)]'
              : 'text-slate-400 border-transparent hover:text-slate-200'
          }`}
          title={isSpeaking ? 'กำลังอ่านเสียง (กดเพื่อหยุด)' : 'เปิด/ปิดอ่านเสียงอัตโนมัติ'}
        >
          {isSpeaking ? (
            <div className="flex items-end gap-0.5 h-4 px-0.5" title="กำลังเล่นเสียง">
              <span className="w-1 bg-amber-300 rounded-full h-2.5 audio-bar-1" />
              <span className="w-1 bg-amber-300 rounded-full h-4 audio-bar-2" />
              <span className="w-1 bg-amber-300 rounded-full h-2 audio-bar-3" />
            </div>
          ) : ttsEnabled ? (
            <Volume2 className="w-4 h-4 text-amber-400" />
          ) : (
            <VolumeX className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {/* Send Button: Pill Button */}
        <button
          onClick={onSend}
          disabled={loading || (!input.trim() && !selectedImage)}
          className={`pill-btn px-4 sm:px-6 py-2.5 text-sm font-semibold flex items-center justify-center gap-1.5 shrink-0 ${
            loading
              ? 'opacity-70 cursor-wait'
              : input.trim() || selectedImage
              ? 'opacity-100 shadow-md shadow-amber-500/20'
              : 'opacity-40 cursor-not-allowed'
          }`}
          title={loading ? 'กำลังส่งข้อมูล...' : 'ส่ง (Enter)'}
          type="button"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#0f1118]" />
          ) : (
            <span>ส่ง</span>
          )}
        </button>
      </div>

      {/* Estimator Collapsible Drawer (Cost & Labor) */}
      {showEstimator && (
        <div className="flex items-center gap-2 pt-2 border-t border-[var(--color-border)] text-xs animate-fadeIn">
          <span className="text-[10px] font-mono text-[var(--color-text-muted)] uppercase font-bold shrink-0">
            💰 ตั้งต้นทุน/ค่าแรง:
          </span>
          <input
            type="number"
            placeholder="ทุนอะไหล่ (บาท)"
            value={partsCost}
            onChange={(e) => setPartsCost(e.target.value)}
            className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-lg px-2 py-1 text-[var(--color-text-primary)] outline-none w-28 text-[11px] font-mono"
          />
          <input
            type="number"
            placeholder="ค่าแรง (บาท)"
            value={laborFee}
            onChange={(e) => setLaborFee(e.target.value)}
            className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-lg px-2 py-1 text-[var(--color-text-primary)] outline-none w-28 text-[11px] font-mono"
          />
          {(partsCost || laborFee) && (
            <span className="text-[10px] font-mono text-emerald-400 font-bold ml-auto">
              รวม: ฿{((Number(partsCost) || 0) + (Number(laborFee) || 0)).toLocaleString()}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
