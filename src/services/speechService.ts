import { DialectMode } from '../types';
import { pickBestWorkshopTranscript } from './voiceTranslationBridge';
import {
  acquireMicrophoneUse,
  MICROPHONE_BUSY_MESSAGE,
  queryPermissionState,
  speechErrorThai,
  speechStartErrorThai,
} from '../lib/devicePermissions';
// สมองกลางงานเสียง (pure): เลือกเสียงไทย + หั่นท่อนอ่าน + ไวยากรณ์คำสั่งทางด่วน
// ย้ายตรรกะออกมาที่นี่เพื่อให้เทสต์ออฟไลน์ได้ และให้ทุกจอใช้กติกาเดียวกัน (มติลูกพี่ รอบอัปเกรดเสียง)
import { pickThaiVoice, chunkThaiForTts, hasThaiVoice, TTS_CHUNK_MAX } from '../lib/voiceEngine';

/**
 * Speech Recognition and Audio Synthesis Service for Workshop Hands-Free
 * Optimized for low-latency streaming audio response & Thai/Isan dialect
 */

type SpeechResultCallback = (text: string, isFinal: boolean) => void;
type SpeechStateCallback = (isListening: boolean) => void;
type DialectCallback = (dialect: DialectMode) => void;

export class SpeechService {
  private recognition: any = null;
  private isListening: boolean = false;
  private isStartPending: boolean = false;
  /** True while a stopped recognizer is still dispatching its final result/end event. */
  private isStopPending: boolean = false;
  private stopWaiters = new Set<() => void>();
  private releaseMicrophoneLease: (() => void) | null = null;
  private microphoneReleaseTimer: ReturnType<typeof setTimeout> | null = null;
  private microphoneOwner: string | null = null;
  private latestTranscript: string = '';
  private onResultCallback: SpeechResultCallback | null = null;
  private onStateChangeCallback: SpeechStateCallback | null = null;
  private onSpeechErrorCallback: ((message: string) => void) | null = null;

  // Dialect state (Isan vs Central Thai vs Auto)
  private currentDialect: DialectMode = 'auto';
  private dialectListeners: Set<DialectCallback> = new Set();

  // Voice speed & concise mode
  private speechRate: number = 1.15;
  private conciseVoiceMode: boolean = false;
  private rateListeners: Set<(rate: number) => void> = new Set();
  private conciseListeners: Set<(concise: boolean) => void> = new Set();

  // Speech synthesis queue & state
  private isCurrentlySpeaking: boolean = false;
  private currentSpeakingMessageId: string | null = null;
  private speakingListeners: Set<(isSpeaking: boolean, messageId: string | null) => void> = new Set();
  private cachedThaiVoice: SpeechSynthesisVoice | null = null;
  private thaiVoiceAvailable: boolean = false;
  private audioQueue: string[] = [];
  private isProcessingQueue: boolean = false;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private resumeInterval: any = null;
  private speakSessionId: number = 0;
  private speakStartTimer: any = null;
  private speechWatchdogTimer: any = null;

  // Streaming Speech buffer state for ultra-low latency response
  private streamMessageId: string | null = null;
  private streamSpokenCharIndex: number = 0;
  private isStreamActive: boolean = false;
  private lastCleanedText: string = '';

