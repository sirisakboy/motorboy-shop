import React, { useState, useEffect, useRef } from 'react';
import { Mic, Radio } from 'lucide-react';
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
  const [isSupported, setIsSupported] = useState(true);
  const [dialect, setDialect] = useState<DialectMode>(speechService.getDialect());
  const { showToast } = useToast();
  const holdTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isHoldingRef = useRef(false);

  useEffect(() => {
    setIsSupported(speechService.isSupported());
    const unsub = speechService.subscribeDialect((d) => setDialect(d));
    return () => unsub();
  }, []);

  const handleStartListening = () => {
    const started = speechService.startListening(
      (transcript, isFinal) => {
        onTranscript(transcript);
      },
      (listening) => {
        setIsListening(listening);
      },
      { onError: (msg) => showToast(msg, 'error') }
    );

    if (started) {
      setIsListening(true);
    }
  };

  const handleStopListening = () => {
    speechService.stopListening();
    setIsListening(false);
  };

  // Toggle mode (Click)
  const handleClickToggle = () => {
    if (isListening) {
      handleStopListening();
    } else {
      handleStartListening();
    }
  };

  // Hold to talk handlers (Touch / Mouse)
  const handleTouchStart = () => {
    isHoldingRef.current = true;
    holdTimeoutRef.current = setTimeout(() => {
      handleStartListening();
    }, 100);
  };

  const handleTouchEnd = () => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
    }
    if (isHoldingRef.current && isListening) {
      // Rapid response: flush transcript with minimal 120ms debounce
      setTimeout(() => {
        handleStopListening();
        if (onSendVoiceMessage) {
          onSendVoiceMessage();
        }
      }, 120);
    }
    isHoldingRef.current = false;
  };

  if (!isSupported) {
    return null;
  }

  return (
    <div className="relative inline-flex items-center">
      {isListening && (
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 bg-[var(--color-accent)] text-white text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap shadow-lg flex items-center gap-1.5 animate-pulse z-20">
          <Radio className="w-3 h-3 animate-spin" />
          <span>
            {dialect === 'isan'
              ? 'กำลังฟังเสียงเว้าอีสานเด้อ... (ปล่อยมือเพื่อส่ง)'
              : 'กำลังฟังเสียงช่าง... (พูดแล้วปล่อยมือ)'}
          </span>
        </div>
      )}

      <button
        type="button"
        onClick={handleClickToggle}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleTouchStart}
        onMouseUp={handleTouchEnd}
        className={`relative p-2.5 rounded-xl font-bold transition flex items-center justify-center cursor-pointer select-none shrink-0 ${
          isListening
            ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/40 ring-2 ring-rose-400 scale-105'
            : 'bg-[var(--color-surface-2)] text-[var(--color-text-secondary)] hover:text-[var(--color-warning)] hover:bg-[var(--color-surface-3)] border border-[var(--color-border)]'
        }`}
        title="กดเพื่อพูด หรือ กดค้างแล้วพูด (Walkie-Talkie Mode สำหรับช่างมือเปื้อนน้ำมัน)"
      >
        {isListening ? (
          <>
            <span className="absolute inset-0 rounded-xl bg-rose-500 animate-ping opacity-30" />
            <Mic className="w-4 h-4 text-white relative z-10" />
          </>
        ) : (
          <Mic className="w-4 h-4" />
        )}
      </button>
    </div>
  );
};
