import { CloudSpeechRecognition } from '../services/cloudSpeechRecognition';

/**
 * สะพานเชื่อมเว็บแอป ↔ แอป Android (WebView shell)
 *
 * WebView ของ Android "ไม่มี" API ที่เว็บแอปนี้ใช้อยู่จริงหลายตัว ถ้าไม่ทำชั้นนี้ ฟีเจอร์จะตายเงียบ
 * โดยที่ผู้ใช้เห็นปุ่มกดแล้วไม่มีอะไรเกิดขึ้น (ตรวจจากการใช้งานจริงในโค้ด ไม่ใช่เดา):
 *
 * | เว็บแอปเรียก                       | ใช้ที่ไหนในโปรเจกต์                    | WebView เดิม | หลังมีชั้นนี้ |
 * |------------------------------------|----------------------------------------|--------------|--------------|
 * | `webkitSpeechRecognition` (11 จุด)  | speechService (โหมดมือเลอะ/สั่งงานด้วยเสียง) | ไม่มี → ตาย   | MediaRecorder + Cloudflare Whisper (ไม่พึ่ง Google บนเครื่อง) |
 * | `<a download>` + `blob:` (6 จุด)    | ส่งออกรูปบิล PNG / JSON ความจำ AI       | กดแล้วเงียบ  | บันทึกลง Download/MotorBoy |
 * | `navigator.share({files})`          | ส่งบิลเข้า LINE ให้ลูกค้า               | ไม่มี → fallback | แชร์ไฟล์จริงผ่าน intent |
 * | `navigator.clipboard.writeText`     | คัดลอกคำตอบ AI ในหน้าผัง                | มัก reject   | มี fallback ผ่าน shell |
 *
 * ฝั่ง Android APK เปิด `window.MotorBoyShell` ไว้ให้ (ดู MainActivity.kt). การบันทึก/แชร์แบบ native
 * ทำงานเฉพาะใน APK; speech ใช้ Cloudflare Whisper บน Android เพื่อไม่พึ่ง provider ที่ติดตั้งในเครื่อง
 * เบราว์เซอร์เดสก์ท็อปไม่ถูกเปลี่ยนพฤติกรรม
 */

interface AndroidShell {
  isShell?: () => boolean;
  appVersion?: () => string;
  saveBase64File?: (name: string, mime: string, base64: string) => string;
  shareBase64File?: (name: string, mime: string, base64: string, title: string, text: string) => boolean;
  shareText?: (title: string, text: string, url: string) => boolean;
  copyText?: (text: string) => boolean;
  copyImageBase64?: (name: string, mime: string, base64: string) => boolean;
  keepScreenOn?: (on: boolean) => void;
}

declare global {
  interface Window {
    MotorBoyShell?: AndroidShell;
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
    reader.onabort = () => reject(new Error('file read was aborted'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      const base64 = comma >= 0 ? result.slice(comma + 1) : '';
      if (!base64) {
        reject(new Error('empty file'));
        return;
      }
      resolve(base64);
    };
    try {
      reader.readAsDataURL(blob);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * ส่ง Blob ตรงเข้า native bridge ของ APK (null = ไม่ได้อยู่ใน APK)
 * ไม่สร้าง object URL แล้ว fetch กลับมาอีกครั้ง — WebView บางรุ่น fetch(blob:) ล้มเหลว
 * โดยเฉพาะตอน export ภาพบิล หลังรอ render/ฟอนต์/ภาพเสร็จ
 */
export async function saveBlobToAndroidShell(fileName: string, blob: Blob): Promise<string | null> {
  const s = shell();
  if (!s?.saveBase64File) return null;
  if (blob.size <= 0) throw new Error('empty file');

  const base64 = await blobToBase64(blob);
  const result = s.saveBase64File(fileName, blob.type || 'application/octet-stream', base64);
  if (!result || result === 'ERROR') throw new Error('Android shell rejected the file');
  return result;
}

export const ANDROID_SAVE_PENDING = '__pending_permission__';

function dataUrlToBase64(dataUrl: string): { base64: string; mime: string } {
  const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(dataUrl);
  if (!m) return { base64: '', mime: 'application/octet-stream' };
  return { base64: m[2] ? m[3] : '', mime: m[1] || 'application/octet-stream' };
}

// ================= 1) การรู้จำเสียงแบบไม่พึ่งบริการเสียงในเครื่อง =================

function installSpeechRecognition(): void {
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  if (!isAndroid && !isAndroidShell()) return;

  // Android 8.1 บางเครื่องไม่มี recognition service ติดตั้งมาเลย และไม่ควรบังคับติดตั้ง Google app.
  // ใช้ MediaRecorder + Cloudflare Workers AI Whisper แทน; bridge startSpeech เดิมไม่ถูกเรียก.
  const w = window as unknown as Record<string, unknown>;
  w.SpeechRecognition = CloudSpeechRecognition;
  w.webkitSpeechRecognition = CloudSpeechRecognition;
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
  if (typeof window === 'undefined') return;
  try {
    installSpeechRecognition();
    if (!isAndroidShell()) return;
    installDownloadBridge();
    installShareBridge();
  } catch (err) {
    console.warn('[AndroidShell] ติดตั้งสะพานไม่ครบ:', err);
  }
}

installAndroidShellBridges();
