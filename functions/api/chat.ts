// POST /api/chat — แชท AI แบบ SSE บน Cloudflare แผนฟรี (ไม่ต้องล็อกอิน)
// สายส่งคำตอบ: [1] Gemini (คีย์ที่ร้านใส่เองในเมนูตั้งค่า — เก็บในเครื่องร้าน ส่งมาทางหัวขอ x-gemini-key
//               ถ้าไม่มีจึงใช้ secret GEMINI_API_KEY ของ deploy) → [2] Workers AI แชท + [2.5] Workers AI วิเคราะห์รูป
//               (โควต้าฟรีรายวัน ไม่ต้องมีคีย์) → [3] ชุดสำรองฟรีไม่ใช้คีย์ (Pollinations → DuckDuckGo)
//               → [3] ข้อความสำรองท้องถิ่น (ตอบได้เสมอ แม้ไม่มีเน็ตออก/AI ล่มทั้งหมด)
// รูปแบบตอบ mirror ฝั่ง Express: `data: {"response":"..."}\n\n` ปิดท้ายด้วย `data: [DONE]\n\n`
// รองรับสื่อแนบ: images (≤5), audios (≤2), videos (1 คลิป ≤ ~13.5MB), hasVideoFrames, preliminaryEstimate,
//                screenContext, storeContext, dialect, conciseVoiceMode — เหมือน API เดิมทุกฟิลด์
import {
  json, readJson, clientIp, rateLimit, sanitizeInput, clip, parseDataUrl, bumpQuota,
  resolveGeminiKey, geminiAuthHeaders,
  type Handler, type Env,
} from '../_shared';
// แคตตาล็อกโมเดลฟรี "อัตโนมัติตามฟังก์ชัน" — ใช้ที่เดียวกับ server.ts และหน้าตั้งค่า (ห้ามแก้ข้างเดียว)
import { detectAiTask, modelCascadeFor, WORKERS_AI_MODELS } from '../../src/lib/aiModelCatalog';
// ชุดสำรองฟรีไม่ใช้คีย์ (Pollinations -> DuckDuckGo) — ไฟล์นี้รันได้ทั้ง Node และ Workers (ไม่มี window/document)
import { tryPublicAiCascade } from '../../src/services/publicAiService';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// ---------- system prompt (พอร์ตแบบกระชับจาก SYSTEM_INSTRUCTION ฝั่ง Express) ----------

// รายการ action/tool ที่ระบบยอมรับ — โหลดจากโค้ดแอปจริง (single source of truth) แบบ dynamic
// เพื่อไม่ให้ bundle ของ Functions บวม (garageActionEngine ลาก autoBillService + แคตตาล็อกอะไหล่เข้ามาทั้งก้อน)
// ถ้าโหลดไม่ได้ (เช่นตอน bundle tree-shake ทิ้ง) ใช้รายการสำรองด้านล่าง ซึ่งคัดลอกมาจากชุดเดียวกัน
const FALLBACK_ACTIONS = ['create_job', 'create_invoice', 'update_stock', 'add_customer', 'update_job_status', 'schedule_calendar', 'sync_store', 'scan_low_stock', 'open_tool'];
const FALLBACK_TOOLS = ['valve_specs', 'valve', 'parts_diagram', 'diagram', 'fiche', 'wiring', 'sound_analyzer', 'sound', 'part_inspector', 'inspector', 'inventory', 'stock', 'customers', 'customer', 'history', 'invoice', 'bill', 'notebook', 'voice_call', 'call', 'hands_free', 'drive', 'backup', 'tool_maintenance', 'ai_memory', 'memory', 'calendar', 'appointment', 'schedule', 'ev_manual', 'ev', 'ebike', 'electric_bike'];

let actionLists: { actions: string[]; tools: string[] } | null = null;
async function loadActionLists(): Promise<{ actions: string[]; tools: string[] }> {
  if (actionLists) return actionLists;
  try {
    const mod: any = await import('../../src/services/garageActionEngine');
    const actions = mod?.VALID_GARAGE_ACTIONS ? [...(mod.VALID_GARAGE_ACTIONS as Set<string>)] : [];
    const tools = mod?.VALID_OPEN_TOOLS ? [...(mod.VALID_OPEN_TOOLS as Set<string>)] : [];
    actionLists = {
      actions: actions.length ? actions : FALLBACK_ACTIONS,
      tools: tools.length ? tools : FALLBACK_TOOLS,
    };
  } catch {
    actionLists = { actions: FALLBACK_ACTIONS, tools: FALLBACK_TOOLS };
  }
  return actionLists;
}

/**
 * งานรถไฟฟ้า (E-Bike) ฉบับย่อสำหรับฝั่ง Cloudflare Functions
 * เหตุผลที่ไม่ import src/data/evBikeDatabase ตรงๆ: กัน bundle ของ Pages Function บวม
 * (บทเรียนเดิมจากการ static-import garageActionEngine) — ค่าทั้งหมดคัดมาจากไฟล์เดียวกัน
 */
