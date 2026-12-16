import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Mic,
  MicOff,
  PhoneCall,
  Volume2,
  Sparkles,
  NotebookPen,
  Wrench,
  Layers,
  Zap,
  Receipt,
  Package,
  Languages,
  CheckCircle2,
  RefreshCw,
  Bot
} from 'lucide-react';
import { speechService } from '../services/speechService';
import { matchVoiceCommand } from '../lib/voiceEngine';
import { loadAIService } from '../services/aiServiceLoader';
import { analyzeVoiceForAI } from '../services/voiceTranslationBridge';
import { createPendingOpenToolAction, parseActionFromText } from '../services/garageActionEngine';
import { ActiveJob, GarageAction, DialectMode } from '../types';
import type { OfflineCtx } from '../lib/offlineIsanAi';

interface HandsFreeDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenVoiceCall: () => void;
  onOpenNotebook: () => void;
  activeJob?: ActiveJob | null;
  onExecuteAction?: (action: GarageAction) => void;
  onLogExchange?: (userText: string, aiText: string, action?: GarageAction) => void;
  onOpenTool?: (toolName: string) => void;
  storeContext?: any;
  offlineContext?: OfflineCtx;
  isOnline?: boolean;
  /** บอก AI ว่าช่างกำลังดูหน้าไหนอยู่ (ระบบเดียวกับมาสคอต: id/title/focus/facts) */
  screenContext?: { id: string; title: string; focus: string; facts: string[] } | null;
}

