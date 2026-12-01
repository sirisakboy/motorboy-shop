/**
 * Thai QR (PromptPay) แบบฝังยอดเงิน — มาตรฐาน EMV QR / Thai Payment Standards
 * ใช้เมื่อลูกพี่ตั้งเลขพร้อมเพย์ไว้ในหน้าตั้งค่า (ค่าเริ่มต้น: ไม่ตั้ง → สลิปใช้ QR ทรูมันนี่)
 *
 * - ไม่เก็บเลขพร้อมเพย์ในโค้ด/git — อยู่แต่ใน localStorage ของเครื่องร้าน
 * - QR สร้างออฟไลน์ในเครื่องทั้งหมด (TLV + CRC16-CCITT ตามสเปก)
 */
import { paymentQrSvg } from './paymentLink';

export type PromptPayKind = 'phone' | 'citizen';

export interface PromptPayInfo {
  kind: PromptPayKind;
  /** รูปแบบกลาง: โทรศัพท์ = 66 + 9 หลัก, บัตร ปชช./ภาษี = 13 หลัก */
  value: string;
}

/** เช็คซัมเลขบัตรประชาชน/ภาษี 13 หลัก (mod-11) — กันพิมพ์ผิดแล้ว QR ไปเข้าบัญชีคนอื่น */
export function thaiIdCheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += parseInt(first12[i], 10) * (13 - i);
  return (11 - (sum % 11)) % 10;
}

export type NormalizePromptPayResult =
  | { ok: true; info: PromptPayInfo; display: string }
  | { ok: false; reason: string };

/** รับเบอร์มือถือไทยหรือเลข 13 หลัก (ทนขีด/ช่องว่าง) → แปลงเป็นรูปแบบกลาง */
export function normalizePromptPayInput(raw: string): NormalizePromptPayResult {
  const clean = (raw || '').replace(/[\s-]/g, '');
  if (!clean) return { ok: false, reason: 'ยังว่างอยู่ — พิมพ์เบอร์โทรหรือเลข 13 หลักก่อนครับ' };
  if (/^0[689]\d{8}$/.test(clean)) {
    const display = `${clean.slice(0, 3)}-${clean.slice(3, 6)}-${clean.slice(6)}`;
    return { ok: true, info: { kind: 'phone', value: `66${clean.slice(1)}` }, display };
  }
  if (/^\d{13}$/.test(clean)) {
    const expect = thaiIdCheckDigit(clean);
    if (expect !== parseInt(clean[12], 10)) {
      return { ok: false, reason: 'เลข 13 หลักตรวจเช็คซัมไม่ผ่าน — กลัว QR ไปเข้าบัญชีคนอื่น ตรวจอีกทีนะครับ' };
    }
    const display = `${clean[0]}-${clean.slice(1, 5)}-${clean.slice(5, 10)}-${clean.slice(10, 12)}-${clean[12]}`;
    return { ok: true, info: { kind: 'citizen', value: clean }, display };
  }
  return { ok: false, reason: 'รองรับเบอร์มือถือ (ขึ้นต้น 06/08/09 + 8 หลัก) หรือเลขบัตร ปชช./ภาษี 13 หลักเท่านั้นครับ' };
}

const tlv = (tag: string, value: string): string => tag + String(value.length).padStart(2, '0') + value;

/** CRC16-CCITT (poly 0x1021, init 0xFFFF) คืน hex 4 ตัวพิมพ์ใหญ่ ตามสเปก EMV tag 63 */
export function crc16ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * ประกอบ payload Thai QR (merchant-presented)
 * มีจำนวนเงิน → point-of-initiation "12" (dynamic) + tag 54
 * ไม่มีจำนวนเงิน → "11" (static) ให้ลูกค้าพิมพ์ยอดเอง
 */
export function buildThaiQrPayload(info: PromptPayInfo, amount?: number, merchantName = 'BOY AUTOPARTS', city = 'BANGKOK'): string {
  const promptPay = tlv('00', 'A000000677') + tlv('01', info.value);
  const hasAmount = typeof amount === 'number' && amount > 0;
  let out =
    tlv('00', '01') +
    tlv('01', hasAmount ? '12' : '11') +
    tlv('29', promptPay) +
    tlv('52', '5533') +
    tlv('53', '764');
  if (hasAmount) out += tlv('54', (amount as number).toFixed(2));
  out += tlv('58', 'TH') + tlv('59', merchantName) + tlv('60', city);
  out += '6304';
  return out + crc16ccitt(out);
}

export interface PaymentQrView {
  svg: string;
  caption: string;
  channel: 'promptpay' | 'truemoney';
}

/**
 * เลือก QR ให้จอ/สลิป: ตั้งพร้อมเพย์ไว้ → Thai QR (ฝังยอดถ้ามี) · ไม่ตั้ง → QR ทรูมันนี่เดิม
 * amount มีความหมายเฉพาะช่องพร้อมเพย์ (ยอดค้างชำระของบิลนั้น)
 */
export function resolvePaymentQr(
  opts: { url: string; promptPay?: PromptPayInfo | null },
  amount: number | undefined,
  pixels: number,
): PaymentQrView {
  if (opts.promptPay) {
    const hasAmount = typeof amount === 'number' && amount > 0;
    return {
      svg: paymentQrSvg(buildThaiQrPayload(opts.promptPay, amount), pixels),
      caption: hasAmount
        ? `พร้อมเพย์ · ฝังยอด ฿${(amount as number).toLocaleString()} ใน QR แล้ว สแกนแล้วจ่ายได้เลย`
        : 'พร้อมเพย์ · สแกนแล้วพิมพ์ยอดเองครับ',
      channel: 'promptpay',
    };
  }
  return { svg: paymentQrSvg(opts.url, pixels), caption: 'TrueMoney Wallet', channel: 'truemoney' };
}