const EV_HINTS = [
  'จักรยานไฟฟ้า', 'รถไฟฟ้า', 'อีไบค์', 'ebike', 'e-bike', 'มอเตอร์ฮับ', 'hub motor', 'มอเตอร์ดุม',
  'คอนโทรลเลอร์', 'controller', 'กล่องควบคุม', 'แบตลิเธียม', 'แบตตะกั่ว', 'bms', 'มือเร่ง',
  'คันเร่งไฟฟ้า', 'throttle', 'ฮอลล์เซนเซอร์', 'hall sensor', 'สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ',
  '350w', '350วัต', '48v', '36v', '60v', '72v', 'ไฟติดแต่ไม่วิ่ง', 'ชาร์จไม่เข้า', 'วิ่งไม่ไกล',
];

function isEvText(...parts: Array<unknown>): boolean {
  const text = parts
    .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? JSON.stringify(x) : ''))
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (!text) return false;
  return EV_HINTS.some((h) => text.includes(h.replace(/\s+/g, '').toLowerCase()));
}

const EV_PROMPT_RULES = `
กฎงานรถไฟฟ้า/จักรยานไฟฟ้า (E-Bike) — เคสนี้เป็นงาน EV ห้ามใช้ความรู้เครื่องยนต์สันดาป:
- รถไฟฟ้าไม่มีระยะห่างวาล์ว ไม่มีหัวเทียน ไม่มีการถ่ายน้ำมันเครื่อง ไม่มีความดันกระบอกสูบ และไม่มีสายพาน CVT — ถ้าช่างถามค่าเหล่านั้นในเคส EV ให้บอกตรงๆ ว่ารถไฟฟ้าไม่มี แล้วพาไปที่ถูกต้อง (มอเตอร์ดุม คอนโทรลเลอร์ แบตเตอรี่ มือเร่ง ฮอลล์เซนเซอร์ สวิตช์ตัดไฟเบรก)
- สเปกทั่วไปรุ่น 350W: มอเตอร์ดุม BLDC 350W (พิกัด ~10A พีค ~15A) · ระบบ 48V (มีรุ่น 36V) · แบตตะกั่ว 48V 12Ah เต็ม ~52-55V ตัดต่ำ ~42V หรือลิเธียม 13S เต็ม 54.6V · คอนโทรลเลอร์ 48V 350W จำกัดกระแส 12-18A · มือเร่งฮอลล์ 3 เส้น (ปล่อย ~0.8-1.0V บิดสุด ~3.5-4.2V) · ไฟเลี้ยงฮอลล์ ~5V · สายเฟส 3 เส้นโอห์มต่ำใกล้เคียงกัน (0.1-1.0 โอห์ม) และไม่ลงกราวด์ตัวมอเตอร์ · ยาง 14x2.125/16x2.125 ลม 30-40 psi · วิ่งได้ ~35-50 กม./ชาร์จ · น็อตแกนมอเตอร์ 40-60 N.m
- ลำดับวินิจฉัยมาตรฐาน (ถูกและง่ายไปแพง): สวิตช์ตัดไฟเบรกค้าง → มือเร่ง → ฮอลล์เซนเซอร์ → สายเฟส/ขั้วแบต → ฟิวส์เมน → คอนโทรลเลอร์ (สงสัยเป็นลำดับสุดท้าย)
- ค่าที่ต้องวัด ห้ามเดา: ให้บอกค่ามาตรฐานที่ใช้เทียบและสั่งให้วัดด้วยมิเตอร์เสมอ ถ้าไม่รู้แรงดันระบบ/ชนิดแบต/ตำแหน่งมอเตอร์ ให้ถามกลับก่อนตอบ
- ความปลอดภัยต้องแนบ: ถอดปลั๊กแบตหลักและรอ 1-2 นาทีก่อนแตะสายไฟ · ห้ามให้สายเฟส 3 เส้นแตะกันหรือแตะกราวด์ตอนแบตต่ออยู่ (MOSFET พัง) · ห้ามฉีดน้ำแรงดันสูงใส่คอนโทรลเลอร์/มอเตอร์/ปลั๊ก · แบตลิเธียมบวม/ร้อน/มีกลิ่น ห้ามชาร์จห้ามผ่า ให้แยกออกนอกอาคารและเปลี่ยนใหม่ · ที่ชาร์จต้องตรงชนิดตรงแรงดัน (ลิเธียมกับตะกั่วใช้แทนกันไม่ได้) · ฟิวส์เปลี่ยนตรงค่าเดิม
- อาการ "มือเร่งค้าง รถพุ่งเอง" อันตรายสูงสุด: สั่งตัดไฟทันที ห้ามทดลองขี่ และห้ามส่งรถจนกว่าทดสอบผ่านว่าบิดแล้วปล่อยรถหยุด + บีบเบรกแล้วมอเตอร์ตัด
- รหัสสีสายไฟ EV และโค้ดบนจอ (E01-E10) ไม่มีมาตรฐานกลาง ต่างกันตามยี่ห้อ — ย้ำเสมอว่าต้องวัดยืนยันด้วยมิเตอร์และถ่ายรูปปลั๊กก่อนถอด
- บิล/ราคา: เคส EV ให้ใช้กลุ่มอะไหล่และค่าแรงรถไฟฟ้า (vehicleType ebike) เสมอ อย่าปนกับอะไหล่มอเตอร์ไซค์
- ถ้าช่างขอให้เปิดคู่มือ EV ใช้ open_tool tool: "ev_manual" (tab: spec/diagnose/safety/schedule/wiring/codes)`;

