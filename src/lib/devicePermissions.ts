/**
 * สิทธิ์อุปกรณ์ (ไมค์/กล้อง) แบบรวมศูนย์ — ใช้ร่วมกันทุกโหมดการรัน:
 *   1) เว็บแอป PWA (standalone)  2) แท็บ Chrome ปกติ  3) APK WebView shell เดิม (app/)
 *   4) MotorBoy Shine (Capacitor Android)
 *
 * หลักการร้าน: ข้อความผิดพลาดต้องเป็นภาษาไทย และบอก "ทางไปเปิดสิทธิ์ใหม่" ให้ครบทุกโหมด
 * เพราะ PWA standalone ไม่มีแถบที่อยู่ → ผู้ใช้ต้องเปิดสิทธิ์จากข้อมูลแอป ไม่ใช่จากล็อกไอคอน
 */

export type DevicePermKind = 'microphone' | 'camera';
export type DevicePermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';
type MicrophoneUse = 'speech-recognition' | 'media-stream';

/**
 * One page-level microphone owner at a time. Browser SpeechRecognition may open the native
 * Android recognizer while getUserMedia/MediaRecorder is already capturing; serialize those
 * users before either API can trigger another browser/WebView permission prompt.
 */
export const MICROPHONE_BUSY_MESSAGE = 'ไมโครโฟนกำลังถูกใช้งานในฟีเจอร์อื่นอยู่ — หยุดการฟังหรือบันทึกเสียงเดิมก่อน แล้วลองใหม่';

let activeMicrophoneToken: symbol | null = null;
const audioStreamReleases = new WeakMap<MediaStream, () => void>();

export function acquireMicrophoneUse(use: MicrophoneUse): (() => void) | null {
  if (activeMicrophoneToken) return null;
  const token = Symbol(use);
  activeMicrophoneToken = token;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (activeMicrophoneToken === token) activeMicrophoneToken = null;
  };
}

/** Stop every track and release the page-level microphone lease held by this stream, if any. */
export function stopDeviceStream(stream: MediaStream): void {
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Track may already have ended or its device may have disappeared.
      }
    });
  } finally {
    audioStreamReleases.get(stream)?.();
    audioStreamReleases.delete(stream);
  }
}

const KIND_THAI: Record<DevicePermKind, string> = {
  microphone: 'ไมโครโฟน',
  camera: 'กล้อง',
};

/** คำแนะนำเปิดสิทธิ์ใหม่ พร้อมแยกสิทธิ์เว็บออกจากสิทธิ์ Android ระดับแอป */
export function permissionHelpThai(kind: DevicePermKind): string {
  const what = KIND_THAI[kind];
  return (
    `วิธีเปิดสิทธิ์${what}: ` +
    'เว็บแอปที่ติดตั้งไว้ → แตะค้างไอคอน → ข้อมูลแอป → สิทธิ์ → เปิด' +
    ` · เว็บไซต์ใน Chrome → แตะไอคอนตั้งค่าซ้ายช่องที่อยู่ → การตั้งค่าเว็บไซต์ → ${what} = อนุญาต` +
    ` · Android Chrome → ตั้งค่าเครื่อง → แอป → Chrome → สิทธิ์ → ${what} = อนุญาต; ตรวจปุ่มความเป็นส่วนตัว${what}ในแผงตั้งค่าด่วนด้วย` +
    ` · ถ้าเปิดเว็บผ่าน iframe/หน้าแสดงตัวอย่าง ให้เปิด https://motorboy-shop.pages.dev โดยตรงใน Chrome` +
    ` · APK MotorBoy หรือ MotorBoy Shine → เริ่มฟีเจอร์เพื่อขอสิทธิ์ครั้งแรก; ถ้าเคยปฏิเสธให้ไป ตั้งค่า Android → แอป → เลือกแอปที่ใช้อยู่ → สิทธิ์ → ${what} = อนุญาต`
  );
}

