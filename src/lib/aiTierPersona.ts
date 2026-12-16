/**
 * Map chat response metadata to its RCMB pose and source label:
 *   gemini                      → online Gemini response
 *   offline_isan/offline_fallback → Local-0.1; explicitly disclose media-analysis limits
 *
 * Whisper speech-to-text is a separate workflow and does not create chat personas.
 */

export type AiPoseKey = 'gemini' | 'offline' | 'offline-media';

export interface AiTierPersona {
  poseKey: AiPoseKey;
  label: string;
  rank: 1 | 2;
  rankLabel: string;
  tone: 'emerald' | 'violet' | 'sky' | 'amber';
  note: string;
}

const GEMINI: AiTierPersona = {
  poseKey: 'gemini',
  label: 'Google Gemini — ออนไลน์',
  rank: 1,
  rankLabel: 'ชั้นออนไลน์ · server key',
  tone: 'violet',
  note: 'Gemini ตอบผ่าน GEMINI_API_KEY ที่เก็บไว้ฝั่งเซิร์ฟเวอร์; Local-0.1 เป็น fallback',
};
const OFFLINE: AiTierPersona = {
  poseKey: 'offline',
  label: 'Local-0.1 — ออฟไลน์ร้าน (อีสาน)',
  rank: 2,
  rankLabel: 'ชั้นสำรองในเครื่อง · ตอบได้เสมอ',
  tone: 'amber',
  note: 'AI ในเครื่องร้านตอบเมื่อ Gemini ไม่พร้อม หรือเมื่อต้องตอบจากข้อมูลที่เก็บในเครื่อง',
};
const OFFLINE_MEDIA: AiTierPersona = {
  ...OFFLINE,
  poseKey: 'offline-media',
  note: 'Local-0.1 ไม่ได้รับการวิเคราะห์รูป/เฟรมวิดีโอแนบ จึงบอกตรง ๆ ว่ายังดูภาพไม่ได้; ไฟล์เสียงไม่ส่งให้แชท',
};

/** Unknown sources are conservatively presented as Local-0.1, never as an online provider. */
export function personaForMeta(meta: {
  source?: string;
  mediaAnalyzed?: boolean | null;
}): AiTierPersona {
  if (meta.source === 'gemini') return GEMINI;
  if (meta.source === 'offline_isan' || meta.source === 'offline_fallback') {
    return meta.mediaAnalyzed === false ? OFFLINE_MEDIA : OFFLINE;
  }
  return OFFLINE;
}

/** Chat tiers from the online model to its guaranteed local fallback. */
export const AI_TIER_RANK_ORDER: Array<{ source: string; rank: 1 | 2 }> = [
  { source: 'gemini', rank: 1 },
  { source: 'offline_isan', rank: 2 },
];
