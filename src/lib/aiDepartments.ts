/**
 * "แผนก AI ของร้าน" — จำแนกคำขอและเลือกเส้นทางที่เหมาะกับงาน
 *
 * Policy: chat and image/video analysis use Google Gemini (server-side GEMINI_API_KEY), with Local-0.1 as chat fallback.
 * Speech-to-text is separate: Cloudflare Workers AI Whisper serves Notebook and Android speech input where available; otherwise the user can type.
 * ข้อมูลร้านที่ตอบได้อย่าง grounded ยังอ่านจากเครื่องก่อนส่งออกไปยังชั้นออนไลน์.
 *
 * ไฟล์นี้เป็นตารางแผนกแหล่งเดียว: คำขอเข้ามา → รู้ว่าเป็นงานแผนกไหน → แสดงแผนจริงพร้อมเหตุผล
 * ของชั้นที่ได้ทำ/ถูกข้าม (ทั้งเซิร์ฟเวอร์ หน้าตั้งค่า และ diagnostics).
 *
 * กติกาของไฟล์นี้ (มีเทสต์ล็อกใน scripts/ai-departments-test.ts):
 *   - ห้าม import อะไรนอกจาก aiModelCatalog · ห้ามใช้ window/document/fetch
 *     (ต้องใช้ร่วมกันได้ทั้ง Node ใน server.ts, Workers ใน functions/, และเบราว์เซอร์)
 *   - ต้องเป็น pure function: อินพุตเหมือนกัน ⇒ ได้แผนเหมือนกันเสมอ (ไม่อ่านนาฬิกา/ไม่สุ่ม)
 *   - ห้ามสร้างชั้นที่ไม่มีอยู่จริง: ทุกแผนกต้องจบที่ offline-isan เสมอ (ร้านไม่มีวันเงียบ)
 *   - เหตุผลที่ข้ามชั้นต้องเป็นภาษาไทยที่ช่างอ่านรู้เรื่อง ไม่ใช่โค้ดภายใน
 */

import {
  AI_TOTAL_BUDGET_MS,
  cascadeTier,
  detectAiTask,
  GEMINI_MODELS,
  type AiTask,
  type ChatCascadeTierId,
} from './aiModelCatalog';

/** Providers that may appear in an executable chat plan. */
export type TierId = ChatCascadeTierId;

/** แผนกทั้งหมดของร้าน — เพิ่ม/แก้ที่นี่ที่เดียว ทั้งเซิร์ฟเวอร์และหน้าตั้งค่าจะตามเอง */
export type DepartmentId =
  | 'transcribe' // แผนกหูช่าง: Whisper speech-to-text สำหรับ Notebook และ Android
  | 'vision' // แผนกตาช่าง: ดูรูป/เฟรมคลิป
  | 'money' // แผนกบัญชี: ออกบิล/ปิดงาน/ตัดสต็อก (ตัวเลขห้ามเดา)
  | 'estimate' // แผนกประเมินราคา: ช่วงราคา + เตือนยืนยันหน้างาน
  | 'ev' // แผนกรถไฟฟ้า: EV/จักรยานไฟฟ้า 350W
  | 'shop' // แผนกรู้เรื่องร้าน: คิวงาน/สต็อก/ซิงค์/ตั้งค่า/วันเวลา (ข้อมูลอยู่ในเครื่อง)
  | 'general'; // แผนกช่างคุย: วินิจฉัยอาการ + ความรู้ทั่วไป (Gemini → Local-0.1)

export interface DepartmentSpec {
  id: DepartmentId;
  emoji: string;
  /** ชื่อแผนกภาษาไทย (ขึ้นในป้าย meta และหน้าตั้งค่า) */
  name: string;
  /** หน้าที่ของแผนกนี้ประโยคเดียว */
  mission: string;
  /** งานที่แผนกนี้รับผิดชอบ (แสดงให้ช่างรู้ว่าถามอะไรแล้วได้ใครตอบ) */
  bestFor: string[];
  /** ชนิดงานตามแคตตาล็อกโมเดลเดิม (chat/vision/transcribe) */
  task: AiTask;
  /** Executable chat tiers for this department; empty for the separate speech-to-text route. */
  tierOrder: TierId[];
  /** งบเวลารวมของแผนก (มิลลิวินาที) — งานที่ตอบในเครื่องได้ไม่ต้องให้ร้านรอ 40 วิ */
  budgetMs: number;
  /** ตอบจากเครื่องร้านก่อน (probe) ถ้าเครื่องมีข้อมูลจริงจึงค่อยยกให้คลาวด์ */
  localFirst?: boolean;
  /** ทางสำรองฝั่งเครื่องลูกค้า (ไม่ใช่ชั้นเซิร์ฟเวอร์) เช่น ไมค์เบราว์เซอร์ตอนถอดเสียง */
  clientFallback?: string;
  /** เหตุผลของลำดับนี้ — ทำไมตัวนี้ได้ก่อน ทำไมตัวนั้นไม่ได้ทำ */
  why: string;
}