export const HandsFreeDashboardModal: React.FC<HandsFreeDashboardModalProps> = ({
  isOpen,
  onClose,
  onOpenVoiceCall,
  onOpenNotebook,
  activeJob,
  onExecuteAction,
  onLogExchange,
  onOpenTool,
  storeContext,
  offlineContext,
  isOnline,
  screenContext,
}) => {
  const [isListening, setIsListening] = useState(false);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [dialect, setDialect] = useState<DialectMode>(speechService.getDialect());
  const [micError, setMicError] = useState<string | null>(null);
  const [aiAnswer, setAiAnswer] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<GarageAction | null>(null);

  const [micMode, setMicMode] = useState<'continuous' | 'push_to_talk'>(() => {
    try {
      return localStorage.getItem('motorboy:handsfree_mic_mode') === 'push_to_talk' ? 'push_to_talk' : 'continuous';
    } catch {
      return 'continuous';
    }
  });
  const [isPttHolding, setIsPttHolding] = useState(false);

  const processingLockRef = useRef(false);
  const listeningActiveRef = useRef(false);
  const isAiSpeakingRef = useRef(isAiSpeaking);
  isAiSpeakingRef.current = isAiSpeaking;
  const dialectRef = useRef(dialect);
  dialectRef.current = dialect;
  const micModeRef = useRef(micMode);
  micModeRef.current = micMode;
  const pttActiveRef = useRef(false);
  const pttSubmittedRef = useRef(false);
  const pttFlushTimerRef = useRef<any>(null);

  // Execute Action Helper
  const handleExecuteAction = useCallback((actionToRun: GarageAction) => {
    if (!onExecuteAction) return;

    onExecuteAction(actionToRun);
    setPendingAction(null);

    const feedback = dialect === 'isan'
      ? 'จัดการให้เรียบร้อยแล้วเด้อครับลูกพี่ มีหยังให้เบิ่งต่อบ่ครับ'
      : 'ดำเนินการให้เรียบร้อยแล้วจ้าลูกพี่ มีอะไรให้หนูช่วยต่อไหมคะ';
    speechService.speak(feedback, `hf-act-${Date.now()}`);
  }, [dialect, onExecuteAction]);

  // Handle spoken command via silent background phonetic/pinyin bridge (show result only in UI)
  const handleProcessCommand = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text || processingLockRef.current) return;

    // Silent background normalization & phonetic pinyin analysis (never displayed in UI)
    const voiceCtx = analyzeVoiceForAI(text, 'hands-free');
    const lowerCombined = `${text} ${voiceCtx.normalizedText}`.toLowerCase();

    // 1. Check Voice Confirmation for Pending Action
    const isAffirmative =
      lowerCombined.includes('ตกลง') ||
      lowerCombined.includes('โอเค') ||
      lowerCombined.includes('ยืนยัน') ||
      lowerCombined.includes('เอาเลย') ||
      lowerCombined.includes('เปิดเลย') ||
      lowerCombined.includes('จัดไป') ||
      lowerCombined.includes('แม่นแล้ว') ||
      lowerCombined.includes('ตามนั้น');

    if (pendingAction && isAffirmative && pendingAction.status !== 'executed') {
      handleExecuteAction(pendingAction);
      return;
    }

    // If user explicitly asks to close hands-free mode
    if (
      lowerCombined.includes('ปิดโหมดมือเลอะ') ||
      lowerCombined.includes('ปิดหน้านี้') ||
      lowerCombined.includes('พอแล้ว') ||
      text === 'ออก'
    ) {
      speechService.speak('ปิดโหมดมือเลอะแล้วจ้า', `hf-close-${Date.now()}`);
      onClose();
      return;
    }

    // ===== ทางด่วนคำสั่งระบบ (voiceEngine): คำสั่งเปิดเครื่องมือไม่ต้องเรียก AI แต่ต้องยืนยันก่อน =====
    // คำสั่งทวนซ้ำ/วางสายทำได้ทันที; การเปิดเครื่องมือยังสร้าง action card รอช่างยืนยันเสมอ
    const cmd = matchVoiceCommand(text);
    if (cmd) {
      if (cmd.intent === 'repeat_last') {
        speechService.speak(aiAnswer || 'ยังไม่มีประโยคก่อนหน้าให้ทวนจ้า', `hf-repeat-${Date.now()}`);
        return;
      }
      if (cmd.intent === 'stop_listening') {
        speechService.speak('ปิดโหมดมือเลอะแล้วจ้า', `hf-close-${Date.now()}`);
        onClose();
        return;
      }
      if (cmd.tool && onExecuteAction) {
        const action = createPendingOpenToolAction(
          cmd.tool,
          `คำสั่งเสียง "${cmd.matched}" — เปิดหลังจากลูกพี่ยืนยันเท่านั้น; ตอนนี้ยังไม่เปิด`,
        );
        if (action) {
          const confirmText = dialect === 'isan'
            ? `ได้ยิน "${cmd.matched}" — น้องเตรียมการ์ดยืนยันไว้แล้วเด้อ กดปุ่มหรือพูดว่า "ตกลง" ก่อน น้องจึงสิเปิดให้`
            : `ได้ยิน "${cmd.matched}" — เตรียมการ์ดยืนยันไว้แล้วจ้า กดปุ่มหรือพูดว่า "ตกลง" ก่อนจึงจะเปิดให้นะคะ`;
          setPendingAction(action);
          setAiAnswer(confirmText);
          speechService.speak(confirmText, `hf-cmd-${Date.now()}`);
          onLogExchange?.(text, confirmText, action);
          return;
        }
      }
    }

    // 2. Pure AI Autonomous Mechanics Analysis with hidden voicePhoneticContext
    processingLockRef.current = true;
    setIsAiProcessing(true);
    speechService.stopListening('hands-free');

    try {
      const bikeContext = activeJob?.bikeModel
        ? `[ช่างกำลังซ่อมหน้าร้าน: รถ ${activeJob.bikeModel}${activeJob.licensePlate ? ` ทะเบียน ${activeJob.licensePlate}` : ''}${activeJob.symptoms ? ` อาการ ${activeJob.symptoms}` : ''}] `
        : '';
      const promptToSend = `${bikeContext}${voiceCtx.normalizedText}`;

      const aiService = await loadAIService();
      const res = await aiService.sendMessage({
        message: promptToSend,
        dialect: dialect,
        conciseVoiceMode: true,
        voicePhoneticContext: voiceCtx,
        storeContext: {
          ...storeContext,
          activeJob: activeJob || null,
        },
        offlineContext,
        isOnline,
        screenContext,
      });

      const rawAnswer = res.fullText || (dialect === 'isan' ? 'รับทราบเด้อครับลูกพี่' : 'รับทราบจ้าลูกพี่');
      const { cleanText, action: parsedAction } = parseActionFromText(rawAnswer);
      const spokenText = speechService.cleanTextForSpeech(cleanText || rawAnswer);

      setAiAnswer(cleanText || rawAnswer);

      if (parsedAction) {
        // ไม่ auto-run แม้แต่ open_tool — ทุก action รอช่างพูดว่าตกลง/กดปุ่มยืนยันบนการ์ด
        // (นโยบายเดียวกับแชทหลัก: Zero Auto-Execution กันเปิดหน้าต่างผิดจังหวะตอนมือเลอะ)
        setPendingAction(parsedAction);
      }

      // Log clean exchange to main chat session (without raw pinyin tags)
      if (onLogExchange) {
        onLogExchange(voiceCtx.normalizedText, spokenText, parsedAction || undefined);
      }

      // Voice output
      let voiceSpeech = spokenText;
      if (parsedAction) {
        if (parsedAction.type === 'open_tool') {
          voiceSpeech += dialect === 'isan'
            ? ` น้องสิเปิด${parsedAction.title ? ` ${parsedAction.title}` : 'เครื่องมือ'}ให้เด้อครับ เว้าว่า ตกลง หรือแตะปุ่มยืนยันก่อนเด้อ`
            : ` น้อง Racing MotorBoy จะเปิด${parsedAction.title ? ` ${parsedAction.title}` : 'เครื่องมือ'}ให้ครับลูกพี่ พูดว่า ตกลง หรือแตะปุ่มยืนยันก่อนนะครับ`;
        } else if (parsedAction.type === 'create_invoice') {
          voiceSpeech += dialect === 'isan'
            ? ' น้อง Racing MotorBoy เตรียมบิลให้แล้วเด้อครับ แตะยืนยันหรือเว้าว่า ตกลง ได้เลยครับ'
            : ' น้อง Racing MotorBoy เตรียมบิลให้แล้วครับลูกพี่ แตะยืนยันหรือพูดว่า ตกลง ได้เลยครับ';
        }
      }

      speechService.speak(voiceSpeech, `hf-reply-${Date.now()}`);
    } catch (err) {
      console.warn('Hands-free AI query error:', err);
      const fallback = dialect === 'isan'
        ? 'ขออภัยเด้อครับ สัญญาณมีปัญหา ลองเว้าใหม่อีกเทื่อเด้อ'
        : 'ขออภัยค่ะ สัญญาณขัดข้อง ลองพูดใหม่อีกครั้งนะคะ';
      setAiAnswer(fallback);
      speechService.speak(fallback, `hf-err-${Date.now()}`);
    } finally {
      setIsAiProcessing(false);
      processingLockRef.current = false;
    }
  }, [dialect, activeJob, storeContext, screenContext, pendingAction, handleExecuteAction, onClose, onLogExchange]);

  // Continuous listening trigger
  const resumeListening = useCallback(() => {
    if (
      !isOpen ||
      !listeningActiveRef.current ||
      processingLockRef.current ||
      isAiSpeakingRef.current ||
      speechService.isSpeakingOrQueued()
    ) {
      return;
    }

    if (!speechService.isSupported()) {
      listeningActiveRef.current = false;
      setMicError('เบราว์เซอร์นี้ยังไม่รองรับการฟังเสียง — อัปเดตเบราว์เซอร์หรือ Android System WebView แล้วลองใหม่');
      setIsListening(false);
      return;
    }

    let startErrorMessage: string | null = null;
    const started = speechService.startListening(
      (text, isFinal) => {
        setMicError(null);

        if (isFinal && text.trim().length > 1 && !processingLockRef.current) {
          handleProcessCommand(text.trim());
        }
      },
      (active) => {
        setIsListening(active);
      },
      {
        continuous: true,
        owner: 'hands-free',
        onError: (message) => {
          // หยุด auto-resume หลังสิทธิ์ถูกปฏิเสธ; แตะไมค์ใหม่ได้หลังแก้การตั้งค่า
          startErrorMessage = message;
          listeningActiveRef.current = false;
          pttActiveRef.current = false;
          setIsPttHolding(false);
          setIsListening(false);
          setMicError(message);
        },
      }
    );

    if (!started) {
      listeningActiveRef.current = false;
      setMicError(startErrorMessage || 'เริ่มฟังเสียงไม่ได้ — ปิดการอัดเสียง/แอปอื่นที่ใช้ไมค์ แล้วตรวจสิทธิ์เว็บไซต์/Android ก่อนลองใหม่');
      setIsListening(false);
    }
  }, [isOpen, handleProcessCommand]);

  // เก็บ resumeListening ตัวล่าสุดไว้ใน ref — ตัวฟังก์ชันเปลี่ยนทุกครั้งที่ App เรนเดอร์ (props ไม่คงที่)
  const resumeListeningRef = useRef(resumeListening);
  resumeListeningRef.current = resumeListening;

  // Push-to-Talk handlers (knuckle-friendly hold + release flush)
  const handlePttStart = useCallback(() => {
    if (!isOpen || micModeRef.current !== 'push_to_talk' || pttActiveRef.current || processingLockRef.current) return;
    if (!speechService.isSupported()) {
      setMicError('เบราว์เซอร์นี้ยังไม่รองรับการฟังเสียง — อัปเดตเบราว์เซอร์หรือ Android System WebView แล้วลองใหม่');
      return;
    }

    speechService.primeSpeech();
    speechService.stopSpeaking();
    if (pttFlushTimerRef.current) {
      clearTimeout(pttFlushTimerRef.current);
      pttFlushTimerRef.current = null;
    }

    pttActiveRef.current = true;
    pttSubmittedRef.current = false;
    listeningActiveRef.current = false;
    setIsPttHolding(true);
    setMicError(null);

    let startErrorMessage: string | null = null;
    const started = speechService.startListening(
      (text, isFinal) => {
        setMicError(null);
        if (isFinal && text.trim().length > 1 && !pttSubmittedRef.current && !processingLockRef.current) {
          pttSubmittedRef.current = true;
          if (pttFlushTimerRef.current) {
            clearTimeout(pttFlushTimerRef.current);
            pttFlushTimerRef.current = null;
          }
          pttActiveRef.current = false;
          setIsPttHolding(false);
          handleProcessCommand(text.trim());
        }
      },
      (active) => {
        setIsListening(active);
      },
      {
        continuous: true,
        owner: 'hands-free',
        onError: (message) => {
          startErrorMessage = message;
          pttActiveRef.current = false;
          setIsPttHolding(false);
          setIsListening(false);
          setMicError(message);
        },
      }
    );

    if (!started) {
      pttActiveRef.current = false;
      setIsPttHolding(false);
      setIsListening(false);
      setMicError(startErrorMessage || 'เริ่มฟังเสียงไม่ได้ — ปิดการอัดเสียง/แอปอื่นที่ใช้ไมค์ แล้วตรวจสิทธิ์เว็บไซต์/Android ก่อนลองอีกครั้ง');
    }
  }, [isOpen, handleProcessCommand]);

  const handlePttEnd = useCallback(() => {
    if (!pttActiveRef.current) return;
    pttActiveRef.current = false;
    setIsPttHolding(false);
    // Flush the final remote-transcribed clip after the finger lifts; abort would discard it.
    speechService.stopListening('hands-free', { flush: true });

    if (pttFlushTimerRef.current) clearTimeout(pttFlushTimerRef.current);
    pttFlushTimerRef.current = setTimeout(() => {
      pttFlushTimerRef.current = null;
      if (pttSubmittedRef.current || processingLockRef.current) return;
      const pending = speechService.consumeLatestTranscript();
      if (pending.length > 1) {
        pttSubmittedRef.current = true;
        handleProcessCommand(pending);
      }
    }, 180);
  }, [handleProcessCommand]);

  // Toggle mic mode (continuous <-> push_to_talk)
  const handleToggleMicMode = () => {
    speechService.primeSpeech();
    const nextMode: 'continuous' | 'push_to_talk' = micMode === 'continuous' ? 'push_to_talk' : 'continuous';
    setMicMode(nextMode);
    micModeRef.current = nextMode;
    try {
      localStorage.setItem('motorboy:handsfree_mic_mode', nextMode);
    } catch {
      // ignore
    }

    if (nextMode === 'push_to_talk') {
      listeningActiveRef.current = false;
      pttActiveRef.current = false;
      setIsPttHolding(false);
      speechService.stopListening('hands-free');
      setIsListening(false);
      const msg = dialect === 'isan'
        ? 'เปลี่ยนเป็นโหมดกดค้างเพื่อพูดแล้วเด้อครับ เวลากดปุ่มใหญ่แล้วค่อยเว้า'
        : 'เปลี่ยนเป็นโหมดกดค้างเพื่อพูดแล้วค่ะ กดค้างแล้วค่อยพูดได้เลย';
      speechService.speak(msg, `hf-mode-${Date.now()}`);
    } else {
      // เริ่ม SpeechRecognition จากการแตะนี้เลย; อย่ารอเสียงยืนยันจบแล้วค่อยขอไมค์แบบ async
      listeningActiveRef.current = true;
      setMicError(null);
      speechService.stopSpeaking();
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
      resumeListeningRef.current();
    }
  };

  // Toggle listening button
  const toggleListening = () => {
    if (micMode === 'push_to_talk') {
      setMicError(null);
      speechService.primeSpeech();
      return;
    }
    speechService.primeSpeech();
    if (listeningActiveRef.current) {
      listeningActiveRef.current = false;
      speechService.stopListening('hands-free');
      setIsListening(false);
    } else {
      // ขอใช้ไมค์ใน click handler โดยตรง เพื่อให้ Chrome/PWA ใช้ user gesture ได้
      listeningActiveRef.current = true;
      setMicError(null);
      speechService.stopSpeaking();
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
      resumeListeningRef.current();
    }
  };

  // Dialect toggle
  const handleToggleDialect = () => {
    speechService.primeSpeech();
    const nextDialect: DialectMode = dialect === 'isan' ? 'central' : 'isan';
    speechService.setDialect(nextDialect);
    setDialect(nextDialect);
    const msg = nextDialect === 'isan'
      ? 'เปลี่ยนเป็นภาษาอีสานแล้วเด้อครับ'
      : 'เปลี่ยนเป็นภาษาไทยกลางแล้วจ้า';
    speechService.speak(msg, `hf-dialect-${Date.now()}`);
  };

  // Subscribe to speech service events
  useEffect(() => {
    if (!isOpen) return;
    const unsubDialect = speechService.subscribeDialect((d) => setDialect(d));
    const unsubSpeaking = speechService.subscribeSpeaking((speaking) => {
      isAiSpeakingRef.current = speaking;
      setIsAiSpeaking(speaking);
      // Automatically resume continuous listening ONLY in continuous mode
      if (
        !speaking &&
        micModeRef.current === 'continuous' &&
        listeningActiveRef.current &&
        isOpen &&
        !processingLockRef.current
      ) {
        resumeListeningRef.current();
      }
    });

    return () => {
      unsubDialect();
      unsubSpeaking();
    };
  }, [isOpen]);

  // Spacebar hold support in Push-to-Talk mode
  useEffect(() => {
    if (!isOpen || micMode !== 'push_to_talk') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      handlePttStart();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      handlePttEnd();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isOpen, micMode, handlePttStart, handlePttEnd]);

  // Setup on modal open (do not re-run/wipe state when dialect toggles mid-session)
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      // ไม่เปิดไมค์เองหลัง modal/TTS async — ให้ผู้ใช้แตะปุ่มเพื่อเริ่มใน user gesture โดยตรง
      listeningActiveRef.current = false;
      pttActiveRef.current = false;
      setIsPttHolding(false);
      setMicError(null);
      setAiAnswer('');
      setPendingAction(null);
      speechService.primeSpeech();
      const initialGreeting =
        micModeRef.current === 'push_to_talk'
          ? dialectRef.current === 'isan'
            ? 'โหมดช่างมือเลอะแบบกดค้างพร้อมแล้วเด้อ กดปุ่มค้างไว้แล้วค่อยเว้าครับ'
            : 'โหมดช่างมือเลอะแบบกดค้างพร้อมแล้วค่ะ กดปุ่มค้างไว้แล้วค่อยพูดนะคะ'
          : dialectRef.current === 'isan'
          ? 'โหมดช่างมือเลอะพร้อมแล้วเด้อ แตะปุ่มไมค์เพื่อเริ่มฟังครับ'
          : 'โหมดช่างมือเลอะพร้อมแล้วจ้า แตะปุ่มไมค์เพื่อเริ่มฟังนะคะ';
      speechService.speak(initialGreeting, `hf-init-${Date.now()}`);
    } else if (!isOpen && wasOpenRef.current) {
      // เพิ่งปิดหน้าต่างนี้เท่านั้นถึงหยุดไมค์/เสียง — ไม่ไปยุ่งกับเสียงของหน้าอื่นตอนที่ไม่เคยเปิด
      wasOpenRef.current = false;
      listeningActiveRef.current = false;
      pttActiveRef.current = false;
      setIsPttHolding(false);
      if (pttFlushTimerRef.current) {
        clearTimeout(pttFlushTimerRef.current);
        pttFlushTimerRef.current = null;
      }
      speechService.stopListening('hands-free');
      speechService.stopSpeaking();
      setIsListening(false);
      setAiAnswer('');
      setPendingAction(null);
    }
    return () => {
      if (wasOpenRef.current) speechService.stopListening('hands-free');
      if (pttFlushTimerRef.current) {
        clearTimeout(pttFlushTimerRef.current);
        pttFlushTimerRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/90 backdrop-blur-lg select-none">
      <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border-2 border-slate-700 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95dvh]">
        {/* Top Header Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/40">
              <Mic className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-white tracking-wide">
                  โหมดช่างมือเลอะ (Hands-Free Voice)
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold">
                  เสียงนำทาง 100%
                </span>
              </div>
              <p className="text-xs text-slate-400">
                สั่งงานด้วยเสียง ชัดถ้อยชัดคำ ไม่ต้องแตะหน้าจอ ตัวหนังสือขนาดใหญ่
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Mic Mode Switch (Continuous vs Push-to-Talk) */}
            <button
              type="button"
              onClick={handleToggleMicMode}
              title="สลับระหว่างโหมดฟังต่อเนื่องกับกดค้างเพื่อพูด (ลดเสียงแทรกในอู่)"
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                micMode === 'push_to_talk'
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{micMode === 'push_to_talk' ? 'กดค้างเพื่อพูด (PTT)' : 'โหมดฟังต่อเนื่อง'}</span>
            </button>

            {/* Dialect Switch */}
            <button
              onClick={handleToggleDialect}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-amber-300 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Languages className="w-4 h-4" />
              <span>{dialect === 'isan' ? '🌾 ภาษาอีสาน' : '🇹🇭 ภาษาไทยกลาง'}</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title="ปิดโหมดมือเลอะ"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Active Vehicle Badge */}
        {activeJob && (
          <div className="px-5 py-2.5 bg-amber-950/40 border-b border-amber-500/30 flex items-center justify-between text-xs font-bold text-amber-300">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-amber-400" />
              <span>
                กำลังดูเคส: <strong className="text-white">{activeJob.bikeModel}</strong> {activeJob.licensePlate ? `(${activeJob.licensePlate})` : ''}
              </span>
            </div>
            {activeJob.symptoms && (
              <span className="text-amber-200/80 font-normal truncate max-w-xs">
                อาการ: {activeJob.symptoms}
              </span>
            )}
          </div>
        )}

        {/* Main Content Area */}
        <div className="p-5 sm:p-6 flex-1 overflow-y-auto space-y-5 flex flex-col items-center text-center">
          {/* Giant Mic Center Orb / Push-to-Talk Hold Target */}
          <div className="relative my-2 flex flex-col items-center gap-3 w-full">
            {micMode === 'push_to_talk' ? (
              <button
                type="button"
                onPointerDown={handlePttStart}
                onPointerUp={handlePttEnd}
                onPointerLeave={handlePttEnd}
                onPointerCancel={handlePttEnd}
                aria-label="กดค้างเพื่อพูด (หรือกดปุ่ม Spacebar ค้าง)"
                className={`w-full max-w-md min-h-[72px] px-6 py-4 rounded-2xl border-2 flex items-center justify-center gap-3 transition-all duration-150 cursor-pointer shadow-2xl touch-none ${
                  isAiSpeaking
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : isAiProcessing
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : isPttHolding || isListening
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 scale-[0.99] ring-4 ring-emerald-500/25'
                    : 'bg-slate-800 hover:bg-slate-700 border-amber-500/50 text-white'
                }`}
              >
                {isAiProcessing ? (
                  <>
                    <RefreshCw className="w-7 h-7 animate-spin text-sky-300 shrink-0" />
                    <span className="text-base font-black text-sky-200">กำลังวิเคราะห์คำสั่ง...</span>
                  </>
                ) : isPttHolding || isListening ? (
                  <>
                    <Mic className="w-7 h-7 text-emerald-300 shrink-0" />
                    <span className="text-base font-black text-emerald-200">กำลังฟัง... ปล่อยมือเพื่อส่งให้ AI</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-7 h-7 text-amber-400 shrink-0" />
                    <div className="text-left">
                      <div className="text-base font-black text-white">กดค้างเพื่อพูด (หรือกด Space ค้าง)</div>
                      <div className="text-[11px] text-slate-300">กันเสียงปั๊มลม/เร่งเครื่องแทรก — ปล่อยปุ๊บส่ง AI ทันที</div>
                    </div>
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={toggleListening}
                className={`w-32 h-32 sm:w-36 sm:h-36 rounded-full border-4 flex flex-col items-center justify-center transition-all duration-300 cursor-pointer shadow-2xl relative ${
                  isAiSpeaking
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300 ring-12 ring-amber-500/20 scale-105'
                    : isAiProcessing
                    ? 'bg-sky-500/20 border-sky-400 text-sky-300 ring-12 ring-sky-500/20 animate-pulse'
                    : isListening
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 ring-12 ring-emerald-500/20 scale-105 animate-pulse'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-500'
                }`}
              >
                {isAiSpeaking ? (
                  <>
                    <Volume2 className="w-14 h-14 animate-bounce" />
                    <span className="text-[11px] font-bold mt-1 text-amber-300">กำลังพูด...</span>
                  </>
                ) : isAiProcessing ? (
                  <>
                    <RefreshCw className="w-14 h-14 animate-spin" />
                    <span className="text-[11px] font-bold mt-1 text-sky-300">กำลังคิด...</span>
                  </>
                ) : isListening ? (
                  <>
                    <Mic className="w-14 h-14 animate-pulse" />
                    <span className="text-[11px] font-bold mt-1 text-emerald-300">กำลังฟัง...</span>
                  </>
                ) : (
                  <>
                    <MicOff className="w-14 h-14" />
                    <span className="text-[11px] font-bold mt-1 text-slate-400">ไมค์ปิดอยู่</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Sound Waves Animation */}
          <div className="flex items-center gap-1.5 h-6">
            {[4, 8, 12, 16, 20, 16, 12, 8, 4].map((h, i) => (
              <span
                key={i}
                style={{ height: isListening || isAiSpeaking ? `${h * 1.5}px` : '4px' }}
                className={`w-1.5 rounded-full transition-all duration-200 ${
                  isAiSpeaking
                    ? 'bg-amber-400'
                    : isListening
                    ? 'bg-emerald-400'
                    : 'bg-slate-700'
                }`}
              />
            ))}
          </div>

          {/* เสียงไทยไม่มีในเครื่อง = บอกตรง ๆ (ไม่แอบให้เสียงอังกฤษอ่านไทยฟังไม่รู้เรื่อง) */}
          {isAiSpeaking && !speechService.hasThaiVoice() && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
              ⚠️ เครื่องนี้ไม่มีเสียงไทยในระบบ TTS — เสียงที่อ่านเป็นเสียงสำรองของเครื่อง
              (ติดตั้งแอป Google หรือเลือกเสียงภาษาไทยในการตั้งค่า TTS ของเครื่องจะฟังรู้เรื่องขึ้น)
            </div>
          )}

          {/* Status & Error Only (Do not show background voice translation/transcript in UI; show final result below) */}
          {!aiAnswer && !micError && (
            <div className="w-full p-3 text-slate-400 text-sm">
              💡 <span className="text-slate-300 font-bold">พูดสั่งหรือถามได้เลย:</span> เช่น "เปิดผังให้หน่อย", "ขอสเปกวาล์ว Wave 110i", "เปิดสมุดจดงานให้ที" {micMode === 'push_to_talk' ? '(กดปุ่มด้านบนค้างไว้ขณะพูด)' : 'ระบบจะถอดเสียงเบื้องหลังและแสดงผลลัพธ์ทันที'}
            </div>
          )}

          {micError && (
            <div className="w-full mt-2 p-3 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300">
              ⚠️ {micError} (หากไมค์ไม่ติด ให้แตะปุ่มด้านล่างด้วยข้อนิ้วได้เลยครับ)
            </div>
          )}

          {/* AI Result Box (Large, High Contrast Display) */}
          {aiAnswer && (
            <div className="w-full p-5 rounded-2xl bg-slate-950 border-2 border-slate-800 text-left space-y-3 shadow-xl">
              <div className="flex items-center justify-between text-xs font-bold text-amber-400">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-amber-400" />
                  <span>ผลลัพธ์จาก Racing MotorBoy (RCMB):</span>
                </div>
                <div className="flex items-center gap-2">
                  {isAiSpeaking ? (
                    <span className="flex items-center gap-1.5 text-emerald-400 animate-pulse text-[11px]">
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>กำลังอ่านออกเสียง</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        speechService.primeSpeech();
                        speechService.speak(aiAnswer, `hf-replay-${Date.now()}`);
                      }}
                      className="flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 cursor-pointer transition"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>ฟังซ้ำ</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="text-base sm:text-lg font-medium text-slate-100 whitespace-pre-wrap leading-relaxed">
                {aiAnswer}
              </div>

              {/* Pending Action Card */}
              {pendingAction && (
                <div className="mt-3 p-4 rounded-2xl bg-amber-950/50 border-2 border-amber-500 text-left space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-amber-300 text-sm flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      {pendingAction.title || 'คำสั่งอัตโนมัติ'}
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/30 text-amber-200 border border-amber-500/50 font-bold">
                      รอคำสั่งยืนยัน
                    </span>
                  </div>
                  {pendingAction.summary && (
                    <p className="text-xs text-slate-200 font-medium">
                      {pendingAction.summary}
                    </p>
                  )}
                  <div className="pt-1">
                    <button
                      onClick={() => handleExecuteAction(pendingAction)}
                      className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg transition"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      <span>⚡ ยืนยันทำทันที (หรือพูดคำว่า "ตกลง")</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Knuckle-Friendly Large Tiles Grid (Big hitboxes for greasy fingers / knuckles) */}
          <div className="w-full pt-2">
            <div className="text-[11px] font-bold text-slate-400 text-left mb-2 flex items-center justify-between">
              <span>ปุ่มแตะด้วยข้อนิ้ว (Knuckle-Friendly Shortcuts):</span>
              <span className="text-[10px] text-amber-400">เปื้อนน้ำมันกดง่าย ไม่พลาด</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                onClick={() => onOpenTool?.('valve_specs')}
                className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-700 hover:border-amber-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <Wrench className="w-6 h-6 text-amber-400" />
                <span className="text-xs font-bold text-white">⚙️ สเปกวาล์ว</span>
              </button>

              <button
                onClick={() => onOpenTool?.('parts_diagram')}
                className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-700 hover:border-sky-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <Layers className="w-6 h-6 text-sky-400" />
                <span className="text-xs font-bold text-white">📐 ผังระเบิด</span>
              </button>

              <button
                onClick={() => onOpenTool?.('wiring')}
                className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-700 hover:border-yellow-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <Zap className="w-6 h-6 text-yellow-400" />
                <span className="text-xs font-bold text-white">⚡ วงจรไฟ</span>
              </button>

              <button
                onClick={() => onOpenTool?.('invoice')}
                className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-700 hover:border-emerald-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <Receipt className="w-6 h-6 text-emerald-400" />
                <span className="text-xs font-bold text-white">🧾 ออกบิลด่วน</span>
              </button>

              <button
                onClick={onOpenNotebook}
                className="p-3.5 rounded-2xl bg-emerald-950/60 hover:bg-emerald-900/60 active:scale-95 border-2 border-emerald-500/40 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <NotebookPen className="w-6 h-6 text-emerald-400" />
                <span className="text-xs font-bold text-emerald-200">📓 จดงานเสียง</span>
              </button>

              <button
                onClick={onOpenVoiceCall}
                className="p-3.5 rounded-2xl bg-amber-950/60 hover:bg-amber-900/60 active:scale-95 border-2 border-amber-500/40 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <PhoneCall className="w-6 h-6 text-amber-400" />
                <span className="text-xs font-bold text-amber-200">📞 สลับโทรสด</span>
              </button>

              <button
                onClick={() => onOpenTool?.('inventory')}
                className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 border-2 border-slate-700 hover:border-purple-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px]"
              >
                <Package className="w-6 h-6 text-purple-400" />
                <span className="text-xs font-bold text-white">📦 เช็คสต็อก</span>
              </button>

              {micMode === 'push_to_talk' ? (
                <button
                  type="button"
                  onPointerDown={handlePttStart}
                  onPointerUp={handlePttEnd}
                  onPointerLeave={handlePttEnd}
                  onPointerCancel={handlePttEnd}
                  className={`p-3.5 rounded-2xl active:scale-95 border-2 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px] touch-none ${
                    isPttHolding || isListening
                      ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                      : 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                  }`}
                >
                  <Mic className="w-6 h-6" />
                  <span className="text-xs font-bold">
                    {isPttHolding || isListening ? '🎙️ ปล่อยเพื่อส่ง' : '🎙️ กดค้างพูด (PTT)'}
                  </span>
                </button>
              ) : (
                <button
                  onClick={toggleListening}
                  className={`p-3.5 rounded-2xl active:scale-95 border-2 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer shadow-md min-h-[72px] ${
                    isListening
                      ? 'bg-rose-950/60 border-rose-500/50 text-rose-300'
                      : 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  }`}
                >
                  {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                  <span className="text-xs font-bold">
                    {isListening ? '🛑 หยุดฟัง' : '🎙️ เริ่มฟังใหม่'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Bar Info */}
        <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${isListening ? 'bg-emerald-400' : 'bg-slate-600'}`} />
            <span>
              สถานะไมโครโฟน:{' '}
              {micMode === 'push_to_talk'
                ? isListening
                  ? 'กำลังรับเสียง (โหมดกดค้าง PTT)'
                  : 'พร้อมกดค้างเพื่อพูด (PTT)'
                : isListening
                ? 'เปิดรับเสียงต่อเนื่อง'
                : 'หยุดชั่วคราว'}
            </span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};