  constructor() {
    if (typeof window !== 'undefined') {
      // Load saved dialect
      const savedDialect = localStorage.getItem('motorboy:dialect') as DialectMode;
      if (savedDialect && ['auto', 'isan', 'central'].includes(savedDialect)) {
        this.currentDialect = savedDialect;
      }

      // Load saved speech rate & concise mode
      const savedRate = parseFloat(localStorage.getItem('motorboy:tts_rate') || '1.15');
      if (Number.isFinite(savedRate) && savedRate >= 0.7 && savedRate <= 1.8) {
        this.speechRate = savedRate;
      }
      this.conciseVoiceMode = localStorage.getItem('motorboy:tts_concise') === 'true';

      // Initialize Speech Recognition
      const SpeechRecognition =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition ||
        (window as any).mozSpeechRecognition;

      if (SpeechRecognition) {
        try {
          this.recognition = new SpeechRecognition();
          this.recognition.continuous = true;
          this.recognition.interimResults = true;
          this.recognition.maxAlternatives = 3;
          this.recognition.lang = 'th-TH'; // Standard Thai and Isan accent recognized

          this.recognition.onstart = () => {
            // A delayed start after abort must not reclaim the microphone behind a newer feature.
            if (!this.isStartPending) {
              try { this.recognition?.abort?.(); } catch { /* ignore stale start */ }
              return;
            }
            this.isStartPending = false;
            this.isStopPending = false;
            this.isListening = true;
            this.onStateChangeCallback?.(true);
          };

          this.recognition.onend = () => {
            this.isStartPending = false;
            this.isStopPending = false;
            this.isListening = false;
            this.releaseMicrophoneUse();
            this.onStateChangeCallback?.(false);
            this.resolveStopWaiters();
          };

          this.recognition.onerror = (event: any) => {
            console.warn('Speech recognition error:', event.error);
            this.isStartPending = false;
            this.isStopPending = false;
            this.isListening = false;
            this.deferMicrophoneRelease();
            this.onStateChangeCallback?.(false);
            const reportError = this.onSpeechErrorCallback;
            if (reportError) {
              const errorCode = String(event?.error ?? '');
              const explicitMessage = String(event?.message ?? '').trim();
              if (explicitMessage) {
                reportError(explicitMessage);
              } else {
                void queryPermissionState('microphone').then((state) => {
                  const thai = speechErrorThai(errorCode, state);
                  if (thai) reportError(thai);
                });
              }
            }
            this.resolveStopWaiters();
          };

          this.recognition.onresult = (event: any) => {
            let interimTranscript = '';
            let finalTranscript = '';

            for (let i = event.resultIndex; i < event.results.length; ++i) {
              const res = event.results[i];
              if (res.isFinal) {
                const alts: string[] = [];
                for (let j = 0; j < res.length; j++) {
                  const t = res[j]?.transcript;
                  if (t) alts.push(t);
                }
                finalTranscript += pickBestWorkshopTranscript(alts);
              } else {
                interimTranscript += res[0].transcript;
              }
            }

            const currentText = (finalTranscript || interimTranscript).trim();
            if (currentText) {
              this.latestTranscript = currentText;
            }
            if (currentText && this.onResultCallback) {
              this.onResultCallback(currentText, Boolean(finalTranscript));
            }
          };
        } catch (err) {
          console.warn('Could not initialize SpeechRecognition:', err);
        }
      }

      // Pre-warm SpeechSynthesis voices
      this.initVoices();
      if ('speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = () => this.initVoices();
      }
    }
  }

  private releaseMicrophoneUse() {
    if (this.microphoneReleaseTimer) {
      clearTimeout(this.microphoneReleaseTimer);
      this.microphoneReleaseTimer = null;
    }
    this.releaseMicrophoneLease?.();
    this.releaseMicrophoneLease = null;
    this.microphoneOwner = null;
  }

  /** Release if a browser fails to dispatch `end` after abort/error; normal release is onend. */
  private deferMicrophoneRelease() {
    if (this.microphoneReleaseTimer) clearTimeout(this.microphoneReleaseTimer);
    const lease = this.releaseMicrophoneLease;
    if (!lease) {
      this.microphoneReleaseTimer = null;
      return;
    }
    this.microphoneReleaseTimer = setTimeout(() => {
      // An old abort/error timer must never release a newer recognition session's lease.
      if (this.releaseMicrophoneLease !== lease) return;
      this.releaseMicrophoneUse();
      if (this.isStopPending) {
        this.isStopPending = false;
        this.resolveStopWaiters();
      }
    }, 1500);
  }