export const AI_DEPARTMENTS: DepartmentSpec[] = [
  {
    id: 'transcribe',
    emoji: '🎙️',
    name: 'แผนกหูช่าง — ถอดคำพูด',
    mission: 'ถอดคำพูดจากโน้ตเสียงหรือ Android live speech เป็นข้อความตรงตัว เก็บชื่ออะไหล่/ตัวเลข/หน่วยไว้ครบ',
    bestFor: ['อัดโน้ตเสียงหน้างาน', 'สั่งงานด้วยเสียงบน Android', 'ถอดคำพูดลูกค้าเป็นข้อความ'],
    task: 'transcribe',
    tierOrder: [],
    budgetMs: 25_000,
    clientFallback: 'หาก Whisper ไม่พร้อมหรือถอดเสียงไม่สำเร็จ ให้พิมพ์ข้อความแทน; ไม่เปิด Android native SpeechRecognizer หรือไมค์รอบสองอัตโนมัติ',
    why: 'Whisper speech-to-text เป็น route แยกจาก chat ใช้ Cloudflare Workers AI สำหรับ Notebook และ Android speech input เมื่อ binding พร้อม; Express/กรณีไม่พร้อมให้พิมพ์แทน — ไม่เปลี่ยน route นี้ไป Gemini',
  },
  {
    id: 'vision',
    emoji: '📷',
    name: 'แผนกตาช่าง — ดูรูป/เฟรมคลิป',
    mission: 'วิเคราะห์รูปอะไหล่/รอยเสียหาย/เฟรมวิดีโอ แล้วบอกอาการ+ความเร่งด่วนแบบช่าง ไม่ใช่แบบเดา',
    bestFor: ['ถ่ายอะไหล่เสียแล้วถามว่าพังเพราะอะไร', 'ถ่ายไฟหน้าปัด/รหัสอะไหล่', 'แนบเฟรมคลิปตอนรถสั่นหรือมีควัน'],
    task: 'vision',
    tierOrder: ['gemini', 'offline-isan'],
    budgetMs: 35_000,
    why: 'Gemini Vision วิเคราะห์รูปเมื่อ GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์พร้อม; หากเรียกไม่สำเร็จ Local-0.1 จะบอกตรง ๆ ว่ายังวิเคราะห์สื่อไม่ได้และแนะนำให้ตรวจด้วยมือ',
  },
  {
    id: 'money',
    emoji: '🧾',
    name: 'แผนกบัญชี — ออกบิล/ปิดงาน/สต็อก',
    mission: 'งานที่มีตัวเลขไปกระทบเงินร้าน: ออกบิล ปิดงาน ตัด/รับสต็อก — ต้องได้ JSON ตรงรูปแบบและห้ามแต่งตัวเลข',
    bestFor: ['ออกบิลให้ลูกค้า', 'ปิดงานซ่อม/เปลี่ยนสถานะงาน', 'ตัดสต็อก-รับของเข้า', 'แก้ค่าแรงในบิล'],
    task: 'chat',
    tierOrder: ['offline-isan', 'gemini'],
    budgetMs: 30_000,
    why: 'ข้อมูลบิลจริงในเครื่องจะตอบก่อนเฉพาะเมื่อ grounded; หากไม่มีข้อมูลพอจึงใช้ Gemini ผ่าน server key แล้ว Local-0.1 เป็น fallback ทุก action ยังต้องให้ช่างกดยืนยันเอง',
  },
  {
    id: 'estimate',
    emoji: '💰',
    name: 'แผนกประเมินราคา',
    mission: 'ให้ช่วงราคา (อะไหล่+ค่าแรง) จากอาการ/รูปที่แนบ พร้อมเตือนเสมอว่าเป็นราคาประเมิน ต้องถอดเช็คหน้างาน',
    bestFor: ['ลูกค้าถามว่าซ่อมประมาณเท่าไหร่', 'โหมดประเมินราคาซ่อมเบื้องต้น', 'เทียบราคาอะไหล่ก่อนสั่ง'],
    task: 'chat',
    tierOrder: ['offline-isan', 'gemini'],
    budgetMs: 30_000,
    why: 'ช่วงราคาจากบิลจริงในเครื่องมีสิทธิ์ตอบก่อนเฉพาะเมื่อ grounded; หากไม่มีข้อมูลพอจึงใช้ Gemini ผ่าน server key แล้ว Local-0.1 เป็น fallback พร้อมเตือนให้ตรวจหน้างาน',
  },
  {
    id: 'ev',
    emoji: '⚡',
    name: 'แผนกรถไฟฟ้า — EV/จักรยานไฟฟ้า 350W',
    mission: 'วินิจฉัยงานไฟฟ้าแรงดันต่ำ (48V/350W) ตามลำดับที่ปลอดภัย พร้อมค่ามาตรฐานไว้เทียบมิเตอร์',
    bestFor: ['ไฟติดแต่บิดไม่ไป', 'ชาร์จบ่เข้า', 'มือเร่ง/ฮอลล์/BMS/คอนโทรลเลอร์', 'ค่าแรงดัน-แรงบิดมาตรฐาน'],
    task: 'chat',
    tierOrder: ['gemini', 'offline-isan'],
    budgetMs: 30_000,
    why: 'Gemini ได้กฎ EV ด้านการวินิจฉัยและความปลอดภัย; หากโมเดล/เน็ตไม่พร้อม Local-0.1 ใช้คู่มือ EV ในเครื่องและไม่ฟันธงสาเหตุ',
  },
  {
    id: 'shop',
    emoji: '🏪',
    name: 'แผนกรู้เรื่องร้าน — คิวงาน/สต็อก/ซิงค์/ตั้งค่า',
    mission: 'คำถามที่คำตอบ "อยู่ในเครื่องร้านอยู่แล้ว" ตอบจากเครื่องทันที ไม่ส่งข้อมูลร้านขึ้นคลาวด์ ไม่เผาโควต้า',
    bestFor: ['มื้อนี้มีกี่คิว/งานไหนค้าง', 'ของอะไรใกล้หมด', 'สถานะซิงค์/ข้อมูลชนกัน', 'ตั้งค่าเสียง-ภาษาในแอป', 'วันนี้วันอะไร กี่โมง'],
    task: 'chat',
    tierOrder: ['offline-isan', 'gemini'],
    budgetMs: 20_000,
    localFirst: true,
    why: 'ข้อมูลคิวงาน/สต็อก/สถานะซิงค์/นาฬิกาตอบจากเครื่องได้ทันทีเมื่อ grounded; หากไม่มีข้อมูลพอจึงส่งข้อความที่ผ่านการลด PII ไป Gemini แล้วจบที่ Local-0.1',
  },
  {
    id: 'general',
    emoji: '💬',
    name: 'แผนกช่างคุย — วินิจฉัยอาการ/ความรู้ทั่วไป',
    mission: 'คำถามช่างทั่วไปที่ไม่เข้าแผนกข้างบน: อาการเสีย ขั้นตอนซ่อม ศัพท์เทคนิค คุยกับลูกน้อง/ลูกค้า',
    bestFor: ['เบรกมีเสียงดังเกิดจากอะไร', 'ขั้นตอนไล่ลมเบรก', 'อธิบายศัพท์ช่าง', 'ถามอะไรก็ได้ที่ไม่กระทบเงิน/คิวงาน'],
    task: 'chat',
    tierOrder: ['gemini', 'offline-isan'],
    budgetMs: AI_TOTAL_BUDGET_MS,
    why: 'คำถามทั่วไปใช้ Gemini เมื่อ GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์พร้อม แล้ว fallback เป็น Local-0.1 เสมอ',
  },
];

