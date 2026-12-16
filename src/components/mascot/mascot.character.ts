import type { MascotScreenId } from '../../services/mascotContext';
import type { MascotCharacterVariant } from './mascot.types';

/**
 * งานร้านประจำ/ข้อมูลทั่วไปใช้ตัวละครผู้หญิง ส่วนเครื่องมือวิเคราะห์และคู่มือช่างเฉพาะทางใช้ผู้ชาย
 * หน้าที่ไม่อยู่ในชุดงานเบาจะใช้ผู้ชายเป็นค่าเริ่มต้น เพื่อให้หน้าใหม่ไม่เผลอถูกจัดเป็นงานเบา
 */
const LIGHTWEIGHT_MASCOT_SCREENS = new Set<MascotScreenId>([
  'dashboard',
  'inventory',
  'invoice',
  'new_case',
  'customers',
  'contacts',
  'history',
  'maintenance',
  'calendar',
  'notebook',
  'sync',
  'drive',
  'memory',
  'auth',
  'settings',
]);

export function mascotCharacterForScreen(screenId: MascotScreenId): MascotCharacterVariant {
  return LIGHTWEIGHT_MASCOT_SCREENS.has(screenId) ? 'feminine' : 'masculine';
}

function isQuotaLimitNotice(notice?: string | null): boolean {
  if (!notice) return false;
  return /\b429\b|RESOURCE[_\s-]*EXHAUSTED|(?:token|tokens|โทเค็น).{0,32}(?:limit|quota|เต็ม|หมด|เกิน|จำกัด|exceed(?:ed)?)|(?:quota|โควตา|ลิมิต).{0,32}(?:exhaust(?:ed)?|exceed(?:ed)?|reach(?:ed)?|เต็ม|หมด|เกิน|ชน|limit)/i.test(notice);
}

/**
 * แจ้งสถานะ fallback เมื่อออฟไลน์, ใช้ Local-0.1/โควต้าหมด หรือส่งคำขอ AI ไม่สำเร็จ
 * ฟังก์ชันนี้เปลี่ยนเฉพาะ accent/notice; RCMB ยังคงตัวตนเดิมและไม่เพิ่มตัวละครอีกคน
 */
export function shouldShowMascotFallbackNotice(input: {
  isOnline: boolean;
  source?: string | null;
  notice?: string | null;
  requestFailed?: boolean;
}): boolean {
  return !input.isOnline
    || input.requestFailed === true
    || input.source === 'offline_isan'
    || input.source === 'offline_fallback'
    || isQuotaLimitNotice(input.notice);
}

/** สัดส่วนภาพแนบหลังตัดพื้นหลังและขอบโปร่งใส */
export const MASCOT_CHARACTER_ASPECT: Record<MascotCharacterVariant, number> = {
  feminine: 354 / 700,
  masculine: 374 / 700,
};
