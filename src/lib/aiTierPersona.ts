/**
 * จับคู่ "ท่าทางมาสคอต" กับ "ชั้น AI ที่กำลังตอบ" — เห็นปุ๊บรวมรู้ทันทีว่าใครตอบ และใครเจ๋งสุด
 *
 * มติเจ้าของร้าน: ให้ระบบสลับโลโก้/ท่าทางอัตโนมัติตาม meta ของคำตอบ (source/model)
 * และให้ตัวช่วยออกแบบเลือกท่าให้แต่ละชั้นเอง — ตารางที่เลือกไว้:
 *
 *   gemini          → pose-gemini  ( wink + ยกนิ้วโป้ง )  = ตัวหลัก มืออาชีพ มั่นใจที่สุด
 *   workers_ai      → pose-workers ( ก้มหน้าลุยงานถือเครื่องมือ ) = สำรอง 1 ฟรีจาก Cloudflare ตั้งหน้าตั้งตาทำ
 *   backup_ai       → pose-public  ( หาว )              = สำรอง 2 สายสาธารณะ ช้าหน่อยง่วงหน่อยแต่มาแน่
 *   offline_isan /
 *   offline_fallback→ pose-offline ( กอดอกเขิน/ขอโทษ )    = Local-0.1 ออฟไลน์ภาษาอีสาน ถ่อมตัวแต่ตอบเสมอ
 *     + แนบสื่อแต่วิเคราะห์ไม่ได้ → pose-offline-media ( งอนกอดอก ) = "ออฟไลน์อยู่ มองรูปบ่ได้เด้อ!"
 *
 * ไฟล์นี้ห้าม import อะไรอื่น (ใช้ร่วมได้ทั้งเบราว์เซอร์และเทสต์) — คอมโพเนนต์เป็นคนแมป poseKey → ไฟล์รูป
 */

export type AiPoseKey = 'gemini' | 'workers' | 'public' | 'offline' | 'offline-media';

export interface AiTierPersona {
  poseKey: AiPoseKey;
  /** ชื่อชั้นที่แสดงในป้าย */
  label: string;
  /** ดาวลำดับชั้น (1 = ดีที่สุด) */
  rank: 1 | 2 | 3 | 4;
  rankLabel: string;
  tone: 'emerald' | 'violet' | 'sky' | 'amber';
  note: string;
}

const GEMINI: AiTierPersona = {
  poseKey: 'gemini',
  label: 'Gemini — สายหลัก',
  rank: 1,
  rankLabel: 'ดีที่สุด · คีย์ร้าน/เซิร์ฟเวอร์',
  tone: 'emerald',
  note: 'โมเดลฟรีแคสเคดเรียงตามประสิทธิภาพ — เห็นนาง wink เมื่อไหร่คือตัวท็อปตอบเอง',
};
const WORKERS: AiTierPersona = {
  poseKey: 'workers',
  label: 'Workers AI — สำรอง 1',
  rank: 2,
  rankLabel: 'โควต้าฟรี Cloudflare',
  tone: 'violet',
  note: 'Gemini หมดโควต้า/ล่ม → ตัวนี้ก้มหน้าลุยงานต่อทันที ไม่ต้องใช้คีย์',
};
const PUBLIC: AiTierPersona = {
  poseKey: 'public',
  label: 'AI สาธารณะ — สำรอง 2',
  rank: 3,
  rankLabel: 'ไม่ใช้คีย์ (Pollinations/Duck)',
  tone: 'sky',
  note: 'สายสำรองท้ายสุดของโลกออนไลน์ — ช้าและง่วงนิดนึงแต่ยังมาช่วยเสมอ',
};
const OFFLINE: AiTierPersona = {
  poseKey: 'offline',
  label: 'Local-0.1 — ออฟไลน์ร้าน (อีสาน)',
  rank: 4,
  rankLabel: 'ตอบเสมอแม้ไม่มีเน็ต',
  tone: 'amber',
  note: 'AI ของร้านเองพูดภาษาอีสาน ราคาจากบิลจริง — ชั้นท้ายสุดที่ล้มไม่ได้',
};
const OFFLINE_MEDIA: AiTierPersona = {
  ...OFFLINE,
  poseKey: 'offline-media',
  note: 'ออฟไลน์อยู่จึงวิเคราะห์รูป/วิดีโอ/เสียงที่แนบมาไม่ได้ — นางงอนนิดหน่อยแต่ยังตอบให้',
};

/** เลือกท่าจาก meta ของคำตอบ — ศูนย์รวมกฎเดียวห้ามกระจายที่อื่น */
export function personaForMeta(meta: {
  source?: string;
  mediaAnalyzed?: boolean | null;
}): AiTierPersona {
  const s = meta.source || '';
  if (s === 'gemini') return GEMINI;
  if (s === 'workers_ai') return WORKERS;
  if (s === 'backup_ai') return PUBLIC;
  if (s === 'offline_isan' || s === 'offline_fallback') {
    return meta.mediaAnalyzed === false ? OFFLINE_MEDIA : OFFLINE;
  }
  return OFFLINE; // ไม่รู้จัก = ถ่อมตัวไว้ก่อน (ชั้นออฟไลน์) ไม่โกหกว่าเป็นตัวท็อป
}

/** ลำดับชั้นจากดีที่สุดไปท้ายสุด — ใช้เรียง/อธิบายในเอกสารและเทสต์ */
export const AI_TIER_RANK_ORDER: Array<{ source: string; rank: 1 | 2 | 3 | 4 }> = [
  { source: 'gemini', rank: 1 },
  { source: 'workers_ai', rank: 2 },
  { source: 'backup_ai', rank: 3 },
  { source: 'offline_isan', rank: 4 },
];
