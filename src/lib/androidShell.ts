/**
 * สะพานเชื่อมเว็บแอป ↔ แอป Android (WebView shell)
 *
 * WebView ของ Android "ไม่มี" API ที่เว็บแอปนี้ใช้อยู่จริงหลายตัว ถ้าไม่ทำชั้นนี้ ฟีเจอร์จะตายเงียบ
 * โดยที่ผู้ใช้เห็นปุ่มกดแล้วไม่มีอะไรเกิดขึ้น (ตรวจจากการใช้งานจริงในโค้ด ไม่ใช่เดา):
 *
 * | เว็บแอปเรียก                       | ใช้ที่ไหนในโปรเจกต์                    | WebView เดิม | หลังมีชั้นนี้ |
 * |------------------------------------|----------------------------------------|--------------|--------------|
 * | `webkitSpeechRecognition` (11 จุด)  | speechService (โหมดมือเลอะ/สั่งงานด้วยเสียง) | ไม่มี → ตาย   | ใช้ตัวรู้จำเสียงของ Android |
 * | `<a download>` + `blob:` (6 จุด)    | ส่งออกรูปบิล PNG / JSON ความจำ AI       | กดแล้วเงียบ  | บันทึกลง Download/MotorBoy |
 * | `navigator.share({files})`          | ส่งบิลเข้า LINE ให้ลูกค้า               | ไม่มี → fallback | แชร์ไฟล์จริงผ่าน intent |
 * | `navigator.clipboard.writeText`     | คัดลอกคำตอบ AI ในหน้าผัง                | มัก reject   | มี fallback ผ่าน shell |
 *
 * ฝั่ง Android เปิดอ็อบเจกต์ `window.MotorBoyShell` ไว้ให้ (ดู MainActivity.kt) — ถ้าไม่พบ (เปิดในเบราว์เซอร์ปกติ)
 * ชั้นนี้จะไม่ทำอะไรเลย จึงไม่มีผลต่อการใช้งานบนเว็บ/เดสก์ท็อป
 */

interface AndroidShell {
  isShell?: () => boolean;
  appVersion?: () => string;
  saveBase64File?: (name: string, mime: string, base64: string) => string;
  shareBase64File?: (name: string, mime: string, base64: string, title: string, text: string) => boolean;
  shareText?: (title: string, text: string, url: string) => boolean;
  copyText?: (text: string) => boolean;
  copyImageBase64?: (name: string, mime: string, base64: string) => boolean;
  startSpeech?: (optionsJson: string) => boolean;
  stopSpeech?: () => void;
  keepScreenOn?: (on: boolean) => void;
}

interface ShellSpeechEvent {
  type: 'start' | 'partial' | 'final' | 'error' | 'end';
  alts?: string[];
  conf?: number[];
  error?: string;
  message?: string;
}

declare global {
  interface Window {
    MotorBoyShell?: AndroidShell;
    /** ฝั่ง shell เรียกกลับมาที่อ็อบเจกต์นี้ (evaluateJavascript) */
    MotorBoyShellBridge?: {
      onSpeechEvent?: (json: string) => void;
    };
  }
}

/** แอป Android ของร้าน (WebView shell) หรือไม่ — ใช้แสดงข้อความให้ตรงความจริง เช่น "บันทึกที่ Download/MotorBoy" */
export function isAndroidShell(): boolean {
  const shell = typeof window === 'undefined' ? undefined : window.MotorBoyShell;
  if (!shell) return false;
  try {
    return shell.isShell?.() === true;
  } catch {
    return false;
  }
}

/** เวอร์ชัน APK ที่ใช้อยู่ (เปล่า = ไม่ใช่แอป Android) */
export function androidShellVersion(): string {
  if (!isAndroidShell()) return '';
  try {
    return window.MotorBoyShell?.appVersion?.() || '';
  } catch {
    return '';
  }
}

