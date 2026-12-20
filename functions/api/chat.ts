// POST /api/chat — Google Gemini via server-only GEMINI_API_KEY, then Local-0.1 only.
// No other online AI provider is used; local-first shop answers remain on-device when grounded.
// Department metadata reports the actual responder and whether attached images reached Gemini.
// รูปแบบตอบ SSE: data: {"response":"..."} และปิดท้ายด้วย data: [DONE].
import {
  json, readJson, clientIp, rateLimit, sanitizeInput, clip, parseDataUrl, bumpQuota,
  type Handler, type Env,
} from '../_shared';
// แคตตาล็อกโมเดลที่เหมาะกับ Free tier แยกตามงาน — ใช้ที่เดียวกับ server.ts และหน้าตั้งค่า (ห้ามแก้ข้างเดียว)
import {
  detectAiTask,
  GEMINI_MODELS,
  GEMINI_THINKING_LEVELS,
  attemptBudget,
} from '../../src/lib/aiModelCatalog';
import { generateGeminiContent, type GeminiInlineData } from '../../src/lib/geminiApi';
import { diagnoseGeminiFailure } from '../../src/lib/geminiDiagnostics';
// ชั้นท้ายสุดของแคสเคด: AI ออฟไลน์ภาษาอีสานของร้าน — ตอบได้เสมอแม้เน็ตออก/AI ล่มทั้งกระดาน
// (offlineIsanProbe = ลองถามเครื่องก่อนสำหรับแผนกรู้เรื่องร้าน พร้อมธงบอกว่าตอบจากข้อมูลจริงของร้านไหม)
import { offlineIsanProbe, OFFLINE_AI_MODEL } from '../../src/lib/offlineIsanAi';
import { answerOfflineGarage } from '../../src/lib/offlineGarageAi';
// คลังความรู้ชิ้นส่วน: คำปากตลาด → ชิ้นไหน/หน้าที่/คำค้นที่ใช่ (มติลูกพี่: อย่าแก้พรอมต์ ให้เพิ่มคลังความรู้)
import { groundedPartsAnswer, partsFactsForPrompt } from '../../src/lib/partsKnowledge';
import { ficheFactsForPrompt, groundedShopPartsAnswer, shopDictionaryFactsForPrompt } from '../../src/lib/shopKnowledgeBridge';
import {
  appendMotozmoGuideContext,
  formatMotozmoGuideContext,
  getMotozmoGuidesForMessage,
  MOTOZMO_REFERENCE_POLICY,
} from '../../src/lib/motozmoKnowledge';
// ตารางแบ่งแผนก AI — แยกงานให้ตัวที่เก่งจริงทำ (pure module ใช้ร่วมกับ server.ts และหน้าตั้งค่า)
import {
  routeDepartment, planForDepartment, routeLogLine, DEPARTMENT_SHORT_NAME,
} from '../../src/lib/aiDepartments';
import { createAiTextRedactor } from '../../src/lib/aiPrivacy';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