export function departmentSpec(id: DepartmentId): DepartmentSpec {
  const d = AI_DEPARTMENTS.find((x) => x.id === id);
  if (!d) throw new Error(`unknown department: ${id}`);
  return d;
}

/** ชื่อแผนกแบบสั้น (ขึ้นในป้าย meta ใต้ฟองแชท — ต้องสั้นเพราะจอมือถือ 360dp) */
export const DEPARTMENT_SHORT_NAME: Record<DepartmentId, string> = {
  transcribe: 'หูช่าง',
  vision: 'ตาช่าง',
  money: 'บัญชี',
  estimate: 'ประเมิน',
  ev: 'รถไฟฟ้า',
  shop: 'เรื่องร้าน',
  general: 'ช่างคุย',
};

// ---------- คำสำคัญที่ใช้แยกแผนก (ภาษาไทยช่างจริง ๆ ทั้งนั้น) ----------

/** งานเงิน: มีการกระทำกับบิล/งาน/สต็อกจริง ๆ (ไม่ใช่แค่พูดถึงราคา) */
const MONEY_KEYS = [
  'ออกบิล', 'เปิดบิล', 'สร้างบิล', 'ใบเสร็จ', 'ใบกำกับ', 'ปิดงาน', 'ปิดจ๊อบ', 'คิดเงิน', 'เก็บเงิน', 'จ่ายเงิน',
  'ยอดรวม', 'ภาษี', 'vat', 'ตัดสต็อก', 'รับของ', 'เบิกของ', 'เพิ่มสต็อก', 'อัพเดทสต็อก', 'อัปเดตสต็อก', 'update_stock',
];
/**
 * งานประเมินราคา — คำ "แข็งแรง" เจอแล้วเข้าแผนกนี้เลย
 * ส่วนคำ "อ่อน" (เท่าไหร่/แพง/บาท/ค่าแรง) ต้องเจอคู่กับคำเกี่ยวกับเงินก่อน จึงจะนับเป็นงานราคา
 *
 * ทำไมต้องแยก: ภาษาช่างใช้ "เท่าไหร่" ถามสเปคด้วย เช่น "โซ่ตึงเท่าไหร่" = ถามระยะฟรี ไม่ใช่ถามราคา
 * ถ้าเหมารวม คำถามสเปคจะถูกส่งเข้าแผนกประเมินราคา (ที่ตัดแชทสาธารณะออก) → ได้คำตอบผิดแผนก
 */
