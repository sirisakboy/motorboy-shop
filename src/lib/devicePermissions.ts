/**
 * สิทธิ์อุปกรณ์ (ไมค์/กล้อง) แบบรวมศูนย์ — ใช้ร่วมกันทุกโหมดการรัน:
 *   1) เว็บแอป PWA (standalone)  2) แท็บ Chrome ปกติ  3) WebView shell (app/)
 *
 * หลักการร้าน: ข้อความผิดพลาดต้องเป็นภาษาไทย และบอก "ทางไปเปิดสิทธิ์ใหม่" ให้ครบทุกโหมด
 * เพราะ PWA standalone ไม่มีแถบที่อยู่ → ผู้ใช้ต้องเปิดสิทธิ์จากข้อมูลแอป ไม่ใช่จากล็อกไอคอน
 */

export type DevicePermKind = 'microphone' | 'camera';

const KIND_THAI: Record<DevicePermKind, string> = {
  microphone: 'ไมโครโฟน',
  camera: 'กล้อง',
};

/** คำแนะนำเปิดสิทธิ์ใหม่ ครบทั้ง 3 โหมดการรัน (ไทยล้วน) */
export function permissionHelpThai(kind: DevicePermKind): string {
  const what = KIND_THAI[kind];
  return (
    `วิธีเปิดสิทธิ์${what}: ` +
    `แอป MotorBoy (WebView) → ตั้งค่า Android → แอป → MotorBoy → สิทธิ์ → ${what} → อนุญาต` +
    ` · PWA → แตะค้างไอคอน → ข้อมูลแอป → สิทธิ์ → ${what} → อนุญาต` +
    ` · Chrome → ไอคอนตั้งค่าซ้ายช่องที่อยู่ → การตั้งค่าเว็บไซต์ → ${what} → อนุญาต` +
    ' · หากเปิดเว็บผ่าน iframe/หน้าครอบ ให้เปิด URL ร้านโดยตรงหรือให้หน้าแม่อนุญาต microphone'
  );
}

/** แปลง error จาก getUserMedia / สื่อต่างๆ เป็นข้อความไทยที่ช่างอ่านแล้วรู้เรื่อง+แก้ได้ */
export function describeDeviceError(kind: DevicePermKind, err: unknown): string {
  const what = KIND_THAI[kind];
  const e = (err ?? {}) as { name?: string; message?: string };
  const name = e.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `ยังไม่ได้อนุญาตสิทธิ์${what} (หรือเคยกดบล็อกไว้) — ${permissionHelpThai(kind)}`;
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
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    throw new Error(describeDeviceError(kind, err));
  }
}

/** ถามสถานะสิทธิ์ล่าสุด (granted/denied/prompt) — ใช้แสดงสถานะ/ตรวจสุขภาพเครื่อง */
export async function queryPermissionState(
  kind: DevicePermKind
): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';
    const status = await navigator.permissions.query({ name: kind as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

/** แปลง error ของ SpeechRecognition เป็นข้อความไทย (null = ไม่รู้จัก/ไม่ต้องแจ้ง) */
export function speechErrorThai(error: string): string | null {
  switch (error) {
    case 'not-allowed':
      return `สิทธิ์ไมโครโฟนสำหรับฟังเสียงพูดถูกบล็อก — ${permissionHelpThai('microphone')}`;
    case 'service-not-allowed':
      return 'ระบบรู้จำเสียงไม่พร้อมใช้งาน — ตรวจว่าเครื่องมีบริการ Speech Recognition และลองใหม่';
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
