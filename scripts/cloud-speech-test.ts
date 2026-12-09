import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let audioLevel = 0;
let getUserMediaCalls = 0;
let nativeSpeechCalls = 0;
let mediaRecorderStarts = 0;
let mediaRecorderStops = 0;
const requestBodies: Array<Record<string, unknown>> = [];
let permissionDenied = false;
let delayGetUserMedia = false;
let resolveDelayedGetUserMedia: ((stream: any) => void) | null = null;

const fakeTrack = {
  stopped: false,
  stop() { this.stopped = true; },
};
const fakeStream = {
  getTracks: () => [fakeTrack],
  getAudioTracks: () => [fakeTrack],
};

class FakeAnalyser {
  fftSize = 512;
  getByteTimeDomainData(values: Uint8Array) {
    values.fill(128 + Math.round(audioLevel * 128));
  }
}

class FakeAudioContext {
  createMediaStreamSource() { return { connect() {} }; }
  createAnalyser() { return new FakeAnalyser(); }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

class FakeMediaRecorder {
  static isTypeSupported(type: string) { return type.startsWith('audio/'); }
  state: RecordingState = 'inactive';
  mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    this.mimeType = options?.mimeType || 'audio/webm';
  }
  start() {
    this.state = 'recording';
    mediaRecorderStarts++;
  }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    mediaRecorderStops++;
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob([new Uint8Array(2_048)], { type: this.mimeType }) });
      this.onstop?.();
    });
  }
}