function shell(): AndroidShell | null {
  return isAndroidShell() ? (window.MotorBoyShell as AndroidShell) : null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBase64(dataUrl: string): { base64: string; mime: string } {
  const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(dataUrl);
  if (!m) return { base64: '', mime: 'application/octet-stream' };
  return { base64: m[2] ? m[3] : '', mime: m[1] || 'application/octet-stream' };
}

// ================= 1) การรู้จำเสียง (Web Speech API จำลองบนตัวรู้จำเสียงของ Android) =================

type Handler<T> = ((event: T) => void) | null;

/** สร้างอ็อบเจกต์ event ให้หน้าตาเหมือน SpeechRecognitionEvent ที่โค้ดเดิมอ่าน (resultIndex/results[].isFinal/[j].transcript) */
function makeResultEvent(alts: string[], conf: number[] | undefined, isFinal: boolean) {
  const result: Record<string, unknown> = { isFinal, length: alts.length };
  alts.forEach((transcript, i) => {
    result[String(i)] = { transcript, confidence: conf && conf[i] !== undefined ? conf[i] : 0 };
  });
  const results: Record<string, unknown> = { length: 1, 0: result };
  return { resultIndex: 0, results } as unknown as SpeechRecognitionEventLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [index: number]: { isFinal: boolean; length: number; [i: number]: { transcript: string; confidence: number } } };
}

let activeRecognition: ShellSpeechRecognition | null = null;

class ShellSpeechRecognition {
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  lang = 'th-TH';

  onstart: Handler<unknown> = null;
  onend: Handler<unknown> = null;
  onerror: Handler<{ error: string; message?: string }> = null;
  onresult: Handler<SpeechRecognitionEventLike> = null;

  private started = false;

  start(): void {
    const s = shell();
    if (!s?.startSpeech) {
      this.onerror?.({ error: 'service-not-allowed', message: 'เครื่องนี้ไม่มีระบบรู้จำเสียง' });
      this.onend?.({});
      return;
    }
    if (this.started) return;
    this.started = true;
    activeRecognition = this;
    try {
      const accepted = s.startSpeech(
        JSON.stringify({
          lang: this.lang || 'th-TH',
          continuous: this.continuous,
          partial: this.interimResults,
          maxAlts: Math.max(1, Math.min(5, this.maxAlternatives || 1)),
        })
      );
      if (accepted === false) {
        this.started = false;
        if (activeRecognition === this) activeRecognition = null;
        this.onerror?.({ error: 'not-allowed', message: 'แอปไม่อนุญาตให้เปิดไมโครโฟนในหน้านี้' });
        this.onend?.({});
      }
    } catch (err) {
      this.started = false;
      this.onerror?.({ error: 'service-not-allowed', message: String(err) });
      this.onend?.({});
    }
  }

  stop(): void {
    try {
      shell()?.stopSpeech?.();
    } catch {
      /* shell หายไปกลางทาง — ปล่อย onend ทำงานจากฝั่ง native */
    }
  }

  abort(): void {
    this.stop();
  }

  /** ฝั่ง shell เรียกกลับผ่าน window.MotorBoyShellBridge.onSpeechEvent */
  dispatch(event: ShellSpeechEvent): void {
    switch (event.type) {
      case 'start':
        this.onstart?.({});
        break;
      case 'partial':
        if (this.interimResults) this.onresult?.(makeResultEvent(event.alts || [], event.conf, false));
        break;
      case 'final':
        this.onresult?.(makeResultEvent(event.alts || [], event.conf, true));
        break;
      case 'error':
        this.onerror?.({ error: event.error || 'aborted', message: event.message || '' });
        break;
      case 'end':
        this.started = false;
        if (activeRecognition === this) activeRecognition = null;
        this.onend?.({});
        break;
    }
  }
}

function installSpeechRecognition(): void {
  const w = window as unknown as Record<string, unknown>;
  if (w.SpeechRecognition || w.webkitSpeechRecognition || w.mozSpeechRecognition) return; // มีของจริงอยู่แล้ว
  if (!shell()?.startSpeech) return;

  window.MotorBoyShellBridge = {
    ...(window.MotorBoyShellBridge || {}),
    onSpeechEvent: (json: string) => {
      let event: ShellSpeechEvent;
      try {
        event = JSON.parse(json) as ShellSpeechEvent;
      } catch {
        return;
      }
      activeRecognition?.dispatch(event);
    },
  };

  w.SpeechRecognition = ShellSpeechRecognition;
  w.webkitSpeechRecognition = ShellSpeechRecognition;
}

