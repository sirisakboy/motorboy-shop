import { apiUrl } from '../lib/apiUrl';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Activity, Mic, Square, Play, Pause, Sparkles, Send, Volume2, AlertCircle, AlertTriangle, RefreshCw, Upload } from 'lucide-react';
import { prepareAudioFile } from '../lib/mediaExtractor';
import { requestDeviceStream, stopDeviceStream } from '../lib/devicePermissions';

interface EngineSoundAnalyzerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendToChat: (prompt: string, audioBase64?: string | null) => void;
}

export const EngineSoundAnalyzerModal: React.FC<EngineSoundAnalyzerModalProps> = ({
  isOpen,
  onClose,
  onSendToChat,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioAiWarning, setAudioAiWarning] = useState<string | null>(null);
  const [bikeModelNote, setBikeModelNote] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);
  const startPendingRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopRecording();
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
        setAudioUrl(null);
      }
      setAudioBase64(null);
      setAudioFileName(null);
      setIsPlaying(false);
      setMicError(null);
      setRecordSeconds(0);
      return;
    }

    let cancelled = false;
    const checkAudioAiAvailability = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!cancelled) {
          setAudioAiWarning(
            'ออฟไลน์: ส่งเสียงให้ AI ไม่ได้ชั่วคราว; เลือกอาการตัวอย่างด้านล่างได้'
          );
        }
        return;
      }

      try {
        const res = await fetch(apiUrl('/api/health'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        if (data?.ai?.geminiAuthBlocked || !data?.ai?.geminiKeyConfigured) {
          setAudioAiWarning(
            'AI วิเคราะห์เสียงยังไม่พร้อม — เลือกอาการตัวอย่างด้านล่างแทนได้'
          );
        } else if (data?.freeTierOptimization?.geminiRateCooldownActive) {
          setAudioAiWarning(
            'โควตาวิเคราะห์เสียงเต็มชั่วคราว — ลองอีกครั้งภายหลังหรือเลือกอาการตัวอย่างแทน'
          );
        } else {
          setAudioAiWarning(null);
        }
      } catch {
        if (!cancelled) {
          setAudioAiWarning(
            'ตรวจสถานะ AI ไม่ได้ — หากส่งเสียงไม่ผ่าน ให้เลือกอาการตัวอย่างแทน'
          );
        }
      }
    };

    checkAudioAiAvailability();
    return () => {
      cancelled = true;
    };
  }, [isOpen, stopRecording, audioUrl]);

  if (!isOpen) return null;

  const startRecording = async () => {
    if (startPendingRef.current || isRecording) return;
    startPendingRef.current = true;
    setMicError(null);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setAudioBase64(null);
    setAudioFileName(null);
    audioChunksRef.current = [];
    let recordingStream: MediaStream | null = null;

    try {
      // ผ่านตัวกลางสิทธิ์และ microphone lease: ไม่ให้ SpeechRecognition หรือ recorder อีกตัวเปิดซ้อน
      recordingStream = await requestDeviceStream({ audio: true }, 'microphone');
      if (!isOpenRef.current) {
        stopDeviceStream(recordingStream);
        return;
      }
      const stream = recordingStream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        stopDeviceStream(stream);
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);

        // Convert blob to base64 Data URL for Gemini Multimodal API
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string') {
            setAudioBase64(reader.result);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);

      // Auto stop after 8 seconds
      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev >= 7) {
            stopRecording();
            return 8;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err: any) {
      if (recordingStream) stopDeviceStream(recordingStream);
      console.warn('Microphone error:', err);
      setMicError(err?.message || 'ไม่สามารถเข้าถึงไมโครโฟนได้ กรุณาอนุญาตสิทธิ์ไมค์');
      setIsRecording(false);
    } finally {
      startPendingRef.current = false;
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMicError(null);
    stopRecording();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    try {
      const prepared = await prepareAudioFile(file);
      const previewUrl = URL.createObjectURL(file);
      setAudioUrl(previewUrl);
      setAudioBase64(prepared.dataUrl);
      setAudioFileName(`${prepared.fileName} (${prepared.sizeMb} MB)`);
    } catch (err: any) {
      setMicError(err?.message || 'ไม่สามารถอ่านไฟล์เสียงได้');
    }
  };

  const togglePlayback = () => {
    if (!audioPlayerRef.current || !audioUrl) return;
    if (isPlaying) {
      audioPlayerRef.current.pause();
      setIsPlaying(false);
    } else {
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleSendRecordedAudio = () => {
    if (!audioBase64) return;
    const modelContext = bikeModelNote.trim() ? ` (รุ่นรถ: ${bikeModelNote.trim()})` : '';
    const sourceLabel = audioFileName ? `ไฟล์เสียง "${audioFileName}"` : 'คลิปเสียงที่อัดสด';
    const prompt = `ช่วยวิเคราะห์เสียงผิดปกติของเครื่องยนต์จาก${sourceLabel}ที่แนบมานี้อย่างละเอียด${modelContext}:
1) ลักษณะเสียง: ความถี่ จังหวะเสียง และจุดกำเนิดเสียงที่เป็นไปได้มากที่สุด (ฝาสูบ/วาล์ว, โซ่ราวลิ้น, แคร้งสายพาน CVT, หรือท่อนล่างก้านสูบ)
2) สาเหตุหลักตามหลักการทำงานจริงของเครื่องยนต์
3) ความเสี่ยงหากยังฝืนขับขี่ต่อไป (ระดับความอันตราย)
4) ลำดับขั้นตอนการรื้อตรวจเช็ค 1-2-3 และเครื่องมือจำเป็น
5) รายการอะไหล่ที่ต้องเตรียม สเปกค่ามาตรฐาน และประเมินราคาค่าอะไหล่ + ค่าแรงเบื้องต้นเป็นช่วง (฿ต่ำสุด–฿สูงสุด) พร้อมหมายเหตุ "เป็นการประเมินเบื้องต้น ต้องตรวจเช็คหน้างานจริงก่อนตกลงราคา"
6) กรุณาแนบกล่อง action \`\`\`garage_action (เช่น open_tool: 'valve_specs' หรือ 'parts_diagram' หรือ create_invoice) ให้ช่างกดยืนยันต่อได้ทันทีครับ`;

    onSendToChat(prompt, audioBase64);
    onClose();
  };

  const soundPresets = [
    {
      title: 'เสียงดังแต๊กๆๆ บริเวณฝาสูบ/วาล์ว',
      desc: 'ดังถี่ตามรอบเครื่องยนต์ เร่งเครื่องแล้วดังขึ้นชัดเจน',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "เครื่องยนต์มีเสียงดังแต๊กๆๆ บริเวณฝาสูบตามรอบคันเร่ง"\nช่วยวิเคราะห์อย่างเป็นระบบ:\n1) แยกระหว่างระยะห่างวาล์วห่าง/ยัน vs โซ่ราวลิ้นหย่อน/ตัวดันโซ่เสีย\n2) วิธีตรวจเช็คกระเดื่องวาล์วและแคมชาร์ฟอย่างละเอียด\n3) ลำดับการรื้อ สเปกฟิลเลอร์เกจมาตรฐาน และประเมินราคาค่าอะไหล่ + ค่าแรงเบื้องต้น (฿ต่ำสุด–฿สูงสุด พร้อมหมายเหตุต้องตรวจเช็คหน้างานจริงก่อนตกลงราคา)\n4) กรุณาแนบ action card ```garage_action (open_tool: "valve_specs" หรือ create_invoice) เพื่อให้ช่างกดยืนยันต่อได้ทันทีครับ',
    },
    {
      title: 'เสียงหอน/ดังวิ้งๆ บริเวณแคร้งสายพาน CVT',
      desc: 'ดังตอนออกตัวหรือตอนผ่อนคันเร่ง มีอาการสั่นร่วมด้วย',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "ชุดส่งกำลังสายพาน CVT มีเสียงหอน วิ้งๆ และสั่นกระตุกช่วงออกตัว"\nช่วยวิเคราะห์อย่างเป็นระบบ:\n1) สาเหตุจากลูกปืนชามคลัตช์หลัง, ผ้าคลัตช์/กระโหลกไหม้ หรือสายพานสึกหรอ\n2) วิธีเช็คร่องชามหน้า น้ำหนักเม็ดตุ้มถ่วง และแรงขันน็อตชาม (N.m)\n3) รายการอะไหล่ที่ต้องเปลี่ยน พร้อมประเมินราคาค่าอะไหล่ + ค่าแรงเบื้องต้น (฿ต่ำสุด–฿สูงสุด พร้อมหมายเหตุต้องตรวจเช็คหน้างานจริง)\n4) แนบ action card ```garage_action (open_tool: "parts_diagram" หรือ create_job / create_invoice) ให้ด้วยครับ',
    },
    {
      title: 'เสียงดังปั๊กๆๆ/กุกๆ แน่นๆ ในห้องแคร้งล่าง',
      desc: 'เสียงเคาะหนักตอนเดินเบาหรือเร่งเครื่อง',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงเคาะแน่นๆ ปั๊กๆ กุกๆ ในห้องแคร้งท่อนล่าง ทั้งตอนเดินเบาและเร่งเครื่อง"\nช่วยวิเคราะห์อย่างเป็นระบบ:\n1) วิธีแยกระหว่างก้านสูบคลอน, ลูกปืนข้อเหวี่ยงแตก หรือสลักลูกสูบหลวม\n2) วิธีทดสอบเบื้องต้นโดยไม่ต้องผ่าเครื่อง\n3) รายการอะไหล่ชุดผ่าเครื่อง ปะเก็น/ซีล และช่วงราคาประเมินค่าซ่อมเบื้องต้น (฿ต่ำสุด–฿สูงสุด พร้อมหมายเหตุต้องเปิดดูหน้างานจริง)\n4) แนบ action card ```garage_action สำหรับ create_job หรือ create_invoice ให้ด้วยครับ',
    },
    {
      title: 'เสียงดังฟี่ๆ/ลมรั่ว บริเวณคอท่อหรือท่อไอดี',
      desc: 'รอบเดินเบาวูบ มีเสียงลมดูดหรือไอเสียรั่ว สะดุดคันเร่ง',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงลมรั่วฟี่ๆ บริเวณคอไอดี/เรือนลิ้นเร่ง หรือปะเก็นคอท่อไอเสีย รถมีอาการรอบวูบสะดุด"\nช่วยวิเคราะห์อย่างเป็นระบบ:\n1) จุดรั่วทั่วไป (โอริงคอไอดี, ปะเก็นท่อ, ท่อยางแวคคั่ม/ถังดักไอ)\n2) วิธีตรวจหาจุดรั่วแบบง่ายและปลอดภัยหน้างาน\n3) วิธีเปลี่ยนปะเก็น/โอริง ล้างตั้งค่ารีเซ็ตเรือนลิ้นเร่ง และช่วงราคาประเมินเบื้องต้น (฿ต่ำสุด–฿สูงสุด ค่าอะไหล่+ค่าแรง)\n4) แนบ action card ```garage_action ให้ด้วยครับ',
    },
    {
      title: 'เสียงครืดๆ หอนตามความเร็วรถ บริเวณดุมล้อ/โซ่',
      desc: 'ดังต่อเนื่องเมื่อรถวิ่ง เร็วขึ้นยิ่งดังชัด',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงดังครืดๆ หอนตามความเร็วรถ บริเวณล้อหลังหรือชุดขับเคลื่อนโซ่-สเตอร์"\nช่วยวิเคราะห์อย่างเป็นระบบ:\n1) แยกแยะระหว่างลูกปืนล้อแตก, ยางดุมล้อหลวม, โซ่ตาย/สเตอร์แหลม หรือจานเบรกติด\n2) ขั้นตอนยกลอยตรวจเช็คความคล่องตัวและการแกว่งตัว\n3) เบอร์ลูกปืนล้อ สเปกแรงขันแกนล้อ และช่วงราคาประเมินเบื้องต้น (฿ต่ำสุด–฿สูงสุด ค่าอะไหล่+ค่าแรง)\n4) แนบ action card ```garage_action สำหรับ update_stock หรือ create_invoice ให้ด้วยครับ',
    },
  ];

  const handleSelectPreset = (prompt: string) => {
    onSendToChat(prompt, null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">วิเคราะห์เสียงผิดปกติของเครื่องยนต์</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          <input
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
            ref={audioFileInputRef}
            onChange={handleUploadAudioFile}
            className="hidden"
          />

          {/* Section 1: Live Audio Recording / File Upload Box */}
          <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl text-center space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-rose-400" />
                <span>บันทึกเสียงหรือเลือกไฟล์</span>
              </div>
              <span className="text-[10px] text-slate-400 font-mono tabular-nums">สูงสุด 8 วินาที · ไฟล์ ≤10MB</span>
            </div>

            {audioAiWarning && (
              <div role="status" className="p-3 rounded-xl bg-amber-950/60 border-2 border-amber-500/50 text-sm text-amber-100 text-left flex items-start gap-2 leading-relaxed">
                <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                <span>{audioAiWarning}</span>
              </div>
            )}

            <div role="alert" className="rounded-xl border-2 border-rose-500/70 bg-rose-950/50 p-3 sm:p-4 text-base text-rose-100 leading-relaxed text-left">
              <p className="font-extrabold text-lg text-rose-300">อันตราย — ห้ามติดเครื่องในพื้นที่ปิด</p>
              <p className="mt-1">ยึดรถให้มั่นคงและบันทึกจากระยะปลอดภัย อย่าเอามือ ไมค์ หรือโทรศัพท์เข้าใกล้พัดลม สายพาน โซ่ หรือท่อไอเสียร้อนขณะเครื่องทำงาน</p>
            </div>

            {/* Recording Animation / Graphic */}
            <div className="py-2">
              {isRecording ? (
                <div className="space-y-2">
                  <div className="w-16 h-16 rounded-full bg-rose-500/20 border-2 border-rose-500 text-rose-400 flex items-center justify-center mx-auto animate-pulse shadow-lg shadow-rose-500/30">
                    <Mic className="w-8 h-8 animate-bounce" />
                  </div>
                  <div className="flex justify-center items-center gap-1 h-6">
                    <span className="w-1.5 bg-rose-500 rounded-full h-3 animate-pulse" />
                    <span className="w-1.5 bg-rose-400 rounded-full h-6 animate-pulse" />
                    <span className="w-1.5 bg-rose-500 rounded-full h-8 animate-pulse" />
                    <span className="w-1.5 bg-rose-400 rounded-full h-5 animate-pulse" />
                    <span className="w-1.5 bg-rose-500 rounded-full h-3 animate-pulse" />
                  </div>
                  <div className="text-sm font-mono tabular-nums text-rose-400 font-bold">
                    กำลังบันทึกเสียง: {recordSeconds}s / 8s
                  </div>
                </div>
              ) : audioUrl ? (
                <div className="space-y-2">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                    <Volume2 className="w-7 h-7" />
                  </div>
                  <div className="text-xs text-emerald-300 font-bold">
                    {audioFileName
                      ? `พร้อมวิเคราะห์ไฟล์เสียง: ${audioFileName}`
                      : `บันทึกเสียงเครื่องยนต์เรียบร้อย (${recordSeconds} วินาที)`}
                  </div>
                  <audio
                    ref={audioPlayerRef}
                    src={audioUrl}
                    onEnded={() => setIsPlaying(false)}
                    className="hidden"
                  />
                  <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                    <button
                      onClick={togglePlayback}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 border border-slate-700 cursor-pointer transition"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlaying ? 'หยุดฟัง' : 'ลองฟังเสียง'}</span>
                    </button>
                    <button
                      onClick={startRecording}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1.5 border border-slate-700 cursor-pointer transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>อัดใหม่</span>
                    </button>
                    <button
                      onClick={() => audioFileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-sky-300 flex items-center gap-1.5 border border-slate-700 cursor-pointer transition"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>เปลี่ยนไฟล์เสียง</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="w-14 h-14 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
                    <Mic className="w-6 h-6" />
                  </div>
                </div>
              )}
            </div>

            {/* Error Message if Mic Blocked */}
            {micError && (
              <div role="alert" className="p-3 rounded-xl bg-amber-950/50 border-2 border-amber-500/50 text-sm text-amber-100 text-left flex items-start gap-2 leading-relaxed">
                <AlertCircle className="w-5 h-5 shrink-0 text-amber-300 mt-0.5" />
                <span>{micError}</span>
              </div>
            )}

            {/* Model note input */}
            <input
              type="text"
              value={bikeModelNote}
              onChange={(e) => setBikeModelNote(e.target.value)}
              placeholder="ระบุรุ่นรถ (เช่น Wave 110i, PCX 160) - ไม่บังคับ"
              className="w-full px-3 py-1.5 text-xs rounded-xl bg-slate-900 border border-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-rose-500"
            />

            <div role="note" className="rounded-xl border-2 border-amber-500/50 bg-amber-950/40 p-3 text-sm text-amber-100 leading-relaxed text-left">
              ⚠️ ผลวิเคราะห์และราคาเป็นเพียงแนวทาง — ตรวจชิ้นส่วนจริงก่อนสรุปงานหรือตกลงราคากับลูกค้า
            </div>

            {/* Action Buttons for Recorder + File Upload */}
            <div className="pt-1 space-y-2">
              {isRecording ? (
                <button
                  onClick={stopRecording}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-rose-600/30 transition"
                >
                  <Square className="w-4 h-4 fill-white" />
                  <span>หยุดบันทึกเสียง</span>
                </button>
              ) : audioBase64 ? (
                <button
                  onClick={handleSendRecordedAudio}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/30 transition"
                >
                  <Send className="w-4 h-4" />
                  <span>ส่งเสียงให้ AI วินิจฉัยและประเมินราคาเบื้องต้น</span>
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={startRecording}
                    className="w-full py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-rose-600/20 transition"
                  >
                    <Mic className="w-4 h-4" />
                    <span>เริ่มอัดเสียงเครื่องยนต์</span>
                  </button>
                  <button
                    onClick={() => audioFileInputRef.current?.click()}
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer border border-slate-700 transition"
                  >
                    <Upload className="w-4 h-4" />
                    <span>อัปโหลดไฟล์เสียง</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Preset Common Sound Symptoms */}
          <div className="space-y-2 pt-1">
            <div className="text-sm font-bold text-slate-200 flex items-center justify-between px-1">
              <span>เลือกอาการที่ได้ยิน</span>
              <span className="text-xs text-slate-400">แตะส่งให้ AI</span>
            </div>

            <div className="space-y-1.5">
              {soundPresets.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSelectPreset(item.prompt)}
                  className="w-full p-3 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-rose-500/40 hover:bg-slate-800/80 text-left transition flex items-start justify-between gap-3 group cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-200 group-hover:text-rose-300 transition">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                  </div>
                  <Send className="w-4 h-4 text-slate-500 group-hover:text-rose-400 shrink-0 mt-1 transition" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
