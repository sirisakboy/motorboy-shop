/**
 * ช่องทางรับเงินของร้าน (TrueMoney) — ลิงก์หน้ารับเงินของลูกพี่
 * คอนเซปต์: "ตราประทับรับเงินบนสลิป" — QR ไปอยู่บนภาพสลิปที่ส่งลูกค้า (ไม่กินพื้นที่จอแอป)
 * ส่วนในแอปเหลือปุ่มพับได้ปุ่มเดียว + หน้าตั้งค่าสำหรับแก้ลิงก์
 *
 * กติการ้านที่ห้ามพลาด:
 *  - ห้ามล้มเหลวเงียบ: เซฟ/แปลงลิงก์พลาดต้องมีเหตุผลภาษาไทยกลับเสมอ
 *  - เก็บในเครื่อง (localStorage) ไม่ซิงค์ขึ้นคลาวด์ ไม่เข้า git
 */
import qrcode from 'qrcode-generator';
import type { PromptPayInfo } from './promptPayQr';

/** ลิงก์หน้ารับเงิน TrueMoney ของร้าน (ลูกพี่ส่งมา 2026-11-12) */
export const DEFAULT_PAYMENT_URL = 'https://profile.truemoney.com/QP1RQYTO';

export const PAYMENT_SETTINGS_KEY = 'motorboy:payment:v1';

export interface PaymentSettings {
  /** ลิงก์หน้ารับเงินที่ตรวจรูปแบบแล้ว */
  url: string;
  /** ประทับ QR ลงภาพสลิปที่ส่งลูกค้าไหม */
  showOnSlip: boolean;
  /** เลขพร้อมเพย์สำหรับ Thai QR ฝังยอด (null = ยังไม่ตั้ง → ใช้ QR ทรูมันนี่) */
  promptPay?: PromptPayInfo | null;
}

export type NormalizeResult = { ok: true; url: string } | { ok: false; reason: string };

/** ตรวจ/แต่งลิงก์รับเงิน — รับทั้งแบบมีและไม่มี https:// นำหน้า */
export function normalizePaymentUrl(raw: string): NormalizeResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: false, reason: 'ลิงก์ยังว่างอยู่ — วางลิงก์หน้ารับเงินก่อนนะครับลูกพี่' };
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { ok: false, reason: 'ลิงก์ต้องขึ้นต้นด้วย https:// เท่านะครับ' };
    }
    if (!u.hostname.includes('.')) {
      return { ok: false, reason: 'ชื่อเว็บในลิงก์ไม่ถูกต้อง ตรวจอีกทีนะครับ' };
    }
    return { ok: true, url: u.toString() };
  } catch {
    return { ok: false, reason: 'รูปแบบลิงก์ไม่ถูกครับ ตัวอย่างที่ถูก: https://profile.truemoney.com/XXXX' };
  }
}

const DEFAULTS: PaymentSettings = { url: DEFAULT_PAYMENT_URL, showOnSlip: true, promptPay: null };

/** ตรวจรูปฟอร์มค่าพร้อมเพย์ที่เก็บไว้ (กันค่าเพี้ยนใน localStorage ทำ QR ผิดบัญชี) */
function sanitizePromptPay(v: unknown): PromptPayInfo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { kind?: unknown; value?: unknown };
  if (o.kind === 'phone' && typeof o.value === 'string' && /^66\d{9}$/.test(o.value)) {
    return { kind: 'phone', value: o.value };
  }
  if (o.kind === 'citizen' && typeof o.value === 'string' && /^\d{13}$/.test(o.value)) {
    return { kind: 'citizen', value: o.value };
  }
  return null;
}

/** อ่านค่าจากเครื่อง — ไม่มี/พัง/เพี้ยน ใช้ค่าเริ่มต้นร้าน (ไม่ล้มเหลวเงียบ แต่ไม่พังจอ) */
export function loadPaymentSettings(): PaymentSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(PAYMENT_SETTINGS_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<PaymentSettings>;
    const url = typeof parsed.url === 'string' && normalizePaymentUrl(parsed.url).ok
      ? (normalizePaymentUrl(parsed.url) as { ok: true; url: string }).url
      : DEFAULT_PAYMENT_URL;
    return { url, showOnSlip: parsed.showOnSlip !== false, promptPay: sanitizePromptPay(parsed.promptPay) };
  } catch {
    return { ...DEFAULTS };
  }
}

/** บันทึกลงเครื่อง — พลาดตรงไหนบอกเหตุผลภาษาไทยตรงนั้น */
export function savePaymentSettings(next: PaymentSettings): { ok: true } | { ok: false; reason: string } {
  const norm = normalizePaymentUrl(next.url);
  if (norm.ok === false) return { ok: false, reason: norm.reason };
  if (typeof localStorage === 'undefined') {
    return { ok: false, reason: 'เครื่องนี้ไม่ให้บันทึกข้อมูล (localStorage ถูกปิด) ค่าจะใช้ชั่วคราวรอบนี้เท่านั้น' };
  }
  if (next.promptPay && !sanitizePromptPay(next.promptPay)) {
    return { ok: false, reason: 'เลขพร้อมเพย์รูปแบบไม่ถูกครับ (เบอร์ต้องเป็น 66 + 9 หลัก / บัตรต้อง 13 หลัก)' };
  }
  try {
    localStorage.setItem(
      PAYMENT_SETTINGS_KEY,
      JSON.stringify({ url: norm.url, showOnSlip: next.showOnSlip !== false, promptPay: next.promptPay || null }),
    );
    return { ok: true };
  } catch {
    return { ok: false, reason: 'บันทึกไม่ติดครับ พื้นที่เก็บข้อมูลในเครื่องอาจเต็ม — ลองลบรูปอะไหล่เก่าแล้วเซฟใหม่' };
  }
}

/** ป้ายสั้นสำหรับแสดงใต้ QR: ตัด https:// และ www. ออก ให้จอเล็กอ่านง่าย */
export function paymentShortLabel(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
}

/**
 * สร้าง SVG QR Code แบบออฟไลน์ (ไม่พึ่งเซิร์ฟเวอร์/CDN)
 * - quiet zone 4 โมดูลตามมาตรฐานกันสแกนพลาดจากภาพสลิป
 * - พื้นขาว โมดูลดำเข้ม contrast สูงสุด สำหรับพิมพ์/ส่งไลน์
 */
export function paymentQrSvg(url: string, pixels: number): string {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const total = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  const size = Math.max(48, Math.round(pixels));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${total} ${total}" role="img" aria-label="QR Code ลิงก์รับเงิน TrueMoney" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
    `<path d="${d}" fill="#111111"/></svg>`
  );
}