// ================= 2) บันทึก/แชร์ไฟล์ (WebView ไม่รู้จัก <a download> ที่เป็น blob:/data:) =================

function installDownloadBridge(): void {
  const s = shell();
  if (!s?.saveBase64File) return;

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[download]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      // http/https ปล่อยให้เป็นงานของ DownloadListener ฝั่ง shell
      if (!href.startsWith('blob:') && !href.startsWith('data:')) return;

      e.preventDefault();
      e.stopPropagation();

      const fileName = anchor.getAttribute('download') || `motorboy-${Date.now()}`;
      void (async () => {
        try {
          let base64 = '';
          let mime = 'application/octet-stream';
          if (href.startsWith('data:')) {
            const parsed = dataUrlToBase64(href);
            base64 = parsed.base64;
            mime = parsed.mime;
          } else {
            const res = await fetch(href);
            const blob = await res.blob();
            mime = blob.type || mime;
            base64 = await blobToBase64(blob);
          }
          if (!base64) throw new Error('empty file');
          const savedTo = s.saveBase64File?.(fileName, mime, base64) || '';
          if (!savedTo || savedTo === 'ERROR') {
            window.alert('บันทึกไฟล์ไม่สำเร็จ — ลองอีกครั้ง หรือใช้ปุ่มแชร์ส่งเข้า LINE แทน');
          }
          // ฝั่ง shell แสดง toast บอกที่เก็บไฟล์เอง (Download/MotorBoy/…)
        } catch (err) {
          console.warn('[AndroidShell] บันทึกไฟล์ไม่สำเร็จ:', err);
          window.alert('บันทึกไฟล์ไม่สำเร็จ — ลองอีกครั้ง');
        }
      })();
    },
    true // จับก่อน (capture) เพื่อไม่ให้ WebView กลืน event ไปแบบเงียบ ๆ
  );
}

// ================= 3) แชร์ / คัดลอก =================

function installShareBridge(): void {
  const s = shell();
  if (!s) return;
  const nav = navigator as Navigator & {
    share?: (data: ShareData) => Promise<void>;
    canShare?: (data: ShareData) => boolean;
  };

  if (!nav.share && (s.shareBase64File || s.shareText)) {
    nav.share = async (data: ShareData) => {
      const title = String(data.title || '');
      const text = String(data.text || '');
      const url = String(data.url || '');
      const file = (data.files && data.files[0]) || null;
      if (file && s.shareBase64File) {
        const base64 = await blobToBase64(file);
        const ok = s.shareBase64File(file.name || 'motorboy-file', file.type || 'application/octet-stream', base64, title, text);
        if (!ok) throw new Error('share failed');
        return;
      }
      const ok = s.shareText?.(title, text || url, url) ?? false;
      if (!ok) throw new Error('share failed');
    };
    // ให้โค้ดเดิมตรวจ `navigator.canShare({files:[…]})` แล้วได้ true เมื่อ shell แชร์ไฟล์ได้
    nav.canShare = (data: ShareData) => Boolean(data.files?.length ? s.shareBase64File : s.shareText);
  }

  const clipboard = nav.clipboard as (Clipboard & { writeText?: (t: string) => Promise<void> }) | undefined;
  if (clipboard && s.copyText) {
    const original = clipboard.writeText?.bind(clipboard);
    clipboard.writeText = async (text: string) => {
      try {
        if (original) return await original(text);
        throw new Error('no clipboard api');
      } catch {
        if (!s.copyText?.(text)) throw new Error('copy failed');
      }
    };
  }
}

// ================= ติดตั้งตอนแอปเริ่ม (ต้องมาก่อน speechService สร้าง instance) =================

export function installAndroidShellBridges(): void {
  if (typeof window === 'undefined' || !isAndroidShell()) return;
  try {
    installSpeechRecognition();
    installDownloadBridge();
    installShareBridge();
  } catch (err) {
    console.warn('[AndroidShell] ติดตั้งสะพานไม่ครบ:', err);
  }
}

installAndroidShellBridges();
