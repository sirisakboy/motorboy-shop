import type { MascotActivity, MascotPose } from './mascot.types';
import {
  MASCOT_RUNTIME_DEFAULT_CONFIG,
  type MascotRuntimeConfig,
  type MascotRuntimeState,
} from './mascot.runtime';

export type MascotMotion = 'rest' | 'processing' | 'waiting' | 'static';

export interface MascotActivityPresentation {
  label: string;
  pose: MascotPose;
  motion: MascotMotion;
}

/** Phase 3 baseline timings; per-state enter/exit/hold values live in the runtime config below. */
export const MASCOT_DEFAULT_TRANSITION_MS = MASCOT_RUNTIME_DEFAULT_CONFIG.global.enterMs;
export const MASCOT_URGENT_TRANSITION_MS = MASCOT_RUNTIME_DEFAULT_CONFIG.states.alert.enterMs;
export const MASCOT_SUCCESS_HOLD_MS = MASCOT_RUNTIME_DEFAULT_CONFIG.states.success.holdMs;

/** Map the legacy semantic names onto the canonical 12-state runtime contract. */
export function mascotStateForActivity(activity: MascotActivity): MascotRuntimeState {
  return activity === 'tired' || activity === 'happy' ? 'tired_happy' : activity;
}

/** A single shared tired/happy pose keeps the production UI compatible with the 12-state contract. */
export function mascotActivityForState(state: MascotRuntimeState): MascotActivity {
  return state === 'tired_happy' ? 'tired' : state;
}

export function mascotTransitionDuration(
  activity: MascotActivity,
  config: MascotRuntimeConfig = MASCOT_RUNTIME_DEFAULT_CONFIG,
  speed = config.global.speed,
): number {
  const state = mascotStateForActivity(activity);
  const enterMs = config.states[state]?.enterMs ?? config.global.enterMs;
  return Math.round(enterMs / Math.max(0.4, Math.min(2, speed)));
}

/**
 * RCMB's canonical 12-pose runtime map. Tired and happy are two semantic activities sharing the
 * single combined `tired_happy` illustration; every other state has its own reviewed asset.
 */
export const MASCOT_ACTIVITY_PRESENTATION: Record<MascotActivity, MascotActivityPresentation> = {
  idle: { label: 'พร้อมใช้งาน', pose: 'idle', motion: 'rest' },
  welcome: { label: 'ทักทาย', pose: 'welcome', motion: 'rest' },
  explain: { label: 'อธิบาย', pose: 'explain', motion: 'rest' },
  think: { label: 'กำลังคิด', pose: 'think', motion: 'processing' },
  working: { label: 'กำลังประมวลผล', pose: 'working', motion: 'processing' },
  scanning: { label: 'กำลังตรวจสอบ', pose: 'scanning', motion: 'processing' },
  connecting: { label: 'กำลังเชื่อมต่อ', pose: 'connecting', motion: 'processing' },
  waiting: { label: 'รอการตอบสนอง', pose: 'waiting', motion: 'waiting' },
  success: { label: 'สำเร็จ', pose: 'success', motion: 'rest' },
  alert: { label: 'แจ้งเตือน', pose: 'alert', motion: 'static' },
  error: { label: 'เกิดข้อผิดพลาด', pose: 'error', motion: 'static' },
  tired: { label: 'พักผ่อน', pose: 'tired_happy', motion: 'rest' },
  happy: { label: 'ดีใจ', pose: 'tired_happy', motion: 'rest' },
};

export const MASCOT_ACTIVITY_ORDER = Object.keys(MASCOT_ACTIVITY_PRESENTATION) as MascotActivity[];
export const MASCOT_PENDING_ACTIVITIES: MascotActivity[] = ['think', 'working', 'scanning', 'connecting', 'waiting'];

export function isMascotActivityPending(activity: MascotActivity): boolean {
  return MASCOT_PENDING_ACTIVITIES.includes(activity);
}