const ESTIMATE_STRONG_KEYS = [
  'ราคา', 'กี่บาท', 'ค่าซ่อม', 'ค่าบริการ', 'ประเมินราคา', 'ตีราคา', 'ประมาณราคา', 'ค่าใช้จ่าย', 'ต้นทุน', 'preliminary_estimate',
];
const ESTIMATE_WEAK_KEYS = ['เท่าไหร่', 'เท่าไร', 'แพง', 'ถูกไหม', 'บาท', 'ค่าแรง', 'งบ', 'ประเมิน'];
/** คำที่บอกว่ากำลังพูดถึง "เงิน" จริง ๆ (ใช้คู่กับคำอ่อนข้างบน) */
const MONEY_NOUN = /(ราคา|เงิน|บาท|ค่าซ่อม|ค่าบริการ|ค่าแรง|ต้นทุน|จ่าย|คิดค่า|งบ|ถูก|แพง)/;
/** งานรถไฟฟ้า/จักรยานไฟฟ้า (ตรงกับคลังความรู้ EV ในเครื่อง) */
const EV_KEYS = [
  'รถไฟฟ้า', 'จักรยานไฟฟ้า', 'อีไบค์', 'มอเตอร์ไซค์ไฟฟ้า', 'ebike', 'e-bike', 'มอเตอร์ดุม', 'ฮับมอเตอร์', 'hub motor',
  'คอนโทรลเลอร์', 'controller', 'bms', 'มือเร่ง', 'ฮอลล์', 'hall sensor', 'แบตลิเธียม', 'แบตเตอรี่ลิเธียม',
  'ชาร์จไม่เข้า', 'ชาร์จบ่เข้า', '350w', '48v', '36v', '60v', '72v',
];
const EV_EXPLICIT_KEYS = EV_KEYS.filter((key) => key !== 'ชาร์จไม่เข้า' && key !== 'ชาร์จบ่เข้า');
const EV_AMBIGUOUS_SYMPTOM_KEYS = ['ชาร์จไม่เข้า', 'ชาร์จบ่เข้า'];
const COMBUSTION_CONTEXT_KEYS = [
  'มอเตอร์ไซค์', 'มอไซค์', 'รถน้ำมัน', 'เครื่องยนต์', 'ไดชาร์จ', 'สเตเตอร์', 'stator', 'เร็กกูเลเตอร์', 'regulator',
  'หัวเทียน', 'คาร์บู', 'หัวฉีด', 'honda', 'wave', 'click', 'scoopy', 'pcx', 'lead', 'msx', 'yamaha', 'fino', 'mio', 'nmax', 'aerox', 'suzuki', 'smash', 'raider',
];
/** งานรู้เรื่องร้าน: คำตอบอยู่ในเครื่องร้าน (คิวงาน/สต็อกคงเหลือ/ซิงค์/ตั้งค่า/นาฬิกา) */
const SHOP_KEYS = [
  'คิว', 'นัด', 'นัดหมาย', 'จองคิว', 'งานค้าง', 'ของเหลือ', 'ใกล้หมด', 'สินค้าคงเหลือ', 'สต็อกเหลือ', 'สต็อกอะไร',
  'สต็อก', 'คลังอะไหล่', 'คลังสินค้า', 'อะไหล่ในคลัง', 'ของในคลัง', 'คงเหลือ',
  'ซิงค์', 'sync', 'คลาวด์', 'ข้อมูลชนกัน', 'ตั้งค่า', 'วันอะไร', 'วันที่เท่าไหร่', 'วันนี้วัน', 'กี่โมง', 'เวลาเท่าไหร่',
];

function norm(s: string): string {
  return String(s || '').toLowerCase().trim();
}

function hitKeys(text: string, keys: string[]): string[] {
  const t = norm(text);
  if (!t) return [];
  return keys.filter((k) => t.includes(norm(k)));
}

export interface RouteInput {
  /** ข้อความที่ช่างพิมพ์/พูด */
  message?: string;
  /** เป็นคำขอถอดเสียง (มาจาก /api/voice-note/transcribe) */
  isTranscribe?: boolean;
  hasImages?: boolean;
  hasVideos?: boolean;
  hasAudios?: boolean;
  /** โหมดประเมินราคาซ่อมเบื้องต้น (ปุ่มในแอป) */
  preliminaryEstimate?: boolean;
  /** กรอกต้นทุน/ค่าแรงมาด้วย = กำลังทำงานเงินอยู่ */
  partsCost?: number;
  laborFee?: number;
  /** action ที่แอปบอกใบ้มา (เช่นกดจากการ์ดอนุมัติ): create_invoice / update_stock / update_job_status */
  actionHint?: string;
  /** ประวัติแชทสั้น ๆ ไว้ช่วยจับบริบท (เช่น "ออกบิลให้หน่อย" หลังคุยเรื่องราคา) */
  history?: Array<{ role?: string; content?: string }>;
}

