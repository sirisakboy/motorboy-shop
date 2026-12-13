import brandLogo from './images/rcmb_logo_badge_1794470346847.jpg';
import mascotAvatar from './images/rcmb_mascot_avatar_1794470346175.jpg';
import poseIdle from './images/mascot/rcmb_idle.webp';
import poseExplain from './images/mascot/rcmb_explain.webp';
import poseThink from './images/mascot/rcmb_think.webp';
import poseAlert from './images/mascot/rcmb_alert.webp';
import poseTired from './images/mascot/rcmb_tired.webp';
import poseHappy from './images/mascot/rcmb_happy.webp';
import mascotFeminine from './images/mascot/mascot-feminine.webp';
import mascotMasculine from './images/mascot/mascot-masculine.webp';
import mascotFull from './images/rcmb_mascot_full_1794470347959.jpg';

export const MOTORBOY_LOGO = brandLogo;
export const RCMB_LOGO = brandLogo;
export const RCMB_MASCOT_AVATAR = mascotAvatar;
export const RCMB_MASCOT_FULL = mascotFull;
/** ตัวละครเต็มตัว พื้นโปร่งใส (ใช้กับมาสคอตลอย) */
export const RCMB_MASCOT_CHARACTER = poseIdle;
/** คาแรกเตอร์ใหม่จากภาพแนบ — ภาพ WebP พื้นโปร่งใสสำหรับปุ่มผู้ช่วย AI */
export const AI_MASCOT_FEMININE = mascotFeminine;
export const AI_MASCOT_MASCULINE = mascotMasculine;
/** ชุดท่าทางของมาสคอต (ทุกภาพขนาดผืนเท่ากัน 204x520 — สลับท่าแล้วตัวไม่ขยับ) */
export const RCMB_MASCOT_POSES = {
  idle: poseIdle,
  explain: poseExplain,
  think: poseThink,
  alert: poseAlert,
  tired: poseTired,
  happy: poseHappy,
} as const;
export default brandLogo;

