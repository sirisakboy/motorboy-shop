/**
 * voiceEngine — สมองกลางของงานเสียง (pure function ล้วน เทสต์ออฟไลน์ได้ 100%)
 *
 * ทำไมต้องมีไฟล์นี้ (มติลูกพี่ 2026-11-30 รอบเสียง): ของเดิมกระจายอยู่ใน speechService/โมดัล
 * ทำให้ (1) เทสต์ไม่ได้โดยไม่เปิดเบราว์เซอร์ (2) เพิ่มชั้น STT/TTS ทีละจุดแล้วพังไม่พร้อมกัน
 * (3) คำสั่งเสียงทุกประโยควิ่งเข้าโมเดล AI ทั้งที่หลายประโยคเป็น "คำสั่งในระบบ" ที่ไม่ต้องใช้ AI เลย
 *
 * กติกาการออกแบบ (ประหยัดเวลา + โทเค่น + โควต้า):
 *   · อะไรทำได้ในเครื่อง/เบราว์เซอร์ฟรี → ทำก่อน (SpeechRecognition / speechSynthesis / คำสั่งตรง)
 *   · อะไรต้องขึ้นคลาวด์ → ต่อชั้นแบบมีเพดานเวลา+ขนาด+แคช และล้มเหลวแบบบอกความจริงเสมอ
 *   · ทุกฟังก์ชันที่นี่เป็น pure — ไม่มี window/localStorage/fetch ให้เทสต์ใน CI ได้ตรง ๆ
 */

// ---------------------------------------------------------------------------
// 1) เลือกเสียงภาษาไทยให้ TTS (ปัญหาเดิม: เครื่องบางตัวมีเสียง th หลายตัว เลือกตัวแรกสุ่ม ๆ
//    ได้เสียงคุณภาพต่ำ หรือไม่มีเสียงไทยเลยแต่แอบใช้เสียงอังกฤษอ่านไทยฟังไม่รู้เรื่อง)
// ---------------------------------------------------------------------------
export interface VoiceLike {
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
}

const THAI_VOICE_NAME_HINTS = ['Google', 'Premwadee', 'Niwat', 'Siri', 'Natural', 'Thai', 'ประเทศไทย'];

/** ให้คะแนนเสียงแต่ละตัว — ยิ่งมากยิ่งควรใช้ (ล็อกพฤติกรรมด้วยเทสต์ ห้ามแก้ลำดับมั่ว) */
export function scoreThaiVoice(v: VoiceLike): number {
  const lang = String(v.lang || '').toLowerCase().replace('_', '-');
  const name = String(v.name || '');
  let score = 0;
  if (lang === 'th-th') score += 6;
  else if (lang.startsWith('th')) score += 4;
  else if (THAI_VOICE_NAME_HINTS.some((h) => name.includes(h)) && lang === '') score += 1;
  else return 0; // ไม่ใช่เสียงไทยเลย → ตัดออกจากการพิจารณา
  if (THAI_VOICE_NAME_HINTS.some((h) => name.includes(h))) score += 2;
  if (v.localService) score += 1; // เสียงในเครื่อง = ไม่ต้องเน็ต = หน้างานเน็ตล่มก็ยังพูดได้
  return score;
}

