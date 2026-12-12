import type { MascotActivity, MascotPose } from './mascot.types';

export type MascotMotion = 'rest' | 'processing' | 'waiting' | 'static';

export interface MascotActivityPresentation {
  label: string;
  pose: MascotPose;
  motion: MascotMotion;
}

/**
 * Activity copy is explicit UI state; pose is the nearest reviewed v1 artwork.
 * New semantic states intentionally reuse the existing six images until unique art is reviewed.
 */
export const MASCOT_ACTIVITY_PRESENTATION: Record<MascotActivity, MascotActivityPresentation> = {
  idle: { label: 'พร้อมใช้งาน', pose: 'idle', motion: 'rest' },
  welcome: { label: 'ทักทาย', pose: 'happy', motion: 'rest' },
  explain: { label: 'อธิบาย', pose: 'explain', motion: 'rest' },
  think: { label: 'กำลังคิด', pose: 'think', motion: 'processing' },
  working: { label: 'กำลังประมวลผล', pose: 'think', motion: 'processing' },
  scanning: { label: 'กำลังตรวจสอบ', pose: 'think', motion: 'processing' },
  connecting: { label: 'กำลังเชื่อมต่อ', pose: 'think', motion: 'processing' },
  waiting: { label: 'รอการตอบสนอง', pose: 'idle', motion: 'waiting' },
  success: { label: 'สำเร็จ', pose: 'happy', motion: 'rest' },
  alert: { label: 'แจ้งเตือน', pose: 'alert', motion: 'static' },
  error: { label: 'เกิดข้อผิดพลาด', pose: 'alert', motion: 'static' },
  tired: { label: 'พักผ่อน', pose: 'tired', motion: 'rest' },
  happy: { label: 'ดีใจ', pose: 'happy', motion: 'rest' },
};

export const MASCOT_ACTIVITY_ORDER = Object.keys(MASCOT_ACTIVITY_PRESENTATION) as MascotActivity[];
export const MASCOT_PENDING_ACTIVITIES: MascotActivity[] = ['think', 'working', 'scanning', 'connecting', 'waiting'];

export function isMascotActivityPending(activity: MascotActivity): boolean {
  return MASCOT_PENDING_ACTIVITIES.includes(activity);
}
