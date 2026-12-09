import assert from 'node:assert/strict';

class FakeRecognition {
  static last: FakeRecognition | null = null;
  static failStart = false;
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  lang = 'th-TH';
  onstart?: () => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;
  onresult?: (event: unknown) => void;
  startCalls = 0;

  constructor() {
    FakeRecognition.last = this;
  }

  start() {
    if (FakeRecognition.failStart) throw Object.assign(new Error('still stopping'), { name: 'InvalidStateError' });
    this.startCalls++;
  }
  abort() {}
  stop() {}
}

const speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices: () => [],
  cancel: () => {},
  resume: () => {},
};
const scope = globalThis as any;
scope.window = {
  SpeechRecognition: FakeRecognition,
  speechSynthesis,
};
scope.localStorage = {
  getItem: () => null,
  setItem: () => {},
};

const { SpeechService } = await import('../src/services/speechService');
const service = new SpeechService();
const errors: string[] = [];
let triggerReentrantResume = false;
let reentered = false;

service.subscribeSpeaking((speaking: boolean) => {
  if (triggerReentrantResume && !speaking && !reentered) {
    reentered = true;
    const accepted = service.startListening(
      () => {},
      undefined,
      { owner: 'voice-call', onError: (message: string) => errors.push(message) },
    );
    assert.equal(accepted, true, 'same-owner re-entrant resume should join the pending start');
  }
});

triggerReentrantResume = true;
const started = service.startListening(
  () => {},
  undefined,
  { owner: 'voice-call', onError: (message: string) => errors.push(message) },
);

assert.equal(started, true);
assert.equal(reentered, true, 'stopSpeaking notification should exercise the re-entrant path');
assert.equal(FakeRecognition.last?.startCalls, 1, 'one microphone request must issue one recognizer start');
assert.deepEqual(errors, [], 'the nested resume must not report a false microphone-busy error');

service.stopListening('voice-call');
FakeRecognition.last?.onend?.(); // clear the service cooldown timer as a real recognizer would

FakeRecognition.failStart = true;
const failingService = new SpeechService();
let startError = '';
const originalWarn = console.warn;
console.warn = () => {}; // this expected DOMException is asserted below, not a test failure
let failed: boolean;
try {
  failed = failingService.startListening(
    () => {},
    undefined,
    { owner: 'voice-call', onError: (message: string) => { startError = message; } },
  );
} finally {
  console.warn = originalWarn;
}
assert.equal(failed!, false);
assert.match(startError, /ระบบรู้จำเสียงกำลังเริ่มหรือหยุดอยู่/,
  'synchronous start failures should report their actual cause instead of the generic guess');
const { acquireMicrophoneUse } = await import('../src/lib/devicePermissions');
const releasedAfterFailure = acquireMicrophoneUse('speech-recognition');
assert.ok(releasedAfterFailure, 'failed start must release the shared microphone lease');
releasedAfterFailure?.();

console.log('Speech start regressions: re-entrant resume and synchronous error recovery passed');
