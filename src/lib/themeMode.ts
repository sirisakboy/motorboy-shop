import { useSyncExternalStore } from 'react';

/**
 * โหมดดีไซน์ของแอป
 * - turbo = MotorBoy Turbo System v1.0 (สายซิ่ง: ผิว +30% โครงเดิม 100%)
 * - calm  = โหมดหลัก สะอาด ชัด
 * ผู้ใช้เปิด/ปิดเองได้เสมอด้วยปุ่ม [ ปิดโหมดซิ่ง ] และหน้าเงิน (บิล) จะกลับ Calm อัตโนมัติ
 */
export type ThemeMode = 'turbo' | 'calm';

const KEY = 'motorboy:turbo_mode';
const listeners = new Set<() => void>();

function read(): ThemeMode {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'false' ? 'calm' : 'turbo';
  } catch {
    return 'turbo';
  }
}

let current: ThemeMode = typeof window === 'undefined' ? 'turbo' : read();

export function getThemeMode(): ThemeMode {
  return current;
}

export function setThemeMode(mode: ThemeMode): void {
  if (mode === current) return;
  current = mode;
  try {
    localStorage.setItem(KEY, String(mode === 'turbo'));
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(subscribe, getThemeMode, getThemeMode);
}

/** ใส่ธีมที่ใช้จริงลง <html data-theme> (turbo ถูกพักเป็น calm ชั่วคราวบนหน้าเงิน) */
export function applyEffectiveTheme(effective: ThemeMode): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = effective;
}
