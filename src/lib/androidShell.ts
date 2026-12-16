import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Clipboard as CapacitorClipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { CloudSpeechRecognition } from '../services/cloudSpeechRecognition';

/**
 * Native adapter ระหว่างเว็บแอปกับ Android สองแพ็กเกจที่อยู่ร่วมกัน:
 * - MotorBoy เดิมเรียก `window.MotorBoyShell` จาก custom WebView shell.
 * - MotorBoy Shine ตรวจ `Capacitor.isNativePlatform()` และใช้ปลั๊กอิน Capacitor 8.
 *
 * Android WebView ไม่มี API บางตัวที่เว็บแอปเรียก; adapter จึงเติม capability โดยไม่เปลี่ยนเว็บ/PWA:
 *
 * | Capability | MotorBoy shell เดิม | MotorBoy Shine |
 * |---|---|---|
 * | Speech บน Android | MediaRecorder + Workers AI Whisper | MediaRecorder + Workers AI Whisper ผ่าน secure local origin |
 * | Blob/data download | JS bridge บันทึกลง Download/MotorBoy | Capacitor Filesystem บันทึกลง Documents/MotorBoy |
 * | แชร์ไฟล์ / คัดลอกข้อความ | native intent + shell clipboard | Capacitor Share + Clipboard |
 * | haptic / ลิงก์นอก | WebView shell / browser | Capacitor Haptics / Browser |
 *
 * Speech บน Android ใช้ CloudSpeechRecognition polyfill เพื่อไม่พึ่ง SpeechRecognizer/Google app บนเครื่อง;
 * browser/PWA/desktop ยังคงพฤติกรรมเดิม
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
  /** BLE OBD-II is requested only from the scanner screen; native shell prompts for permission then. */
  obdConnect?: () => boolean;
  obdWrite?: (text: string) => boolean;
  obdDisconnect?: () => void;
}

interface AndroidShellEventBridge {
  onObdEvent?: (payload: string) => void;
  onSpeechEvent?: (payload: string) => void;
}

