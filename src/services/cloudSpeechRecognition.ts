import { describeDeviceError } from '../lib/devicePermissions';
import { transcribeVoiceNote } from './voiceNoteService';

/**
 * Android 8.1/WebView-safe speech input. It records short utterances locally, then sends each
 * finished clip to the app's Cloudflare Workers AI Whisper endpoint. It never calls Android's
 * SpeechRecognizer or depends on Google Play services / a Google speech app.
 */
export class CloudSpeechRecognition {
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  lang = 'th-TH';

  onstart: ((event: unknown) => void) | null = null;
  onend: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string; message?: string }) => void) | null = null;
  onresult: ((event: CloudSpeechResultEvent) => void) | null = null;

  private state: 'idle' | 'starting' | 'listening' | 'stopping' = 'idle';
  private session = 0;
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleBuffer: Uint8Array | null = null;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private fallbackTimer: ReturnType<typeof setInterval> | null = null;
  private recorder: MediaRecorder | null = null;
  private recorderChunks: Blob[] = [];
  private recorderMime = 'audio/webm';
  private recorderSession = 0;
  private segmentStartedAt = 0;
  private lastLoudAt = 0;
  private loudFrames = 0;
  private noiseFloor = 0.012;
  private speechActive = false;
  private pendingTranscriptions = 0;
  private endRequested = false;
  private failed = false;

  start(): void {
    if (this.state !== 'idle') {
      throw Object.assign(new Error('recognition is already starting or active'), { name: 'InvalidStateError' });
    }

    const session = ++this.session;
    this.state = 'starting';
    this.endRequested = false;
    this.failed = false;
    this.pendingTranscriptions = 0;
    this.speechActive = false;
    this.loudFrames = 0;
    this.noiseFloor = 0.012;
    void this.openMicrophone(session);
  }

  /** Finish the current utterance, transcribe it, then dispatch end (used for push-to-talk). */
  stop(): void {
    if (this.state === 'idle' || this.state === 'stopping') return;
    this.state = 'stopping';
    this.endRequested = true;
    this.clearMonitors();
    this.speechActive = false;
    if (this.recorder?.state === 'recording') this.stopCurrentSegment(true);
    else if (!this.recorder) this.releaseCapture();
    this.finishIfReady(this.session);
  }

  /** Cancel without submitting audio (used when closing a call or muting). */
  abort(): void {
    if (this.state === 'idle') return;
    this.session++;
    this.state = 'idle';
    this.endRequested = true;
    this.clearMonitors();
    const recorder = this.recorder;
    this.recorder = null;
    this.recorderChunks = [];
    try {
      if (recorder?.state === 'recording') {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.stop();
      }
    } catch {
      // Abort still releases the microphone if this WebView's recorder is already closing.
    }
    this.releaseCapture();
    this.onend?.({});
  }

  private async openMicrophone(session: number): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw Object.assign(new Error('ไมโครโฟนผ่าน WebView ไม่พร้อมใช้งาน'), { name: 'UnsupportedError' });
      }
      if (typeof MediaRecorder === 'undefined') {
        throw Object.assign(new Error('WebView นี้ไม่รองรับ MediaRecorder — อัปเดต Android System WebView แล้วลองใหม่'), { name: 'UnsupportedError' });
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session !== this.session || this.state !== 'starting') {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      this.recorderMime = pickMimeType();
      this.configureVoiceActivityMonitor(stream);
      this.state = 'listening';
      this.onstart?.({});
    } catch (err) {
      if (session !== this.session) return;
      const name = (err as { name?: string } | null)?.name || '';
      const error = name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'not-allowed'
        : name === 'NotFoundError' || name === 'DevicesNotFoundError'
          ? 'audio-capture'
          : 'service-not-allowed';
      const message = name === 'UnsupportedError'
        ? String((err as { message?: string })?.message || err)
        : describeDeviceError('microphone', err);
      this.reportFatal(error, message, session);
    }
  }

  private configureVoiceActivityMonitor(stream: MediaStream): void {
    const audioWindow = window as any;
    const contextConstructor = audioWindow.AudioContext || audioWindow.webkitAudioContext;
    if (!contextConstructor) {
      // Old WebViews without Web Audio still work, but use sparse 5-second clips instead of VAD.
      this.startFixedSegmentFallback();
      return;
    }

    try {
      const context = new contextConstructor();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      this.audioContext = context;
      this.analyser = analyser;
      this.sampleBuffer = new Uint8Array(analyser.fftSize);
      void context.resume().catch(() => {
        // Audio graph sampling may still work in older WebViews even if resume() rejects.
      });
      this.meterTimer = setInterval(() => this.sampleAudioLevel(), 100);
    } catch {
      // MediaRecorder is the essential API; fall back if an old WebView lacks a usable analyser.
      this.releaseAudioContext();
      this.startFixedSegmentFallback();
    }
  }

  private sampleAudioLevel(): void {
    if (this.state !== 'listening' || !this.analyser || !this.sampleBuffer) return;
    this.analyser.getByteTimeDomainData(this.sampleBuffer);
    let sum = 0;
    for (let i = 0; i < this.sampleBuffer.length; i++) {
      const value = (this.sampleBuffer[i] - 128) / 128;
      sum += value * value;
    }
    const rms = Math.sqrt(sum / this.sampleBuffer.length);
    const threshold = Math.max(0.025, this.noiseFloor * 2.1 + 0.01);
    const now = Date.now();

    if (rms > threshold) {
      this.loudFrames++;
      if (!this.speechActive && this.loudFrames === 1) {
        // Start on the first loud frame to preserve Thai initial consonants; a lone transient is
        // discarded on the next quiet frame unless a second loud sample confirms speech.
        this.segmentStartedAt = now;
        this.lastLoudAt = now;
        this.startSegment();
      } else if (!this.speechActive && this.loudFrames >= 2) {
        this.speechActive = true;
        this.lastLoudAt = now;
      } else if (this.speechActive) {
        this.lastLoudAt = now;
      }
    } else {
      const unconfirmedTransient = !this.speechActive && this.loudFrames === 1;
      this.loudFrames = 0;
      if (!this.speechActive) this.noiseFloor = this.noiseFloor * 0.9 + rms * 0.1;
      if (unconfirmedTransient) this.stopCurrentSegment(false);
      if (this.speechActive && now - this.lastLoudAt >= 750) {
        this.speechActive = false;
        this.stopCurrentSegment(true);
      }
    }

    if (this.speechActive && now - this.segmentStartedAt >= 7_000) {
      // Stay below Workers AI Whisper's 300 KB raw audio cap; the next phrase gets a fresh clip.
      this.speechActive = false;
      this.stopCurrentSegment(true);
    }
  }

  private startFixedSegmentFallback(): void {
    this.startSegment();
    this.fallbackTimer = setInterval(() => {
      if (this.state !== 'listening') return;
      this.stopCurrentSegment(true);
      if (!this.recorder) this.startSegment();
    }, 5_000);
  }

  private startSegment(): void {
    if (this.state !== 'listening' || !this.stream || this.recorder) return;
    try {
      const recorder = new MediaRecorder(this.stream, this.recorderMime ? { mimeType: this.recorderMime } : undefined);
      const session = this.session;
      const chunks: Blob[] = [];
      this.recorder = recorder;
      this.recorderChunks = chunks;
      this.recorderSession = session;
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (session === this.session) this.reportFatal('audio-capture', 'อัดเสียงจากไมโครโฟนไม่ได้ — ปิดแอปอื่นที่ใช้ไมค์แล้วลองใหม่', session);
      };
      recorder.onstop = () => {
        if (this.recorder === recorder) this.recorder = null;
        if (this.recorderChunks === chunks) this.recorderChunks = [];
        const blob = new Blob(chunks, { type: recorder.mimeType || this.recorderMime || 'audio/webm' });
        if (session === this.session && this.state !== 'idle' && blob.size >= 512) {
          this.enqueueTranscription(blob, blob.type || this.recorderMime, session);
        }
        if (this.state === 'stopping') {
          this.releaseCapture(); // stop the physical mic as soon as the final blob is safe to upload
          this.finishIfReady(session);
        }
      };
      recorder.start(250);
    } catch (err) {
      this.reportFatal('audio-capture', `เริ่มอัดเสียงไม่ได้ — ${String((err as Error)?.message || err)}`, this.session);
    }
  }

  private stopCurrentSegment(transcribe: boolean): void {
    const recorder = this.recorder;
    if (!recorder) return;
    if (!transcribe) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      this.recorder = null;
      this.recorderChunks = [];
    }
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch (err) {
      if (transcribe) this.reportFatal('audio-capture', `ปิดการอัดเสียงไม่ได้ — ${String((err as Error)?.message || err)}`, this.session);
    }
  }

  private enqueueTranscription(blob: Blob, mimeType: string, session: number): void {
    this.pendingTranscriptions++;
    void transcribeVoiceNote(blob, mimeType, 'workers-ai').then(({ text }) => {
      if (session !== this.session || !text.trim()) return;
      const result = makeFinalResult(text.trim());
      this.onresult?.(result);
      if (!this.continuous && this.state === 'listening') {
        this.state = 'stopping';
        this.endRequested = true;
        this.clearMonitors();
        if (this.recorder?.state === 'recording') this.stopCurrentSegment(false);
      }
    }).catch((err) => {
      if (session !== this.session) return;
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      if (/ไม่พบคำพูด|ไม่พบเสียงพูด/i.test(rawMessage)) return; // Ambient shop noise is not a fatal mic error.
      const message = /failed to fetch|networkerror|network request failed/i.test(rawMessage)
        ? 'ส่งเสียงไปถอดข้อความไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองเปิดไมค์อีกครั้ง'
        : rawMessage || 'ถอดเสียงไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่';
      this.reportFatal('network', message, session);
    }).finally(() => {
      if (session !== this.session) return;
      this.pendingTranscriptions = Math.max(0, this.pendingTranscriptions - 1);
      this.finishIfReady(session);
    });
  }

  private finishIfReady(session: number): void {
    if (session !== this.session || !this.endRequested || this.pendingTranscriptions > 0 || this.recorder) return;
    if (this.state === 'idle') return;
    this.state = 'idle';
    this.clearMonitors();
    this.releaseCapture();
    this.onend?.({});
  }

  private reportFatal(error: string, message: string, session: number): void {
    if (session !== this.session || this.failed) return;
    this.failed = true;
    this.state = 'stopping';
    this.endRequested = true;
    this.clearMonitors();
    this.stopCurrentSegment(false);
    this.pendingTranscriptions = 0;
    this.releaseCapture();
    this.onError(error, message);
    this.state = 'idle';
    this.onend?.({});
  }

  private onError(error: string, message: string): void {
    this.onerror?.({ error, message });
  }

  private clearMonitors(): void {
    if (this.meterTimer) clearInterval(this.meterTimer);
    if (this.fallbackTimer) clearInterval(this.fallbackTimer);
    this.meterTimer = null;
    this.fallbackTimer = null;
  }

  private releaseAudioContext(): void {
    try {
      this.audioContext?.close();
    } catch {
      // Ignore cleanup errors.
    }
    this.audioContext = null;
    this.analyser = null;
    this.sampleBuffer = null;
  }

  private releaseCapture(): void {
    this.releaseAudioContext();
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try { track.stop(); } catch { /* track may already have ended */ }
      });
      this.stream = null;
    }
  }
}

interface CloudSpeechResultEvent {
  resultIndex: number;
  results: {
    length: number;
    0: {
      isFinal: boolean;
      length: number;
      0: { transcript: string; confidence: number };
    };
  };
}

function makeFinalResult(transcript: string): CloudSpeechResultEvent {
  const result = {
    isFinal: true,
    length: 1,
    0: { transcript, confidence: 1 },
  };
  return { resultIndex: 0, results: { length: 1, 0: result } };
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    try {
      if (MediaRecorder.isTypeSupported?.(type)) return type;
    } catch {
      // Older WebViews can throw for unsupported codec strings; try the next type.
    }
  }
  return '';
}