const scope = globalThis as any;
Object.defineProperty(scope, 'window', {
  configurable: true,
  writable: true,
  value: {
    MotorBoyShell: {
      isShell: () => true,
      startSpeech: () => { nativeSpeechCalls++; return true; },
      saveBase64File: () => 'saved',
    },
    SpeechRecognition: function GoogleDependentSpeechRecognition() {},
    webkitSpeechRecognition: function GoogleDependentWebkitSpeechRecognition() {},
    AudioContext: FakeAudioContext,
  },
});
Object.defineProperty(scope, 'navigator', {
  configurable: true,
  writable: true,
  value: {
    userAgent: 'Mozilla/5.0 (Linux; Android 8.1; WebView)',
    mediaDevices: {
      getUserMedia: () => {
        getUserMediaCalls++;
        if (permissionDenied) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
        if (delayGetUserMedia) {
          return new Promise((resolve) => { resolveDelayedGetUserMedia = resolve; });
        }
        return Promise.resolve(fakeStream);
      },
    },
    clipboard: undefined,
  },
});
Object.defineProperty(scope, 'document', {
  configurable: true,
  writable: true,
  value: { addEventListener() {} },
});
scope.localStorage = { getItem: () => null, setItem() {} };
scope.MediaRecorder = FakeMediaRecorder;

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (_input: any, init: any) => {
  requestBodies.push(JSON.parse(String(init?.body || '{}')));
  return new Response(JSON.stringify({ text: 'เปลี่ยนผ้าเบรก', provider: 'workers-ai', model: '@cf/openai/whisper-large-v3-turbo' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}) as typeof fetch;

async function waitUntil(test: () => boolean, description: string, timeoutMs = 4_000) {
  const startedAt = Date.now();
  while (!test() && Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(test(), `timed out waiting for ${description}`);
}

try {
  await import('../src/lib/androidShell');
  const SpeechRecognition = (scope.window as any).SpeechRecognition;
  assert.notEqual(SpeechRecognition.name, 'GoogleDependentSpeechRecognition');
  assert.equal((scope.window as any).webkitSpeechRecognition, SpeechRecognition,
    'both Web Speech aliases should use the same cloud transcription shim on Android');

  const recognition = new SpeechRecognition();
  recognition.continuous = true;
  const results: string[] = [];
  const errors: Array<{ error: string; message?: string }> = [];
  let ended = false;
  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => { resolveStarted = resolve; });
  recognition.onstart = () => resolveStarted();
  recognition.onresult = (event: any) => results.push(event.results[0][0].transcript);
  recognition.onerror = (event: any) => errors.push(event);
  recognition.onend = () => { ended = true; };

  recognition.start();
  await started;
  assert.equal(getUserMediaCalls, 1, 'Android speech should request WebView microphone capture');
  assert.equal(nativeSpeechCalls, 0, 'Android speech must not invoke SpeechRecognizer or its installed service');

  audioLevel = 0.2;
  await new Promise((resolve) => setTimeout(resolve, 330));
  audioLevel = 0;
  await waitUntil(() => results.length === 1, 'a voice-activity segment to be transcribed');
  assert.equal(results[0], 'เปลี่ยนผ้าเบรก');
  assert.equal(requestBodies[0]?.provider, 'workers-ai', 'the cloud path must select Whisper-only mode');
  assert.equal(requestBodies[0]?.mimeType, 'audio/webm;codecs=opus');
  assert.ok(mediaRecorderStarts >= 1 && mediaRecorderStops >= 1);
  assert.deepEqual(errors, []);

  recognition.abort();
  assert.equal(ended, true, 'abort should release the stream and emit end');
  assert.equal(fakeTrack.stopped, true);

  // Push-to-talk may be released before the silence detector fires: stop() must flush the clip,
  // deliver its result asynchronously, and then end instead of discarding the last words.
  audioLevel = 0;
  fakeTrack.stopped = false;
  ended = false;
  const ptt = new SpeechRecognition();
  ptt.continuous = true;
  const pttResults: string[] = [];
  let resolvePttStarted!: () => void;
  const pttStarted = new Promise<void>((resolve) => { resolvePttStarted = resolve; });
  let resolvePttEnded!: () => void;
  const pttEnded = new Promise<void>((resolve) => { resolvePttEnded = resolve; });
  ptt.onstart = () => resolvePttStarted();
  ptt.onresult = (event: any) => pttResults.push(event.results[0][0].transcript);
  ptt.onerror = (event: any) => errors.push(event);
  ptt.onend = () => { ended = true; resolvePttEnded(); };
  ptt.start();
  await pttStarted;
  audioLevel = 0.2;
  await new Promise((resolve) => setTimeout(resolve, 250));
  ptt.stop();
  await pttEnded;
  assert.deepEqual(pttResults, ['เปลี่ยนผ้าเบรก']);
  assert.equal(requestBodies.at(-1)?.provider, 'workers-ai');

  // The chat walkie-talkie must await SpeechService's flush promise, not abort the clip on release.
  const walkieSource = readFileSync(new URL('../src/components/chat/WalkieTalkieButton.tsx', import.meta.url), 'utf8');
  const chatInputSource = readFileSync(new URL('../src/components/chat/ChatInputBar.tsx', import.meta.url), 'utf8');
  assert.match(walkieSource, /stopListening\('walkie-talkie', \{ flush: true \}\)\.then/);
  assert.match(walkieSource, /onSendVoiceMessageRef\.current\?\.\(\)/);
  assert.match(walkieSource, /pttHasTranscriptRef/);
  assert.match(chatInputSource, /setInput\(\(previous\) => previous/,
    'multiple cloud segments should append through a functional state update instead of a stale closure');

  // Exercise the SpeechService contract end-to-end: final result is delivered before its stop
  // promise resolves, allowing PTT to submit the updated transcript instead of stale input.
  const { SpeechService } = await import('../src/services/speechService');
  fakeTrack.stopped = false;
  audioLevel = 0;
  const speechService = new SpeechService();
  let serviceTranscript = '';
  let resolveServiceStarted!: () => void;
  const serviceStarted = new Promise<void>((resolve) => { resolveServiceStarted = resolve; });
  const accepted = speechService.startListening(
    (text, isFinal) => { if (isFinal) serviceTranscript = text; },
    (listening) => { if (listening) resolveServiceStarted(); },
    { owner: 'walkie-talkie' },
  );
  assert.equal(accepted, true);
  await serviceStarted;
  audioLevel = 0.2;
  await new Promise((resolve) => setTimeout(resolve, 270));
  const stopPromise = speechService.stopListening('walkie-talkie', { flush: true });
  await stopPromise;
  assert.equal(serviceTranscript, 'เปลี่ยนผ้าเบรก');
  assert.equal(fakeTrack.stopped, true, 'SpeechService stop promise should resolve after capture is released');

  // Releasing PTT while Android's permission dialog is still pending has no clip to flush;
  // abort it promptly instead of showing an endless "transcribing" state.
  fakeTrack.stopped = false;
  delayGetUserMedia = true;
  const waitingService = new SpeechService();
  assert.equal(waitingService.startListening(() => {}, undefined, { owner: 'walkie-talkie' }), true);
  assert.equal(typeof resolveDelayedGetUserMedia, 'function');
  await waitingService.stopListening('walkie-talkie', { flush: true });
  assert.ok(resolveDelayedGetUserMedia);
  const resolvePendingStream = resolveDelayedGetUserMedia;
  resolveDelayedGetUserMedia = null;
  delayGetUserMedia = false;
  resolvePendingStream?.(fakeStream);
  await waitUntil(() => fakeTrack.stopped, 'stale permission result to release its stream');

  // Permission failures return actionable Thai instead of telling the user to install Google.
  permissionDenied = true;
  const denied = new SpeechRecognition();
  let denialMessage = '';
  let resolveDenied!: () => void;
  const deniedDone = new Promise<void>((resolve) => { resolveDenied = resolve; });
  denied.onerror = (event: any) => { denialMessage = event.message || ''; };
  denied.onend = resolveDenied;
  denied.start();
  await deniedDone;
  assert.match(denialMessage, /สิทธิ์ไมโครโฟน/);
  assert.equal(nativeSpeechCalls, 0);

  console.log('Cloud speech regressions: Android provider-independent capture, Whisper routing, PTT flush, and permission errors passed');
} finally {
  globalThis.fetch = originalFetch;
}