export interface RouteResult {
  department: DepartmentSpec;
  task: AiTask;
  /** เหตุผลภาษาไทยที่เลือกแผนกนี้ (เอาไป log / แสดงใน UI ได้เลย — ไม่ต้องเดาว่าทำไม) */
  signals: string[];
}

/**
 * แยกว่าคำขอนี้เป็นงานของแผนกไหน — ลำดับความสำคัญตายตัว (มีเทสต์ล็อกทุกกรณี):
 *
 *   1. ถอดคำพูดผ่าน Whisper → หูช่าง (route แยกจาก chat; Notebook/Android)
 *   2. งานเงิน (action/คำ)  → แผนกบัญชี     — ชนะทุกรายการที่มีสื่อ เพราะ "ตัวเลขห้ามเดา" สำคัญกว่า
 *   3. โหมดประเมิน/ถามราคา → แผนกประเมินราคา
 *   4. แนบรูป/คลิป          → แผนกตาช่าง
 *   5. คำถามรถไฟฟ้า/EV      → แผนกรถไฟฟ้า
 *   6. คำถามเรื่องร้าน/เครื่อง → แผนกรู้เรื่องร้าน
 *   7. ที่เหลือ             → แผนกช่างคุย (Gemini → Local-0.1; ใช้ได้ทั้ง Pages/Express เมื่อมี server key)
 *
 * เงิน/ราคา ชนะสื่อแนบ เพราะเคส "ถ่ายใบเสร็จแล้วออกบิล" ต้องได้กฎห้ามเดาตัวเลข ไม่ใช่กฎงานรูป
 */
