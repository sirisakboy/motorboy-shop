import React, { useRef, useState, useEffect } from 'react';
import {
  Send,
  Camera,
  Volume2,
  VolumeX,
  X,
  Loader2,
  Sparkles,
  FileAudio,
  Video,
  Calculator,
} from 'lucide-react';
import { WalkieTalkieButton } from './WalkieTalkieButton';
import { speechService } from '../../services/speechService';
import { DialectMode } from '../../types';
import {
  compressImageFile,
  prepareAudioFile,
  extractVideoKeyFrames,
  type ExtractedVideoResult,
} from '../../lib/mediaExtractor';

interface ChatInputBarProps {
  input: string;
  setInput: (val: string | ((previous: string) => string)) => void;
  selectedImage: string | null;
  setSelectedImage: (img: string | null) => void;
  selectedAudio?: { dataUrl: string; fileName: string; sizeMb: number } | null;
  setSelectedAudio?: (audio: { dataUrl: string; fileName: string; sizeMb: number } | null) => void;
  selectedVideo?: ExtractedVideoResult | null;
  setSelectedVideo?: (video: ExtractedVideoResult | null) => void;
  preliminaryEstimate?: boolean;
  setPreliminaryEstimate?: (val: boolean | ((prev: boolean) => boolean)) => void;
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
  selectedAudio = null,
  setSelectedAudio,
  selectedVideo = null,
  setSelectedVideo,
  preliminaryEstimate = false,
  setPreliminaryEstimate,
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
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const [showTools, setShowTools] = useState(false);
  const [showEstimator, setShowEstimator] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isExtractingMedia, setIsExtractingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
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
      speechService.stopSpeaking();
    } else {
      setTtsEnabled((prev) => !prev);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    try {
      const compressed = await compressImageFile(file);
      setSelectedImage(compressed);
    } catch (err: any) {
      setMediaError(err?.message || 'อ่านรูปภาพไม่สำเร็จ');
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !setSelectedAudio) return;
    setMediaError(null);
    setIsExtractingMedia(true);
    try {
      const audio = await prepareAudioFile(file);
      setSelectedAudio(audio);
    } catch (err: any) {
      setMediaError(err?.message || 'แนบไฟล์เสียงไม่สำเร็จ');
    } finally {
      setIsExtractingMedia(false);
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !setSelectedVideo) return;
    setMediaError(null);
    setIsExtractingMedia(true);
    try {
      const extracted = await extractVideoKeyFrames(file, 4);
      setSelectedVideo(extracted);
      if (setPreliminaryEstimate) setPreliminaryEstimate(true);
    } catch (err: any) {
      setMediaError(err?.message || 'ดึงเฟรมวิดีโอไม่สำเร็จ');
    } finally {
      setIsExtractingMedia(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSend();
    }
  };

  const handleVoiceTranscript = (transcript: string) => {
    setInput((previous) => previous ? `${previous} ${transcript}` : transcript);
  };

  const hasAttachment = Boolean(selectedImage || selectedAudio || selectedVideo);
  const canSend = !loading && !isExtractingMedia && (Boolean(input.trim()) || hasAttachment);

  return (
    <div className={compact ? 'px-2.5 pt-2 pb-2.5 shrink-0 space-y-2' : 'p-3 sm:p-5 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/90 to-transparent shrink-0 space-y-2'}>
      {/* Compact Action Row */}
      <div className="flex items-center justify-between gap-2 pb-1 px-1">
        {!compact ? (
          <button
            type="button"
            onClick={() => setShowTools(!showTools)}
            className={`flex items-center gap-1.5 text-[11px] font-medium transition cursor-pointer ${
              showTools
                ? 'text-[var(--primary)]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>{showTools ? 'ซ่อนเครื่องมือ' : 'เครื่องมือช่วยช่าง'}</span>
          </button>
        ) : (
          setPreliminaryEstimate ? (
            <button
              type="button"
              onClick={() => setPreliminaryEstimate((prev) => !prev)}
              className={`flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-lg border transition cursor-pointer whitespace-nowrap shrink-0 ${
                preliminaryEstimate
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/[0.03] border-[var(--border)] text-slate-400 hover:text-slate-200'
              }`}
              title="เปิดเพื่อให้ AI วิเคราะห์อาการพร้อมประเมินช่วงราคาอะไหล่+ค่าแรงเบื้องต้น"
            >
              <Calculator className="w-3 h-3" />
              <span>ประเมินราคาเบื้องต้น</span>
            </button>
          ) : <span />
        )}

        {/* Dialect Switcher */}
        <button
          type="button"
          onClick={handleToggleDialect}
          className="text-[11px] font-mono font-medium text-slate-400 hover:text-amber-400 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          {dialect === 'isan' ? 'ภาษาอีสาน' : dialect === 'central' ? 'ไทยกลาง' : 'ภาษาอัตโนมัติ'}
        </button>
      </div>

      {/* Collapsible Tool Drawer */}
      {!compact && showTools && (
        <div className="flex flex-wrap gap-2 pb-2 px-2 animate-in fade-in slide-in-from-top-1 border-b border-[var(--border)] mb-1">
          {onOpenValveSpecs && (
            <button type="button" onClick={onOpenValveSpecs} className="text-[11px] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1 rounded-lg border border-[var(--border)] text-slate-300 transition cursor-pointer">ตั้งวาล์ว</button>
          )}
          {onOpenWiringDiagram && (
            <button type="button" onClick={onOpenWiringDiagram} className="text-[11px] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1 rounded-lg border border-[var(--border)] text-slate-300 transition cursor-pointer">วงจรไฟฟ้า</button>
          )}
          {setPreliminaryEstimate && (
            <button
              type="button"
              onClick={() => setPreliminaryEstimate((prev) => !prev)}
              className={`text-[11px] px-3 py-1 rounded-lg border transition cursor-pointer ${preliminaryEstimate ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-white/[0.04] hover:bg-white/[0.08] border-[var(--border)] text-slate-300'}`}
            >
              ประเมินราคาเบื้องต้น
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowEstimator(!showEstimator)}
            className={`text-[11px] px-3 py-1 rounded-lg border transition cursor-pointer ${showEstimator ? 'bg-amber-500/15 border-amber-500/30 text-amber-300' : 'bg-white/[0.04] hover:bg-white/[0.08] border-[var(--border)] text-slate-300'}`}
          >
            ตั้งต้นทุน/ค่าแรง
          </button>
        </div>
      )}

      {mediaError && (
        <div className="mx-1 px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-300 flex items-center justify-between gap-2">
          <span>{mediaError}</span>
          <button type="button" onClick={() => setMediaError(null)} className="text-rose-200 hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isExtractingMedia && (
        <div className="mx-1 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>กำลังเตรียมไฟล์ในเครื่อง; วิดีโอจะแยกเป็นภาพเฟรม ส่วนไฟล์เสียงไม่ถูกส่งให้แชท</span>
        </div>
      )}

      {/* Media Previews (Image / Audio / Video) */}
      {(selectedImage || selectedAudio || selectedVideo) && (
        <div className="flex flex-wrap items-center gap-2 mx-1">
          {selectedImage && (
            <div className="relative inline-flex items-center gap-2 bg-white/[0.04] p-2 rounded-xl border border-[var(--border)]">
              <img src={selectedImage} alt="ภาพอาการเสีย" className="h-14 w-14 object-cover rounded-lg" />
              <div className="text-left pr-4">
                <span className="text-[11px] font-bold text-amber-400 block">แนบภาพแล้ว</span>
                <span className="text-[10px] text-slate-400 block">Gemini Vision วิเคราะห์เมื่อ server key พร้อม; Local-0.1 อาจอ่านภาพไม่ได้</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="absolute -top-2 -right-2 bg-rose-600 text-white rounded-full p-1 shadow-md hover:bg-rose-700 transition cursor-pointer"
                title="ลบรูปภาพ"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {selectedAudio && setSelectedAudio && (
            <div className="relative inline-flex items-center gap-2 bg-white/[0.04] p-2 pr-6 rounded-xl border border-rose-500/30">
              <div className="w-9 h-9 rounded-lg bg-rose-500/15 text-rose-300 flex items-center justify-center shrink-0">
                <FileAudio className="w-4 h-4" />
              </div>
              <div className="text-left min-w-0">
                <span className="text-[11px] font-bold text-rose-300 block truncate max-w-[160px]">{selectedAudio.fileName}</span>
                <span className="text-[10px] text-slate-400 block">{selectedAudio.sizeMb} MB · เก็บไว้ฟังในเครื่อง ไม่ส่งให้แชท</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAudio(null)}
                className="absolute -top-2 -right-2 bg-rose-600 text-white rounded-full p-1 shadow-md hover:bg-rose-700 transition cursor-pointer"
                title="ลบไฟล์เสียง"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {selectedVideo && setSelectedVideo && (
            <div className="relative inline-flex items-center gap-2 bg-white/[0.04] p-2 pr-6 rounded-xl border border-sky-500/30">
              {selectedVideo.thumbnail && (
                <img src={selectedVideo.thumbnail} alt="เฟรมวิดีโอ" className="h-12 w-16 object-cover rounded-lg shrink-0" />
              )}
              <div className="text-left min-w-0">
                <span className="text-[11px] font-bold text-sky-300 block truncate max-w-[160px]">{selectedVideo.fileName}</span>
                <span className="text-[10px] text-slate-400 font-mono tabular-nums block">
                  {selectedVideo.frames.length} เฟรม · {selectedVideo.durationSec} วินาที · ส่งเฉพาะภาพ ไม่ส่งเสียงคลิป
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                className="absolute -top-2 -right-2 bg-rose-600 text-white rounded-full p-1 shadow-md hover:bg-rose-700 transition cursor-pointer"
                title="ลบวิดีโอ"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Input Bar */}
      <div className="input-bar bg-white/[0.04] border border-[var(--border)] rounded-[20px] p-1.5 sm:p-2 shadow-2xl shadow-black/40 flex items-center gap-1 sm:gap-1.5">
        {/* Camera Upload Button */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2 text-slate-400 hover:text-amber-400 hover:bg-white/[0.05] rounded-xl transition cursor-pointer shrink-0"
          aria-label="แนบรูปถ่าย"
          title="แนบภาพ — Gemini Vision วิเคราะห์เมื่อ server key พร้อม; Local-0.1 อาจอ่านภาพไม่ได้"
        >
          <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
        </button>

        {/* Audio File Upload Button */}
        {setSelectedAudio && (
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${selectedAudio ? 'text-rose-300 bg-rose-500/15' : 'text-slate-400 hover:text-rose-300 hover:bg-white/[0.05]'}`}
            aria-label="แนบไฟล์เสียง"
            title="แนบไฟล์เสียงไว้ฟังในเครื่องเท่านั้น — แชทไม่รับหรือวิเคราะห์ไฟล์เสียง"
          >
            <FileAudio className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}

        {/* Video Upload Button */}
        {setSelectedVideo && (
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${selectedVideo ? 'text-sky-300 bg-sky-500/15' : 'text-slate-400 hover:text-sky-300 hover:bg-white/[0.05]'}`}
            aria-label="แนบวิดีโอ"
            title="แนบวิดีโอสั้นเพื่อดึงภาพเฟรม — ส่งเฉพาะภาพให้ Gemini Vision เมื่อ server key พร้อม ไม่ส่งเสียงคลิป"
          >
            <Video className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleImageUpload}
          accept="image/*"
          className="hidden"
        />
        <input
          type="file"
          ref={audioInputRef}
          onChange={handleAudioFileUpload}
          accept="audio/*"
          className="hidden"
        />
        <input
          type="file"
          ref={videoInputRef}
          onChange={handleVideoFileUpload}
          accept="video/*"
          className="hidden"
        />

        {/* Text Input Field */}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            compact
              ? (dialect === 'isan' ? 'พิมพ์อาการ แนบรูป/เสียงไว้ฟังในเครื่อง/วิดีโอ...' : 'พิมพ์อาการ แนบรูป/เสียงไว้ฟังในเครื่อง/วิดีโอ...')
              : dialect === 'isan'
              ? 'พิมพ์อาการ รถเป็นหยังมา หรือแนบรูป/เสียงไว้ฟังในเครื่อง/วิดีโอ...'
              : 'พิมพ์อาการ กดไมค์พูด หรือแนบรูป/เสียงไว้ฟังในเครื่อง/วิดีโอ...'
          }
          rows={1}
          aria-label="ข้อความถึง AI"
          className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[var(--ink)] placeholder:text-slate-500 placeholder:text-xs sm:placeholder:text-sm outline-none resize-none max-h-24 py-1.5 px-1.5 sm:px-2 select-text"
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
          className={`p-2 rounded-xl transition cursor-pointer shrink-0 border ${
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

        {/* Send Button */}
        <button
          onClick={onSend}
          disabled={!canSend}
          className={`pill-btn px-3.5 sm:px-5 py-2 text-sm font-semibold flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap ${
            loading || isExtractingMedia
              ? 'opacity-70 cursor-wait'
              : canSend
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
            ตั้งต้นทุน/ค่าแรง:
          </span>
          <input
            type="number"
            placeholder="ทุนอะไหล่ (บาท)"
            value={partsCost}
            onChange={(e) => setPartsCost(e.target.value)}
            className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-lg px-2 py-1 text-[var(--color-text-primary)] outline-none w-28 text-[11px] font-mono tabular-nums"
          />
          <input
            type="number"
            placeholder="ค่าแรง (บาท)"
            value={laborFee}
            onChange={(e) => setLaborFee(e.target.value)}
            className="bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-lg px-2 py-1 text-[var(--color-text-primary)] outline-none w-28 text-[11px] font-mono tabular-nums"
          />
          {(partsCost || laborFee) && (
            <span className="text-[10px] font-mono tabular-nums text-emerald-400 font-bold ml-auto">
              รวม: ฿{((Number(partsCost) || 0) + (Number(laborFee) || 0)).toLocaleString()}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