  private initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      // เลือกเสียงไทยด้วยกติกาให้คะแนนกลาง (voiceEngine): th-TH ตรง > th > ชื่อพรีเมียม > เสียงในเครื่อง
      // ของเดิม find() ตัวแรกที่คุณสมบัติครบ → เครื่องที่มีเสียงไทยหลายตัวได้ตัวคุณภาพต่ำแบบลอตเตอรี่
      this.cachedThaiVoice = pickThaiVoice(voices as any) as SpeechSynthesisVoice | null;
      this.thaiVoiceAvailable = hasThaiVoice(voices as any);
    } catch (e) {
      // ignore
    }
  }

  /** เครื่องนี้มีเสียงไทยให้ TTS ไหม — จริงเท็จตรง ๆ ให้ UI เตือนได้ (ไม่แอบใช้เสียงอังกฤษอ่านไทย) */
  public hasThaiVoice(): boolean {
    return this.thaiVoiceAvailable;
  }

  /**
   * Pre-warms browser speech synthesis and refreshes voice list (call on user interaction).
   */
  public primeSpeech() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      this.initVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      // ignore
    }
  }

  // --- DIALECT MANAGEMENT ---
  public getDialect(): DialectMode {
    return this.currentDialect;
  }

  public setDialect(dialect: DialectMode) {
    this.currentDialect = dialect;
    if (typeof window !== 'undefined') {
      localStorage.setItem('motorboy:dialect', dialect);
    }
    this.dialectListeners.forEach(cb => {
      try {
        cb(dialect);
      } catch (err) {
        console.warn('Dialect listener error:', err);
      }
    });
  }

  public subscribeDialect(callback: DialectCallback): () => void {
    this.dialectListeners.add(callback);
    callback(this.currentDialect);
    return () => {
      this.dialectListeners.delete(callback);
    };
  }

  // --- SPEECH RATE & CONCISE MODE ---
  public getSpeechRate(): number {
    return this.speechRate;
  }

  public setSpeechRate(rate: number) {
    const clamped = Math.min(1.8, Math.max(0.7, Number(rate) || 1.15));
    this.speechRate = clamped;
    if (typeof window !== 'undefined') {
      localStorage.setItem('motorboy:tts_rate', String(clamped));
    }
    this.rateListeners.forEach((cb) => {
      try {
        cb(clamped);
      } catch {
        // ignore
      }
    });
  }

  public subscribeSpeechRate(callback: (rate: number) => void): () => void {
    this.rateListeners.add(callback);
    callback(this.speechRate);
    return () => {
      this.rateListeners.delete(callback);
    };
  }

  public getConciseVoiceMode(): boolean {
    return this.conciseVoiceMode;
  }

  public setConciseVoiceMode(enabled: boolean) {
    this.conciseVoiceMode = Boolean(enabled);
    if (typeof window !== 'undefined') {
      localStorage.setItem('motorboy:tts_concise', String(this.conciseVoiceMode));
    }
    this.conciseListeners.forEach((cb) => {
      try {
        cb(this.conciseVoiceMode);
      } catch {
        // ignore
      }
    });
  }

  public subscribeConciseVoiceMode(callback: (concise: boolean) => void): () => void {
    this.conciseListeners.add(callback);
    callback(this.conciseVoiceMode);
    return () => {
      this.conciseListeners.delete(callback);
    };
  }

  // --- SPEECH RECOGNITION (STT) ---
  public isSupported(): boolean {
    return Boolean(this.recognition);
  }

  public getLatestTranscript(): string {
    return this.latestTranscript.trim();
  }

  public consumeLatestTranscript(): string {
    const t = this.latestTranscript.trim();
    this.latestTranscript = '';
    return t;
  }

  public startListening(
    onResult: SpeechResultCallback,
    onStateChange?: SpeechStateCallback,
    options?: { continuous?: boolean; owner?: string; onError?: (message: string) => void }
  ) {
    if (!this.recognition) {
      console.warn('Web Speech API is not supported in this browser.');
      onStateChange?.(false);
      options?.onError?.('เบราว์เซอร์นี้ยังไม่รองรับการฟังเสียง — อัปเดตเบราว์เซอร์หรือ Android System WebView แล้วลองใหม่');
      return false;
    }

    const owner = options?.owner ?? 'default';
    // One recognizer instance may be refreshed by its current UI owner, but a second feature
    // must not hijack its callbacks or pretend it acquired the same microphone session.
    if (this.isListening || this.isStartPending || this.isStopPending) {
      if (this.microphoneOwner !== owner) {
        onStateChange?.(false);
        options?.onError?.(MICROPHONE_BUSY_MESSAGE);
        return false;
      }
      this.onResultCallback = onResult;
      if (onStateChange) this.onStateChangeCallback = onStateChange;
      this.onSpeechErrorCallback = options?.onError ?? null;
      return true;
    }

    this.onResultCallback = onResult;
    if (onStateChange) this.onStateChangeCallback = onStateChange;
    this.onSpeechErrorCallback = options?.onError ?? null;

    // SpeechRecognition fires onstart asynchronously; reserve the same page-level lease used by
    // audio getUserMedia before calling start(), so a second API cannot prompt/open the mic in parallel.
    const releaseMicrophone = acquireMicrophoneUse('speech-recognition');
    if (!releaseMicrophone) {
      onStateChange?.(false);
      options?.onError?.(MICROPHONE_BUSY_MESSAGE);
      return false;
    }
    this.releaseMicrophoneLease = releaseMicrophone;
    this.microphoneOwner = owner;

    try {
      // Reserve before stopSpeaking(): it notifies listeners synchronously, and a voice-call
      // listener can call resumeListening() again. Without the reservation that re-entrant call
      // races for the same lease, reports a false "microphone busy", and mutes the outer start.
      this.latestTranscript = '';
      this.recognition.continuous = options?.continuous ?? true;
      this.isStopPending = false;
      this.isStartPending = true;
      this.stopSpeaking();
      this.recognition.start();
      return true;
    } catch (e) {
      this.isStartPending = false;
      this.isStopPending = false;
      this.releaseMicrophoneUse();
      console.warn('SpeechRecognition start error:', e);
      options?.onError?.(speechStartErrorThai(e));
      onStateChange?.(false);
      return false;
    }
  }

  public stopListening(owner?: string, options: { flush?: boolean } = {}): Promise<void> {
    if (owner && this.microphoneOwner !== owner) return Promise.resolve();
    if (!this.recognition) return Promise.resolve();

    if (this.isStopPending) {
      return new Promise((resolve) => this.stopWaiters.add(resolve));
    }
    if (!this.isListening && !this.isStartPending) return Promise.resolve();

    const wasStarting = this.isStartPending;
    const wasActive = this.isListening || wasStarting;
    const leaseAtStop = this.releaseMicrophoneLease;
    const shouldFlush = Boolean(options.flush);
    const canFlushCurrentAudio = shouldFlush && !wasStarting;
    this.isStartPending = false;
    this.isListening = false;
    this.isStopPending = shouldFlush;
    if (wasActive) this.onStateChangeCallback?.(false);

    const stopped = shouldFlush
      ? new Promise<void>((resolve) => this.stopWaiters.add(resolve))
      : Promise.resolve();
    try {
      if (canFlushCurrentAudio && typeof this.recognition.stop === 'function') {
        // PTT release finalizes the captured clip; resolve only after final results and `end` arrive.
        this.recognition.stop();
      } else if (typeof this.recognition.abort === 'function') {
        // No clip exists before onstart; abort cancels a pending permission prompt instead of waiting on it.
        this.recognition.abort();
      } else {
        this.recognition.stop();
      }
    } catch {
      // A broken recognizer must not leave a flush waiter or microphone lease hanging.
      this.isStopPending = false;
      this.deferMicrophoneRelease();
      this.resolveStopWaiters();
    }
    if (wasActive && !canFlushCurrentAudio && leaseAtStop && this.releaseMicrophoneLease === leaseAtStop) {
      this.deferMicrophoneRelease();
    }
    return stopped;
  }

  private resolveStopWaiters() {
    const waiters = [...this.stopWaiters];
    this.stopWaiters.clear();
    waiters.forEach((resolve) => resolve());
  }

  // --- SPEECH SYNTHESIS (TTS) ---
  public isSpeaking(): boolean {
    return this.isCurrentlySpeaking && typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking;
  }

  public isSpeakingOrQueued(): boolean {
    const nativeBusy =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      (window.speechSynthesis.speaking || window.speechSynthesis.pending);
    return this.isCurrentlySpeaking || this.isProcessingQueue || this.audioQueue.length > 0 || nativeBusy;
  }

  public getSpeakingMessageId(): string | null {
    return this.currentSpeakingMessageId;
  }

  public subscribeSpeaking(callback: (isSpeaking: boolean, messageId: string | null) => void): () => void {
    this.speakingListeners.add(callback);
    callback(this.isCurrentlySpeaking, this.currentSpeakingMessageId);
    return () => {
      this.speakingListeners.delete(callback);
    };
  }

  private notifySpeaking(isSpeaking: boolean, messageId: string | null = null) {
    this.isCurrentlySpeaking = isSpeaking;
    this.currentSpeakingMessageId = isSpeaking ? messageId : null;
    this.speakingListeners.forEach(cb => {
      try {
        cb(isSpeaking, this.currentSpeakingMessageId);
      } catch (err) {
        console.warn('Speaking listener error:', err);
      }
    });
  }

  /**
   * Sanitizes text for clean, natural-sounding Thai and Isan voice output.
   * Strips all JSON, garage_action blocks, code fences, markdown syntax, URLs, and noisy symbols.
   */
  public cleanTextForSpeech(text: string): string {
    if (!text) return '';

    return text
      // Remove garage_action blocks completely
      .replace(/```garage_action[\s\S]*?```/g, '')
      .replace(/```json[\s\S]*?```/g, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]*`/g, '')
      // Remove markdown headings, bold, italics, links, images
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/!\[.*?\]\(.*?\)/g, '')
      .replace(/\[(.*?)\]\(.*?\)/g, '$1')
      .replace(/[*_#~|>[\]]/g, '')
      // Remove bullet dashes / numbers at start of lines
      .replace(/^[\s]*[-•*]\s+/gm, '')
      .replace(/^[\s]*\d+\.\s+/gm, '')
      // Replace technical abbreviations with natural Thai spoken phrases
      .replace(/110i/gi, 'ร้อยสิบไอ')
      .replace(/125i/gi, 'ร้อยยี่สิบห้าไอ')
      .replace(/160/g, 'ร้อยหกสิบ')
      .replace(/150/g, 'ร้อยห้าสิบ')
      .replace(/Nm\b/gi, 'นิวตันเมตร')
      .replace(/kgf\.m/gi, 'กิโลกรัมแรงเมตร')
      .replace(/PSI\b/gi, 'พีเอสไอ')
      .replace(/Bar\b/gi, 'บาร์')
      .replace(/mm\b/gi, 'มิลลิเมตร')
      .replace(/PGM-FI/gi, 'พีจีเอ็มเอฟไอ')
      .replace(/CVT\b/gi, 'ซีวีที')
      .replace(/OBD\b/gi, 'โอ บี ดี')
      // Strip emojis
      .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
      // Collapse whitespace
      .replace(/\n+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /**
   * Starts or streams speech for a message in real-time as text arrives from AI.
   * This solves the delay completely by playing the first sentence immediately!
   */
  public initStreamSession(messageId: string) {
    this.stopSpeaking();
    this.streamMessageId = messageId;
    this.streamSpokenCharIndex = 0;
    this.isStreamActive = true;
    this.lastCleanedText = '';
    this.audioQueue = [];
  }

  /**
   * Feeds partial streamed text as it arrives from the AI.
   * As soon as a complete sentence or clause is ready, it queues and starts speaking instantly.
   */
  public feedStreamChunk(fullTextSoFar: string, messageId: string) {
    if (!this.isStreamActive || this.streamMessageId !== messageId) {
      this.initStreamSession(messageId);
    }

    // Clean text up to this point
    const cleaned = this.cleanTextForSpeech(fullTextSoFar);
    this.lastCleanedText = cleaned;
    if (!cleaned || cleaned.length <= this.streamSpokenCharIndex) return;

    const remaining = cleaned.slice(this.streamSpokenCharIndex);

    // Look for natural sentence breaks in Thai/Isan:
    // Punctuation, newlines, or sentence closing particles (ครับ, ค่ะ, จ้า, เด้อ, นะจ๊ะ, ลูกพี่, เรียบร้อย, บ่ลูกพี่)
    // Or if remaining is long enough (> 50 chars) and has whitespace
    const delimiters = /(?:\.|\?|!|\n|เด้อครับ|เด้อจ้า|ครับลูกพี่|จ้าลูกพี่|นะจ๊ะ|เด้อ|ครับ|จ้า|ค่ะ)\s*/;
    const match = remaining.match(delimiters);

    if (match && typeof match.index === 'number') {
      const boundary = match.index + match[0].length;
      const sentence = remaining.slice(0, boundary).trim();

      if (sentence.length >= 6) {
        this.streamSpokenCharIndex += boundary;
        this.enqueueUtterance(sentence, messageId);
      }
    } else if (remaining.length > 52) {
      // Chunk exceeded 52 chars without punctuation - split earlier for crisp initial latency
      const spaceIdx = remaining.lastIndexOf(' ', 52);
      const splitPoint = spaceIdx > 20 ? spaceIdx : 52;
      const chunk = remaining.slice(0, splitPoint).trim();
      if (chunk.length >= 6) {
        this.streamSpokenCharIndex += splitPoint;
        this.enqueueUtterance(chunk, messageId);
      }
    }
  }

  /**
   * Called when AI streaming finishes to speak any trailing words left in the buffer.
   */
  public finishStream(messageId: string) {
    if (this.streamMessageId === messageId && this.isStreamActive) {
      if (this.lastCleanedText && this.lastCleanedText.length > this.streamSpokenCharIndex) {
        const tail = this.lastCleanedText.slice(this.streamSpokenCharIndex).trim();
        if (tail.length >= 2) {
          this.streamSpokenCharIndex = this.lastCleanedText.length;
          this.enqueueUtterance(tail, messageId);
        }
      }
      this.isStreamActive = false;
    }
  }

  /**
   * Enqueues a sanitized sentence for seamless speech queue playback.
   */
  private enqueueUtterance(text: string, messageId: string) {
    if (!text || text.length < 2) return;
    this.audioQueue.push(text);

    if (!this.isProcessingQueue) {
      const sessionId = this.speakSessionId;
      this.isProcessingQueue = true;
      this.notifySpeaking(true, messageId);
      this.processQueue(messageId, sessionId);
    }
  }

  /**
   * Processes the audio queue sequentially with zero gaps.
   */
  private processQueue(messageId: string, sessionId: number = this.speakSessionId) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (sessionId !== this.speakSessionId) return;

    if (this.speechWatchdogTimer) {
      clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = null;
    }

    if (this.audioQueue.length === 0) {
      this.isProcessingQueue = false;
      this.notifySpeaking(false, null);
      if (this.resumeInterval) {
        clearInterval(this.resumeInterval);
        this.resumeInterval = null;
      }
      return;
    }

    this.isProcessingQueue = true;
    const nextText = this.audioQueue.shift()!;

    // Make sure voice synthesis is awake & active (fixes browser pause bug)
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch (e) {
      // ignore
    }

    // Keep synthesis awake on long utterances
    if (!this.resumeInterval) {
      this.resumeInterval = setInterval(() => {
        if (window.speechSynthesis.speaking && window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      }, 3000);
    }

    const utterance = new SpeechSynthesisUtterance(nextText);
    utterance.lang = 'th-TH';
    // Configurable rate for garage mechanic communication
    utterance.rate = this.speechRate;
    utterance.pitch = 1.04;

    if (this.cachedThaiVoice) {
      utterance.voice = this.cachedThaiVoice;
    } else {
      const voices = window.speechSynthesis.getVoices();
      const thai = voices.find(v => v.lang.toLowerCase().startsWith('th'));
      if (thai) {
        this.cachedThaiVoice = thai;
        utterance.voice = thai;
      }
    }

    this.activeUtterance = utterance;

    // Watchdog in case browser TTS stalls without firing onend
    const maxChunkMs = Math.max(10000, nextText.length * 220);
    this.speechWatchdogTimer = setTimeout(() => {
      if (sessionId !== this.speakSessionId) return;
      if (this.activeUtterance === utterance) {
        this.activeUtterance = null;
        this.processQueue(messageId, sessionId);
      }
    }, maxChunkMs);

    utterance.onstart = () => {
      if (sessionId !== this.speakSessionId) return;
      this.notifySpeaking(true, messageId);
    };

    utterance.onend = () => {
      if (this.speechWatchdogTimer) {
        clearTimeout(this.speechWatchdogTimer);
        this.speechWatchdogTimer = null;
      }
      if (sessionId !== this.speakSessionId) return;
      this.activeUtterance = null;
      // Immediately proceed to next item in queue without gap
      this.processQueue(messageId, sessionId);
    };

    utterance.onerror = (e) => {
      if (this.speechWatchdogTimer) {
        clearTimeout(this.speechWatchdogTimer);
        this.speechWatchdogTimer = null;
      }
      if (sessionId !== this.speakSessionId) return;
      console.warn('Utterance speech error:', e);
      this.activeUtterance = null;
      this.processQueue(messageId, sessionId);
    };

    try {
      this.notifySpeaking(true, messageId);
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      if (this.speechWatchdogTimer) {
        clearTimeout(this.speechWatchdogTimer);
        this.speechWatchdogTimer = null;
      }
      console.warn('speechSynthesis.speak failed:', err);
      this.activeUtterance = null;
      this.processQueue(messageId, sessionId);
    }
  }

  /**
   * Speak a complete text directly (e.g. from clicking the audio icon or toggle).
   */
  public speak(text: string, messageId?: string, onEnd?: () => void) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const targetMsgId = messageId || 'default';

    // If already speaking this message, toggle to stop
    if (this.isCurrentlySpeaking && this.currentSpeakingMessageId === targetMsgId) {
      this.stopSpeaking();
      return;
    }

    const hadActiveNativeSpeech =
      window.speechSynthesis.speaking || window.speechSynthesis.pending;

    this.stopSpeaking();

    const clean = this.cleanTextForSpeech(text);
    if (!clean) {
      this.notifySpeaking(false, null);
      return;
    }

    // หั่นท่อนอ่านด้วยตัวหั่นภาษาไทยจริง (voiceEngine): ไทยไม่มีช่องว่าง — ตัวเก่าพึ่ง lastIndexOf(' ')
    // เลย hard-cut กลางประโยค/กลางจำนวนเงินตลอด · ตัวใหม่ย้อนหาจุดหยุดประโยคและไม่ตัดกลางตัวเลข
    const chunks: string[] = chunkThaiForTts(clean, TTS_CHUNK_MAX);

    const sessionId = this.speakSessionId;
    this.audioQueue = chunks.slice(0, 10); // Speak up to 10 focused chunks (~1000 chars max for short concise responses)
    this.isProcessingQueue = true;

    // Notify synchronously BEFORE registering onEnd so callers immediately see speaking=true
    // and SpeechRecognition won't immediately cancel the utterance in the same tick.
    this.notifySpeaking(true, targetMsgId);

    if (onEnd) {
      const endCheck = (speaking: boolean) => {
        if (!speaking) {
          this.speakingListeners.delete(endCheck);
          onEnd();
        }
      };
      this.speakingListeners.add(endCheck);
    }

    // In Chromium, calling speechSynthesis.cancel() and speak() in the exact same tick
    // can silently drop the new utterance; deferring briefly avoids this bug cleanly.
    const delayMs = hadActiveNativeSpeech ? 60 : 10;
    this.speakStartTimer = setTimeout(() => {
      this.speakStartTimer = null;
      if (sessionId !== this.speakSessionId) return;
      this.processQueue(targetMsgId, sessionId);
    }, delayMs);
  }

  /**
   * Stops all currently playing speech and flushes audio queues instantly.
   */
  public stopSpeaking() {
    this.speakSessionId += 1;
    if (this.speakStartTimer) {
      clearTimeout(this.speakStartTimer);
      this.speakStartTimer = null;
    }
    if (this.speechWatchdogTimer) {
      clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = null;
    }
    this.audioQueue = [];
    this.isProcessingQueue = false;
    this.isStreamActive = false;
    this.streamMessageId = null;
    this.streamSpokenCharIndex = 0;
    this.activeUtterance = null;

    if (this.resumeInterval) {
      clearInterval(this.resumeInterval);
      this.resumeInterval = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch (e) {
        // ignore
      }
    }

    this.notifySpeaking(false, null);
  }
}

export const speechService = new SpeechService();