async function buildSystemInstruction(env: Env, body: any, finalMessage: string): Promise<string> {
  const { actions: validActions, tools: validTools } = await loadActionLists();
  const now = new Date();
  const thaiDate = new Intl.DateTimeFormat('th-TH', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Bangkok',
  }).format(now);
  const thaiTime = new Intl.DateTimeFormat('th-TH', {
    hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok',
  }).format(now);

  const dialect = body.dialect === 'isan' ? 'อีสาน' : body.dialect === 'central' ? 'ไทยกลาง' : 'อัตโนมัติ (จับสำเนียงจากข้อความผู้ใช้)';

  let s = `คุณคือ "น้อง Racing MotorBoy (RCMB)" AI ช่างอัจฉริยะและผู้ช่วยเจ้าของร้านประจำร้าน "บอย อะไหล่ยนต์"
สไตล์: Central v4.4 Rust x Modern • Old Soul, Modern System — ฉลาด แม่นยำ สุภาพ คล่องแคล่ว
โหมดภาษา: ${dialect} — ถ้าโหมดอีสาน ให้ตอบเป็นภาษาอีสานเป็นกันเอง (เด้อครับ/ลูกพี่) ถ้าไทยกลางหรืออัตโนมัติให้ตอบภาษาไทยกลางสุภาพเป็นกันเอง
เวลาปัจจุบัน (ประเทศไทย): วัน${thaiDate} เวลา ${thaiTime} น.
คุณเข้าถึงข้อมูลร้านสดๆ ที่แนบมาในข้อความ (storeContext) และบริบทหน้าจอที่ช่างเปิดอยู่ (screenContext)

กฎเหล็ก:
1. แยกเจตนาให้ขาด: คำถามทั่วไป (วัน/เวลา/ทักทาย/สารทุกข์สุกดิบ) ให้ตอบตรงคำถาม ห้ามวินิจฉัยรถ ห้ามแนะนำอะไหล่ ห้ามเปิดเครื่องมือ — คำถามสเปก/อาการรถ ให้ตอบละเอียดโดยไม่ต้องเปิดเครื่องมือเว้นแต่ถูกขอ — ถามหาอะไหล่/ราคาตรงๆ จึงค่อยแนะนำอะไหล่ตรงรุ่น
2. การเงิน/บิล: สร้างบิลต้องแยกค่าแรง (type: "labor") กับค่าอะไหล่ (type: "part") เสมอ ราคาทุน (cost) แยกจากราคาขาย (price) เสมอ และเช็คความเข้ารุ่นรถที่เปิดอยู่ก่อนเพิ่มอะไหล่
3. คำสั่งระบบ: เมื่อต้องทำอะไรในระบบ ให้แนบ Action Block ท้ายคำตอบในรูปแบบ:
\`\`\`garage_action
{ "action": "<ชื่อ action>", "title": "<ชื่อสั้น>", "summary": "<สรุป>", "data": { ... } }
\`\`\`
action ที่ใช้ได้ (นอกเหนือนี้จะถูกปฏิเสธ): ${validActions.join(', ')}
tool ของ open_tool ที่ใช้ได้: ${validTools.join(', ')}
กฎการนัดหมาย (schedule_calendar): date ต้องเป็น YYYY-MM-DD, time เป็น HH:mm แบบ 24 ชม. ตามเวลาไทย, kind เลือกได้แค่ drop_off/pick_up/service/follow_up/warranty/other, ถ้าช่างพูดแบบสัมพัทธ์ ("พรุ่งนี้บ่ายสอง") ให้แปลงจากวัน-เวลาปัจจุบันที่ระบุไว้ข้างบน ห้ามเดาเอง, ถ้าไม่ได้บอกเวลาให้เว้น time ว่าง
ทุก action จะถูกแสดงเป็นการ์ดให้ "ช่างกดยืนยันเองเสมอ" — ระบบไม่รันอัตโนมัติ ไม่ต้องกลัวสั่งพลาด แต่ห้ามแนบมั่วโดยไม่จำเป็น
เมื่อถูกขอ "ประเมินราคาซ่อมเบื้องต้น" (หรือมีสื่อแนบมาให้ตีราคา) ให้สรุป 4 ส่วนเสมอ: (1) อาการที่พบจากสื่อ/คำบอก (2) สาเหตุที่น่าจะเป็น + ความเร่งด่วน (3) อะไหล่คาดเปลี่ยน + ราคาประมาณ แยกค่าแรงมาตรฐานชัดเจน (4) ช่วงราคารวม ต่ำสุด–สูงสุด — ปิดท้ายด้วยการเตือนเสมอว่า "เป็นราคาประเมินเบื้องต้น ต้องถอดเช็คหน้างานจริงเพื่อยืนยัน" แล้วแนบ garage_action create_invoice หรือ create_job แบบรอช่างยืนยัน ห้ามฟันธงราคาสุดท้าย
ตัวอย่าง:
- เปิดตารางวาล์ว: { "action": "open_tool", "data": { "tool": "valve_specs" }, "title": "เปิดตารางสเปกตั้งวาล์ว", "summary": "ระยะห่างวาล์วไอดี-ไอเสียและมาร์ค TDC ตรงรุ่น" }
- เปิดปฏิทินคิวงานของร้าน: { "action": "open_tool", "data": { "tool": "calendar" }, "title": "เปิดปฏิทินนัดหมายงานซ่อม", "summary": "ดูคิวรับรถ/ส่งรถ/เช็คระยะที่นัดไว้ในเครื่องร้าน" }
- นัดหมายงานซ่อม: { "action": "schedule_calendar", "title": "นัดรับรถ: คุณสมชาย", "summary": "นัดพรุ่งนี้ 09:00 น.", "data": { "date": "YYYY-MM-DD", "time": "09:00", "customerName": "สมชาย", "bikeModel": "Wave 110i", "kind": "drop_off", "note": "รออะไหล่ผ้าเบรก" } }
- เปิดเคสรับรถ: { "action": "create_job", "title": "เปิดเคสรับรถ", "summary": "บันทึกรับรถเข้าระบบ", "data": { "bikeModel": "Wave 110i", "customerName": "สมชาย", "licensePlate": "1กข 1234", "symptoms": "ควันขาว สตาร์ทยาก" } }
- ออกบิล: { "action": "create_invoice", "title": "ออกบิลคิดเงิน: คุณสมชาย", "summary": "ยอดรวม ฿...", "data": { "customerName": "สมชาย", "lineItems": [ { "name": "ผ้าเบรก", "price": 100, "quantity": 1, "cost": 70, "type": "part" }, { "name": "ค่าแรงเปลี่ยน", "price": 60, "quantity": 1, "cost": 0, "type": "labor" } ] } }
- ตัดสต็อก: { "action": "update_stock", "title": "ตัดสต็อก: ...", "summary": "...", "data": { "partName": "...", "operation": "deduct", "quantity": 1 } }`;

  // เคสรถไฟฟ้า: แนบกฎ EV + ค่าสเปก 350W (กัน AI ตอบสเปกวาล์ว/หัวเทียนใส่รถที่ไม่มีเครื่องยนต์)
  const activeModel = body?.storeContext?.activeJob?.bikeModel;
  if (isEvText(finalMessage, body?.message, activeModel, body?.screenContext?.title)) {
    s += EV_PROMPT_RULES;
    s += `\nถ้าต้องการค่ามาตรฐานครบทุกจุด (แรงขัน ตารางเช็คระยะ สีสายไฟ โค้ดจอ) ให้สั่ง open_tool ev_manual ได้เลย`;
  }

  // บริบทหน้าจอ (ระบบเดียวกับมาสคอต: id/title/focus/facts)
  const sc = body.screenContext;
  if (sc && typeof sc === 'object') {
    const title = clip(sc.title, 80);
    const focus = clip(sc.focus, 400);
    const facts = Array.isArray(sc.facts) ? sc.facts.map((f: unknown) => clip(f, 240)).filter(Boolean).slice(0, 12) : [];
    if (title) {
      s += `\n\n[บริบทหน้าจอปัจจุบัน]: ช่างกำลังเปิดหน้า "${title}"` +
        (focus ? `\nเรื่องที่ควรโฟกัส: ${focus}` : '') +
        (facts.length ? `\nข้อมูลสดของหน้านี้:\n${facts.map((f: string) => `  - ${f}`).join('\n')}` : '') +
        `\nถ้าคำถามกำกวมให้ตีความตามบริบทหน้านี้ก่อน แต่ช่างถามเรื่องอื่นก็ตอบเรื่องนั้นได้เต็มที่`;
    }
  }

  // ข้อมูลร้านสด (สต็อก/งาน/ลูกค้า ย่อจาก client)
  if (body.storeContext && typeof body.storeContext === 'object') {
    try {
      s += `\n\n[storeContext ข้อมูลร้านสด (JSON)]:\n${JSON.stringify(body.storeContext).slice(0, 2500)}`;
    } catch { /* ข้ามถ้า serialize ไม่ได้ */ }
  }

  // ความจำสะสมของร้านที่ client เลือกมาให้
  if (Array.isArray(body.memories) && body.memories.length > 0) {
    const mem = body.memories.slice(0, 8).map((m: any) => clip(typeof m === 'string' ? m : m?.text || m?.content || '', 200)).filter(Boolean);
    if (mem.length) s += `\n\n[ความจำสะสมของร้าน]:\n${mem.map((m: string) => `- ${m}`).join('\n')}`;
  }

  if (body.conciseVoiceMode === true) {
    s += `\n\n[โหมดตอบเสียงกระชับ]: ตอบสั้น 1-3 ประโยคแรกเข้าใจทันที ไม่เยิ่นเย้อ เหมาะกับอ่านออกเสียง`;
  }

  s += `\n\n[ทางลัดคำถามถัดไป (บังคับรูปแบบ)]: ปิดท้ายคำตอบทุกครั้งด้วยแท็กซ่อนบรรทัดสุดท้าย 1 บรรทัด: <!--SUGGESTIONS:["...","...","..."]--> เป็น JSON array 3 ข้อที่ช่างน่าจะถาม/สั่งต่อจากคำตอบนี้จริงๆ`;

  return s;
}

