import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Activity, Mic, Square, Play, Pause, Sparkles, Send, Volume2, AlertCircle, RefreshCw } from 'lucide-react';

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
  const [isPlaying, setIsPlaying] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [bikeModelNote, setBikeModelNote] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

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
      setIsPlaying(false);
      setMicError(null);
      setRecordSeconds(0);
    }
  }, [isOpen, stopRecording]);

  if (!isOpen) return null;

  const startRecording = async () => {
    setMicError(null);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setAudioBase64(null);
    audioChunksRef.current = [];

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('อุปกรณ์ไม่รองรับการบันทึกเสียง หรือเปิดในสภาพแวดล้อมที่ไม่ปลอดภัย (ต้องใช้ HTTPS)');
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
        stream.getTracks().forEach((track) => track.stop());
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
      console.warn('Microphone error:', err);
      setMicError(err?.message || 'ไม่สามารถเข้าถึงไมโครโฟนได้ กรุณาอนุญาตสิทธิ์ไมค์');
      setIsRecording(false);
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
    const prompt = `ช่วยวิเคราะห์เสียงผิดปกติของเครื่องยนต์จากคลิปเสียงนี้อย่างละเอียด${modelContext}:
1) ลักษณะของความถี่ จังหวะเสียง และตำแหน่งต้นกำเนิดเสียง (เช่น ฝาสูบ/วาล์ว, โซ่ราวลิ้น, แคร้งสายพาน CVT, หรือท่อนล่างก้านสูบ)
2) สาเหตุที่เป็นไปได้มากที่สุดตามหลักช่างซ่อมมอเตอร์ไซค์
3) ความเสี่ยงหากฝืนใช้งานต่อไป (อาการจะลุกลามหรือไม่)
4) ขั้นตอนการรื้อตรวจเช็คและวิธีแก้ไขที่แนะนำ
5) รายการอะไหล่ที่ควรจัดเตรียมล่วงหน้า`;

    onSendToChat(prompt, audioBase64);
    onClose();
  };

  const soundPresets = [
    {
      title: 'เสียงดังแต๊กๆๆ บริเวณฝาสูบ/วาล์ว',
      desc: 'ดังถี่ตามรอบเครื่องยนต์ เร่งเครื่องแล้วดังขึ้นชัดเจน',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "เครื่องยนต์มีเสียงดังแต๊กๆๆ บริเวณฝาสูบตามรอบคันเร่ง"\nช่วยวิเคราะห์: 1) แยกระหว่างระยะห่างวาล์วผิดปกติ vs โซ่ราวลิ้นหย่อน/ตัวดันโซ่เสีย 2) วิธีตรวจเช็คกระเดื่องวาล์วและแคมชาร์ฟ 3) ลำดับการรื้อและวิธีแก้ไขให้เสียงเงียบลงแบบรวดเร็วครับ',
    },
    {
      title: 'เสียงหอน/ดังวิ้งๆ บริเวณแคร้งสายพาน CVT',
      desc: 'ดังตอนออกตัวหรือตอนผ่อนคันเร่ง มีอาการสั่นร่วมด้วย',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "ชุดส่งกำลังสายพาน CVT มีเสียงหอน วิ้งๆ และสั่นกระตุกช่วงออกตัว"\nช่วยวิเคราะห์: 1) สาเหตุจากลูกปืนชามคลัตช์หลัง, ผ้าคลัตช์/กระโหลกไหม้ หรือสายพานสึก 2) วิธีเช็คร่องชามหน้าและเม็ดตุ้ม 3) รายการอะไหล่ที่ต้องเปลี่ยนและข้อควรระวังครับ',
    },
    {
      title: 'เสียงดังปั๊กๆๆ/กุกๆ แน่นๆ ในห้องแคร้งล่าง',
      desc: 'ดังหนักช่วงเดินเบาและเร่งเครื่อง ก้านสูบหรือลูกปืนข้อเหวี่ยงแตก',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงเคาะแน่นๆ ปั๊กๆ กุกๆ ในห้องแคร้งท่อนล่าง ทั้งตอนเดินเบาและเร่งเครื่อง"\nช่วยวิเคราะห์: 1) เช็คก้านสูบคลอน, ลูกปืนข้อเหวี่ยงแตก หรือสลักลูกสูบหลวม 2) วิธีทดสอบเบื้องต้นก่อนผ่าเครื่อง 3) อะไหล่ชุดผ่าเครื่องที่ต้องจัดเตรียม',
    },
    {
      title: 'เสียงดังฟี่ๆ/ลมรั่ว บริเวณคอท่อหรือท่อไอดี',
      desc: 'รอบเดินเบาวูบ มีเสียงลมดูดหรือไอเสียรั่ว สะดุดคันเร่ง',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงลมรั่วฟี่ๆ บริเวณคอไอดี/เรือนลิ้นเร่ง หรือปะเก็นคอท่อไอเสีย รถมีอาการรอบวูบสะดุด"\nช่วยวิเคราะห์: 1) จุดรั่วทั่วไป (โอริงคอไอดี, ปะเก็น, ท่อยางแวคคั่ม) 2) วิธีตรวจหาจุดรั่วแบบง่ายๆ 3) การล้างตั้งค่าเรือนลิ้นเร่งและเปลี่ยนปะเก็น',
    },
    {
      title: 'เสียงครืดๆ หอนตามความเร็วรถ บริเวณดุมล้อ/โซ่',
      desc: 'ดังต่อเนื่องเมื่อรถวิ่ง เร็วขึ้นยิ่งดังชัด',
      prompt: 'ตรวจวิเคราะห์เสียงผิดปกติ: "มีเสียงดังครืดๆ หอนตามความเร็วรถ บริเวณล้อหลังหรือชุดขับเคลื่อน"\nช่วยวิเคราะห์: 1) แยกแยะลูกปืนล้อแตก, ยางดุมล้อหลวม, โซ่สเตอร์หมดสภาพ หรือผ้าเบรกติด 2) ขั้นตอนยกลอยตรวจเช็คความคล่องตัว 3) อะไหล่ที่พบบ่อย',
    },
  ];

  const handleSelectPreset = (prompt: string) => {
    onSendToChat(prompt, null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">วิเคราะห์เสียงผิดปกติของเครื่องยนต์</h3>
              <p className="text-xs text-slate-400">อัดเสียงสด หรือเลือกประเภทเสียงเพื่อให้ AI วินิจฉัย</p>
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
          {/* Section 1: Live Audio Recording Box */}
          <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl text-center space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-rose-400" />
                <span>อัดเสียงเครื่องยนต์สด (ส่งวิเคราะห์ AI ด้วย Gemini Multimodal)</span>
              </div>
              <span className="text-[10px] text-slate-400">บันทึก 5 - 8 วินาที</span>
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
                  <div className="text-sm font-mono text-rose-400 font-bold">
                    กำลังบันทึกเสียง: {recordSeconds}s / 8s
                  </div>
                </div>
              ) : audioUrl ? (
                <div className="space-y-2">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                    <Volume2 className="w-7 h-7" />
                  </div>
                  <div className="text-xs text-emerald-300 font-bold">
                    บันทึกเสียงเครื่องยนต์เรียบร้อย ({recordSeconds} วินาที)
                  </div>
                  {/* Hidden Audio Player for Preview */}
                  <audio
                    ref={audioPlayerRef}
                    src={audioUrl}
                    onEnded={() => setIsPlaying(false)}
                    className="hidden"
                  />
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      onClick={togglePlayback}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 border border-slate-700 cursor-pointer transition"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlaying ? 'หยุดฟัง' : 'ลองฟังเสียงที่อัด'}</span>
                    </button>
                    <button
                      onClick={startRecording}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1.5 border border-slate-700 cursor-pointer transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>อัดใหม่</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="w-14 h-14 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
                    <Mic className="w-6 h-6" />
                  </div>
                  <p className="text-xs text-slate-400 max-w-xs mx-auto">
                    สตาร์ทเครื่องยนต์หรือเร่งเครื่องเบาๆ แล้วจ่อไมค์โทรศัพท์ใกล้จุดกำเนิดเสียง
                  </p>
                </div>
              )}
            </div>

            {/* Error Message if Mic Blocked */}
            {micError && (
              <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-[11px] text-amber-300 text-left flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <div>
                  <div className="font-bold">ไม่สามารถเปิดไมโครโฟนได้:</div>
                  <div>{micError}</div>
                  <div className="text-slate-400 text-[10px] mt-0.5">
                    💡 ท่านสามารถแตะเลือกเสียงสำเร็จรูปด้านล่างเพื่อวิเคราะห์ได้ทันทีครับ
                  </div>
                </div>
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

            {/* Action Buttons for Recorder */}
            <div className="pt-1">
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
                  <span>ส่งคลิปเสียงให้ AI วิเคราะห์ทันที</span>
                </button>
              ) : (
                <button
                  onClick={startRecording}
                  className="w-full py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-rose-600/20 transition"
                >
                  <Mic className="w-4 h-4" />
                  <span>แตะเพื่อเริ่มอัดเสียงเครื่องยนต์</span>
                </button>
              )}
            </div>
          </div>

          {/* Section 2: Preset Common Sound Symptoms */}
          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold text-slate-300 flex items-center justify-between px-1">
              <span>หรือเลือกเสียงอาการยอดนิยม (วิเคราะห์ทันที):</span>
              <span className="text-[10px] text-slate-500">แตะเพื่อส่งถาม AI</span>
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
