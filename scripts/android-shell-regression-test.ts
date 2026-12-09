import assert from 'node:assert/strict';

const saveCalls: Array<{ name: string; mime: string; base64: string }> = [];
let startCalls = 0;
let nativeSaveResult = 'Download/MotorBoy/test.png';
const bridge = {
  isShell: () => true,
  startSpeech: (_options: string) => { startCalls++; return true; },
  saveBase64File: (name: string, mime: string, base64: string) => {
    saveCalls.push({ name, mime, base64 });
    return nativeSaveResult;
  },
};
const platformRecognition = function BrowserSpeechRecognition() {};
const scope = globalThis as any;
Object.defineProperty(scope, 'window', {
  configurable: true,
  writable: true,
  value: {
    MotorBoyShell: bridge,
    SpeechRecognition: platformRecognition,
    webkitSpeechRecognition: platformRecognition,
  },
});
Object.defineProperty(scope, 'navigator', { configurable: true, writable: true, value: { userAgent: 'Mozilla/5.0 (Linux; Android 8.1; WebView)' } });
Object.defineProperty(scope, 'document', { configurable: true, writable: true, value: { addEventListener: () => {} } });

class TestFileReader {
  result: string | null = null;
  error: Error | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((bytes) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(bytes).toString('base64')}`;
      this.onload?.();
    }, (error) => {
      this.error = error instanceof Error ? error : new Error(String(error));
      this.onerror?.();
    });
  }
}
scope.FileReader = TestFileReader;

const { saveBlobToAndroidShell } = await import('../src/lib/androidShell');

assert.notEqual(scope.window.SpeechRecognition, platformRecognition,
  'Android must replace a WebView recognizer that may require an installed speech provider');
assert.notEqual(scope.window.webkitSpeechRecognition, platformRecognition,
  'Android WebKit alias must also use the provider-independent capture path');
assert.equal(startCalls, 0, 'speech installation must not call the legacy Android SpeechRecognizer bridge');

const savedPath = await saveBlobToAndroidShell('invoice.png', new Blob(['invoice'], { type: 'image/png' }));
assert.equal(savedPath, 'Download/MotorBoy/test.png');
assert.deepEqual(saveCalls[0], {
  name: 'invoice.png',
  mime: 'image/png',
  base64: Buffer.from('invoice').toString('base64'),
});

nativeSaveResult = '__pending_permission__';
assert.equal(await saveBlobToAndroidShell('invoice.png', new Blob(['next'], { type: 'image/png' })), '__pending_permission__');
nativeSaveResult = 'ERROR';
await assert.rejects(
  saveBlobToAndroidShell('invoice.png', new Blob(['failure'], { type: 'image/png' })),
  /rejected the file/,
);

bridge.isShell = () => false;
assert.equal(await saveBlobToAndroidShell('web-only.png', new Blob(['web'], { type: 'image/png' })), null,
  'regular browsers should keep using their normal download flow');
console.log('Android shell regressions: direct Blob save and Google-independent speech shim installation passed');
