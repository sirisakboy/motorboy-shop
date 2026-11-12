/**
 * ข้อมูลประกอบโหมดซิ่ง — "แค่บอกข้อมูล" ตาม Turbo System:
 * - Streak แบบสนุก: นับว่าวันนี้แวะมากี่ครั้ง ไม่มีเสียสตรีค ไม่มีลงโทษ ไม่สะสมข้ามวัน
 * - Turbo Timer: รอบละ 30 นาที บอกเวลาที่เหลือเป็นนาที (ไม่เดินวินาที ไม่บังคับพัก กดต่อได้)
 * - เสียง: ปิดเป็นค่าเริ่มต้น เปิดเองได้
 */
const VISIT_KEY = 'motorboy:turbo_visits';
const TIMER_KEY = 'motorboy:turbo_timer_start';
const SOUND_KEY = 'motorboy:turbo_sound';
const CONFETTI_KEY = 'motorboy:turbo_confetti_day';
export const TURBO_ROUND_MINUTES = 30;

const today = () => new Date().toLocaleDateString('en-CA');

/** จำนวนครั้งที่เปิดแอปวันนี้ (นับ 1 ครั้งต่อการเปิดแท็บ) */
export function countVisitToday(): number {
  try {
    const raw = JSON.parse(localStorage.getItem(VISIT_KEY) || 'null');
    let count = raw && raw.day === today() ? Number(raw.count) || 0 : 0;
    if (!sessionStorage.getItem(VISIT_KEY)) {
      count += 1;
      sessionStorage.setItem(VISIT_KEY, '1');
      localStorage.setItem(VISIT_KEY, JSON.stringify({ day: today(), count }));
    }
    return Math.max(1, count);
  } catch {
    return 1;
  }
}

export function getTimerStart(): number {
  try {
    const v = Number(localStorage.getItem(TIMER_KEY));
    if (v > 0 && Date.now() - v < 12 * 60 * 60 * 1000) return v;
  } catch {
    // ignore
  }
  return restartTimer();
}

export function restartTimer(): number {
  const now = Date.now();
  try {
    localStorage.setItem(TIMER_KEY, String(now));
  } catch {
    // ignore
  }
  return now;
}

export function minutesLeft(start: number): number {
  return Math.max(0, TURBO_ROUND_MINUTES - Math.floor((Date.now() - start) / 60000));
}

export function isSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
}

let firstOpenMemo: boolean | null = null;
/** เปิดครั้งแรกของวันหรือไม่ — คำนวณครั้งเดียวต่อการโหลดหน้า (Confetti 1 ครั้ง/วัน) */
export function isFirstOpenOfDay(): boolean {
  if (firstOpenMemo !== null) return firstOpenMemo;
  try {
    firstOpenMemo = localStorage.getItem(CONFETTI_KEY) !== today();
    if (firstOpenMemo) localStorage.setItem(CONFETTI_KEY, today());
  } catch {
    firstOpenMemo = false;
  }
  return firstOpenMemo;
}