export async function buildSystemInstruction(body: any, finalMessage: string): Promise<string> {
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
- ปรับคลังแบบหลายรายการ: ใช้ action เดียวและ data.operations (1–20 รายการ) โดยแต่ละรายการส่ง partName, stockMode (add/deduct/set) + quantity เฉพาะเมื่อปรับจำนวน, category เฉพาะเมื่อเปลี่ยนหมวด, sellPrice เฉพาะเมื่อเปลี่ยนราคาขายหน้าร้าน, servicePrice เฉพาะเมื่อเปลี่ยนราคารวมค่าติดตั้ง/บริการ, และ unit ถ้าจำนวนเป็นหน่วยเฉพาะ เช่น ขวด/เส้น/คู่
  ตัวอย่างโครงสร้าง: { "action": "update_stock", "title": "ปรับคลังอะไหล่ 3 รายการ", "summary": "ตรวจสต็อก หมวดหมู่ และราคาก่อนบันทึก", "data": { "operations": [ { "partName": "น้ำมันเครื่อง 4T 0.8L", "stockMode": "add", "quantity": 6, "unit": "ขวด", "category": "มอเตอร์ไซค์ · น้ำมันเครื่อง", "sellPrice": 120, "servicePrice": 150 }, { "partName": "ยางในจักรยาน", "stockMode": "set", "quantity": 4, "unit": "เส้น", "category": "จักรยาน · ยางใน", "sellPrice": 80 }, { "partName": "ผ้าเบรก Wave 110i", "category": "มอเตอร์ไซค์ · เบรก", "sellPrice": 95, "servicePrice": 150 } ] } }
  กติกาคลัง: 1) ทุกบรรทัดต้องลงการ์ดรอเจ้าของร้านยืนยันก่อนแก้จริงเสมอ 2) รวมทุกสินค้าที่ขอไว้ใน operations เดียวและใส่ค่าเฉพาะที่ผู้ใช้สั่ง — ไม่แตะฟิลด์ที่ไม่ได้กล่าวถึง 3) ห้ามเดาราคาขาย/ราคาพร้อมบริการ/ต้นทุน; ใช้ราคาที่ผู้ใช้ระบุเท่านั้น เว้นแต่ผู้ใช้สั่งชัดว่า "ใช้ราคามาตรฐานในตารางร้าน" จึงใช้ autoPrice:"catalog" (ราคาจากตารางภายในร้าน ไม่ใช่ราคาตลาด) 4) ราคาพร้อมบริการคือยอดขายรวมค่าติดตั้ง/บริการ ไม่ใช่ค่าแรงล้วน 5) ห้ามแก้ต้นทุนจากข้อความ AI 6) ถ้าชื่อไม่ชัดหรืออาจตรงหลายชิ้น ให้ถาม Part No./ชื่อเต็ม อย่าเดาสุ่ม 7) ถ้าผู้ใช้สั่งเพิ่มสต็อกของใหม่ การ์ดจะแสดงว่าเป็นรายการใหม่ก่อนยืนยัน; ใช้ createIfMissing:true ได้เมื่อผู้ใช้ยืนยันเจตนาสร้างสินค้าใหม่อย่างชัดเจน