/** แปลง error จาก getUserMedia / สื่อต่างๆ เป็นข้อความไทยที่ช่างอ่านแล้วรู้เรื่อง+แก้ได้ */
export function describeDeviceError(
  kind: DevicePermKind,
  err: unknown,
  permissionState: DevicePermissionState = 'unknown'
): string {
  const what = KIND_THAI[kind];
  const e = (err ?? {}) as { name?: string; message?: string };
  const name = e.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    const reason = permissionState === 'denied'
      ? `เบราว์เซอร์รายงานว่าสิทธิ์${what}ถูกบล็อก`
      : permissionState === 'granted'
      ? `สิทธิ์${what}รายงานว่าอนุญาตแล้ว แต่ระบบยังปฏิเสธการเปิด (ตรวจสิทธิ์แอป Android/ปุ่มความเป็นส่วนตัว หรือเปิดเว็บจาก iframe)`
      : `ยังไม่ได้อนุญาตสิทธิ์${what}ในเบราว์เซอร์หรือระบบ Android`;
    return `${reason} — ${permissionHelpThai(kind)}`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `ไม่พบอุปกรณ์${what}ในเครื่องนี้ — ต่อ${what}หรือใช้โหมดเลือกไฟล์แทนได้`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${what}กำลังถูกแอปอื่นใช้งานอยู่ — ปิดแอปอื่นที่ใช้อยู่แล้วลองใหม่`;
  }
  if (name === 'SecurityError') {
    return `เบราว์เซอร์บล็อก${what}ในบริบทนี้ — ต้องเปิดเว็บแอปผ่าน HTTPS เท่านั้น`;
  }
  if (name === 'UnsupportedError') {
    return `เครื่อง/เบราว์เซอร์นี้ไม่รองรับการเปิด${what}ตรง (ต้อง HTTPS และเบราว์เซอร์รุ่นใหม่) — ใช้โหมดเลือกไฟล์แทนได้`;
  }
  return e.message ? `${what}ใช้งานไม่ได้: ${e.message}` : `${what}ใช้งานไม่ได้โดยไม่ทราบสาเหตุ — ลองปิดเปิดแอปใหม่`;
}

/** เปิดสตรีมอุปกรณ์ผ่านจุดเดียว — error ทุกชนิดกลายเป็น Error ข้อความไทย */
export async function requestDeviceStream(
  constraints: MediaStreamConstraints,
  kind: DevicePermKind
): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(describeDeviceError(kind, { name: 'UnsupportedError' }));
  }

  const needsMicrophone = Boolean(constraints.audio);
  const releaseMicrophone = needsMicrophone ? acquireMicrophoneUse('media-stream') : null;
  if (needsMicrophone && !releaseMicrophone) throw new Error(MICROPHONE_BUSY_MESSAGE);

  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (releaseMicrophone) {
      const tracks = stream.getAudioTracks();
      if (tracks.length === 0) {
        releaseMicrophone();
      } else {
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          tracks.forEach((track) => track.removeEventListener('ended', releaseWhenEnded));
          audioStreamReleases.delete(stream);
          releaseMicrophone();
        };
        const releaseWhenEnded = () => {
          if (tracks.every((track) => track.readyState === 'ended')) release();
        };
        tracks.forEach((track) => track.addEventListener('ended', releaseWhenEnded, { once: true }));
        audioStreamReleases.set(stream, release);
      }
    }
    return stream;
  } catch (err) {
    releaseMicrophone?.();
    const permissionState = await queryPermissionState(kind);
    throw new Error(describeDeviceError(kind, err, permissionState));
  }
}

/** ถามสถานะสิทธิ์ล่าสุด (granted/denied/prompt) — ใช้แสดงสถานะ/ตรวจสุขภาพเครื่อง */
export async function queryPermissionState(kind: DevicePermKind): Promise<DevicePermissionState> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';
    const status = await navigator.permissions.query({ name: kind as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

/** แปลง error ของ SpeechRecognition เป็นข้อความไทย (null = ไม่รู้จัก/ไม่ต้องแจ้ง) */
export function speechErrorThai(
  error: string,
  permissionState: DevicePermissionState = 'unknown'
): string | null {
  switch (error) {
    case 'not-allowed': {
      const reason = permissionState === 'denied'
        ? 'เบราว์เซอร์รายงานว่าสิทธิ์ไมโครโฟนถูกบล็อก'
        : permissionState === 'granted'
        ? 'สิทธิ์ไมโครโฟนรายงานว่าอนุญาตแล้ว แต่เบราว์เซอร์/หน้าเว็บยังปฏิเสธการฟัง (อาจเปิดผ่าน iframe หรือไม่ได้เริ่มจากการแตะปุ่ม)'
        : 'ยังไม่ได้อนุญาตสิทธิ์ไมโครโฟนสำหรับฟังเสียงพูด';
      return `${reason} — ${permissionHelpThai('microphone')}`;
    }
    case 'service-not-allowed':
      return `เบราว์เซอร์หรือบริการรู้จำเสียงไม่อนุญาตให้ใช้ไมโครโฟน — ${permissionHelpThai('microphone')}`;
    case 'audio-capture':
      return 'ไม่พบไมโครโฟนในเครื่องนี้ — ตรวจการเชื่อมต่อไมค์แล้วลองใหม่';
    case 'no-speech':
      return 'ไม่ได้ยินเสียงพูด — ลองพูดใหม่ใกล้ไมค์ขึ้นอีกนิด';
    case 'network':
      return 'ระบบฟังเสียงพูดต้องใช้อินเทอร์เน็ต — ตรวจสัญญาณแล้วลองใหม่';
    default:
      return null;
  }
}

/** ข้อความเฉพาะตอน SpeechRecognition.start() ปฏิเสธแบบ synchronous */
export function speechStartErrorThai(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return `ยังไม่ได้อนุญาตสิทธิ์ไมโครโฟนสำหรับฟังเสียงพูด — ${permissionHelpThai('microphone')}`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'ไมโครโฟนกำลังถูกใช้งานในฟีเจอร์อื่นหรือแอปอื่นอยู่ — หยุดการอัด/ฟังเดิมก่อน แล้วลองใหม่';
  }
  if (name === 'InvalidStateError') {
    return 'ระบบรู้จำเสียงกำลังเริ่มหรือหยุดอยู่ — รอสักครู่แล้วแตะเปิดไมค์อีกครั้ง';
  }
  if (name === 'AbortError') {
    return 'การเริ่มฟังเสียงถูกยกเลิก — แตะเปิดไมค์อีกครั้งเพื่อลองใหม่';
  }
  return 'ระบบรู้จำเสียงเริ่มทำงานไม่ได้ — ปิดการอัดเสียงหรือแอปอื่นที่ใช้ไมค์ แล้วลองใหม่';
}