export function routeDepartment(input: RouteInput = {}): RouteResult {
  const message = String(input.message || '');
  // รวมบริบทจากประวัติสั้น ๆ (3 ข้อความล่าสุดของช่าง) เพราะงานเงินมักพูดต่อจากคำถามราคา
  const recentUser = (Array.isArray(input.history) ? input.history : [])
    .filter((h) => h && h.role !== 'assistant' && typeof h.content === 'string')
    .slice(-3)
    .map((h) => String(h.content || ''))
    .join(' ');
  const text = `${message}\n${recentUser}`;
  const signals: string[] = [];
  const hasMedia = Boolean(input.hasImages || input.hasVideos || input.hasAudios);
  const task: AiTask = input.isTranscribe
    ? 'transcribe'
    : detectAiTask({ hasImages: Boolean(input.hasImages), hasVideos: Boolean(input.hasVideos) });

  // 1) ถอดเสียง
  if (input.isTranscribe || task === 'transcribe') {
    signals.push('เป็นคำขอถอดคำพูด — ใช้ Workers AI Whisper route แยกจาก chat; หากไม่พร้อมให้พิมพ์ข้อความแทน');
    return { department: departmentSpec('transcribe'), task: 'transcribe', signals };
  }

  // 2) งานเงิน — action ที่แอปบอกมา หรือคำสำคัญงานบิล/สต็อก
  const actionHint = norm(String(input.actionHint || ''));
  const moneyAction = ['create_invoice', 'update_stock', 'update_job_status', 'close_job'].includes(actionHint);
  const moneyWords = hitKeys(text, MONEY_KEYS.filter((key) => key !== 'vat'));
  // Match the English acronym as a whole token: substring matching used to mistake "private" emails for VAT work.
  if (/(?:^|[^a-z0-9])vat(?:$|[^a-z0-9])/i.test(text)) moneyWords.push('vat');
  const hasMoneyNumbers = typeof input.partsCost === 'number' || typeof input.laborFee === 'number';
  if (moneyAction || moneyWords.length > 0 || hasMoneyNumbers) {
    if (moneyAction) signals.push(`แอปบอกใบ้ action มาว่า \`${actionHint}\` = มีการกระทำกับบิล/งาน/สต็อกจริง`);
    if (moneyWords.length > 0) signals.push(`เจอคำงานเงิน: ${moneyWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    if (hasMoneyNumbers) signals.push('แนบตัวเลขต้นทุน/ค่าแรงมาด้วย = กำลังทำงานเงินอยู่');
    signals.push('งานเงินจริงต้องยึดข้อมูลร้านที่ตรวจสอบได้ และทุกการเปลี่ยนแปลงต้องให้ช่างยืนยัน ไม่ให้ AI แต่งตัวเลขหรือทำรายการเอง');
    return { department: departmentSpec('money'), task, signals };
  }

  // 3) ประเมินราคา
  const strongPrice = hitKeys(text, ESTIMATE_STRONG_KEYS);
  const weakPrice = hitKeys(text, ESTIMATE_WEAK_KEYS);
  const priceQuestion = strongPrice.length > 0 || (weakPrice.length > 0 && MONEY_NOUN.test(text));
  if (input.preliminaryEstimate === true || priceQuestion) {
    if (input.preliminaryEstimate === true) signals.push('เปิดโหมดประเมินราคาซ่อมเบื้องต้น (ปุ่มในแอป)');
    if (strongPrice.length > 0) signals.push(`เจอคำถามราคาชัด ๆ: ${strongPrice.slice(0, 4).map((x) => `"${x}"`).join(', ')}`);
    else if (weakPrice.length > 0) signals.push(`เจอคำถามราคาแบบอ้อม (${weakPrice.slice(0, 3).map((x) => `"${x}"`).join(', ')} + พูดถึงเงิน) — ไม่ใช่ถามสเปค`);
    signals.push('ราคาให้ใช้ประวัติบิลร้านในเครื่องเมื่อมีข้อมูลจริง; ห้ามให้โมเดลสร้างราคาของร้านเอง');
    return { department: departmentSpec('estimate'), task, signals };
  }

  // 4) รูป/คลิป → Gemini Vision; ไฟล์เสียงอย่างเดียวไม่ใช่ chat model input
  if (input.hasAudios && !input.hasImages && !input.hasVideos) {
    signals.push('แนบไฟล์เสียงมา — chat route ยังไม่วิเคราะห์เสียง; Whisper speech-to-text ใช้ถอดคำพูดเท่านั้น ไม่วิเคราะห์เสียงเครื่องยนต์');
    return { department: departmentSpec('general'), task: 'chat', signals };
  }
  if (hasMedia) {
    if (input.hasImages) signals.push('แนบรูปภาพมา — ต้องใช้ชั้นที่ "เห็นรูป" จริงเท่านั้น');
    if (input.hasVideos) signals.push('แนบวิดีโอ/เฟรมคลิปมา — Gemini vision จะวิเคราะห์ภาพที่ส่งเข้า route');
    if (input.hasAudios) signals.push('แนบเสียงร่วมด้วย — chat route จะไม่วิเคราะห์ไฟล์เสียงนั้น');
    return { department: departmentSpec('vision'), task: task === 'chat' ? 'vision' : task, signals };
  }

  // 5) รถไฟฟ้า / EV — อาการ "ชาร์จไม่เข้า" อย่างเดียวกำกวม; ข้อมูลรุ่นรถน้ำมัน/ระบบชาร์จต้องไม่โดนส่งเข้าคู่มือ EV
  const evWords = hitKeys(text, EV_KEYS);
  const explicitEvContext = hitKeys(text, EV_EXPLICIT_KEYS).length > 0;
  const combustionContext = hitKeys(text, COMBUSTION_CONTEXT_KEYS).length > 0;
  const ambiguousEvSymptom = hitKeys(text, EV_AMBIGUOUS_SYMPTOM_KEYS).length > 0;
  if (evWords.length > 0 && (explicitEvContext || (ambiguousEvSymptom && !combustionContext))) {
    signals.push(`เจอคำงานรถไฟฟ้า: ${evWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    signals.push('คู่มือ EV จริง (ลำดับวินิจฉัย + ค่ามาตรฐาน 48V/350W) อยู่ในเครื่องร้าน จึงเป็นตัวสำรองที่แม่นกว่าโมเดลทั่วไป');
    return { department: departmentSpec('ev'), task, signals };
  }

  // 6) เรื่องร้าน / ข้อมูลในเครื่อง
  const shopWords = hitKeys(text, SHOP_KEYS);
  if (shopWords.length > 0) {
    signals.push(`เจอคำถามเรื่องในร้าน/ในเครื่อง: ${shopWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    signals.push('คำตอบอยู่ในเครื่องร้าน → ถามเครื่องก่อน (เร็ว เป็นส่วนตัว ไม่เผาโควต้า) ถ้าเครื่องไม่มีข้อมูลจริงจึงยกให้คลาวด์');
    return { department: departmentSpec('shop'), task, signals };
  }

  // 7) ที่เหลือ = ช่างคุย
  signals.push('ไม่เข้าข่ายแผนกเฉพาะทาง — ใช้ Gemini (เมื่อมี server key) → Local-0.1');
  return { department: departmentSpec('general'), task, signals };
}

// ---------- ประกอบแผนจริงจาก "ของที่เครื่องนี้มี" ----------

/** ความสามารถที่มีจริงตอนรัน — readiness is derived from the server-only key, never from browser config. */
export interface AiCaps {
  /** GEMINI_API_KEY exists in the current server runtime. */
  geminiReady?: boolean;
  /** Cloudflare Workers AI binding used only by the separate speech-to-text Whisper route. */
  workersAiReady?: boolean;
  /** The request has media that the selected chat model may not support. */
  hasMedia?: boolean;
}

export interface PlanStep {
  tier: TierId;
  /** ชื่อชั้นภาษาไทย (จากแคตตาล็อกกลาง) */
  label: string;
  /** โมเดลที่จะใช้จริงในชั้นนี้ ('—' ถ้าชั้นนั้นไม่เรียกโมเดล เช่น Local-0.1) */
  model: string;
  /** เพดานเวลาของชั้นนี้ (ไม่เกินงบของแผนก) — 0 = ตอบในเครื่อง ไม่มีวันล้ม */
  timeoutMs: number;
  delayBeforeMs: number;
  /**
   * ให้ลองตอบจากเครื่องก่อน แล้วค่อยยกให้คลาวด์ถ้าคำตอบไม่ได้อิงของจริง
   * (รันไทม์ต้องเช็กธง `grounded` จาก offlineIsanProbe — คำแนะนำทั่วไป/คำทักทาย "ไม่นับ" ว่าเครื่องตอบได้)
   */
  probe?: boolean;
  /** เหตุผลภาษาไทยว่าทำไมชั้นนี้ถึงได้ทำ */
  reason: string;
}

export interface DeptPlan {
  department: DepartmentSpec;
  task: AiTask;
  /** ลำดับชั้น chat ที่จะวิ่งจริง (ตัดตัวที่ไม่พร้อมออกแล้ว); ว่างสำหรับ speech-to-text route */
  steps: PlanStep[];
  /** Chat tiers skipped because a required runtime capability is unavailable. */
  skipped: Array<{ tier: TierId; reason: string }>;
  /** งบเวลารวมของแผนกนี้ */
  budgetMs: number;
  /** สรุปเป็นประโยคไทยสำหรับ log/UI */
  note: string;
}

const TIER_LABEL: Record<TierId, string> = {
  gemini: 'Google Gemini',
  'offline-isan': 'Local-0.1 (ในเครื่องร้าน)',
};

/**
 * Build an executable plan from the department and capabilities in this runtime.
 * Whisper speech-to-text is deliberately represented as a separate route, never as a chat plan.
 */
export function planForDepartment(
  departmentId: DepartmentId,
  caps: AiCaps = {},
  task?: AiTask,
): DeptPlan {
  const spec = departmentSpec(departmentId);
  const effectiveTask: AiTask = departmentId === 'transcribe' ? 'transcribe' : (task || spec.task);

  if (departmentId === 'transcribe' || effectiveTask === 'transcribe') {
    return {
      department: spec,
      task: 'transcribe',
      steps: [],
      skipped: [],
      budgetMs: spec.budgetMs,
      note: `${spec.emoji} ${spec.name}: Whisper speech-to-text route แยกจาก chat`,
    };
  }

  const steps: PlanStep[] = [];
  const skipped: Array<{ tier: TierId; reason: string }> = [];

  spec.tierOrder.forEach((tier, index) => {
    const base = cascadeTier(tier);
    const push = (reason: string, probe?: boolean) => {
      steps.push({
        tier,
        label: TIER_LABEL[tier],
        model: tier === 'gemini'
          ? GEMINI_MODELS[effectiveTask === 'vision' ? 'vision' : 'chat'][0] || '—'
          : 'Local-0.1',
        timeoutMs: base.timeoutMs > 0 ? Math.min(base.timeoutMs, spec.budgetMs) : 0,
        delayBeforeMs: base.delayBeforeMs,
        ...(probe ? { probe: true } : {}),
        reason,
      });
    };

    if (tier === 'gemini') {
      if (!caps.geminiReady) {
        skipped.push({
          tier,
          reason: 'ไม่มี GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์ในรันไทม์นี้ — ตั้งเป็น secret/environment แล้วตรวจด้วย npm run cf:ai:check; คำขอจะใช้ Local-0.1 แทน',
        });
        return;
      }
      if (caps.hasMedia && effectiveTask !== 'vision') {
        skipped.push({ tier, reason: 'คำขอนี้มีสื่อที่โมเดลแชทอ่านข้อความไม่ได้ — ข้าม Gemini และไม่เดาจากสื่อ' });
        return;
      }
      push(effectiveTask === 'vision'
        ? `Gemini Vision ใช้ ${GEMINI_MODELS.vision[0]} เพียงรุ่นเดียว; หากใช้ไม่ได้จะ fallback เป็น Local-0.1 โดยบอกข้อจำกัดสื่อ`
        : `Chat ใช้ ${GEMINI_MODELS.chat[0]} เพียงรุ่นเดียว; หากใช้ไม่ได้จะ fallback เป็น Local-0.1`);
      return;
    }

    // Local-0.1 may be a grounded local-first probe, followed by Gemini, and is always
    // appended as the final response if the probe cannot answer from verified shop data.
    const hasLaterOnlineTier = spec.tierOrder.slice(index + 1).some((nextTier) =>
      nextTier === 'gemini'
      && Boolean(caps.geminiReady)
      && !(caps.hasMedia && effectiveTask !== 'vision'),
    );
    const probe = hasLaterOnlineTier;
    push(
      probe
        ? (spec.localFirst
          ? 'ถามข้อมูลร้านในเครื่องก่อน; ถ้ามีข้อมูลจริงตอบได้ทันที ไม่เช่นนั้นยกให้ Gemini แล้วจบที่ Local-0.1'
          : 'ถาม Local-0.1 ก่อนเฉพาะข้อมูลที่ grounded; ถ้าไม่มีข้อมูลจริงยกให้ Gemini แล้วจบที่ Local-0.1')
        : 'ชั้นสุดท้าย: Local-0.1 ตอบจากความรู้ในเครื่องและแจ้งตรงเมื่อไม่มีข้อมูลหรือวิเคราะห์สื่อไม่ได้',
      probe,
    );
  });

  // Guarantee a non-probe Local-0.1 final response for every chat department, even when Gemini
  // is unavailable or the department's grounded local-first probe cannot answer.
  const lastStep = steps[steps.length - 1];
  if (!lastStep || lastStep.tier !== 'offline-isan' || lastStep.probe) {
    steps.push({
      tier: 'offline-isan',
      label: TIER_LABEL['offline-isan'],
      model: 'Local-0.1',
      timeoutMs: 0,
      delayBeforeMs: cascadeTier('offline-isan').delayBeforeMs,
      reason: 'ชั้นสุดท้ายของ chat: Local-0.1 อยู่ในแอปเสมอ ไม่ต้องพึ่งเน็ตหรือคีย์',
    });
  }

  const chain = steps.map((step) => step.probe ? `${step.tier} (ถามเครื่องก่อน)` : step.tier).join(' → ');
  const note = steps.length > 1
    ? `${spec.emoji} ${spec.name}: ${chain} (งบ ${Math.round(spec.budgetMs / 1000)} วิ)`
    : `${spec.emoji} ${spec.name}: ${chain}`;
  return { department: spec, task: effectiveTask, steps, skipped, budgetMs: spec.budgetMs, note };
}

/** สายพร้อมใช้ของแผนก (ชื่อชั้นสั้น ๆ) — ใช้ในหน้าตั้งค่าและ /api/health */
export function readyTiers(dept: DeptPlan): string[] {
  return dept.steps.map((s) => s.tier);
}

export interface DepartmentSummaryRow {
  id: DepartmentId;
  emoji: string;
  name: string;
  shortName: string;
  mission: string;
  bestFor: string[];
  /** ลำดับชั้นพร้อมใช้จริงในรันไทม์นี้ */
  plan: string;
  /** ตัวที่เก่งสุดและได้ทำก่อน (ชื่อไทย) */
  primary: string;
  /** ชั้นที่ถูกข้าม + เหตุผล (โชว์ให้เจ้าของร้านรู้ว่าทำไม) */
  skipped: Array<{ tier: TierId; reason: string }>;
  budgetMs: number;
  localFirst: boolean;
  clientFallback?: string;
  why: string;
}

/**
 * ตารางสรุปทุกแผนกสำหรับหน้าตั้งค่า / /api/health / npm run cf:ai:check
 * — ส่ง caps ของรันไทม์จริงมา จะได้เห็นภาพเดียวกับที่ร้านจะเจอ ไม่ใช่ภาพในอุดมคติ
 */
export function departmentSummary(caps: AiCaps = {}): DepartmentSummaryRow[] {
  return AI_DEPARTMENTS.map((d) => {
    // Whisper speech-to-text is a separate Workers AI route, never part of the chat cascade.
    if (d.id === 'transcribe') {
      return {
        id: d.id,
        emoji: d.emoji,
        name: d.name,
        shortName: DEPARTMENT_SHORT_NAME[d.id],
        mission: d.mission,
        bestFor: d.bestFor,
        plan: caps.workersAiReady
          ? 'Cloudflare Workers AI Whisper → พิมพ์ข้อความแทนเมื่อไม่พร้อม'
          : 'ถอดเสียงไม่พร้อมใน runtime นี้ → พิมพ์ข้อความแทน',
        primary: caps.workersAiReady ? 'Cloudflare Workers AI Whisper' : 'พิมพ์ข้อความแทน',
        skipped: [],
        budgetMs: d.budgetMs,
        localFirst: false,
        clientFallback: d.clientFallback,
        why: 'Notebook และ Android ใช้ Workers AI Whisper เฉพาะ runtime ที่มี binding; หากไม่มีหรือคำขอล้มเหลว ให้พิมพ์ข้อความแทน',
      };
    }

    const plan = planForDepartment(d.id, {
      ...caps,
      hasMedia: d.task === 'vision',
    });
    return {
      id: d.id,
      emoji: d.emoji,
      name: d.name,
      shortName: DEPARTMENT_SHORT_NAME[d.id],
      mission: d.mission,
      bestFor: d.bestFor,
      plan: plan.steps.map((s) => (s.probe ? `${s.tier} (ถามเครื่องก่อน)` : s.tier)).join(' → '),
      primary: plan.steps[0]?.label || '—',
      skipped: plan.skipped,
      budgetMs: d.budgetMs,
      localFirst: Boolean(d.localFirst),
      ...(d.clientFallback ? { clientFallback: d.clientFallback } : {}),
      why: d.why,
    };
  });
}

/** ข้อความไทยสั้น ๆ ไว้ log ทุกคำขอ: "แผนกไหน · ทำไม · ใครจะได้ตอบ" */
export function routeLogLine(route: RouteResult, plan: DeptPlan): string {
  return `[dept] ${route.department.emoji} ${route.department.name} ← ${route.signals[0] || 'ไม่ระบุเหตุผล'} | แผน: ${plan.note}`;
}