- ตัด/เพิ่มสต็อกแบบเดิมยังรองรับ: { "action": "update_stock", "title": "ตัดสต็อก: ...", "summary": "...", "data": { "partName": "...", "operation": "deduct", "quantity": 1 } }`;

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

  const storeDataRedacted = body?.storeContext?.customerDetailsRedacted === true
    || body?.storeContext?.activeJob?.identityRedacted === true
    || body?.storeContext?.appointments?.identitiesRedacted === true;
  if (storeDataRedacted) {
    s += `\n\n[ขอบเขตข้อมูลส่วนบุคคล]: ชื่อ เบอร์โทร ทะเบียน และหมายเหตุรายนัดถูกเก็บไว้ในเครื่องและไม่ได้แนบมา ห้ามคาดเดาหรือสร้างข้อมูลระบุตัวบุคคลแทน`;
  }

  // aiService sends its relevance-scored prompt as a string; accept the older array form too.
  let memoryLines: string[] = [];
  if (typeof body.memories === 'string') {
    const memoryText = clip(body.memories, 12_000);
    if (memoryText) memoryLines = [memoryText];
  } else if (Array.isArray(body.memories) && body.memories.length > 0) {
    memoryLines = body.memories.slice(0, 8)
      .map((m: any) => clip(typeof m === 'string' ? m : m?.text || m?.content || '', 200))
      .filter(Boolean);
  }
  if (memoryLines.length) {
    s += `\n\n[ความจำสะสมของร้าน]:\n${memoryLines.map((m: string) => `- ${m}`).join('\n')}`;
  }

  // ความรู้กลางไร้ชื่อร้าน (client จัดระเบียบรายสัปดาห์แล้วส่งมาทุกคำขอ — เดิมไม่มีฝั่งไหนอ่านเลย)
  if (Array.isArray(body.centralKnowledge) && body.centralKnowledge.length > 0) {
    const kb = body.centralKnowledge.slice(0, 8).map((k: any) => {
      if (typeof k === 'string') return clip(k, 200);
      if (!k || typeof k !== 'object') return '';
      const parts = Array.isArray(k.recommendedParts)
        ? k.recommendedParts.slice(0, 4).map((x: unknown) => clip(x, 60)).filter(Boolean).join(', ')
        : '';
      const price = Number(k.estimatedPartsMin) || Number(k.estimatedPartsMax)
        ? `อะไหล่ ~${k.estimatedPartsMin ?? '?'}-${k.estimatedPartsMax ?? '?'} บาท / ค่าแรง ~${k.estimatedLaborMin ?? '?'}-${k.estimatedLaborMax ?? '?'} บาท`
        : '';
      return [clip(k.bikeModel, 60), clip(k.symptomPattern, 160), parts && `อะไหล่ที่มักเปลี่ยน: ${parts}`, price,
        Number(k.frequency) ? `พบบ่อย ${k.frequency} ครั้ง` : ''].filter(Boolean).join(' | ');
    }).filter(Boolean);
    if (kb.length) {
      s += `\n\n[ความรู้กลางไร้ชื่อร้าน (รูปแบบงานซ่อมที่เจอบ่อย — ไม่มีข้อมูลลูกค้า)]:\n${kb.map((k: string) => `- ${k}`).join('\n')}\nใช้เทียบเคียงตอนประเมินราคาได้ แต่ต้องย้ำเสมอว่าเป็นราคาประเมินเบื้องต้นและต้องถอดเช็คหน้างานจริง`;
    }
  }

  if (body.conciseVoiceMode === true) {
    s += `\n\n[โหมดตอบเสียงกระชับ]: ตอบสั้น 1-3 ประโยคแรกเข้าใจทันที ไม่เยิ่นเย้อ เหมาะกับอ่านออกเสียง`;
  }

  // บริบทถอดเสียงเบื้องหลัง (โหมดเสียง) — เดิมมีเฉพาะฝั่ง Express ทำให้ production ตีความเสียงพูดเพี้ยนกว่า dev
  const vpc = body.voicePhoneticContext;
  if (vpc && typeof vpc === 'object') {
    const rawStt = clip(vpc.rawTranscript, 300);
    const normStt = clip(vpc.normalizedText, 300);
    const pinyin = clip(vpc.phoneticPinyin, 400);
    const hints = Array.isArray(vpc.detectedHints)
      ? vpc.detectedHints.map((h: unknown) => clip(h, 80)).filter(Boolean).slice(0, 6)
      : [];
    if (rawStt || normStt || pinyin || hints.length) {
      s +=
        `\n\n[ระบบถอดเสียงเบื้องหลังสำหรับโหมดเสียง (ข้อมูลลับสำหรับ AI เท่านั้น — ห้ามแสดงหรือกล่าวถึงพินอิน/การถอดเสียงในคำตอบ)]:` +
        (rawStt ? `\n• ข้อความเสียงดิบจากไมค์: "${rawStt}"` : '') +
        (normStt && normStt !== rawStt ? `\n• ศัพท์ช่างที่เทียบเสียงแล้ว: "${normStt}"` : '') +
        (pinyin ? `\n• เสียงอ่านพินอิน/โฟเนติก (Phonetic Pinyin): "${pinyin}"` : '') +
        (hints.length ? `\n• บริบทที่ตรวจพบ: ${hints.join(' | ')}` : '') +
        `\n(คำสั่ง: ช่างพูดในอู่ซ่อมรถที่มีเสียงรบกวน ไมค์อาจสะกดเพี้ยนตามเสียงพ้อง เช่น คาปู=คาร์บู, วาว=วาล์ว, คัด=คลัตช์, สะเตอ=สเตอร์ ให้ใช้เสียงพินอินและศัพท์ช่างตีความเจตนาที่แท้จริงให้แม่นยำ แล้วตอบเฉพาะผลลัพธ์/คำแนะนำ/การสั่งการตรงประเด็นทันที ห้ามแสดงพินอินหรือขั้นตอนแปลในคำตอบ)`;
    }
  }

  // [โหมดออนไลน์เรียนจากออฟไลน์] แนบ "ข้อเท็จจริงชิ้นส่วนจากคลังร้าน" เข้าพรอมต์ (คลังร้าน = แหล่งความจริง)
  // เพราะข้อมูลออนไลน์มาจากหลายที่ทำให้งง — แนบเฉพาะตอนเจอคำชิ้นส่วนที่คลังรู้จัก
  // ประโยคทั่วไป/คำสั่งระบบได้พรอมต์เดิมทุกตัวอักษร (ไม่บวม ไม่เปลืองโทเค่น — เทสต์ล็อกไว้)
  const partsKnowledgeStore = {
    get: () => Array.isArray(body?.storeContext?.partsKnowledge)
      ? JSON.stringify(body.storeContext.partsKnowledge)
      : null,
    set: (_value: string) => undefined,
  };
  const partsQuery = String(body?.message || finalMessage || '');
  const partsFacts = partsFactsForPrompt(partsQuery, partsKnowledgeStore);
  const dictionaryFacts = shopDictionaryFactsForPrompt(partsQuery);
  const ficheFacts = ficheFactsForPrompt(partsQuery, body?.storeContext?.partsKnowledge);
  if (partsFacts) s += `\n\n${partsFacts}`;
  if (dictionaryFacts) s += `\n\n${dictionaryFacts}`;
  if (ficheFacts) s += `\n\n${ficheFacts}`;

  s += `\n\n[ทางลัดคำถามถัดไป (บังคับรูปแบบ)]: ปิดท้ายคำตอบทุกครั้งด้วยแท็กซ่อนบรรทัดสุดท้าย 1 บรรทัด: <!--SUGGESTIONS:["...","...","..."]--> เป็น JSON array 3 ข้อที่ช่างน่าจะถาม/สั่งต่อจากคำตอบนี้จริงๆ`;

  return s;
}

// ---------- Gemini text + Vision (the only online chat provider) ----------

function geminiImageParts(images: unknown[]): GeminiInlineData[] {
  return images.slice(0, 5).flatMap((image) => {
    if (typeof image !== 'string') return [];
    const parsed = parseDataUrl(image);
    if (!parsed || !parsed.mimeType.startsWith('image/') || parsed.data.length > 5_000_000) return [];
    return [{ mimeType: parsed.mimeType, data: parsed.data }];
  });
}

function emitInChunks(text: string, send: (obj: any) => void, size = 400): void {
  for (let i = 0; i < text.length; i += size) send({ response: text.slice(i, i + size) });
}

// ---------- handler หลัก ----------

export const onRequestPost: Handler = async ({ request, env, waitUntil }) => {
  const body = await readJson(request);
  const audioPayload = body.audio || body.audioBase64 || (Array.isArray(body.audios) && body.audios.length > 0);
  const rawVideoPayload = body.video || body.videoClip || (Array.isArray(body.videos) && body.videos.length > 0);
  if (audioPayload || rawVideoPayload) {
    return json({ error: 'แชทไม่รับไฟล์เสียงหรือวิดีโอต้นฉบับ — เก็บเสียงไว้ฟังในเครื่องแล้วบรรยายอาการเป็นข้อความ; speech-to-text ใช้ Whisper transcription route แยกและไม่วิเคราะห์เสียงเครื่องยนต์' }, 400);
  }
  const message = sanitizeInput(body.message);
  const images = Array.isArray(body.images) ? body.images : [];
  const hasVideoFrames = body.hasVideoFrames === true && images.length > 0;
  if (!message && images.length === 0) {
    return json({ error: 'โปรดระบุข้อความหรือรูปภาพจ้า' }, 400);
  }
  if (!(await rateLimit(env, `chat:${clientIp(request)}`, 30, 600_000))) {
    return json({ error: 'ใจเย็นๆ ลูกพี่ ถามถี่เกินไป (จำกัด 30 ครั้ง/10 นาที) ลองใหม่สักครู่จ้า' }, 429);
  }

  const hasMedia = images.length > 0;
  const geminiReady = Boolean(env.GEMINI_API_KEY?.trim());
  const route = routeDepartment({
    message,
    hasImages: images.length > 0,
    hasVideos: hasVideoFrames,
    preliminaryEstimate: body.preliminaryEstimate === true,
    partsCost: typeof body.partsCost === 'number' ? body.partsCost : undefined,
    laborFee: typeof body.laborFee === 'number' ? body.laborFee : undefined,
    actionHint: typeof body.actionHint === 'string' ? body.actionHint : undefined,
    history: Array.isArray(body.history) ? body.history.slice(-3) : undefined,
  });
  // Video frames are already represented in `images`; do not classify the same attachment twice.
  const task = detectAiTask({ hasImages: images.length > 0, hasVideos: hasVideoFrames });
  const plan = planForDepartment(route.department.id, {
    geminiReady,
    hasMedia,
  }, task);
  const deptMeta = {
    department: route.department.id,
    departmentName: DEPARTMENT_SHORT_NAME[route.department.id],
  };
  console.log(routeLogLine(route, plan));
  for (const skip of plan.skipped) console.log(`[chat] แผนก${deptMeta.departmentName} ข้ามชั้น ${skip.tier}: ${skip.reason}`);

  let finalMessage = message || 'กรุณาตรวจดูสื่อที่แนบและวิเคราะห์อาการเสียหายของชิ้นส่วนนี้';
  if (body.partsCost || body.laborFee) {
    finalMessage += `\n\n[Profit/Loss Estimator info]: ต้นทุนอะไหล่ ${body.partsCost || 0} บาท, ค่าแรงที่ตั้งไว้ ${body.laborFee || 0} บาท`;
  }
  if (hasVideoFrames) {
    finalMessage += `\n\n[สื่อแนบเป็นวิดีโอ]: ภาพที่แนบคือเฟรมต่อเนื่องจากคลิปวิดีโอของรถลูกค้า ให้ตีความตามลำดับเวลา (สั่น/ควัน/ประกายไฟ/จุดรั่ว ที่เปลี่ยนไประหว่างเฟรม)`;
  }
  if (body.preliminaryEstimate === true) {
    finalMessage += `\n\n[โหมดประเมินราคาซ่อมเบื้องต้น]: สรุป 4 ส่วน — (1) อาการที่พบจากสื่อ (2) สาเหตุที่น่าจะเป็น+ความเร่งด่วน (3) อะไหล่คาดเปลี่ยน+ราคาประมาณ แยกค่าแรงมาตรฐานชัดเจน (4) ช่วงราคารวม ต่ำสุด–สูงสุด ปิดท้ายเตือนเสมอว่า "เป็นราคาประเมินเบื้องต้น ต้องถอดเช็คหน้างานจริงเพื่อยืนยัน" พร้อมแนบ garage_action create_invoice หรือ create_job แบบรอยืนยัน`;
  }

  const systemInstruction = await buildSystemInstruction(body, finalMessage);
  // Gemini is the only online boundary. Redact known customer identity in the complete prompt and user text.
  const redactGeminiText = createAiTextRedactor(
    body.storeContext,
    body.memories,
    body.centralKnowledge,
    body.screenContext,
    body.voicePhoneticContext,
    body.history,
  );
  const safeSystemInstruction = redactGeminiText(systemInstruction).slice(0, 9_000);
  const safeUserMessage = redactGeminiText(finalMessage.slice(0, 6_000)).slice(0, 6_000);

  const requestPartsKnowledgeStore = {
    get: () => Array.isArray(body.storeContext?.partsKnowledge)
      ? JSON.stringify(body.storeContext.partsKnowledge)
      : null,
    set: (_value: string) => undefined,
  };
  const partsKnowledgeText =
    groundedShopPartsAnswer(message, body.storeContext?.partsKnowledge) ||
    groundedPartsAnswer(message, { dialect: 'isan', store: requestPartsKnowledgeStore });
  const inv = body.storeContext?.inventoryStats;
  const offlineCtx = {
    appointments: body.storeContext?.appointments || null,
    mediaAttached: hasMedia,
    app: inv
      ? {
          inventory: {
            totalItems: typeof inv.totalItems === 'number' && Number.isFinite(inv.totalItems) && inv.totalItems >= 0
              ? inv.totalItems
              : undefined,
            lowStockCount: typeof inv.lowStockCount === 'number' && Number.isFinite(inv.lowStockCount) && inv.lowStockCount >= 0
              ? inv.lowStockCount
              : typeof inv.lowCount === 'number' && Number.isFinite(inv.lowCount) && inv.lowCount >= 0
                ? inv.lowCount
                : undefined,
            items: [
              ...(Array.isArray(inv.lowStock) ? inv.lowStock : []),
              ...(Array.isArray(inv.topItems) ? inv.topItems : []),
            ].slice(0, 32).filter((item: any) => item && typeof item.name === 'string').map((item: any) => ({
              name: item.name,
              partNo: typeof item.partNo === 'string' ? item.partNo : undefined,
              stock: typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : undefined,
              minThreshold: typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : undefined,
            })),
            itemsComplete: false,
          },
        }
      : null,
  };

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: any) => {
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { /* client ปิดไปแล้ว */ }
      };
      const startedAt = Date.now();
      let answered = false;
      let geminiFailureReason = plan.skipped.find((skip) => skip.tier === 'gemini')?.reason || '';
      let motozmoReferences: Array<{ title: string; url: string }> = [];
      const sendLocalAnswer = (reason: string, probe?: ReturnType<typeof offlineIsanProbe>) => {
        send({ meta: {
          source: 'offline_isan',
          model: OFFLINE_AI_MODEL,
          ...(hasMedia ? { mediaAnalyzed: false } : {}),
          ...(probe ? {
            realShopData: probe.realShopData,
            offlineTopic: probe.topic,
            grounded: probe.grounded,
          } : {}),
          reason,
          ...deptMeta,
        } });
        send({ response: answerOfflineGarage(message, offlineCtx, partsKnowledgeText) });
        answered = true;
      };

      for (const step of plan.steps) {
        if (answered) break;

        if (step.tier === 'offline-isan' && step.probe) {
          const probe = offlineIsanProbe(message, offlineCtx, partsKnowledgeText);
          if (probe.grounded) {
            sendLocalAnswer('ตอบจากข้อมูลจริงในเครื่องร้าน — ไม่ส่งข้อมูลร้านขึ้นคลาวด์', probe);
          } else {
            console.log(`[chat] แผนก${deptMeta.departmentName}: ข้อมูลในเครื่องยังไม่พอสำหรับคำตอบที่ grounded — ลองชั้นถัดไป`);
          }
          continue;
        }

        if (step.tier === 'gemini') {
          const geminiBudget = attemptBudget(startedAt, step.timeoutMs);
          if (geminiBudget <= 0) continue;
          await sleep(step.delayBeforeMs);
          try {
            const inlineData = task === 'vision' ? geminiImageParts(images) : [];
            const mediaReady = task === 'vision' && inlineData.length === images.length && inlineData.length > 0;
            if ((task === 'vision' && mediaReady) || (task === 'chat' && !hasMedia)) {
              const motozmoEligible = route.department.id === 'general'
                || route.department.id === 'vision'
                || route.department.id === 'estimate';
              // Local-only EV guard: the retriever never forwards this model/screen context upstream.
              const motozmoVehicleContext = [body?.storeContext?.activeJob?.bikeModel, body?.screenContext?.title]
                .filter((value): value is string => typeof value === 'string')
                .join(' ');
              const motozmoGuides = motozmoEligible
                ? await getMotozmoGuidesForMessage(message, motozmoVehicleContext)
                : [];
              const motozmoContext = formatMotozmoGuideContext(motozmoGuides);
              motozmoReferences = motozmoContext ? motozmoGuides.map(({ title, url }) => ({ title, url })) : [];
              const systemPromptForGemini = motozmoContext
                ? `${MOTOZMO_REFERENCE_POLICY}\n\n${safeSystemInstruction}`
                : safeSystemInstruction;
              const userTextForGemini = motozmoContext
                ? redactGeminiText(appendMotozmoGuideContext(finalMessage, motozmoContext, 7_500)).slice(0, 7_500)
                : safeUserMessage.slice(0, 6_000);
              const remainingGeminiBudget = attemptBudget(startedAt, step.timeoutMs);
              if (remainingGeminiBudget <= 0) continue;
              const result = await generateGeminiContent({
                apiKey: env.GEMINI_API_KEY || '',
                model: GEMINI_MODELS[task][0],
                systemInstruction: systemPromptForGemini.slice(0, 9_000 + (motozmoContext ? MOTOZMO_REFERENCE_POLICY.length + 2 : 0)),
                userText: userTextForGemini,
                ...(mediaReady ? { inlineData } : {}),
                timeoutMs: remainingGeminiBudget,
                maxOutputTokens: 700,
                thinkingLevel: task === 'vision' ? GEMINI_THINKING_LEVELS.vision : GEMINI_THINKING_LEVELS.chat,
              });
              waitUntil(bumpQuota(env, 'chat'));
              emitInChunks(result.text, send);
              send({ meta: {
                source: 'gemini',
                model: result.model,
                ...(result.modelVersion ? { modelVersion: result.modelVersion } : {}),
                ...(hasMedia ? { mediaAnalyzed: mediaReady } : {}),
                ...(motozmoReferences.length ? { motozmoReferences } : {}),
                ...deptMeta,
              } });
              answered = true;
            } else if (task === 'vision' && !mediaReady) {
              geminiFailureReason = 'รูปหรือเฟรมที่แนบไม่ผ่านการตรวจรูปแบบ/ขนาด จึงไม่ได้ส่งให้ Gemini Vision';
            }
          } catch (err: any) {
            const detail = String(err?.message || err);
            const safeDetail = env.GEMINI_API_KEY ? detail.split(env.GEMINI_API_KEY).join('[redacted]') : detail;
            const diagnostic = diagnoseGeminiFailure(err);
            geminiFailureReason = `${diagnostic.message} — ${diagnostic.nextStep}`;
            console.log(`[chat] Gemini${task === 'vision' ? ' Vision' : ''} error (${diagnostic.code}):`, safeDetail.slice(0, 320));
          }
          continue;
        }

        if (step.tier === 'offline-isan') {
          const reason = !geminiReady
            ? 'ไม่พบ GEMINI_API_KEY ใน runtime ฝั่งเซิร์ฟเวอร์นี้ — ตอบจาก Local-0.1 ในเครื่อง'
            : geminiFailureReason
              ? `${geminiFailureReason} — ตอบจาก Local-0.1 ในเครื่อง`
              : 'Gemini ไม่ได้ให้คำตอบที่ใช้ได้ในเวลาที่กำหนด — ตอบจาก Local-0.1 ในเครื่อง';
          // The final local answer can still be grounded in shop data or the local EV/parts guides.
          sendLocalAnswer(reason, offlineIsanProbe(message, offlineCtx, partsKnowledgeText));
        }
      }

      if (!answered) {
        const reason = !geminiReady
          ? 'ไม่พบ GEMINI_API_KEY ใน runtime ฝั่งเซิร์ฟเวอร์นี้ — ตอบจาก Local-0.1 ในเครื่อง'
          : geminiFailureReason
            ? `${geminiFailureReason} — ตอบจาก Local-0.1 ในเครื่อง`
            : 'ไม่มีคำตอบจาก Gemini — ตอบจาก Local-0.1 ในเครื่อง';
        sendLocalAnswer(reason, offlineIsanProbe(message, offlineCtx, partsKnowledgeText));
      }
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