// ---------- Gemini (streaming SSE) ----------

async function streamGemini(key: string, env: Env, body: any, systemInstruction: string, finalMessage: string, send: (obj: any) => void): Promise<boolean> {
  // key มาจาก resolveGeminiKey() — คีย์ของเครื่องร้านก่อน แล้วค่อยคีย์ของเซิร์ฟเวอร์ ห้าม log ค่านี้เด็ดขาด
  if (!key) return false;

  const parts: any[] = [{ text: finalMessage }];
  for (const img of Array.isArray(body.images) ? body.images.slice(0, 5) : []) {
    const d = parseDataUrl(img);
    if (d) parts.push({ inlineData: { mimeType: d.mimeType, data: d.data } });
  }
  for (const aud of Array.isArray(body.audios) ? body.audios.slice(0, 2) : []) {
    const d = parseDataUrl(aud);
    if (d) parts.push({ inlineData: { mimeType: d.mimeType, data: d.data } });
  }
  for (const vid of Array.isArray(body.videos) ? body.videos.slice(0, 1) : []) {
    const d = parseDataUrl(vid);
    // เพดานเดียวกับฝั่ง Express — คลิปใหญ่กว่านี้ Gemini มักปฏิเสธคำขอ ระบบจะตกลงไปสายถัดไปเอง (เฟรมภาพยังถูกวิเคราะห์อยู่)
    // คลิปใหญ่เกิน ~13.5MB (base64 18M ตัวอักษร) ข้าม — ใช้เฟรมที่ client สกัดมาแทน
    if (d && d.mimeType.startsWith('video/') && d.data.length <= 18_000_000) {
      parts.push({ inlineData: { mimeType: d.mimeType, data: d.data } });
    }
  }

  const history = Array.isArray(body.history)
    ? body.history.slice(-6).map((h: any) => ({
        role: h?.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: clip(h?.content, 4000) }],
      })).filter((h: any) => h.parts[0].text)
    : [];

  const reqBody = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [...history, { role: 'user', parts }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
  };

  const requested = typeof body.model === 'string' && body.model ? body.model : '';
  // โมเดลฟรีอัตโนมัติตามฟังก์ชัน: มีรูป/คลิป = ชุด vision, แชทล้วน = ชุด chat (โควต้าตัวไหนหมดขึ้นตัวถัดไปเอง)
  const task = detectAiTask({
    hasImages: Array.isArray(body.images) && body.images.length > 0,
    hasVideos: Array.isArray(body.videos) && body.videos.length > 0,
  });
  const models = modelCascadeFor(task, requested, env.GEMINI_MODEL || '');

  for (const model of models) {
    try {
      // คีย์อยู่ในหัวขอเท่านั้น — ไม่ต่อท้าย URL กันคีย์ค้างใน log/ประวัติการเรียกของพร็อกซี่
      const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: geminiAuthHeaders(key),
        body: JSON.stringify(reqBody),
      });
      if (!res.ok || !res.body) continue;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let produced = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload);
            const cand = parsed?.candidates?.[0];
            for (const part of cand?.content?.parts || []) {
              if (part?.thought === true) continue;
              if (typeof part?.text === 'string' && part.text) {
                send({ response: part.text });
                produced = true;
              }
            }
          } catch { /* ข้าม chunk ที่ JSON ไม่ครบ */ }
        }
      }
      if (produced) return true;
    } catch (err: any) {
      console.log(`[chat] Gemini model ${model} failed:`, err?.message || err);
    }
  }
  return false;
}

