import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PhoneOff, Mic, MicOff, Volume2, Sparkles, Languages, Send, Bot, User, RefreshCw, CheckCircle2, Wrench } from 'lucide-react';
import { speechService } from '../services/speechService';
import { aiService } from '../services/aiService';
import { parseActionFromText } from '../services/garageActionEngine';
import { MOTORBOY_LOGO, RCMB_MASCOT_AVATAR } from '../assets/logo';
import { DialectMode, ActiveJob, GarageAction } from '../types';

interface VoiceCallModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeJob?: ActiveJob | null;
  onExecuteAction?: (action: GarageAction) => void;
  onLogExchange?: (userText: string, aiText: string, action?: GarageAction) => void;
  storeContext?: any;
  /** บอก AI ว่าช่างกำลังดูหน้าไหนอยู่ — เดิมโหมดโทรคุยไม่รู้บริบทจอเลย */
  screenContext?: { title?: string; focus?: string; facts?: string[] };
}

interface CallExchange {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  action?: GarageAction;
}

export const VoiceCallModal: React.FC<VoiceCallModalProps> = ({
  isOpen,
  onClose,
  activeJob,
  onExecuteAction,
  onLogExchange,
  storeContext,
  screenContext,
}) => {
  const [isCalling, setIsCalling] = useState(true);
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [dialect, setDialect] = useState<DialectMode>(speechService.getDialect());
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [callHistory, setCallHistory] = useState<CallExchange[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [pendingAction, setPendingAction] = useState<GarageAction | null>(null);

  const historyEndRef = useRef<HTMLDivElement | null>(null);
  const processingLockRef = useRef(false);

  // Execute Action helper
  const handleExecuteAction = useCallback((actionToRun: GarageAction) => {
    if (!onExecuteAction) return;

    onExecuteAction(actionToRun);
    setPendingAction(null);

    // Update action status in history
    setCallHistory((prev) =>
      prev.map((item) =>
        item.action?.id === actionToRun.id
          ? { ...item, action: { ...item.action, status: 'executed' } }
          : item
      )
    );

    const feedback = dialect === 'isan'
      ? 'จัดการให้เรียบร้อยแล้วเด้อครับลูกพี่ มีหยังให้เบิ่งต่อบ่ครับ'
      : 'ดำเนินการให้เรียบร้อยแล้วจ้าลูกพี่ มีอะไรให้หนูช่วยต่อไหมคะ';
    speechService.speak(feedback);
  }, [dialect, onExecuteAction]);

  // Process User Speech or Question to AI
  const handleProcessUserQuery = useCallback(async (queryText: string) => {
    const cleanQuery = queryText.trim();
    if (!cleanQuery || processingLockRef.current) return;

    // Check voice confirmation if there's a pending action
    const lowerQ = cleanQuery.toLowerCase();
    const isAffirmative =
      lowerQ.includes('ตกลง') ||
      lowerQ.includes('โอเค') ||
      lowerQ.includes('ยืนยัน') ||
      lowerQ.includes('เอาเลย') ||
      lowerQ.includes('เปิดเลย') ||
      lowerQ.includes('จัดไป') ||
      lowerQ.includes('แม่นแล้ว') ||
      lowerQ.includes('ตามนั้น');

    if (pendingAction && isAffirmative && pendingAction.status !== 'executed') {
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setCallHistory((prev) => [
        ...prev,
        { id: `usr-${Date.now()}`, role: 'user', text: cleanQuery, timestamp: nowTime },
      ]);
      handleExecuteAction(pendingAction);
      setTranscript('');
      return;
    }

    processingLockRef.current = true;
    setIsAiProcessing(true);
    setTranscript('');
    speechService.stopListening();
    setMicActive(false);

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Append to local call history
    setCallHistory((prev) => [
      ...prev,
      { id: `usr-${Date.now()}`, role: 'user', text: cleanQuery, timestamp: nowTime },
    ]);

    try {
      // Prepend current active vehicle and job context so short questions don't get lost
      const bikeContext = activeJob?.bikeModel
        ? `[รถที่กำลังซ่อมหน้าร้าน: ${activeJob.bikeModel}${activeJob.licensePlate ? ` ทะเบียน ${activeJob.licensePlate}` : ''}${activeJob.customerName ? ` ลูกค้า ${activeJob.customerName}` : ''}${activeJob.symptoms ? ` อาการ ${activeJob.symptoms}` : ''}] `
        : '';
      const promptToSend = `${bikeContext}${cleanQuery}`;

      // Build recent conversation history from call
      const recentHistory = callHistory.slice(-8).map((h) => ({
        role: h.role,
        content: h.text,
      }));

      // Send to AI engine (single call, no duplicate streaming requests!)
      const res = await aiService.sendMessage({
        message: promptToSend,
        history: recentHistory,
        dialect: dialect,
        storeContext: {
          ...storeContext,
          activeJob: activeJob || null,
        },
        screenContext,
      });

      const rawAnswer = res.fullText || (dialect === 'isan' ? 'รับทราบเด้อครับลูกพี่ เดี๋ยวผมเบิ่งให้' : 'รับทราบจ้าลูกพี่');
      
      // Parse any action block returned by AI
      const { cleanText, action: parsedAction } = parseActionFromText(rawAnswer);
      const spokenText = speechService.cleanTextForSpeech(cleanText || rawAnswer);

      if (parsedAction) {
        if (parsedAction.type === 'open_tool') {
          handleExecuteAction(parsedAction);
        } else {
          setPendingAction(parsedAction);
        }
      }

      // Add assistant response to call history
      setCallHistory((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          text: spokenText,
          timestamp: nowTime,
          action: parsedAction || undefined,
        },
      ]);

      // Direct log exchange to main chat session without firing a 2nd LLM request
      if (onLogExchange) {
        onLogExchange(cleanQuery, spokenText, parsedAction || undefined);
      }

      // Determine what to speak aloud
      let voiceSpeech = spokenText;
      if (parsedAction) {
        if (parsedAction.type === 'open_tool') {
          voiceSpeech += dialect === 'isan'
            ? ` ${parsedAction.title || 'เปิดเครื่องมือให้'}เรียบร้อยแล้วเด้อครับ`
            : ` ${parsedAction.title || 'เปิดเครื่องมือให้'}เรียบร้อยแล้วจ้า`;
        } else if (parsedAction.type === 'create_invoice') {
          voiceSpeech += dialect === 'isan'
            ? ' หนูเตรียมบิลให้แล้วเด้อครับ แตะยืนยันหรือเว้าว่า ตกลง ได้เลยครับ'
            : ' หนูเตรียมบิลให้แล้วจ้าลูกพี่ แตะยืนยันหรือพูดว่า ตกลง ได้เลยนะคะ';
        }
      }

      // Speak aloud in voice call
      speechService.speak(voiceSpeech);
    } catch (err: any) {
      console.warn('AI Voice call error:', err);
      const fallbackText = dialect === 'isan'
        ? 'ขออภัยเด้อครับลูกพี่ สัญญาณมีปัญหาเล็กน้อย ลองเว้าใหม่อีกทีเด้อ'
        : 'ขออภัยค่ะลูกพี่ สัญญาณขัดข้องเล็กน้อย ลองพูดใหม่อีกครั้งนะคะ';

      setCallHistory((prev) => [
        ...prev,
        { id: `ai-${Date.now()}`, role: 'assistant', text: fallbackText, timestamp: nowTime },
      ]);
      speechService.speak(fallbackText);
    } finally {
      setIsAiProcessing(false);
      processingLockRef.current = false;
    }
  }, [dialect, activeJob, callHistory, storeContext, screenContext, pendingAction, handleExecuteAction, onLogExchange]);

  // Resume listening helper
  const resumeListening = useCallback(() => {
    if (!isCalling || isMuted || processingLockRef.current || isAiSpeaking) return;

    if (!speechService.isSupported()) {
      setMicError('เบราว์เซอร์ไม่รองรับ Speech Recognition (แนะนำใช้ Google Chrome)');
      setMicActive(false);
      return;
    }

    const started = speechService.startListening(
      (text, isFinal) => {
        setTranscript(text);
        setMicActive(true);
        setMicError(null);

        // When utterance is final and not empty, send to AI
        if (isFinal && text.trim().length > 1 && !processingLockRef.current) {
          handleProcessUserQuery(text.trim());
        }
      },
      (listening) => {
        setMicActive(listening);
      }
    );

    if (!started) {
      setMicError('ไม่สามารถเปิดไมโครโฟนได้ (อาจถูกบล็อกสิทธิ์ไมค์ใน iframe)');
      setMicActive(false);
    }
  }, [isCalling, isMuted, isAiSpeaking, handleProcessUserQuery]);

  // ref ของ callback/ข้อมูลล่าสุด — กัน effect วิ่งซ้ำทุกครั้งที่ App เรนเดอร์ (ตัวฟังก์ชันเปลี่ยนทุกเรนเดอร์)
  // เดิมตอนปิดหน้าต่างอยู่ก็ยังสั่ง stopListening()/setState ทุกเรนเดอร์ของทั้งแอป
  const resumeListeningRef = useRef(resumeListening);
  resumeListeningRef.current = resumeListening;
  const activeJobRef = useRef(activeJob);
  activeJobRef.current = activeJob;

  useEffect(() => {
    // สมัครฟังสถานะเสียงเฉพาะตอนเปิดสาย — ตอนปิดไม่ต้อง setState ให้ทั้งโมดัลเรนเดอร์ฟรี
    if (!isOpen) return;
    const unsubDialect = speechService.subscribeDialect((d) => setDialect(d));
    const unsubSpeaking = speechService.subscribeSpeaking((speaking) => {
      setIsAiSpeaking(speaking);
      // When AI finishes speaking and call is still active and not muted, resume listening
      if (!speaking && isCalling && !isMuted) {
        resumeListeningRef.current();
      }
    });

    return () => {
      unsubDialect();
      unsubSpeaking();
    };
  }, [isOpen, isCalling, isMuted]);

  // Scroll to bottom of call history
  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [callHistory, isAiProcessing]);

  // เปิดหน้าต่างครั้งใหม่ = เริ่มสายใหม่เสมอ
  // เดิมพอวางสาย isCalling ค้างเป็น false พอกดโทรอีกครั้งจะเจอหน้าจอ "สายตัดแล้ว" และประวัติคุยเก่าติดมาด้วย
  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setIsCalling(true);
      setCallDuration(0);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  // Initial call setup & timer
  useEffect(() => {
    let timer: any;
    if (isOpen && isCalling) {
      try {
        // อ่านจาก ref: ถ้า AI เปิดเคส/แก้เคสกลางสาย ไม่ควรรีเซ็ตสายแล้วทักทายใหม่
        const activeJob = activeJobRef.current;
        const vehicleNote = activeJob?.bikeModel ? ` กำลังดูแลรถ ${activeJob.bikeModel} อยู่เด้อ` : '';
        const vehicleNoteCentral = activeJob?.bikeModel ? ` กำลังดูแลรถ ${activeJob.bikeModel} อยู่นะครับ` : '';
        const greeting = dialect === 'isan'
          ? `สวัสดีเด้อครับลูกพี่! น้อง Racing MotorBoy อาร์ซีเอ็มบี ผู้ช่วยช่างบอยหนองตาไก้รับสายแล้วเด้อ${vehicleNote} เว้าสู่ฟังได้เลยครับ`
          : `สวัสดีครับลูกพี่! น้อง Racing MotorBoy อาร์ซีเอ็มบี ผู้ช่วยส่วนตัวช่างบอยรับสายแล้วครับ${vehicleNoteCentral} มีปัญหาเรื่องรถอะไรปรึกษาผมได้เลยครับ`;
        
        setCallHistory([{
          id: `greet-${Date.now()}`,
          role: 'assistant',
          text: greeting,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);

        speechService.speak(greeting);
      } catch (e) {
        console.warn('Speech synthesis autoplay blocked:', e);
      }
      timer = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setCallDuration(0);
      setMicActive(false);
      setMicError(null);
      setTranscript('');
      setCallHistory([]);
      setIsAiProcessing(false);
      setIsAiSpeaking(false);
      setPendingAction(null);
    }
    return () => clearInterval(timer);
  }, [isOpen, isCalling, dialect]);

  // Start listening when call opens and user is not muted and AI is not speaking
  useEffect(() => {
    // ปิดอยู่ = ไม่แตะไมค์เลย (ไม่งั้นไปตัดไมค์ของปุ่มวอล์กกี้ทอล์กกี้/โหมดมือเลอะ)
    if (!isOpen) return;
    if (isCalling && !isMuted && !isAiSpeaking && !isAiProcessing) {
      resumeListeningRef.current();
    } else {
      speechService.stopListening();
      setMicActive(false);
    }
    return () => {
      speechService.stopListening();
    };
  }, [isOpen, isCalling, isMuted, isAiSpeaking, isAiProcessing]);

  if (!isOpen) return null;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleEndCall = () => {
    speechService.stopSpeaking();
    speechService.stopListening();
    setIsCalling(false);
    onClose();
  };

  const handleToggleDialect = () => {
    const next: DialectMode = dialect === 'isan' ? 'central' : 'isan';
    speechService.setDialect(next);
    setDialect(next);
    if (next === 'isan') {
      speechService.speak('เปลี่ยนเป็นภาษาอีสานแล้วเด้อครับลูกพี่');
    } else {
      speechService.speak('เปลี่ยนเป็นภาษาไทยกลางเรียบร้อยแล้วจ้า');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualInput.trim()) {
      const q = manualInput.trim();
      setManualInput('');
      handleProcessUserQuery(q);
    }
  };

  const quickQuestionsIsan = [
    activeJob?.bikeModel
      ? `${activeJob.bikeModel} สเปกระยะห่างวาล์วกับแรงขันน็อตฝาสูบเท่าใด`
      : 'Wave 110i ไฟกระพริบ 7 เทือ เซนเซอร์ตัวใดเสีย ตรวจเช็คจังได๋',
    'PCX 160 ออกตัวสั่นกระตุก แคร้งสายพานมีเสียงหอน แก้จังได๋ลูกพี่',
    'วิธีตั้งระยะห่างวาล์ว Grand Filano หมุนมาร์คจานไฟหม่องใด',
    'ออกบิลคิดเงินเคสนี้ให้แน',
  ];

  const quickQuestionsCentral = [
    activeJob?.bikeModel
      ? `${activeJob.bikeModel} ขอสเปกระยะวาล์วและแรงขันน็อตมาตรฐาน`
      : 'Honda Wave 110i ไฟกระพริบ 7 ครั้ง เช็คเซนเซอร์อุณหภูมิและสายไฟ',
    'Honda PCX 160 ออกตัวสั่นกระตุก ชุดคลัตช์หลังหรือสายพานเสื่อมสภาพ',
    'วิธีตั้งระยะห่างวาล์ว Yamaha Grand Filano พร้อมตำแหน่งมาร์ค',
    'ออกบิลประเมินราคาและค่าแรงเคสปัจจุบัน',
  ];

  const questions = dialect === 'isan' ? quickQuestionsIsan : quickQuestionsCentral;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md">
      <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-3xl w-full max-w-md p-5 sm:p-6 flex flex-col items-center text-center shadow-2xl space-y-4 max-h-[92dvh] overflow-hidden">
        {/* Header Avatar & Call Info */}
        <div className="flex flex-col items-center space-y-2 shrink-0">
          <div className="relative">
            <div className={`w-20 h-20 rounded-2xl bg-gradient-to-tr from-amber-500 via-red-500 to-amber-600 p-1 shadow-xl shadow-amber-500/20 overflow-hidden ${isAiSpeaking ? 'scale-105 ring-4 ring-amber-400 animate-pulse' : ''}`}>
              <img
                src={RCMB_MASCOT_AVATAR}
                alt="Racing MotorBoy (RCMB)"
                className="w-full h-full rounded-xl object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            <span
              className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full ring-4 ring-slate-900 ${
                isAiSpeaking
                  ? 'bg-amber-400 animate-ping'
                  : isAiProcessing
                  ? 'bg-sky-400 animate-pulse'
                  : micActive
                  ? 'bg-emerald-500 animate-ping'
                  : 'bg-amber-500'
              }`}
            />
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-1.5">
              <h3 className="font-bold text-base text-white">น้อง Racing MotorBoy</h3>
              <span className="text-[10px] px-1.5 py-px rounded bg-red-600/30 text-red-400 font-mono font-bold">RCMB</span>
            </div>
            <p className="text-[11px] text-amber-400 font-mono">Face ID: MB-33-MASTER-001 • Turbo Live Voice</p>
            {activeJob && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-800/80 border border-amber-500/30 text-[10px] text-amber-300 font-medium">
                <Wrench className="w-3 h-3 text-amber-400" />
                <span>รถปัจจุบัน: {activeJob.bikeModel} {activeJob.licensePlate ? `(${activeJob.licensePlate})` : ''}</span>
              </div>
            )}
            <p className="text-xs font-mono text-slate-400">{formatTime(callDuration)}</p>
          </div>

          {/* Dialect Toggle */}
          <button
            onClick={handleToggleDialect}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer shadow-md mx-auto ${
              dialect === 'isan'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 ring-1 ring-amber-500/30'
                : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{dialect === 'isan' ? '🌾 ภาษาอีสาน (หนองตาไก้)' : '🇹🇭 ภาษาไทยกลาง'}</span>
          </button>
        </div>

        {/* Live Call Status Indicator */}
        <div className="w-full py-2 px-3 rounded-2xl bg-slate-950/80 border border-slate-800 shrink-0">
          <div className="flex items-center justify-center gap-2 text-xs font-bold">
            {isAiSpeaking ? (
              <span className="text-amber-300 flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 animate-bounce text-amber-400" />
                <span>Racing MotorBoy กำลังตอบด้วยเสียง...</span>
              </span>
            ) : isAiProcessing ? (
              <span className="text-sky-300 flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                <span>Racing MotorBoy กำลังวิเคราะห์ข้อมูล...</span>
              </span>
            ) : micActive ? (
              <span className="text-emerald-400 flex items-center gap-1.5">
                <Mic className="w-4 h-4 animate-pulse" />
                <span>กำลังฟังเสียงท่านอยู่ (พูดได้เลยครับ)...</span>
              </span>
            ) : isMuted ? (
              <span className="text-rose-400 flex items-center gap-1.5">
                <MicOff className="w-4 h-4" />
                <span>ปิดไมค์อยู่ (แตะเปิดไมค์ด้านล่างเพื่อคุย)</span>
              </span>
            ) : (
              <span className="text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>พร้อมสนทนา • แตะคำถามด่วนหรือพูดได้เลย</span>
              </span>
            )}
          </div>

          {/* Sound wave visualizer */}
          <div className="flex justify-center items-center gap-1 h-5 mt-1">
            <span className={`w-1 rounded-full ${isAiSpeaking ? 'bg-amber-400 h-4 animate-pulse' : micActive ? 'bg-emerald-400 h-3 animate-pulse' : 'bg-slate-700 h-1.5'}`} />
            <span className={`w-1 rounded-full ${isAiSpeaking ? 'bg-amber-400 h-6 animate-pulse' : micActive ? 'bg-emerald-400 h-5 animate-pulse' : 'bg-slate-700 h-1.5'}`} />
            <span className={`w-1 rounded-full ${isAiSpeaking ? 'bg-amber-400 h-3 animate-pulse' : micActive ? 'bg-emerald-400 h-2 animate-pulse' : 'bg-slate-700 h-1.5'}`} />
            <span className={`w-1 rounded-full ${isAiSpeaking ? 'bg-amber-400 h-5 animate-pulse' : micActive ? 'bg-emerald-400 h-4 animate-pulse' : 'bg-slate-700 h-1.5'}`} />
            <span className={`w-1 rounded-full ${isAiSpeaking ? 'bg-amber-400 h-2 animate-pulse' : micActive ? 'bg-emerald-400 h-1.5 animate-pulse' : 'bg-slate-700 h-1.5'}`} />
          </div>

          {/* Real-time utterance preview */}
          {transcript && (
            <p className="text-xs text-amber-200 bg-amber-950/40 border border-amber-500/30 p-2 rounded-xl italic mt-2 line-clamp-2">
              "{transcript}"
            </p>
          )}

          {micError && (
            <div className="mt-2 p-2 rounded-xl bg-amber-950/40 border border-amber-500/30 text-[11px] text-amber-300 text-left">
              <p>⚠️ {micError}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                💡 ท่านสามารถพิมพ์ข้อความหรือแตะคำถามด่วนด้านล่างเพื่อคุยด้วยเสียงได้ทันทีครับ
              </p>
            </div>
          )}
        </div>

        {/* Scrollable Dialogue History */}
        <div className="w-full flex-1 overflow-y-auto space-y-2.5 p-3 bg-slate-950/60 rounded-2xl border border-slate-800 text-left max-h-52 min-h-32">
          {callHistory.map((item) => (
            <div
              key={item.id}
              className={`flex items-start gap-2 ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {item.role === 'assistant' && (
                <div className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-3.5 h-3.5" />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-2xl p-2.5 text-xs ${
                  item.role === 'user'
                    ? 'bg-amber-500/20 text-amber-100 border border-amber-500/40 rounded-tr-xs'
                    : 'bg-slate-900 text-slate-200 border border-slate-800 rounded-tl-xs'
                }`}
              >
                <p className="leading-relaxed whitespace-pre-wrap">{item.text}</p>

                {/* Inline Action Card */}
                {item.action && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950 border border-amber-500/40 space-y-2">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-amber-300">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        {item.action.title || 'คำสั่งสั่งการร้าน'}
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                        item.action.status === 'executed'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}>
                        {item.action.status === 'executed' ? '✅ ทำแล้ว' : '⏳ รอยืนยัน'}
                      </span>
                    </div>

                    {item.action.summary && (
                      <p className="text-[10px] text-slate-300 leading-snug">
                        {item.action.summary}
                      </p>
                    )}

                    {item.action.status !== 'executed' && onExecuteAction && (
                      <button
                        onClick={() => handleExecuteAction(item.action!)}
                        className="w-full py-1.5 px-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition shadow-sm"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>ยืนยันทำทันที (หรือพูด "ตกลง")</span>
                      </button>
                    )}
                  </div>
                )}

                <span className="text-[9px] text-slate-500 mt-1 block text-right">{item.timestamp}</span>
              </div>
              {item.role === 'user' && (
                <div className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          ))}
          {isAiProcessing && (
            <div className="flex items-center gap-2 text-xs text-amber-400 animate-pulse">
              <Bot className="w-4 h-4" />
              <span>Racing MotorBoy กำลังคิดและหาคำตอบ...</span>
            </div>
          )}
          <div ref={historyEndRef} />
        </div>

        {/* Quick Topics Pills */}
        <div className="w-full space-y-1 text-left shrink-0">
          <div className="text-[10px] font-bold text-slate-400 px-1 flex items-center justify-between">
            <span>{dialect === 'isan' ? 'แตะหัวข้อเพื่อถามทันที:' : 'คำถามด่วน (แตะคุยเสียง):'}</span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {questions.map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleProcessUserQuery(q)}
                className="px-2.5 py-1 text-[11px] rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 text-slate-300 hover:text-amber-300 transition whitespace-nowrap cursor-pointer shrink-0"
              >
                💬 {q.slice(0, 34)}...
              </button>
            ))}
          </div>
        </div>

        {/* Fallback Manual Text Input in Call */}
        <form onSubmit={handleManualSubmit} className="w-full flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="หรือพิมพ์คำถามในสายที่นี่..."
            className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-slate-950 border border-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-amber-500/60"
          />
          <button
            type="submit"
            disabled={!manualInput.trim() || isAiProcessing}
            className="p-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold cursor-pointer transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        {/* Bottom Call Controls */}
        <div className="flex items-center justify-center gap-6 pt-1 shrink-0">
          <button
            onClick={() => setIsMuted(!isMuted)}
            className={`p-3.5 rounded-full border transition cursor-pointer ${
              isMuted
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title={isMuted ? 'เปิดไมโครโฟน' : 'ปิดเสียงไมค์'}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            onClick={handleEndCall}
            className="p-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/30 transition cursor-pointer hover:scale-105"
            title="วางสาย"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
        </div>
      </div>
    </div>
  );
};
