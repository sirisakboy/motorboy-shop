import brandLogo from './images/rcmb_logo_badge_1794470346847.jpg';
import mascotAvatar from './images/rcmb_mascot_avatar_1794470346175.jpg';
import rcmbIdle from './images/mascot/rcmb-12poses/rcmb_idle.webp';
import rcmbWelcome from './images/mascot/rcmb-12poses/rcmb_welcome.webp';
import rcmbExplain from './images/mascot/rcmb-12poses/rcmb_explain.webp';
import rcmbThink from './images/mascot/rcmb-12poses/rcmb_think.webp';
import rcmbWorking from './images/mascot/rcmb-12poses/rcmb_working.webp';
import rcmbScanning from './images/mascot/rcmb-12poses/rcmb_scanning.webp';
import rcmbConnecting from './images/mascot/rcmb-12poses/rcmb_connecting.webp';
import rcmbWaiting from './images/mascot/rcmb-12poses/rcmb_waiting.webp';
import rcmbSuccess from './images/mascot/rcmb-12poses/rcmb_success.webp';
import rcmbAlert from './images/mascot/rcmb-12poses/rcmb_alert.webp';
import rcmbError from './images/mascot/rcmb-12poses/rcmb_error.webp';
import rcmbTiredHappy from './images/mascot/rcmb-12poses/rcmb_tired_happy.webp';
import mascotFeminine from './images/mascot/mascot-feminine.webp';
import mascotMasculine from './images/mascot/mascot-masculine.webp';
import mascotFull from './images/rcmb_mascot_full_1794470347959.jpg';

export const MOTORBOY_LOGO = brandLogo;
export const RCMB_LOGO = brandLogo;
export const RCMB_MASCOT_AVATAR = mascotAvatar;
export const RCMB_MASCOT_FULL = mascotFull;
/** คาแรกเตอร์ RCMB ที่ล็อกตัวตนไว้ — ทุก state ใช้ชุดภาพต้นฉบับ 12 poses เดียวกัน */
export const RCMB_MASCOT_CHARACTER = rcmbIdle;
/** คาแรกเตอร์เดิมจากหน้าอื่น (คง export เพื่อไม่กระทบ WIP ที่ยังทดลองอยู่) */
export const AI_MASCOT_FEMININE = mascotFeminine;
export const AI_MASCOT_MASCULINE = mascotMasculine;
/** ภาพโปร่งใส WebP 1024×1024 จาก RCMB-AI; ผืนภาพเท่ากันเพื่อให้ crossfade ไม่กระโดด */
export const RCMB_MASCOT_POSES = {
  idle: rcmbIdle,
  welcome: rcmbWelcome,
  explain: rcmbExplain,
  think: rcmbThink,
  working: rcmbWorking,
  scanning: rcmbScanning,
  connecting: rcmbConnecting,
  waiting: rcmbWaiting,
  success: rcmbSuccess,
  alert: rcmbAlert,
  error: rcmbError,
  tired_happy: rcmbTiredHappy,
} as const;
export default brandLogo;