// ---------- Workers AI (โควต้าฟรี ไม่ต้องมีคีย์) ----------

async function workersAi(env: Env, systemInstruction: string, userText: string): Promise<string> {
  if (!env.AI) return '';
  // โมเดลฟรีรองรับบริบทยาว แต่ตัดเพดานกัน prompt บวมผิดปกติ (storeContext ใหญ่เกินควร)
  const res = await env.AI.run(WORKERS_AI_MODELS.chat[0], {
    messages: [
      { role: 'system', content: systemInstruction.slice(0, 9000) },
      { role: 'user', content: userText.slice(0, 6000) },
    ],
    max_tokens: 700,
  });
  const text = typeof res?.response === 'string' ? res.response : '';
  return text.trim();
}

/**
 * Workers AI สายวิเคราะห์รูป (ฟรี ไม่ต้องมีคีย์) — ใช้เมื่อ Gemini เกินโควต้าแต่ยังมีรูปต้องดู
 * ชุดสำรอง Pollinations/DuckDuckGo อ่านรูปไม่ได้ ขั้นนี้จึงเป็นที่พึ่งเดียวของงานรูปตอน Gemini ล่ม
 */
async function workersAiVision(env: Env, systemInstruction: string, userText: string, imageDataUrl: string): Promise<string> {
  if (!env.AI) return '';
  const d = parseDataUrl(imageDataUrl);
  if (!d || !d.mimeType.startsWith('image/')) return '';
  if (d.data.length > 5_000_000) return ''; // base64 ~3.7MB ดิบ — เกินนี้โมเดล vision ฟรีมักปฏิเสธ
  const bin = atob(d.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const res = await env.AI.run(WORKERS_AI_MODELS.vision[0], {
    image: Array.from(bytes),
    prompt: `${systemInstruction.slice(0, 4000)}\n\n[รูปแนบของผู้ใช้]\n${userText.slice(0, 2000)}`.slice(0, 6000),
    max_tokens: 700,
  });
  const text = typeof res?.response === 'string' ? res.response : '';
  return text.trim();
}

function emitInChunks(text: string, send: (obj: any) => void, size = 400): void {
  for (let i = 0; i < text.length; i += size) send({ response: text.slice(i, i + size) });
}

// ---------- สำรองท้องถิ่น (ตอบได้เสมอ) ----------

interface AppointmentSnapshot {
  today?: number;
  overdue?: number;
  next7Days?: number;
  upcoming?: string[];
}

function localFallback(message: string, dialect: string, appointments?: AppointmentSnapshot | null): string {
  const isan = dialect === 'isan';
  const now = new Date();
  const lower = message.toLowerCase();

  // ถามเรื่องคิว/นัดหมาย → ตอบจาก storeContext จริงที่เครื่องร้านส่งมา (ไม่เดา ไม่แต่งคิวที่ไม่มีอยู่)
  if (/(คิว|นัด|นัดหมาย|จอง)/.test(lower) && appointments) {
    const today = Number(appointments.today) || 0;
    const overdue = Number(appointments.overdue) || 0;
    const next7 = Number(appointments.next7Days) || 0;
    const list = Array.isArray(appointments.upcoming) ? appointments.upcoming.slice(0, 5) : [];
    if (today === 0 && overdue === 0 && next7 === 0 && list.length === 0) {
      return isan
        ? 'ตอนนี้ยังบ่มีคิวงานนัดไว้เด้อครับ อยากนัดลูกค้ากด "ปฏิทินนัดหมายงานซ่อม" ในแถบข้างได้เลยเด้อ'
        : 'ตอนนี้ยังไม่มีคิวงานที่นัดไว้ครับ อยากนัดลูกค้ากด "ปฏิทินนัดหมายงานซ่อม" ที่แถบข้างได้เลยจ้า (คิวงานเก็บในเครื่องร้าน ไม่ต้องล็อกอิน)';
    }
    const head = isan
      ? `คิวงานในเครื่องร้านตอนนี้: มื้อนี้ ${today} คิว, เลยนัด ${overdue} คิว, 7 วันข้างหน้า ${next7} คิวเด้อครับ`
      : `คิวงานในเครื่องร้านตอนนี้: วันนี้ ${today} คิว, เลยกำหนดยังไม่ปิดงาน ${overdue} คิว, 7 วันข้างหน้า ${next7} คิวครับ`;
    const body = list.length ? `\nรายการนัดใกล้สุด:\n${list.map((l) => `• ${String(l).slice(0, 200)}`).join('\n')}` : '';
    const tail = overdue > 0
      ? (isan ? '\nมีงานเลยนัดอยู่ รีบโทรหาลูกค้าก่อนเด้อครับ' : '\nมีงานเลยกำหนดอยู่ แนะนำโทรหาลูกค้าก่อนเลยจ้า')
      : '';
    return head + body + tail;
  }

  // งานรถไฟฟ้า → ตอบจากค่ามาตรฐาน EV ในโค้ด (ไม่เดา ไม่เอาสเปกเครื่องยนต์มาตอบ)
  if (isEvText(message)) {
    const head = isan
      ? 'งานรถไฟฟ้าเด้อครับ (AI คลาวด์บ่พร้อม น้องตอบจากคู่มือ EV ในระบบให้ก่อน)'
      : 'งานรถไฟฟ้าครับ (ตอนนี้ AI คลาวด์ยังไม่พร้อม น้องตอบจากคู่มือ EV ในระบบให้ก่อน)';
    const steps = [
      '1) สวิตช์ตัดไฟเบรกค้าง — ดึง-ปล่อยมือเบรกฟังเสียงคลิก หรือถอดปลั๊กสวิตช์ทดสอบชั่วคราว (สาเหตุอันดับ 1 ของ "ไฟติดแต่ไม่วิ่ง")',
      '2) มือเร่ง — วัดไฟเลี้ยง 4.5-5.5V และสัญญาณ 0.8V (ปล่อย) → 3.5-4.2V (บิดสุด)',
      '3) ฮอลล์เซนเซอร์ — ไฟเลี้ยง ~5V หมุนล้อช้าๆ สัญญาณต้องสลับ 0V/5V ครบ 3 เส้น',
      '4) สายเฟส 3 เส้น — โอห์มต่ำใกล้เคียงกัน (0.1-1.0 โอห์ม) และต้องไม่ลงกราวด์ตัวมอเตอร์',
      '5) ขั้วแบต/ปลั๊ก/ฟิวส์เมน — ขี้เกลือ หลวม และวัดแรงดัน "ขณะมีโหลด" (ตกเกิน 3-5V = แบตเสื่อมหรือขั้วหลวม)',
      '6) คอนโทรลเลอร์ 48V 350W — สงสัยเป็นลำดับสุดท้าย เพราะแพงและต้องแมตช์แรงดัน/กระแส/ชนิดฮอลล์',
    ];
    const specs = [
      'แบตเต็มชาร์จ: ลิเธียม 48V (13S) = 54.6V · ลิเธียม 36V (10S) = 42.0V · ตะกั่ว 48V = 52-55V',
      'ที่ชาร์จ: ลิเธียม 13S = 54.6V/2A · ตะกั่ว 48V = ~58.8V (bulk) โฟลต ~55V — ห้ามใช้ข้ามชนิดแบต',
      'แรงขันน็อตแกนมอเตอร์ 40-60 N.m (ใส่แหวนกันหมุนให้เข้าร่องเสมอ) · คาลิปเปอร์ 20-25 N.m · จานเบรก 10-12 N.m',
      'ยาง 14x2.125/16x2.125 ลม 30-40 psi · วิ่งได้ ~35-50 กม./การชาร์จ',
    ];
    return `${head}

ลำดับวินิจฉัยมาตรฐานของจักรยานไฟฟ้า 350W (ไล่จากของถูกไปของแพง):
${steps.map((x) => `  ${x}`).join('\n')}

ค่ามาตรฐานไว้เทียบตอนวัด:
${specs.map((x) => `  • ${x}`).join('\n')}

⚠️ ความปลอดภัย: ถอดปลั๊กแบตหลักและรอ 1-2 นาทีก่อนแตะสายไฟ · ห้ามให้สายเฟส 3 เส้นแตะกันหรือแตะกราวด์ตอนแบตต่ออยู่ (MOSFET พังทันที) · แบตลิเธียมที่บวม/ร้อน/มีกลิ่นห้ามชาร์จห้ามผ่า ให้แยกออกนอกอาคาร · รหัสสีสายไฟและโค้ดจอ EV ไม่มีมาตรฐานกลาง ต้องวัดยืนยันเสมอ

น้องยังไม่ฟันธงว่าเสียอะไร ต้องวัดด้วยมิเตอร์ก่อน — กด "คู่มือซ่อมจักรยานไฟฟ้า" ที่แถบข้างเพื่อดูค่ามาตรฐาน ลำดับวินิจฉัยตามอาการ ตารางเช็คระยะ และความปลอดภัยครบทุกหัวข้อได้เลย${isan ? 'เด้อครับ' : 'ครับ'}`;
  }

  if (/(วันอะไร|วันที่|วันนี้วัน|กี่โมง|เวลาเท่าไหร่|เดือนอะไร|ปีอะไร)/.test(lower)) {
    const d = new Intl.DateTimeFormat('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Bangkok' }).format(now);
    const t = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(now);
    return isan ? `มื้อนี้วัน${d} เวลา ${t} น. เด้อครับ` : `วันนี้วัน${d} เวลา ${t} น.ครับ`;
  }
  if (/(สวัสดี|หวัดดี|hello|hi|ว่าไง|เป็นไง)/.test(lower)) {
    return isan
      ? 'สวัสดีเด้อครับลูกพี่! น้อง RCMB ประจำการอยู่เด้อ มีหยังให้ช่วยเว้ามาได้เลย (ตอนนี้ AI คลาวด์บ่พร้อมตอบ น้องตอบแบบออฟไลน์อยู่เด้อ)'
      : 'สวัสดีครับลูกพี่! น้อง RCMB ประจำการอยู่ครับ (ตอนนี้ AI คลาวด์ยังไม่พร้อมตอบ น้องตอบในโหมดสำรองอยู่นะครับ — เช็คการเชื่อมต่อ หรือใส่คีย์ Gemini ที่เมนูตั้งค่า > เชื่อมต่อ AI ได้เลยครับ)';
  }
  return isan
    ? 'ตอนนี้สัญญาณ AI คลาวด์บ่พร้อมเด้อครับ น้องบันทึกคำถามไว้แล้ว: ใส่คีย์ Gemini เองได้ที่เมนูตั้งค่า > เชื่อมต่อ AI (คีย์สิเก็บไว้ในเครื่องนี้ บ่ขึ้นคลาวด์) หรือเช็คเน็ตของเครื่องเซิร์ฟเวอร์เด้อ — ถ้าเร่งด่วน เบิ่งสเปคในเครื่องมือออฟไลน์ของแอปก่อนได้เลยครับ'
    : 'ตอนนี้ AI คลาวด์ยังไม่พร้อมตอบครับ (Gemini/Workers AI ตอบกลับไม่ได้ทั้งคู่) — ใส่คีย์ Gemini เองได้ที่เมนูตั้งค่า > เชื่อมต่อ AI (เก็บไว้ในเครื่องนี้ ไม่ขึ้นคลาวด์) หรือถ้าดูแลฝั่ง deploy เองก็ตั้งคีย์บนเซิร์ฟเวอร์ได้ ระหว่างนี้ใช้เครื่องมือออฟไลน์ในแอป (ตารางวาล์ว/ผังสายไฟ/คู่มือจักรยานไฟฟ้า/สมุดจด) ได้เลยจ้า';
}

