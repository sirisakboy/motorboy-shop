/**
 * แคตตาล็อก "โมเดลอัตโนมัติตามฟังก์ชัน" — ฟรีทุกตัว ไม่ต้องใส่คีย์เพิ่ม
 *
 * ทำไมต้องมีไฟล์เดียว: เดิมลำดับโมเดล Gemini กระจัดกระจาย 3 ที่ (server.ts / functions/api/chat.ts /
 * functions/api/voice-note/transcribe.ts) และคนละชุดกันด้วย ทำให้พอโควต้าฟรีของโมเดลหนึ่งหมด
 * อีกฝั่งไม่ได้ลองตัวถัดไป — ตอนนี้ทุกที่ถามแคตตาล็อกนี้ที่เดียว:
 *
 *   งานแชท/วินิจฉัย   -> Gemini ฟรีแคสเคด -> Workers AI (llama-3.1-8b) -> ชุดสำรองไม่ใช้คีย์ -> สำรองในเครื่อง
 *   งานวิเคราะห์รูป   -> Gemini ฟรีแคสเคด -> Workers AI (llama-3.2-11b-vision) -> (ชุดสำรองอ่านรูปไม่ได้ จะบอกตรงๆ)
 *   งานถอดเสียงโน๊ต   -> Gemini ฟรีแคสเคด -> (Workers AI ไม่มีสายถอดเสียงที่ตรวจจริงแล้ว) -> ไมค์เบราว์เซอร์ (Web Speech)
 *
 * ไฟล์นี้ "ห้าม" import อะไรอื่น และห้ามใช้ window/document — เพราะทั้งฝั่ง Node (server.ts),
 * Cloudflare Functions และฝั่งเบราว์เซอร์ต้องใช้ร่วมกันได้หมด (มีเทสต์ล็อกไว้ใน scripts/ai-key-test.ts)
 */

export type AiTask = 'chat' | 'vision' | 'transcribe';

export const AI_TASK_LABELS: Record<AiTask, string> = {
  chat: 'แชท / วินิจฉัยอาการ / ประเมินราคา',
  vision: 'วิเคราะห์รูปและเฟรมวิดีโอ',
  transcribe: 'ถอดเสียงสมุดโน๊ตช่าง',
};

/**
 * Gemini สายฟรี — ลองเรียงตามลำดับต่อ "ชนิดงาน" ตัวไหนโควต้าหมด/ปฏิเสธ ขึ้นตัวถัดไปเอง
 * (ชื่อโมเดลยุค 2026 ที่ฝั่งเซิร์ฟเวอร์ใช้อยู่เดิม + สาย flash ฟรีที่เป็นที่พึ่งสุดท้าย)
 */
export const GEMINI_FREE_MODELS: Record<AiTask, string[]> = {
  chat: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  vision: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  transcribe: ['gemini-3.5-transcribe', 'gemini-2.5-flash', 'gemini-2.0-flash'],
};

/**
 * Cloudflare Workers AI — โควต้าฟรีรายวัน ผูกอัตโนมัติตอน deploy บน Pages (ไม่ต้องใส่คีย์)
 * ไม่มีในโหมดรันเครื่องตัวเอง (npm run dev) — สถานะในหน้าตั้งค่าจะบอกตรงๆ แบบนั้น
 */
export const WORKERS_AI_MODELS: Record<AiTask, string[]> = {
  chat: ['@cf/meta/llama-3.1-8b-instruct'],
  vision: ['@cf/meta/llama-3.2-11b-vision-instruct'],
  // สายถอดเสียง: Workers AI มี whisper แต่รูปแบบอินพุตต่างกันตามโมเดลและตรวจจาก repo นี้ไม่ได้จริง
  // จึงประกาศตรงๆ ว่า "ไม่มี" — โน๊ตเสียงจึงพึ่ง Gemini (ฟรี) แล้วตกไปไมค์เบราว์เซอร์ (Web Speech) แทน
  transcribe: [],
};

