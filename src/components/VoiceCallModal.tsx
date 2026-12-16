import { apiUrl } from '../lib/apiUrl';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PhoneOff, PhoneCall, Mic, MicOff, Volume2, Sparkles, Languages, Send, Bot, User, RefreshCw, CheckCircle2, Wrench, WifiOff } from 'lucide-react';
import { speechService } from '../services/speechService';
import { isVoiceConfirmation, matchVoiceCommand } from '../lib/voiceEngine';
import { loadAIService } from '../services/aiServiceLoader';
import { analyzeVoiceForAI } from '../services/voiceTranslationBridge';
import { createPendingOpenToolAction, parseActionFromText } from '../services/garageActionEngine';
import { RCMB_MASCOT_AVATAR } from '../assets/logo';
import { DialectMode, ActiveJob, GarageAction } from '../types';
import type { OfflineCtx } from '../lib/offlineIsanAi';

type CallConnectionStatus = 'connecting' | 'connected' | 'disconnected';

function playCallConnectChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(587.33, now, 0.11); // D5
    playTone(880, now + 0.11, 0.16); // A5
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore autoplay / AudioContext restrictions
  }
}

interface VoiceCallModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeJob?: ActiveJob | null;
  onExecuteAction?: (action: GarageAction) => void;
  onLogExchange?: (userText: string, aiText: string, action?: GarageAction) => void;
  storeContext?: any;
  offlineContext?: OfflineCtx;
  /** บอก AI ว่าช่างกำลังดูหน้าไหนอยู่ (ระบบเดียวกับมาสคอต: id/title/focus/facts) */
  screenContext?: { id: string; title: string; focus: string; facts: string[] } | null;
  isOnline?: boolean;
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
  offlineContext,
  screenContext,
  isOnline = true,
}) => {
  const [isCalling, setIsCalling] = useState(true);
  const [callStatus, setCallStatus] = useState<CallConnectionStatus>('connecting');
  const [connectionNote, setConnectionNote] = useState<string>('กำลังเชื่อมต่อสายกับ Racing MotorBoy...');
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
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
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const processingLockRef = useRef(false);
  const greetingSpokenRef = useRef(false);
  const connectAttemptRef = useRef(0);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isAiSpeakingRef = useRef(isAiSpeaking);
  isAiSpeakingRef.current = isAiSpeaking;
  const micPermissionBlockedRef = useRef(false);
  const dialectRef = useRef(dialect);
  dialectRef.current = dialect;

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
    speechService.speak(feedback, `act-${Date.now()}`);
  }, [dialect, onExecuteAction]);

  // Process User Speech or Question to AI
  const handleProcessUserQuery = useCallback(async (queryText: string) => {
    const cleanQuery = queryText.trim();
    if (!cleanQuery || processingLockRef.current) return;

    // คำยืนยันแบบ fail-closed: คำปฏิเสธ/ลังเลต้องไม่สามารถอนุมัติ action ได้
    const isAffirmative = isVoiceConfirmation(cleanQuery);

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

    // ===== ทางด่วนคำสั่งระบบ (กติกาเดียวกับโหมดมือเลอะ): คำสั่งเปิดเครื่องมือไม่เรียก AI แต่ยังรอยืนยัน =====
    const cmd = matchVoiceCommand(cleanQuery);
    if (cmd) {
      const cmdTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (cmd.intent === 'stop_listening') {
        setCallHistory((prev) => [...prev, { id: `usr-${Date.now()}`, role: 'user', text: cleanQuery, timestamp: cmdTime }]);
        speechService.speak('วางสายแล้วจ้า เรียกใหม่อีกครั้งได้เสมอ', `vc-bye-${Date.now()}`);
        onClose();
        return;
      }
      if (cmd.intent === 'repeat_last') {
        const lastAi = [...callHistory].reverse().find((h) => h.role === 'assistant');
        speechService.speak(lastAi?.text || 'ยังไม่มีประโยคก่อนหน้าให้ทวนจ้า', `vc-repeat-${Date.now()}`);
        return;
      }
      if (cmd.tool && onExecuteAction) {
        const action = createPendingOpenToolAction(
          cmd.tool,
          `คำสั่งเสียง "${cmd.matched}" — เปิดหลังจากลูกพี่ยืนยันเท่านั้น; ตอนนี้ยังไม่เปิด`,
        );
        if (action) {
          const confirmText = dialect === 'isan'
            ? `ได้ยิน "${cmd.matched}" — เตรียมการ์ดยืนยันไว้แล้วเด้อ กดการ์ดหรือพูดว่า "ตกลง" ก่อนจึงสิเปิดให้`
            : `ได้ยิน "${cmd.matched}" — เตรียมการ์ดยืนยันไว้แล้วจ้า กดการ์ดหรือพูดว่า "ตกลง" ก่อนจึงจะเปิดให้นะคะ`;
          setCallHistory((prev) => [
            ...prev,
            { id: `usr-${Date.now()}`, role: 'user', text: cleanQuery, timestamp: cmdTime },
            { id: `ai-${Date.now()}`, role: 'assistant', text: confirmText, timestamp: cmdTime, action },
          ]);
          setPendingAction(action);
          speechService.speak(confirmText, `vc-cmd-${Date.now()}`);
          onLogExchange?.(cleanQuery, confirmText, action);
          return;
        }
      }
    }

    processingLockRef.current = true;
    setIsAiProcessing(true);
    setTranscript('');
    speechService.stopListening('voice-call');
    setMicActive(false);

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Append to local call history
    setCallHistory((prev) => [
      ...prev,
      { id: `usr-${Date.now()}`, role: 'user', text: cleanQuery, timestamp: nowTime },
    ]);

    try {
      const voiceCtx = analyzeVoiceForAI(cleanQuery, 'voice-call');

      // Prepend current active vehicle and job context so short questions don't get lost
      const bikeContext = activeJob?.bikeModel
        ? `[รถที่กำลังซ่อมหน้าร้าน: ${activeJob.bikeModel}${activeJob.licensePlate ? ` ทะเบียน ${activeJob.licensePlate}` : ''}${activeJob.customerName ? ` ลูกค้า ${activeJob.customerName}` : ''}${activeJob.symptoms ? ` อาการ ${activeJob.symptoms}` : ''}] `
        : '';
      const promptToSend = `${bikeContext}${voiceCtx.normalizedText}`;

      // Build recent conversation history from call
      const recentHistory = callHistory.slice(-8).map((h) => ({
        role: h.role,
        content: h.text,
      }));

      // Send to AI engine (single call, no duplicate streaming requests!)
      const aiService = await loadAIService();
      const res = await aiService.sendMessage({
        message: promptToSend,
        history: recentHistory,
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

      const rawAnswer = res.fullText || (dialect === 'isan' ? 'รับทราบเด้อครับลูกพี่ เดี๋ยวผมเบิ่งให้' : 'รับทราบจ้าลูกพี่');
      
      // Parse any action block returned by AI
      const { cleanText, action: parsedAction } = parseActionFromText(rawAnswer);
      const spokenText = speechService.cleanTextForSpeech(cleanText || rawAnswer);

      if (parsedAction) {
        // ไม่ auto-run แม้แต่ open_tool — ทุก action รอช่างพูดว่าตกลง/กดปุ่มยืนยันบนการ์ด
        // (นโยบายเดียวกับแชทหลัก: Zero Auto-Execution กันเปิดหน้าต่างผิดจังหวะตอนมือเลอะ)
        setPendingAction(parsedAction);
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
            ? ` น้องสิเปิด${parsedAction.title ? ` ${parsedAction.title}` : 'เครื่องมือ'}ให้เด้อครับ เว้าว่า ตกลง หรือแตะปุ่มยืนยันก่อนเด้อ`
            : ` หนูจะเปิด${parsedAction.title ? ` ${parsedAction.title}` : 'เครื่องมือ'}ให้นะคะ พูดว่า ตกลง หรือแตะปุ่มยืนยันก่อนจ้า`;
        } else if (parsedAction.type === 'create_invoice') {
          voiceSpeech += dialect === 'isan'
            ? ' หนูเตรียมบิลให้แล้วเด้อครับ แตะยืนยันหรือเว้าว่า ตกลง ได้เลยครับ'
            : ' หนูเตรียมบิลให้แล้วจ้าลูกพี่ แตะยืนยันหรือพูดว่า ตกลง ได้เลยนะคะ';
        }
      }

      // Speak aloud in voice call
      speechService.speak(voiceSpeech, `reply-${Date.now()}`);
    } catch (err: any) {
      console.warn('AI Voice call error:', err);
      const fallbackText = dialect === 'isan'
        ? 'ขออภัยเด้อครับลูกพี่ สัญญาณมีปัญหาเล็กน้อย ลองเว้าใหม่อีกทีเด้อ'
        : 'ขออภัยค่ะลูกพี่ สัญญาณขัดข้องเล็กน้อย ลองพูดใหม่อีกครั้งนะคะ';

      setCallHistory((prev) => [
        ...prev,
        { id: `ai-${Date.now()}`, role: 'assistant', text: fallbackText, timestamp: nowTime },
      ]);
      speechService.speak(fallbackText, `err-${Date.now()}`);
    } finally {
      setIsAiProcessing(false);
      processingLockRef.current = false;
    }
  }, [dialect, activeJob, callHistory, storeContext, screenContext, pendingAction, handleExecuteAction, onLogExchange]);

  // Resume listening helper
  const resumeListening = useCallback(() => {
    if (
      !isCalling ||
      callStatus !== 'connected' ||
      isMutedRef.current ||
      micPermissionBlockedRef.current ||
      processingLockRef.current ||
      isAiSpeakingRef.current ||
      speechService.isSpeakingOrQueued()
    ) {
      return;
    }

    if (!speechService.isSupported()) {
      micPermissionBlockedRef.current = true;
      isMutedRef.current = true;
      setIsMuted(true);
      setMicError('เบราว์เซอร์นี้ยังไม่รองรับการฟังเสียง — อัปเดตเบราว์เซอร์หรือ Android System WebView แล้วลองใหม่');
      setMicActive(false);
      return;
    }

    let startErrorMessage: string | null = null;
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
      },
      {
        continuous: true,
        owner: 'voice-call',
        onError: (message) => {
          startErrorMessage = message;
          micPermissionBlockedRef.current = true;
          isMutedRef.current = true;
          setIsMuted(true);
          setMicActive(false);
          setMicError(message);
        },
      }
    );

    if (!started) {
      micPermissionBlockedRef.current = true;
      isMutedRef.current = true;
      setIsMuted(true);
      setMicError(startErrorMessage || 'เริ่มฟังเสียงไม่ได้ — ปิดการอัดเสียง/แอปอื่นที่ใช้ไมค์ แล้วตรวจสิทธิ์เว็บไซต์/Android ก่อนลองใหม่');
      setMicActive(false);
    }
  }, [isCalling, callStatus, handleProcessUserQuery]);

  const handleToggleMic = () => {
    if (!isMutedRef.current) {
      isMutedRef.current = true;
      setIsMuted(true);
      speechService.stopListening('voice-call');
      setMicActive(false);
      return;
    }
    micPermissionBlockedRef.current = false;
    isMutedRef.current = false;
    setIsMuted(false);
    setMicError(null);
    // The explicit button tap is the user gesture; stop the greeting before opening the mic.
    speechService.stopSpeaking();
    isAiSpeakingRef.current = false;
    setIsAiSpeaking(false);
    resumeListening();
  };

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
      isAiSpeakingRef.current = speaking;
      setIsAiSpeaking(speaking);
      // When AI finishes speaking and call is connected & not muted, resume listening
      if (!speaking && isCalling && callStatus === 'connected' && !isMuted && !processingLockRef.current) {
        resumeListeningRef.current();
      }
    });

    return () => {
      unsubDialect();
      unsubSpeaking();
    };
  }, [isOpen, isCalling, callStatus, isMuted]);

  // Accessible modal lifecycle: lock background scroll, trap keyboard focus, restore focus on close.
  useEffect(() => {
    if (!isOpen) return;

    const previousActiveElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true');

      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      previousActiveElement?.focus();
    };
  }, [isOpen]);

  // Scroll to bottom of call history
  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [callHistory, isAiProcessing]);

  const buildConnectedGreeting = useCallback((mode: 'online' | 'offline' = 'online') => {
    const job = activeJobRef.current;
    const activeDialect = dialectRef.current;
    const bikeModel = job?.bikeModel?.trim();

    if (mode === 'offline') {
      return activeDialect === 'isan'
        ? 'ฮัลโหล ว่าไงลูกพี่ ตอนนี้บ่มีเน็ตแต่ผมยังซ่อยเช็คสเปกเบื้องต้นให้ได้เด้อ มีหยังให้ซ่อยมื้อนี้ครับ'
        : 'ฮัลโหล ว่าไงลูกพี่ ตอนนี้เชื่อมต่อโหมดออฟไลน์อยู่ มีอะไรให้ผมช่วยดูเบื้องต้นวันนี้บอกได้เลยครับ';
    }

    if (activeDialect === 'isan') {
      return bikeModel
        ? `ฮัลโหล ว่าไงลูกพี่ มีหยังให้ผมซ่อยมื้อนี้ครับ เห็นกำลังเบิ่งคัน ${bikeModel} อยู่ เว้ามาได้เลยเด้อ`
        : 'ฮัลโหล ว่าไงลูกพี่ มีหยังให้ผมซ่อยมื้อนี้ครับ';
    }

    return bikeModel
      ? `ฮัลโหล ว่าไงลูกพี่ มีไรให้ผมช่วยวันนี้ เห็นกำลังเช็คคัน ${bikeModel} อยู่ มีอะไรให้ดูบอกมาได้เลยครับ`
      : 'ฮัลโหล ว่าไงลูกพี่ มีไรให้ผมช่วยวันนี้';
  }, []);

  const announceConnectedGreeting = useCallback((mode: 'online' | 'offline' = 'online') => {
    if (greetingSpokenRef.current) return;
    greetingSpokenRef.current = true;

    playCallConnectChime();
    const greeting = buildConnectedGreeting(mode);
    const greetId = `greet-${Date.now()}`;

    setCallHistory([{
      id: greetId,
      role: 'assistant',
      text: greeting,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }]);

    try {
      speechService.primeSpeech();
      speechService.speak(greeting, greetId);
    } catch (e) {
      console.warn('Speech synthesis autoplay blocked:', e);
    }
  }, [buildConnectedGreeting]);

  const establishConnection = useCallback(async (allowOfflineFallback = false) => {
    const attemptId = ++connectAttemptRef.current;
    setCallStatus('connecting');
    setConnectionNote('กำลังเชื่อมต่อสายกับ Racing MotorBoy...');
    speechService.primeSpeech();

    const startedAt = Date.now();
    const networkOnline = isOnline && (typeof navigator === 'undefined' || navigator.onLine);

    if (!networkOnline && !allowOfflineFallback) {
      await new Promise((r) => setTimeout(r, 320));
      if (attemptId !== connectAttemptRef.current) return;
      setCallStatus('disconnected');
      setConnectionNote('ยังไม่ได้เชื่อมต่ออินเทอร์เน็ต — รอสัญญาณกลับมา');
      return;
    }

    let backendReachable = false;
    if (networkOnline) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2200);
        const res = await fetch(apiUrl('/api/health'), { signal: controller.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (res.ok) {
          backendReachable = true;
        }
      } catch {
        backendReachable = false;
      }
    }

    // Brief natural pickup delay (~350ms total) so user perceives the call connecting
    const elapsed = Date.now() - startedAt;
    if (elapsed < 350) {
      await new Promise((r) => setTimeout(r, 350 - elapsed));
    }
    if (attemptId !== connectAttemptRef.current) return;

    if (backendReachable) {
      setCallStatus('connected');
      setConnectionNote('เชื่อมต่อแล้ว • แตะปุ่มไมค์เพื่อเริ่มพูด');
      announceConnectedGreeting('online');
    } else if (allowOfflineFallback) {
      setCallStatus('connected');
      setConnectionNote('ต่อสายโหมดออฟไลน์แล้ว • แตะปุ่มไมค์เพื่อเริ่มพูด');
      announceConnectedGreeting('offline');
    } else {
      setCallStatus('disconnected');
      setConnectionNote('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ AI ได้ในขณะนี้');
    }
  }, [isOnline, announceConnectedGreeting]);

  // เปิดหน้าต่างครั้งใหม่ = รีเซ็ตและเริ่มเชื่อมต่อสายใหม่เสมอ
  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setIsCalling(true);
      isMutedRef.current = true;
      setIsMuted(true);
      micPermissionBlockedRef.current = false;
      setCallDuration(0);
      setMicError(null);
      setTranscript('');
      setCallHistory([]);
      setIsAiProcessing(false);
      setIsAiSpeaking(false);
      setPendingAction(null);
      greetingSpokenRef.current = false;
      establishConnection(false);
    } else if (!isOpen && prevIsOpenRef.current) {
      connectAttemptRef.current += 1;
      greetingSpokenRef.current = false;
      micPermissionBlockedRef.current = false;
      isMutedRef.current = true;
      setIsMuted(true);
      speechService.stopSpeaking();
      speechService.stopListening('voice-call');
      setCallDuration(0);
      setMicActive(false);
      setMicError(null);
      setTranscript('');
      setCallHistory([]);
      setIsAiProcessing(false);
      setIsAiSpeaking(false);
      setPendingAction(null);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, establishConnection]);

  // Auto-connect & greet if network comes back online while waiting in disconnected state
  useEffect(() => {
    if (!isOpen || !isCalling || callStatus !== 'disconnected') return;
    const handleBackOnline = () => {
      establishConnection(false);
    };
    window.addEventListener('online', handleBackOnline);
    return () => window.removeEventListener('online', handleBackOnline);
  }, [isOpen, isCalling, callStatus, establishConnection]);

  // Call duration timer runs only while connected
  useEffect(() => {
    if (!isOpen || !isCalling || callStatus !== 'connected') return;
    const timer = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, isCalling, callStatus]);

  // Start listening when call is connected, user is not muted, and AI is not speaking
  useEffect(() => {
    // ปิดอยู่หรือยังไม่เชื่อมต่อหรือ AI กำลังพูด = ไม่เปิดไมค์ทับเสียงพูดของ AI
    if (!isOpen) return;
    if (
      isCalling &&
      callStatus === 'connected' &&
      !isMuted &&
      !isAiSpeaking &&
      !isAiProcessing &&
      !speechService.isSpeakingOrQueued()
    ) {
      resumeListeningRef.current();
    } else {
      speechService.stopListening('voice-call');
      setMicActive(false);
    }
    return () => {
      speechService.stopListening('voice-call');
    };
  }, [isOpen, isCalling, callStatus, isMuted, isAiSpeaking, isAiProcessing]);

  if (!isOpen) return null;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleEndCall = () => {
    speechService.stopSpeaking();
    speechService.stopListening('voice-call');
    isMutedRef.current = true;
    setIsMuted(true);
    setIsCalling(false);
    onClose();
  };

  const handleToggleDialect = () => {
    speechService.primeSpeech();
    const next: DialectMode = dialect === 'isan' ? 'central' : 'isan';
    speechService.setDialect(next);
    setDialect(next);
    if (callStatus === 'connected') {
      if (next === 'isan') {
        speechService.speak('เปลี่ยนเป็นภาษาอีสานแล้วเด้อครับลูกพี่', `dialect-${Date.now()}`);
      } else {
        speechService.speak('เปลี่ยนเป็นภาษาไทยกลางเรียบร้อยแล้วครับ', `dialect-${Date.now()}`);
      }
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
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="โทรคุยกับ Racing MotorBoy"
      tabIndex={-1}
      className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center p-0 sm:p-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-black/85 backdrop-blur-md"
    >
      <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-none sm:rounded-3xl w-full max-w-md h-full sm:h-auto min-h-0 p-4 sm:p-6 flex flex-col items-center text-center shadow-2xl space-y-3 sm:space-y-4 max-h-[100dvh] sm:max-h-[92dvh] overflow-y-auto sm:overflow-hidden">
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
                callStatus === 'connecting'
                  ? 'bg-sky-400 animate-ping'
                  : callStatus === 'disconnected'
                  ? 'bg-rose-500'
                  : isAiSpeaking
                  ? 'bg-amber-400 animate-ping'
                  : isAiProcessing
                  ? 'bg-sky-400 animate-pulse'
                  : micActive
                  ? 'bg-emerald-500 animate-ping'
                  : 'bg-emerald-500'
              }`}
            />
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-1.5">
              <h3 className="font-bold text-base text-white">น้อง Racing MotorBoy</h3>
              <span className="text-[10px] px-1.5 py-px rounded bg-red-600/30 text-red-400 font-mono font-bold">RCMB</span>
            </div>
            <p className="text-[11px] text-amber-400 font-mono">
              {callStatus === 'connecting'
                ? 'กำลังเตรียมเสียง • Browser Speech + AI Chat'
                : callStatus === 'disconnected'
                ? 'รอเซิร์ฟเวอร์ • Browser Speech'
                : 'พร้อมคุย • Browser Speech + AI Chat'}
            </p>
            {activeJob && activeJob.bikeModel && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-800/80 border border-amber-500/30 text-[10px] text-amber-300 font-medium">
                <Wrench className="w-3 h-3 text-amber-400" />
                <span>รถปัจจุบัน: {activeJob.bikeModel} {activeJob.licensePlate ? `(${activeJob.licensePlate})` : ''}</span>
              </div>
            )}
            <p className="text-xs font-mono text-slate-400">
              {callStatus === 'connected' ? formatTime(callDuration) : callStatus === 'connecting' ? 'กำลังโทร...' : 'ไม่ได้เชื่อมต่อ'}
            </p>
          </div>

          {/* Dialect Toggle */}
          <button
            onClick={handleToggleDialect}
            className={`min-h-12 px-4 py-2 rounded-full text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer shadow-md mx-auto ${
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
            {callStatus === 'connecting' ? (
              <span className="text-sky-300 flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4 animate-bounce text-sky-400" />
                <span>กำลังเชื่อมต่อสายกับ Racing MotorBoy...</span>
              </span>
            ) : callStatus === 'disconnected' ? (
              <span className="text-rose-400 flex items-center gap-1.5">
                <WifiOff className="w-4 h-4" />
                <span>{connectionNote}</span>
              </span>
            ) : isAiSpeaking ? (
              <span className="text-amber-300 flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 animate-bounce text-amber-400" />
                <span>Racing MotorBoy กำลังพูดตอบรับ...</span>
              </span>
            ) : isAiProcessing ? (
              <span className="text-sky-300 flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                <span>Racing MotorBoy กำลังวิเคราะห์ข้อมูล...</span>
              </span>
            ) : micActive ? (
              <span className="text-emerald-400 flex items-center gap-1.5">
                <Mic className="w-4 h-4 animate-pulse" />
                <span>เชื่อมต่อแล้ว • กำลังฟังเสียงลูกพี่อยู่...</span>
              </span>
            ) : isMuted ? (
              <span className="text-rose-400 flex items-center gap-1.5">
                <MicOff className="w-4 h-4" />
                <span>ปิดไมค์อยู่ (แตะเปิดไมค์ด้านล่างเพื่อคุย)</span>
              </span>
            ) : (
              <span className="text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>{connectionNote}</span>
              </span>
            )}
          </div>

          {callStatus === 'disconnected' && (
            <div className="mt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => establishConnection(false)}
                className="min-h-12 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
              >
                <RefreshCw className="w-3 h-3" />
                <span>เชื่อมต่อใหม่</span>
              </button>
              <button
                type="button"
                onClick={() => establishConnection(true)}
                className="min-h-12 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium cursor-pointer transition"
              >
                คุยโหมดออฟไลน์
              </button>
            </div>
          )}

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
                        className="w-full min-h-12 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition shadow-sm"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>ยืนยันทำทันที (หรือพูด "ตกลง")</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 mt-1">
                  {item.role === 'assistant' ? (
                    <button
                      type="button"
                      onClick={() => {
                        speechService.primeSpeech();
                        speechService.speak(item.text, `replay-${item.id}-${Date.now()}`);
                      }}
                      className="min-h-10 px-2 inline-flex items-center gap-1 text-[10px] text-amber-400/90 hover:text-amber-300 cursor-pointer transition"
                      title="ฟังเสียงตอบรับซ้ำ"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>ฟังเสียง</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <span className="text-[9px] text-slate-500">{item.timestamp}</span>
                </div>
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
                className="min-h-12 px-3 py-2 text-[11px] rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 text-slate-300 hover:text-amber-300 transition whitespace-nowrap cursor-pointer shrink-0"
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
            className="flex-1 min-w-0 min-h-12 px-3 py-2 text-xs rounded-xl bg-slate-950 border border-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-amber-500/60"
          />
          <button
            type="submit"
            disabled={!manualInput.trim() || isAiProcessing}
            className="size-12 shrink-0 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold cursor-pointer transition flex items-center justify-center"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        {/* Bottom Call Controls */}
        <div className="flex items-center justify-center gap-6 pt-1 shrink-0">
          <button
            onClick={handleToggleMic}
            disabled={callStatus !== 'connected' || !isCalling || (isMuted && (isAiSpeaking || isAiProcessing))}
            className={`p-3.5 rounded-full border transition cursor-pointer ${
              isMuted
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title={isMuted ? ((isAiSpeaking || isAiProcessing) ? 'รอให้ AI ตอบจบก่อน แล้วแตะเปิดไมค์อีกครั้ง' : 'เปิดไมโครโฟน') : 'ปิดเสียงไมค์'}
            aria-label={isMuted ? 'เปิดไมโครโฟน' : 'ปิดเสียงไมค์'}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            onClick={handleEndCall}
            className="p-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/30 transition cursor-pointer hover:scale-105"
            title="วางสาย"
            aria-label="วางสาย"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
        </div>
      </div>
    </div>
  );
};
