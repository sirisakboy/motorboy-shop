import React, { useRef, useState, useEffect } from 'react';
import { Send, Camera, Volume2, VolumeX, X, ImagePlus, Wrench, Zap, Calculator, Loader2, Languages, Sparkles } from 'lucide-react';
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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  const handleVoiceTranscript = (transcript: string) => {
    setInput(input ? `${input} ${transcript}` : transcript);
  };


  return (
    <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 sm:p-4 shrink-0 space-y-2 shadow-lg">
      
      {/* --- REVISED: Compact Action Row --- */}
      <div className="flex items-center justify-between pb-1 px-1">
        <button
          type="button"
          onClick={() => setShowTools(!showTools)}
          className={`flex items-center gap-1 text-[10px] font-bold transition ${
            showTools
              ? 'text-[var(--color-accent)]'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          {showTools ? 'ซ่อนเครื่องมือ' : 'เครื่องมือช่วยช่าง'}
        </button>

        {/* Dialect Switcher (Simplified) */}
        <button
          type="button"
          onClick={handleToggleDialect}
          className="text-[10px] font-mono font-bold text-[var(--color-text-muted)] hover:text-[var(--color-accent)] transition"
        >
          {dialect === 'isan' ? '🌾 ภาษาอีสาน' : dialect === 'central' ? '🇹🇭 ไทยกลาง' : '🔄 อัตโนมัติ'}
        </button>
      </div>

      {/* --- REVISED: Collapsible Tool Drawer --- */}
      {showTools && (
        <div className="flex flex-wrap gap-2 pb-2 animate-in fade-in slide-in-from-top-1 border-b border-[var(--color-border)]/30 mb-2">
          {onOpenValveSpecs && (
            <button type="button" onClick={onOpenValveSpecs} className="text-[10px] bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] px-2.5 py-1 rounded-full border border-transparent text-slate-300 transition cursor-pointer">⚙️ ตั้งวาล์ว</button>
          )}
          {onOpenWiringDiagram && (
            <button type="button" onClick={onOpenWiringDiagram} className="text-[10px] bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] px-2.5 py-1 rounded-full border border-transparent text-slate-300 transition cursor-pointer">⚡ วงจรไฟฟ้า</button>
          )}
          <button
            type="button"
            onClick={() => setShowEstimator(!showEstimator)}
            className={`text-[10px] px-2.5 py-1 rounded-full border transition cursor-pointer ${showEstimator ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] border-transparent text-slate-300'}`}
          >
            💰 คำนวณราคา
          </button>
        </div>
      )}


      {/* Image Preview Thumbnail with Diagnostic Label */}
      {selectedImage && (
        <div className="relative inline-flex items-center gap-2 bg-[var(--color-surface-2)] p-2 rounded-xl border border-[var(--color-border-hover)]">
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
            className="absolute -top-2 -right-2 bg-[var(--color-accent)] text-white rounded-full p-1 shadow-md hover:bg-rose-700 transition cursor-pointer"
            title="ลบรูปภาพ"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Input Controls Form */}
      <div className="flex items-end gap-2">
        <div className="flex-1 bg-[var(--color-surface-2)] border border-[var(--color-border)] focus-within:border-[var(--color-accent)] rounded-xl p-2 transition flex items-center gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              dialect === 'isan'
                ? "เว้าหรือพิมพ์อาการเสีย, รถเป็นหยังมา, สเปกน็อต (สำเนียงช่างบอย หนองตาไก้)..."
                : "พิมพ์อาการซ่อม, รหัสโค้ด FI, สเปกน็อต หรือกดไมค์พูด..."
            }
            rows={1}
            className="w-full bg-transparent text-xs sm:text-sm text-[var(--color-text-primary)] placeholder-slate-500 outline-none resize-none max-h-24 py-1"
          />

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImageUpload}
            accept="image/*"
            className="hidden"
          />

          {/* Camera / Image Upload Button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-warning)] hover:bg-[var(--color-surface-3)] rounded-lg transition cursor-pointer shrink-0"
            title="แนบรูปถ่ายอาการเสียเพื่อวิเคราะห์ด้วย AI Vision"
          >
            <Camera className="w-4 h-4" />
          </button>

          {/* Walkie-Talkie Speech Recognition Button */}
          <WalkieTalkieButton
            onTranscript={handleVoiceTranscript}
            onSendVoiceMessage={onSend}
          />

          {/* TTS Audio Toggle & Synchronized Player Status */}
          <button
            type="button"
            onClick={handleAudioButtonClick}
            className={`p-2 rounded-lg transition cursor-pointer shrink-0 border ${
              isSpeaking
                ? 'tts-synced-active ring-2 ring-amber-500/40'
                : ttsEnabled
                ? 'tts-synced-idle-on hover:bg-amber-500/20'
                : 'tts-synced-off hover:text-slate-200'
            }`}
            title={
              isSpeaking
                ? 'กำลังอ่านเสียงตอบกลับ (คลิกเพื่อหยุดเสียง)'
                : ttsEnabled
                ? 'เปิดอ่านเสียงตอบกลับอัตโนมัติอยู่ (คลิกเพื่อปิด)'
                : 'คลิกเพื่อเปิดระบบอ่านเสียงตอบกลับ'
            }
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
              <VolumeX className="w-4 h-4 text-slate-400" />
            )}
          </button>
        </div>

        {/* Send Message Button */}
        <button
          onClick={onSend}
          disabled={loading || (!input.trim() && !selectedImage)}
          className={`p-3 rounded-xl transition flex items-center justify-center shrink-0 ${
            loading
              ? 'bg-amber-500 text-slate-950 cursor-wait shadow-md'
              : input.trim() || selectedImage
              ? 'bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold shadow-md shadow-amber-500/20 cursor-pointer'
              : 'bg-slate-800/90 border border-slate-700/50 text-slate-500 cursor-not-allowed opacity-60'
          }`}
          title={loading ? 'กำลังส่งข้อมูล...' : 'ส่งข้อความ (Enter)'}
          type="button"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin text-slate-950 stroke-[2.5]" />
          ) : (
            <Send
              className={`w-5 h-5 transition-transform ${
                input.trim() || selectedImage
                  ? 'text-slate-950 stroke-[2.3] group-hover:translate-x-0.5'
                  : 'text-slate-500 stroke-[1.8]'
              }`}
            />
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