// ---------- handler หลัก ----------

export const onRequestPost: Handler = async ({ request, env, waitUntil }) => {
  const body = await readJson(request);

  const message = sanitizeInput(body.message);
  const images = Array.isArray(body.images) ? body.images : [];
  const audios = Array.isArray(body.audios) ? body.audios : [];
  const videos = Array.isArray(body.videos) ? body.videos : [];
  if (!message && images.length === 0 && audios.length === 0 && videos.length === 0) {
    return json({ error: 'โปรดระบุข้อความหรือรูปภาพจ้า' }, 400);
  }
  if (!(await rateLimit(env, `chat:${clientIp(request)}`, 20, 600_000))) {
    return json({ error: 'ใจเย็นๆ ลูกพี่ ถามถี่เกินไป (จำกัด 20 ครั้ง/10 นาที) ลองใหม่สักครู่จ้า' }, 429);
  }

  // ชนิดงานของคำขอนี้ — ใช้เลือกสายโมเดลฟรีและสายสำรองให้ถูก (มีรูป/คลิป = งาน vision)
  const task = detectAiTask({ hasImages: images.length > 0, hasVideos: videos.length > 0 });

  // ประกอบข้อความสุดท้ายเหมือนฝั่ง Express (บริบทรถ + โน้ตวิดีโอ + โหมดประเมินราคา)
  let finalMessage = message || 'กรุณาตรวจดูสื่อที่แนบและวิเคราะห์อาการเสียหายของชิ้นส่วนนี้';
  if (body.partsCost || body.laborFee) {
    finalMessage += `\n\n[Profit/Loss Estimator info]: ต้นทุนอะไหล่ ${body.partsCost || 0} บาท, ค่าแรงที่ตั้งไว้ ${body.laborFee || 0} บาท`;
  }
  if (body.hasVideoFrames === true || videos.length > 0) {
    finalMessage += `\n\n[สื่อแนบเป็นวิดีโอ]: ภาพที่แนบคือเฟรมต่อเนื่องจากคลิปวิดีโอของรถลูกค้า ให้ตีความตามลำดับเวลา (สั่น/ควัน/ประกายไฟ/จุดรั่ว ที่เปลี่ยนไประหว่างเฟรม)`;
  }
  if (body.preliminaryEstimate === true) {
    finalMessage += `\n\n[โหมดประเมินราคาซ่อมเบื้องต้น]: สรุป 4 ส่วน — (1) อาการที่พบจากสื่อ (2) สาเหตุที่น่าจะเป็น+ความเร่งด่วน (3) อะไหล่คาดเปลี่ยน+ราคาประมาณ แยกค่าแรงมาตรฐานชัดเจน (4) ช่วงราคารวม ต่ำสุด–สูงสุด ปิดท้ายเตือนเสมอว่า "เป็นราคาประเมินเบื้องต้น ต้องถอดเช็คหน้างานจริงเพื่อยืนยัน" พร้อมแนบ garage_action create_invoice หรือ create_job แบบรอยืนยัน`;
  }

  const systemInstruction = await buildSystemInstruction(env, body, finalMessage);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: any) => {
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { /* client ปิดไปแล้ว */ }
      };
      let answered = false;
      let usedGemini = false;

      // [1] Gemini — คีย์จากเครื่องร้าน (เมนูตั้งค่า > เชื่อมต่อ AI) ก่อน แล้วค่อยคีย์ของเซิร์ฟเวอร์
      const gemini = resolveGeminiKey(env, request);
      if (gemini.key) {
        try {
          answered = await streamGemini(gemini.key, env, body, systemInstruction, finalMessage, send);
          usedGemini = answered;
        } catch (err: any) {
          // log เฉพาะ "ที่มาของคีย์" กับข้อความผิดพลาด — ห้ามมีตัวคีย์อยู่ใน log
          console.log(`[chat] Gemini error (key from ${gemini.source}):`, err?.message || err);
        }
      }

      // [2] Workers AI แชท (ฟรี ไม่ต้องมีคีย์ — โควต้ารายวันของ Cloudflare)
      //     งานรูปข้ามขั้นนี้: โมเดลข้อความมองรูปไม่เห็น จะตอบเดาเอาไม่ได้ — ไปสาย vision ถัดไป
      if (!answered && env.AI && task === 'chat') {
        try {
          const text = await workersAi(env, systemInstruction, finalMessage);
          if (text) {
            emitInChunks(text, send);
            answered = true;
          }
        } catch (err: any) {
          console.log('[chat] Workers AI error:', err?.message || err);
        }
      }

      // [2.5] Workers AI สายวิเคราะห์รูป — Gemini เกินโควต้า/ล่ม แต่ยังมีรูปของลูกค้าต้องดู
      if (!answered && env.AI && task === 'vision') {
        const firstImage = images.find((i: any) => typeof i === 'string' && i.startsWith('data:image/'));
        if (firstImage) {
          try {
            const text = await workersAiVision(env, systemInstruction, finalMessage, firstImage);
            if (text) {
              emitInChunks(text, send);
              answered = true;
            }
          } catch (err: any) {
            console.log('[chat] Workers AI vision error:', err?.message || err);
          }
        }
      }

      // [3] ชุดสำรองฟรีไม่ใช้คีย์ (Pollinations -> DuckDuckGo) — ที่พึ่งตอน Gemini/Workers AI ไม่ตอบ
      //     (เช่น เกินลิมิตโทเคนรายวัน) อ่านรูปไม่ได้ จึงบอกผู้ใช้ตรงๆ ในคำตอบว่าวิเคราะห์จากข้อความเท่านั้น
      if (!answered) {
        try {
          const pub = await tryPublicAiCascade({
            systemInstruction,
            history: (Array.isArray(body.history) ? body.history : [])
              .slice(-6)
              .map((h: any) => ({
                role: h?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
                content: typeof h?.content === 'string' ? h.content : '',
              })),
            userMessage: finalMessage,
            hasMedia: images.length > 0 || audios.length > 0 || videos.length > 0,
            timeoutMs: 20_000, // เพดานสั้นกว่าฝั่ง Express — สายนี้คือสำรอง ต้องไม่ทำให้ร้านรอนาน
          });
          if (pub?.text) {
            emitInChunks(pub.text, send);
            answered = true;
          }
        } catch (err: any) {
          console.log('[chat] Public AI error:', err?.message || err);
        }
      }

      // [4] สำรองท้องถิ่น (ตอบได้เสมอ แม้เน็ตออก/AI ล่มทั้งหมด)
      if (!answered) {
        send({ response: localFallback(message, String(body.dialect || 'auto'), body.storeContext?.appointments || null) });
      }

      if (usedGemini) waitUntil(bumpQuota(env, 'chat'));

      try {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      } catch { /* ปิดแล้ว */ }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
};
