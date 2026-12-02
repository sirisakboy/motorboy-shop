/**
 * ลำดับแชทแบบกลับด้าน — มติร้าน 2026-11-12:
 * "กลับลำดับแชทได้ไหม... ท้ายหน้ากระดาษไว้บน เอาหัวกระดาษไว้ล่างสุด
 *  วิธีที่ฉันจะอ่านคือ ซ้ายไปขวา จากล่างขึ้นบน"
 *
 * reversed = true (ค่าเริ่มต้นตามวิธีอ่านของลูกพี่): ข้อความใหม่สุดอยู่บนสุด เก่าสุดอยู่ล่างสุด
 * ลูกพี่อ่านจากล่าง(หัวเรื่อง)ไต่ขึ้นบน(ท้ายเรื่อง) โดยไม่ต้องเลื่อนลงแล้วเลื่อนกลับจุดเดิม
 * ปรับเป็นลำดับปกติได้ทุกเมื่อด้วยปุ่ม "กลับลำดับ" ในแผงแชท
 */

export const CHAT_ORDER_KEY = 'motorboy:chatorder:v1';

export interface ChatOrderSettings {
  /** true = ท้ายขึ้นบน (วิธีอ่านของลูกพี่: ล่าง→บน) · false = ลำดับปกติ */
  reversed: boolean;
}

const DEFAULTS: ChatOrderSettings = { reversed: true };

export function loadChatOrderSettings(): ChatOrderSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(CHAT_ORDER_KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<ChatOrderSettings>;
    return { reversed: p.reversed !== false };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveChatOrderSettings(next: ChatOrderSettings): { ok: true } | { ok: false; reason: string } {
  if (typeof localStorage === 'undefined') {
    return { ok: false, reason: 'เครื่องนี้ไม่ให้บันทึกข้อมูล (localStorage ถูกปิด) ค่าจะใช้ชั่วคราวรอบนี้เท่านั้น' };
  }
  try {
    localStorage.setItem(CHAT_ORDER_KEY, JSON.stringify({ reversed: next.reversed !== false }));
    return { ok: true };
  } catch {
    return { ok: false, reason: 'บันทึกไม่ติดครับ พื้นที่เก็บข้อมูลในเครื่องอาจเต็ม — ลองลบรูปอะไหล่เก่าแล้วเซฟใหม่' };
  }
}

/** เรียงข้อความสำหรับ_render_ — ห้าม mutate อาร์เรย์เดิม (state แชทต้องนิ่ง) */
export function orderMessages<T>(messages: T[], reversed: boolean): T[] {
  return reversed ? [...messages].reverse() : messages;
}