/** ชุดสำรองไม่ใช้คีย์ (Pollinations -> DuckDuckGo) — แชทข้อความล้วน อ่านรูป/ถอดเสียงไม่ได้ */
export const PUBLIC_AI_TASKS: Record<AiTask, boolean> = {
  chat: true,
  vision: false,
  transcribe: false,
};

/** ดูชนิดงานจากคำขอ — ใช้ทั้งสองฝั่งเซิร์ฟเวอร์เพื่อเลือกชุดโมเดลให้อัตโนมัติ */
export function detectAiTask(input: {
  hasImages?: boolean;
  hasVideos?: boolean;
  isTranscribe?: boolean;
}): AiTask {
  if (input.isTranscribe) return 'transcribe';
  if (input.hasImages || input.hasVideos) return 'vision';
  return 'chat';
}

/**
 * ประกอบลำดับโมเดลที่ต้องลอง: โมเดลที่ร้านจิ้มไว้ -> โมเดลที่เซิร์ฟเวอร์ตั้ง -> แคตตาล็อกฟรีตามงาน
 * (ตัดตัวซ้ำออก รักษาลำดับ — ตัวแรกที่สำคัญสุด เพราะคือตัวที่ร้าน/เซิร์ฟเวอร์เลือกเอง)
 */
export function modelCascadeFor(
  task: AiTask,
  preferred?: string,
  serverDefault?: string,
  catalog: Record<AiTask, string[]> = GEMINI_FREE_MODELS
): string[] {
  const list = [preferred || '', serverDefault || '', ...(catalog[task] || [])].filter((m) => typeof m === 'string' && m.trim() !== '');
  return list.filter((m, i) => list.indexOf(m) === i);
}

/** บรรทัดสรุปสำหรับหน้าตั้งค่า: งานแต่ละอย่างใช้โมเดลไหนอัตโนมัติ (ไม่ต้องให้ลูกพี่เลือกเอง) */
export function autoModelsSummary(): Array<{
  task: AiTask;
  label: string;
  gemini: string;
  workersAi: string;
  publicAi: string;
}> {
  return (Object.keys(AI_TASK_LABELS) as AiTask[]).map((task) => ({
    task,
    label: AI_TASK_LABELS[task],
    gemini: (GEMINI_FREE_MODELS[task] || [])[0] || '—',
    workersAi: (WORKERS_AI_MODELS[task] || [])[0] || '—',
    publicAi: PUBLIC_AI_TASKS[task] ? 'แชทข้อความ (ชุดสำรอง)' : '—',
  }));
}

/** ข้อความไทยสั้นๆ ไว้โชว์ใต้การ์ดผู้ให้บริการ: "โมเดลอัตโนมัติ: แชท=…, รูป=…, เสียง=…" */
export function autoModelsLine(provider: 'gemini' | 'workers' | 'public'): string {
  if (provider === 'gemini') {
    return `โมเดลอัตโนมัติตามงาน — แชท: ${GEMINI_FREE_MODELS.chat[0]}, รูป/วิดีโอ: ${GEMINI_FREE_MODELS.vision[0]}, ถอดเสียง: ${GEMINI_FREE_MODELS.transcribe[0]} (โควต้าตัวไหนหมดขึ้นตัวถัดไปเอง)`;
  }
  if (provider === 'workers') {
    return `โมเดลอัตโนมัติตามงาน — แชท: ${WORKERS_AI_MODELS.chat[0]}, รูป/วิดีโอ: ${WORKERS_AI_MODELS.vision[0]} (ถอดเสียง: ไม่มีในสายนี้ โน๊ตเสียงใช้ Gemini/ไมค์เบราว์เซอร์)`;
  }
  return 'โมเดลอัตโนมัติ: แชทข้อความล้วน (อ่านรูป/ถอดเสียงไม่ได้ — ไว้สำรองตอน Gemini เกินโควต้า)';
}
