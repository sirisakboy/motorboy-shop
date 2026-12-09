import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';

/**
 * สั่นยืนยันจังหวะกด (haptic feedback) — ส่วนหนึ่งของต้นแบบ UI/UX มือถือ
 *
 * ทำไมต้องมี: หน้างานช่างมือเปียก/เลอะน้ำมัน/สวมถุงมือ มองจอไม่ถนัด และจอสะท้อนแสงแดด
 * การสั่นสั้น ๆ บอกว่า "กดโดนแล้ว" ช่วยกันกดซ้ำและกันพลาดกดผิดปุ่ม (โดยเฉพาะ ยืนยัน vs ยกเลิก)
 *
 * ฝั่ง Android ทั้ง WebView shell และ MotorBoy Shine ประกาศสิทธิ์ VIBRATE/ใช้ Capacitor Haptics · เบราว์เซอร์ที่ไม่รองรับจะข้ามเงียบ ๆ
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
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      const steps = Array.isArray(pattern) ? [...pattern] : [pattern];
      void (async () => {
        for (let index = 0; index < steps.length; index++) {
          const duration = Math.max(0, Math.round(steps[index] || 0));
          if (index % 2 === 0) {
            if (duration > 0) await Haptics.vibrate({ duration: Math.min(duration, 500) });
          } else if (duration > 0) {
            await new Promise((resolve) => setTimeout(resolve, duration));
          }
        }
      })().catch(() => {
        // Haptics are optional and must never break the primary action.
      });
      return;
    }
    if (hapticsSupported()) navigator.vibrate(pattern as number | number[]);
  } catch {
    // ข้ามเงียบ ๆ — การสั่นเป็นของเสริม ห้ามทำให้การยืนยัน/ยกเลิกล้มเหลว
  }
}