export function rankThaiVoices(voices: VoiceLike[]): VoiceLike[] {
  return voices
    .map((v) => ({ v, s: scoreThaiVoice(v) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.v);
}

export function pickThaiVoice(voices: VoiceLike[]): VoiceLike | null {
  return rankThaiVoices(voices)[0] || null;
}

export function hasThaiVoice(voices: VoiceLike[]): boolean {
  return rankThaiVoices(voices).length > 0;
}

// ---------------------------------------------------------------------------
// 2) หั่นข้อความสำหรับ TTS — ภาษาไทย "ไม่มีช่องว่าง" ตัวหั่นเก่าพึ่ง lastIndexOf(' ')
//    เลยตกเคส hard-cut ทุกประโยคยาว ๆ (ตัดกลางจำนวนเงิน/กลางรหัสอะไหล่ → เสียงอ่านเพี้ยน)
// ---------------------------------------------------------------------------
export const TTS_CHUNK_MAX = 120; // เพดานต่อท่อน (กันบั๊กเบราว์เซอร์ตัดเสียงค้างท่อนยาว)
export const TTS_CHUNK_MIN = 40;  // จุดย้อนหาที่ยอมรับได้ (สั้นกว่านี้ยอม hard-cut)

const SAFE_SPLIT_CHARS = ['\n', '!', '?', '…', ';', '。，', ',', ':', ' ', '、'];
const NUM_TOKEN = /[0-9][0-9.,:\/-]*/y;

/** หาจุดตัดที่ปลอดภัยที่สุดก่อนตำแหน่ง max — ไม่ตัดกลางตัวเลข/จำนวนเงิน/รหัส */
export function findSafeSplitPoint(text: string, max: number): number {
  if (text.length <= max) return text.length;
  // 1) ลองจุดหยุดประโยค/วรรคสุดท้ายในช่วง [min, max]
  let best = -1;
  for (let i = Math.min(max, text.length); i >= TTS_CHUNK_MIN; i--) {
    const ch = text[i - 1];
    if (SAFE_SPLIT_CHARS.includes(ch)) { best = i; break; }
  }
  if (best > 0) {
    // ถ้าจุดนั้นตกกลางโทเค็นตัวเลข ให้ถอยไปหน้าโทเค็น
    return retreatOverNumber(text, best);
  }
  // 2) ไม่มีจุดหยุดเลย (ภาษาไทยล้วนยาวเหยียด) → ตัดที่ max แต่ถอยถ้าตกกลางตัวเลข
  return retreatOverNumber(text, max);
}

function retreatOverNumber(text: string, pos: number): number {
  // จุดตัด "กลางตัวเลข" = ตัวหน้าเป็นตัวเลข/ตัวคั่น และตัวหลังก็เป็นตัวเลข/ตัวคั่นด้วย
  // (ถ้าเป็นหัวตัวเลขพอดี ไม่ต้องถอย — ตัดตรงนั้นคือสิ่งที่ถูกต้องอยู่แล้ว)
  if (pos <= 0 || pos >= text.length) return pos;
  const isNumChar = (ch?: string) => Boolean(ch) && /[\d.,:/\-]/.test(ch as string);
  if (!isNumChar(text[pos - 1]) || !isNumChar(text[pos])) return pos;

  // ถอยไปหัวโทเค็นตัวเลข — กวาดจากต้นช่วงช้า ๆ ไม่ไหว จึงถอยหลังสูงสุด 24 ตัว
  let start = pos;
  while (start > Math.max(0, pos - 24) && /[\d.,:/\-]/.test(text[start - 1] ?? '')) start--;
  // ถ้าหน้าโทเค็นเป็นสัญลักษณ์เงิน (฿/$/€/¥) ให้หอบไปด้วย — ไม่งั้นเสียงจะอ่าน "บาท ลอย ๆ"
  // แล้วค่อยอ่านตัวเลขอีกท่อน (ฟังเพี้ยน และช่างจดราคาผิด)
  if (start > 0 && '฿$€¥'.includes(text[start - 1])) start--;
  return start > TTS_CHUNK_MIN ? start : pos;
}

export function chunkThaiForTts(text: string, max: number = TTS_CHUNK_MAX): string[] {
  const clean = String(text || '').replace(/\s+\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let cur = clean;
  let guard = 0;
  while (cur.length > 0 && guard < 200) {
    guard++;
    // ขึ้นบรรทัดใหม่ = จบประโยคตามธรรมชาติของข้อความ AI (รายการ/หัวข้อย่อย)
    // ตัดตรงนั้นก่อนเสมอถ้าท่อนที่ได้ไม่เลยเพดาน — เสียงจะอ่านเป็นประโยค ๆ ไม่ใช่อ่านไหลเป็นพรืด
    const nl = cur.indexOf('\n');
    if (nl !== -1 && nl <= max) {
      const line = cur.slice(0, nl).trim();
      if (line) chunks.push(line);
      cur = cur.slice(nl + 1).trim();
      continue;
    }
    if (cur.length <= max) { chunks.push(cur); break; }
    const at = findSafeSplitPoint(cur, max);
    const piece = cur.slice(0, at).trim();
    if (piece) chunks.push(piece);
    cur = cur.slice(at).trim();
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// 3) ไวยากรณ์คำสั่งเสียง = ทางด่วน "ไม่ต้องผ่านโมเดล AI" (ประหยัดโทเค่น+ดีเลย์ทั้งรอบ)
//    ประโยคที่ตรงคำสั่ง → ระบบทำทันทีในเครื่อง · ไม่ตรงค่อยส่งเข้าแคสเคด AI ตามเดิม
// ---------------------------------------------------------------------------
export type VoiceCommandIntent =
  | 'open_inventory' | 'open_invoice' | 'open_scan' | 'open_fiche' | 'open_calendar'
  | 'open_notebook' | 'open_voice_call' | 'open_backup' | 'repeat_last' | 'stop_listening';

export interface VoiceCommand {
  intent: VoiceCommandIntent;
  tool?: string;          // ค่าที่จะส่งเข้า onOpenTool(...) ของ App
  matched: string;        // คำที่จับได้ (โชว์ให้ช่างเห็นว่าระบบฟังออกว่าอะไร)
}

/** ลำดับสำคัญ: คำหยุด/ซ้ำตรวจก่อน · คำยาวตรวจก่อนคำสั้นกันกินกันเอง ("เปิดบิล" ต้องไม่โดน "เปิด" กลืน) */
export const VOICE_COMMAND_SYNONYMS: Array<{ intent: VoiceCommandIntent; tool?: string; words: string[] }> = [
  { intent: 'stop_listening', words: ['ปิดโหมดมือเลอะ', 'ปิดมือเลอะ', 'พอแล้ว', 'หยุดฟัง', 'เลิกฟัง', 'ปิดหน้านี้', 'วางสาย', 'จบการคุย'] },
  { intent: 'repeat_last', words: ['พูดซ้ำ', 'อ่านซ้ำ', 'ทวนซ้ำ', 'ว่า_again'.replace('_again', 'อีกครั้ง'), 'ทวนอีกที', 'พูดอีกครั้ง'] },
  { intent: 'open_inventory', tool: 'inventory', words: ['เปิดคลังอะไหล่', 'คลังอะไหล่', 'เช็กสต็อก', 'เช็คสต็อก', 'ดูสต็อก', 'สต็อกอะไหล่'] },
  { intent: 'open_invoice', tool: 'invoice', words: ['เปิดบิล', 'ดูบิล', 'ออกบิล', 'สร้างบิล', 'ใบเสนอราคา', 'เปิดใบเสร็จ'] },
  { intent: 'open_scan', tool: 'part_inspector', words: ['สแกนอะไหล่', 'สแกนชิ้นส่วน', 'ถ่ายภาพอะไหล่', 'เปิดกล้องสแกน'] },
  { intent: 'open_fiche', tool: 'parts_diagram', words: ['ผังอะไหล่', 'เปิดผัง', 'ไดอะแกรม', 'ผังแท้'] },
  { intent: 'open_calendar', tool: 'calendar', words: ['เปิดปฏิทิน', 'นัดหมาย', 'คิวงาน', 'เช็คระยะ'] },
  { intent: 'open_notebook', tool: 'notebook', words: ['เปิดสมุด', 'สมุดจด', 'จดโน้ต', 'จดบันทึก'] },
  { intent: 'open_voice_call', tool: 'voice_call', words: ['โทรหา', 'โทรคุย', 'สายด่วน', 'โทรศัพท์หา'] },
  { intent: 'open_backup', tool: 'backup', words: ['สำรองข้อมูล', 'แบ็กอัป', 'แบ็คอัพ', 'ย้อนคืนข้อมูล'] },
];

/** ประโยคต้องสั้นแบบคำสั่งจึงจะเข้าทางด่วน — ประโยคยาว/คำถามให้ AI ตอบเอง (ไม่งั้นจะแย่งงาน AI) */
export const VOICE_COMMAND_MAX_CHARS = 80;

export function matchVoiceCommand(rawText: string): VoiceCommand | null {
  const text = String(rawText || '').trim().toLowerCase();
  if (!text || text.length > VOICE_COMMAND_MAX_CHARS) return null;
  for (const row of VOICE_COMMAND_SYNONYMS) {
    for (const w of row.words) {
      if (text.includes(w.toLowerCase())) {
        return { intent: row.intent, tool: row.tool, matched: w };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 4) เพดานของชั้นถอดเสียงฝั่ง Cloudflare (ดูเหตุผลเต็มใน docs/VOICE_AI.md หัวข้อลิมิต)
// ---------------------------------------------------------------------------
export const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo';
/** เสียงดิบสูงสุดที่ส่งเข้า whisper ได้ — เกินนี้ข้ามชั้นนี้แบบบอกเหตุผล (กัน JSON บวมกิน CPU 10ms ของแผนฟรี) */
export const WHISPER_MAX_RAW_BYTES = 300_000;
/** เพดานเดิมของสาย Gemini (~15MB) */
export const TRANSCRIBE_MAX_RAW_BYTES = 15_000_000;
/** แคชผลถอดเสียง 10 นาทีต่อลายเซ็นเสียง — อัดซ้ำ/กดซ้ำไม่เผาโควต้าซ้ำ */
export const TRANSCRIBE_CACHE_TTL_MS = 10 * 60_000;
export const TRANSCRIBE_CACHE_MAX = 50;

/** ประมาณขนาดเสียง opus 16kHz mono (32kbps) เพื่อใช้ประกอบข้อความบอกช่างว่าอัดได้กี่นาที */
export function estimateOpusBytes(seconds: number, kbps: number = 32): number {
  return Math.round(seconds * kbps * 1000 / 8);
}

export function whisperFitsLimit(rawBytes: number): boolean {
  return rawBytes > 0 && rawBytes <= WHISPER_MAX_RAW_BYTES;
}

/**
 * ตรวจคำยืนยันคำสั่งเสียงแบบ fail-closed
 * คำปฏิเสธ/ลังเลมีลำดับเหนือคำยืนยันเสมอ เพื่อไม่ให้ "ไม่ตกลง" ถูกตีความว่าอนุมัติ
 */
export function isVoiceConfirmation(rawText: string): boolean {
  const text = String(rawText || '').normalize('NFC').toLowerCase().replace(/[\\s\\p{P}\\p{S}]+/gu, '');
  if (!text) return false;

  const negative = [
    'ไม่', 'ยังไม่', 'ไม่ได้', 'ไม่ต้อง', 'ไม่เอา', 'อย่า', 'อย่าพึ่ง', 'อย่าเพิ่ง',
    'ยกเลิก', 'ปฏิเสธ', 'หยุดก่อน', 'รอก่อน', 'เดี๋ยวก่อน', 'ขอคิดก่อน', 'ยังคิดดูก่อน',
    'ไม่แน่ใจ', 'ไม่ใช่',
  ];
  if (negative.some((phrase) => text.includes(phrase))) return false;

  const affirmative = ['ตกลง', 'โอเค', 'ยืนยัน', 'เอาเลย', 'เปิดเลย', 'จัดไป', 'แม่นแล้ว', 'ตามนั้น'];
  return affirmative.some((phrase) => text.includes(phrase));
}
