import { isSoundOn } from './turboSession';

/**
 * เสียงโหมดซิ่ง: Pop (กด) / Chime (สำเร็จ) / Celebration (ฉลอง)
 * เงียบเป็นค่าเริ่มต้น เล่นเฉพาะเมื่อผู้ใช้กดเปิดเอง ความดังสูงสุดไม่เกิน 60% ไม่มีเพลงวนลูป
 */
let ctx: AudioContext | null = null;
const MAX_GAIN = 0.6;

function tone(freq: number, startIn: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  if (!ctx) return;
  const t0 = ctx.currentTime + startIn;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  // ไล่เข้า-ออกนุ่มๆ ไม่ดังกระชาก
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(Math.min(gain, MAX_GAIN), t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export function playTurboSound(kind: 'pop' | 'chime' | 'celebration'): void {
  if (!isSoundOn() || typeof window === 'undefined') return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'pop') {
      tone(520, 0, 0.07, 0.12, 'triangle');
    } else if (kind === 'chime') {
      tone(660, 0, 0.22, 0.16);
      tone(880, 0.09, 0.3, 0.14);
    } else {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.32, 0.16));
    }
  } catch {
    // เสียงเป็นของแถม — ถ้าเล่นไม่ได้ก็เงียบไป
  }
}