declare global {
  interface Window {
    MotorBoyShell?: AndroidShell;
    MotorBoyShellBridge?: AndroidShellEventBridge;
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

/** แอป Android Capacitor รุ่นใหม่ — แยกแพ็กเกจ/ไอคอนจาก WebView shell เดิม */
export function isCapacitorAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function safeNativeFileName(fileName: string): string {
  const safe = String(fileName || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 160);
  return safe || `motorboy-${Date.now()}`;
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

async function saveBase64ToAndroidNative(fileName: string, mime: string, base64: string): Promise<string | null> {
  const s = shell();
  if (s?.saveBase64File) {
    const result = s.saveBase64File(fileName, mime || 'application/octet-stream', base64);
    if (!result || result === 'ERROR') throw new Error('Android shell rejected the file');
    return result;
  }
  if (!isCapacitorAndroidApp()) return null;

  // Keep the new APK's files in shared Documents; Capacitor requests legacy storage permission
  // only on Android versions that actually require it (newer Android uses scoped storage).
  const safeName = safeNativeFileName(fileName);
  await Filesystem.writeFile({
    path: `MotorBoy/${safeName}`,
    data: base64,
    directory: Directory.Documents,
    recursive: true,
  });
  return `Documents/MotorBoy/${safeName}`;
}

/**
 * ส่ง Blob ตรงเข้า native bridge ของ APK (null = ไม่ได้อยู่ใน APK)
 * ไม่สร้าง object URL แล้ว fetch กลับมาอีกครั้ง — WebView บางรุ่น fetch(blob:) ล้มเหลว
 * โดยเฉพาะตอน export ภาพบิล หลังรอ render/ฟอนต์/ภาพเสร็จ
 */
export async function saveBlobToAndroidShell(fileName: string, blob: Blob): Promise<string | null> {
  if (!shell()?.saveBase64File && !isCapacitorAndroidApp()) return null;
  if (blob.size <= 0) throw new Error('empty file');
  const base64 = await blobToBase64(blob);
  return saveBase64ToAndroidNative(fileName, blob.type || 'application/octet-stream', base64);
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
  const useCapacitor = isCapacitorAndroidApp();
  if (!s?.saveBase64File && !useCapacitor) return;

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
          const savedTo = (await saveBase64ToAndroidNative(fileName, mime, base64)) || '';
          if (!savedTo || savedTo === 'ERROR') {
            window.alert('บันทึกไฟล์ไม่สำเร็จ — ลองอีกครั้ง หรือใช้ปุ่มแชร์ส่งเข้า LINE แทน');
          }
          // ฝั่ง shell เดิมแสดง toast เอง; ฟีเจอร์ที่เรียก saveBlobToAndroidShell แสดงผลจาก UI ของตัวเอง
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

function installCapacitorShareBridge(nav: Navigator & {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
}): void {
  nav.share = async (data: ShareData) => {
    const title = String(data.title || 'MotorBoy');
    const text = String(data.text || '');
    const url = String(data.url || '');
    const files: string[] = [];

    for (const [index, file] of Array.from(data.files || []).entries()) {
      if (file.size <= 0) continue;
      const name = `${Date.now()}-${index}-${safeNativeFileName(file.name || 'motorboy-file')}`;
      const saved = await Filesystem.writeFile({
        path: `motorboy-share/${name}`,
        data: await blobToBase64(file),
        directory: Directory.Cache,
        recursive: true,
      });
      files.push(saved.uri);
    }

    await Share.share({
      title,
      text,
      ...(url ? { url } : {}),
      ...(files.length ? { files } : {}),
      dialogTitle: title,
    });
  };
  nav.canShare = (data: ShareData) => Boolean(data.files?.length || data.text || data.url);
}

function installCapacitorClipboardBridge(nav: Navigator & { clipboard?: Clipboard & { writeText?: (text: string) => Promise<void> } }): void {
  const clipboard = nav.clipboard;
  const writeText = async (text: string) => {
    await CapacitorClipboard.write({ string: String(text) });
  };
  if (clipboard) {
    clipboard.writeText = writeText;
    return;
  }
  try {
    Object.defineProperty(nav, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  } catch (err) {
    console.warn('[Capacitor] ติดตั้งคลิปบอร์ด native ไม่สำเร็จ:', err);
  }
}

function installCapacitorExternalLinkBridge(): void {
  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute('download')) return;
      if (anchor.target && anchor.target !== '_blank') return;

      let destination: URL;
      try {
        destination = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (destination.origin === window.location.origin || !['http:', 'https:'].includes(destination.protocol)) return;

      event.preventDefault();
      event.stopPropagation();
      void Browser.open({ url: destination.toString() }).catch((err) => {
        console.warn('[Capacitor] เปิดลิงก์ภายนอกไม่สำเร็จ:', err);
      });
    },
    true,
  );
}

function installShareBridge(): void {
  const s = shell();
  const nav = navigator as Navigator & {
    share?: (data: ShareData) => Promise<void>;
    canShare?: (data: ShareData) => boolean;
    clipboard?: Clipboard & { writeText?: (text: string) => Promise<void> };
  };

  if (isCapacitorAndroidApp()) {
    installCapacitorShareBridge(nav);
    installCapacitorClipboardBridge(nav);
    installCapacitorExternalLinkBridge();
    return;
  }
  if (!s) return;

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

  const clipboard = nav.clipboard;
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

function installCapacitorAndroidRuntime(): void {
  if (!isCapacitorAndroidApp()) return;
  void StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: '#0b0d12' }).catch(() => {});
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  requestAnimationFrame(() => requestAnimationFrame(() => void SplashScreen.hide().catch(() => {})));
  void App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else App.exitApp();
  }).catch((err) => console.warn('[Capacitor] ปุ่มย้อนกลับ native ไม่พร้อม:', err));
}

// ================= ติดตั้งตอนแอปเริ่ม (ต้องมาก่อน speechService สร้าง instance) =================

export function installAndroidShellBridges(): void {
  if (typeof window === 'undefined') return;
  try {
    installSpeechRecognition();
    if (isCapacitorAndroidApp()) {
      installDownloadBridge();
      installShareBridge();
      installCapacitorAndroidRuntime();
      return;
    }
    if (!isAndroidShell()) return;
    installDownloadBridge();
    installShareBridge();
  } catch (err) {
    console.warn('[AndroidShell] ติดตั้งสะพานไม่ครบ:', err);
  }
}

installAndroidShellBridges();
