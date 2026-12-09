import React, { useState, useEffect, useRef } from 'react';
import { Loader2, Mic, Radio } from 'lucide-react';
import { speechService } from '../../services/speechService';
import { useToast } from '../../contexts/ToastContext';
import { DialectMode } from '../../types';

interface WalkieTalkieButtonProps {
  onTranscript: (text: string) => void;
  onSendVoiceMessage?: () => void;
}

export const WalkieTalkieButton: React.FC<WalkieTalkieButtonProps> = ({
  onTranscript,
  onSendVoiceMessage,
}) => {
  const [isListening, setIsListening] = useState(false);
  const [isFlushing, setIsFlushing] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [dialect, setDialect] = useState<DialectMode>(speechService.getDialect());
  const { showToast } = useToast();
  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const isHoldingRef = useRef(false);
  const holdStartedRef = useRef(false);
  const pttSessionRef = useRef(false);
  const pttStartedRef = useRef(false);
  const isFlushingRef = useRef(false);
  const pttHasTranscriptRef = useRef(false);
  const onSendVoiceMessageRef = useRef(onSendVoiceMessage);
  onSendVoiceMessageRef.current = onSendVoiceMessage;
  const suppressClickRef = useRef(false);

  useEffect(() => {
    setIsSupported(speechService.isSupported());
    const unsub = speechService.subscribeDialect((d) => setDialect(d));
    return () => {
      unsub();
      if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
      if (suppressClickResetRef.current) clearTimeout(suppressClickResetRef.current);
      if (holdStartedRef.current) speechService.stopListening('walkie-talkie');
    };
  }, []);

  const handleStartListening = () => {
    const started = speechService.startListening(
      (transcript, isFinal) => {
        if (pttSessionRef.current && isFinal && transcript.trim()) pttHasTranscriptRef.current = true;
        onTranscript(transcript);
      },
      (listening) => {
        setIsListening(listening);
      },
      { owner: 'walkie-talkie', onError: (msg) => showToast(msg, 'error') }
    );

    setIsListening(started);
    return started;
  };

  const handleStopListening = () => {
    void speechService.stopListening('walkie-talkie');
    setIsListening(false);
  };

  // Tap toggles; long press sends on release. Pointer events avoid touch+mouse double-starts on Android.
  const handleClickToggle = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      if (suppressClickResetRef.current) clearTimeout(suppressClickResetRef.current);
      suppressClickResetRef.current = null;
      return;
    }
    if (isFlushingRef.current) return;
    if (isListening) handleStopListening();
    else handleStartListening();
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (pointerIdRef.current !== null || isFlushingRef.current) return;

    pointerIdRef.current = event.pointerId;
    isHoldingRef.current = true;
    holdStartedRef.current = false;
    pttSessionRef.current = false;
    pttStartedRef.current = false;
    pttHasTranscriptRef.current = false;
    holdTimeoutRef.current = setTimeout(() => {
      holdTimeoutRef.current = null;
      if (!isHoldingRef.current) return;
      holdStartedRef.current = true;
      pttSessionRef.current = true;
      pttStartedRef.current = handleStartListening();
      if (!pttStartedRef.current) pttSessionRef.current = false;
    }, 250);
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLButtonElement>, canceled = false) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }

    const wasLongPress = holdStartedRef.current;
    isHoldingRef.current = false;
    holdStartedRef.current = false;
    if (!wasLongPress) return; // short tap is handled once by click

    if (canceled) {
      pttSessionRef.current = false;
      pttStartedRef.current = false;
      pttHasTranscriptRef.current = false;
      handleStopListening();
      return;
    }

    suppressClickRef.current = true;
    if (suppressClickResetRef.current) clearTimeout(suppressClickResetRef.current);
    // The browser dispatches click before this timer; if it suppresses click, do not eat the next tap.
    suppressClickResetRef.current = setTimeout(() => {
      suppressClickRef.current = false;
      suppressClickResetRef.current = null;
    }, 0);

    if (!pttStartedRef.current) {
      pttSessionRef.current = false;
      pttHasTranscriptRef.current = false;
      return;
    }

    // stop() flushes the final clip. Wait for its transcript/onend before sending the chat message.
    isFlushingRef.current = true;
    setIsFlushing(true);
    void speechService.stopListening('walkie-talkie', { flush: true }).then(() => {
      const hasTranscript = pttHasTranscriptRef.current;
      if (hasTranscript) {
        // Let React commit the last setInput() before App.handleSendMessage reads the input state.
        setTimeout(() => onSendVoiceMessageRef.current?.(), 0);
      }
    }).finally(() => {
      pttSessionRef.current = false;
      pttStartedRef.current = false;
      pttHasTranscriptRef.current = false;
      isFlushingRef.current = false;
      setIsFlushing(false);
    });
  };

  if (!isSupported) {
    return null;
  }

  return (
    <div className="relative inline-flex items-center">
      {(isListening || isFlushing) && (
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 bg-[var(--color-accent)] text-white text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap shadow-lg flex items-center gap-1.5 animate-pulse z-20">
          {isFlushing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radio className="w-3 h-3 animate-spin" />}
          <span>
            {isFlushing
              ? 'กำลังถอดเสียงก่อนส่ง...'
              : dialect === 'isan'
                ? 'กำลังฟังเสียงเว้าอีสานเด้อ... (ปล่อยมือเพื่อส่ง)'
                : 'กำลังฟังเสียงช่าง... (พูดแล้วปล่อยมือ)'}
          </span>
        </div>
      )}

      <button
        type="button"
        onClick={handleClickToggle}
        onPointerDown={handlePointerDown}
        onPointerUp={(event) => handlePointerEnd(event)}
        onPointerCancel={(event) => handlePointerEnd(event, true)}
        onPointerLeave={(event) => handlePointerEnd(event, true)}
        onContextMenu={(event) => event.preventDefault()}
        className={`relative p-2.5 rounded-xl font-bold transition flex items-center justify-center cursor-pointer select-none shrink-0 touch-none ${
          isListening
            ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/40 ring-2 ring-rose-400 scale-105'
            : isFlushing
              ? 'bg-amber-600 text-white shadow-lg shadow-amber-600/30 ring-2 ring-amber-400/60'
              : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:text-[var(--color-warning)] hover:bg-[var(--color-surface-3)] border border-[var(--color-border)]'
        }`}
        title={isFlushing ? 'กำลังถอดเสียงคลิปสุดท้ายก่อนส่ง' : 'แตะเพื่อสลับไมค์ หรือกดค้างแล้วปล่อยเพื่อส่งเสียง (Walkie-Talkie)'}
        aria-label={isFlushing ? 'กำลังถอดเสียง' : isListening ? 'หยุดฟังเสียง' : 'เริ่มฟังเสียง'}
      >
        {isListening ? (
          <>
            <span className="absolute inset-0 rounded-xl bg-rose-500 animate-ping opacity-30" />
            <Mic className="w-4 h-4 text-white relative z-10" />
          </>
        ) : isFlushing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Mic className="w-4 h-4" />
        )}
      </button>
    </div>
  );
};
