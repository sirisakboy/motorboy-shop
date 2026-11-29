/**
 * สั่นยืนยันจังหวะกด (haptic feedback) — ส่วนหนึ่งของต้นแบบ UI/UX มือถือ
 *
 * ทำไมต้องมี: หน้างานช่างมือเปียก/เลอะน้ำมัน/สวมถุงมือ มองจอไม่ถนัด และจอสะท้อนแสงแดด
 * การสั่นสั้น ๆ บอกว่า "กดโดนแล้ว" ช่วยกันกดซ้ำและกันพลาดกดผิดปุ่ม (โดยเฉพาะ ยืนยัน vs ยกเลิก)
 *
 * ฝั่ง Android (WebView shell) ประกาศสิทธิ์ VIBRATE ไว้แล้ว · เบราว์เซอร์ที่ไม่รองรับจะข้ามเงียบ ๆ
 * (ไม่เคย throw และไม่เคยทำให้การดำเนินการล้มเหลวเพราะเรื่องสั่น)
 */

/** สั้นที่สุดสำหรับหนึ่งจังหวะกด (มิลลิวินาที) */
export const HAPTIC_TICK_MS = 12;
/** จังหวะยืนยันการดำเนินการจริง (หนักกว่านิดเดียวให้รู้ว่าเป็นงานที่บันทึกแล้ว) */
export const HAPTIC_CONFIRM_MS: number[] = [10, 40, 18];
/** จังหวะยกเลิก/ไม่ดำเนินการ */
export const HAPTIC_CANCEL_MS = 22;

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** สั่นตามรูปแบบที่ให้ — ล้มเหลวได้เสมอ (เครื่องไม่รองรับ/ผู้ใช้ปิด) แต่ต้องไม่พังฟีเจอร์หลัก */
export function haptic(pattern: number | readonly number[] = HAPTIC_TICK_MS): void {
  try {
    if (hapticsSupported()) navigator.vibrate(pattern as number | number[]);
  } catch {
    // ข้ามเงียบ ๆ — การสั่นเป็นของเสริม ห้ามทำให้การยืนยัน/ยกเลิกล้มเหลว
  }
}
