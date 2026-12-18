/**
 * ชุดทดสอบ "แผนก AI ของร้าน" — รันออฟไลน์ 100% (ไม่ต้องมีเน็ต ไม่ต้องมีคีย์ ไม่ต้องมี D1 จริง)
 *
 * ทำไมต้องมี: เดิมทุกคำถามวิ่งสายเดียวกัน ทำให้
 *   • งานเงิน/ประเมินราคาเสี่ยงได้คำตอบที่ไม่ grounded → ร้านเสียหาย
 *   • งาน EV เสี่ยงปนสเปคเครื่องยนต์น้ำมัน
 *   • คำถามคิวงาน/สต็อก (คำตอบอยู่ในเครื่อง) ถูกส่งขึ้นคลาวด์ทั้งที่ไม่จำเป็น
 * ตอนนี้แยกเป็น 7 แผนก (src/lib/aiDepartments.ts) สิ่งที่เทสต์ชุดนี้การันตี:
 *   1. ตารางแผนกครบ/ไม่ขัดแย้งกันเอง/จบที่ Local-0.1 เสมอ (ร้านไม่มีวันเงียบ)
 *   2. การแยกแผนกจากคำถามจริงของช่าง — รวมเคสหลอก "โซ่ตึงเท่าไหร่" ที่ต้องไม่กลายเป็นงานราคา
 *   3. แผนที่ได้ต้องตัดชั้นที่ไม่พร้อมออก "พร้อมเหตุผลภาษาไทย" และไม่สร้างชั้นที่ไม่มีอยู่จริง
 *   4. แผนกที่ต้องห้าม ไม่เคยมีแชทสาธารณะโผล่ในแผน ไม่ว่าความสามารถจะครบแค่ไหน
 *   5. ยิง HTTP จริงเข้า handler: แผนกรู้เรื่องร้านตอบจากเครื่องโดยไม่เรียก AI คลาวด์เลย (ไม่เผาโควต้า)
 *   6. ทั้ง 3 รันไทม์ (Functions / Express / หน้าตั้งค่า / health / cf:ai:check) ใช้ตารางเดียวกัน
 *
 * รัน: npm run test:dept
 */
import * as fs from 'node:fs';
import { onRequestPost as chat } from '../functions/api/chat';
import { answerOfflineIsan, offlineIsanProbe, OFFLINE_GROUNDED_TOPICS } from '../src/lib/offlineIsanAi';
import { answerOfflineGarage } from '../src/lib/offlineGarageAi';
import { AI_TOTAL_BUDGET_MS, CASCADE_TIERS, GEMINI_MODELS } from '../src/lib/aiModelCatalog';
import {
  AI_DEPARTMENTS,
  DEPARTMENT_SHORT_NAME,
  departmentSpec,
  departmentSummary,
  planForDepartment,
  routeDepartment,
  type DepartmentId,
} from '../src/lib/aiDepartments';

let pass = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf-8');
const hasThai = (s: string) => /[\u0e00-\u0e7f]/.test(s);
/** อักขระที่ไม่ควรมีในโค้ด/เอกสารไทย (จีน/ญี่ปุ่น/เกาหลี/ซีริลลิก) */
const FOREIGN = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0400-\u04ff\uac00-\ud7af]/;
const tierIds = CASCADE_TIERS.map((t) => t.id);
const DEPT_IDS: DepartmentId[] = AI_DEPARTMENTS.map((d) => d.id);

// ---------- D1 จำลองแบบบาง (rate limit/โควต้าต้องการแค่ first()/run()) ----------
class MiniStmt {
  constructor(private sql: string) {}
  bind() { return this; }
  async first() {
    // The chat handler rate-limits before running the department plan.
    // Permit these offline behavior tests without modeling a full D1 database.
    return this.sql.includes('INSERT INTO rate_hits') && this.sql.includes('RETURNING count')
      ? { count: 1 }
      : null;
  }
  async all() { return { results: [] }; }
  async run() { return { success: true, meta: {} }; }
}
class MiniD1 {
  prepare(sql: string) { return new MiniStmt(sql); }
  async batch(stmts: any[]) { for (const s of stmts) await s.run(); return []; }
  async exec() { return { success: true }; }
}

function makeCtx(env: any, body: any) {
  return {
    request: new Request('https://shop.example.com/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
      body: JSON.stringify(body),
    }),
    env,
    params: {},
    next: async () => new Response('next'),
    waitUntil: (p: Promise<any>) => { p.catch(() => {}); },
  } as any;
}

async function readSse(res: Response) {
  const raw = await res.text();
  const texts: string[] = [];
  const metas: any[] = [];
  let done = false;
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') { done = true; continue; }
    try {
      const obj = JSON.parse(payload);
      if (typeof obj.response === 'string') texts.push(obj.response);
      if (obj.meta) metas.push(obj.meta);
    } catch { /* ข้าม */ }
  }
  return { texts, metas, done, text: texts.join('') };
}

const TEST_GEMINI_KEY = `AIza${'a'.repeat(35)}`;
async function withGeminiMock<T>(text: string, run: () => T | Promise<T>, onRequest?: (url: string, body: any, init?: RequestInit) => void): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    onRequest?.(url, body, init);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const result = await run();
    // Consume a clone before restoring fetch because Pages chat performs Gemini I/O inside SSE start().
    if (result instanceof Response && result.body) await result.clone().arrayBuffer();
    return result;
  } finally { globalThis.fetch = originalFetch; }
}

const FULL_CAPS = { geminiReady: true, workersAiReady: true } as const;
const CHAT_DEPT_IDS = DEPT_IDS.filter((id) => id !== 'transcribe');

async function main() {
  // ===== 1) โครงสร้างตารางแผนก =====
  check('มี 7 แผนก และ id ไม่ซ้ำกัน', AI_DEPARTMENTS.length === 7 && new Set(DEPT_IDS).size === 7, JSON.stringify(DEPT_IDS));
  check('ทุกแผนกมีชื่อ/หน้าที่/งานที่รับผิดชอบเป็นภาษาไทย', AI_DEPARTMENTS.every((d) => hasThai(d.name) && hasThai(d.mission) && d.bestFor.length >= 3 && d.bestFor.every(hasThai)));
  check('ทุกแผนกมีเหตุผลของลำดับชั้น (why) เป็นภาษาไทยและยาวพอให้อ่านรู้เรื่อง', AI_DEPARTMENTS.every((d) => hasThai(d.why) && d.why.length > 60));
  check('ทุกแผนกแชทมี Local-0.1 ปิดท้ายเสมอ; speech-to-text ไม่มี chat steps',
    AI_DEPARTMENTS.filter((d) => d.id !== 'transcribe').every((d) => d.tierOrder.includes('offline-isan'))
      && departmentSpec('transcribe').tierOrder.length === 0);
  check('ลำดับทำงานมีเฉพาะ chat tier ที่อนุญาตในแคตตาล็อกกลาง',
    AI_DEPARTMENTS.every((d) => d.tierOrder.every((t) => tierIds.includes(t))));
  check('งบเวลาของแต่ละแผนกไม่เกินงบรวมทั้งสาย และแผนกที่ตอบในเครื่องได้ไม่ต้องให้ร้านรอ 40 วิ',
    AI_DEPARTMENTS.every((d) => d.budgetMs > 0 && d.budgetMs <= AI_TOTAL_BUDGET_MS)
    && departmentSpec('shop').budgetMs < AI_TOTAL_BUDGET_MS && departmentSpec('general').budgetMs === AI_TOTAL_BUDGET_MS);
  // นับ "ตัวอักษรที่เห็นจริง" บนจอ — สระ/วรรณยุกต์ไทยเป็น combining mark ไม่กินความกว้างเพิ่ม
  // (นับ .length ตรง ๆ จะฟ้องผิด เช่น "เรื่องร้าน" = 9 code point แต่เห็นจริง 7 ตัว)
  const visualLen = (t: string) => Array.from(t).filter((ch) => !/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/.test(ch)).length;
  check('ทุกแผนกมีชื่อสั้นสำหรับป้ายบนจอ 360dp (เห็นจริงไม่เกิน 8 ตัวอักษร)',
    DEPT_IDS.every((id) => DEPARTMENT_SHORT_NAME[id] && visualLen(DEPARTMENT_SHORT_NAME[id]) <= 8),
    DEPT_IDS.map((id) => `${id}:${visualLen(DEPARTMENT_SHORT_NAME[id] || '')}`).join(' '));
  check('แผนกถอดเสียงบอกทางสำรองแบบพิมพ์เอง และไม่เปิดไมค์ซ้อน/ซ้ำอัตโนมัติ',
    departmentSpec('transcribe').clientFallback?.includes('พิมพ์ข้อความแทน') === true
      && departmentSpec('transcribe').clientFallback?.includes('Android native SpeechRecognizer') === true);
  check('ตารางแผนกไม่มีอักขระต่างภาษาปน (จีน/ญี่ปุ่น/เกาหลี/ซีริลลิก)', !FOREIGN.test(read('../src/lib/aiDepartments.ts')));
  check('aiDepartments เป็น pure module: import แค่แคตตาล็อกกลาง ไม่แตะ window/document/fetch', (() => {
    const src = read('../src/lib/aiDepartments.ts');
    const imports = src.split('\n').filter((l) => l.startsWith('import ') || /^} from '/.test(l));
    return !/window\.|document\.|fetch\(|Date\.now\(/.test(src) && imports.join(' ').includes('aiModelCatalog');
  })());

  // ===== 2) แยกแผนกจากคำถามจริงของช่าง =====
  const deptOf = (input: any) => routeDepartment(input).department.id;
  check('ถอดเสียง → แผนกหูช่าง', deptOf({ message: 'ถอดเสียงให้หน่อย', isTranscribe: true }) === 'transcribe');
  check('"ออกบิลให้ลูกค้า" → แผนกบัญชี', deptOf({ message: 'ออกบิลให้ลูกค้า Wave110i หน่อย' }) === 'money');
  check('actionHint create_invoice → แผนกบัญชี (แอปบอกใบ้มาก็เชื่อแอป)', deptOf({ message: 'เอาแบบนี้เลย', actionHint: 'create_invoice' }) === 'money');
  check('แนบตัวเลขต้นทุน/ค่าแรงมา → แผนกบัญชี', deptOf({ message: 'คิดให้หน่อย', partsCost: 250, laborFee: 150 }) === 'money');
  check('"ตัดสต็อกผ้าเบรก 2 ชิ้น" → แผนกบัญชี', deptOf({ message: 'ตัดสต็อกผ้าเบรกหน้า 2 ชิ้น' }) === 'money');
  check('โหมดประเมินราคา (ปุ่มในแอป) → แผนกประเมินราคา', deptOf({ message: 'ดูรูปนี้แล้วประเมินให้หน่อย', preliminaryEstimate: true }) === 'estimate');
  check('"เปลี่ยนผ้าเบรกราคาเท่าไหร่" → แผนกประเมินราคา', deptOf({ message: 'เปลี่ยนผ้าเบรกราคาเท่าไหร่' }) === 'estimate');
  check('"ค่าแรงเปลี่ยนโซ่กี่บาท" → แผนกประเมินราคา', deptOf({ message: 'ค่าแรงเปลี่ยนโซ่กี่บาท' }) === 'estimate');
  check('เคสหลอก: "โซ่ตึงเท่าไหร่" = ถามสเปค ไม่ใช่ถามราคา → ต้องไม่เข้าแผนกประเมินราคา', deptOf({ message: 'โซ่ตึงเท่าไหร่ถึงจะพอดี' }) === 'general', deptOf({ message: 'โซ่ตึงเท่าไหร่ถึงจะพอดี' }));
  check('เคสหลอก: "ตั้งวาล์ว Wave110i เท่าไหร่" = ถามระยะฟรี → แผนกช่างคุย', deptOf({ message: 'ตั้งวาล์ว Wave110i เท่าไหร่' }) === 'general');
  check('แนบรูป → แผนกตาช่าง', deptOf({ message: 'ดูให้หน่อย', hasImages: true }) === 'vision');
  check('แนบคลิป/เฟรมวิดีโอ → แผนกตาช่าง', deptOf({ message: 'รถสั่นดูจากคลิปให้หน่อย', hasVideos: true }) === 'vision');
  check('งานเงินชนะสื่อแนบ: "ถ่ายใบเสร็จแล้วออกบิล" → แผนกบัญชี (กฎห้ามเดาตัวเลขสำคัญกว่า)', deptOf({ message: 'ออกบิลตามในรูปให้หน่อย', hasImages: true }) === 'money');
  check('งานรถไฟฟ้า → แผนก EV; อาการชาร์จอย่างเดียวแยกตามรุ่นรถ', deptOf({ message: 'จักรยานไฟฟ้าชาร์จไม่เข้า' }) === 'ev'
    && deptOf({ message: 'BMS ร้อนผิดปกติ' }) === 'ev'
    && deptOf({ message: 'ชาร์จไม่เข้า' }) === 'ev'
    && deptOf({ message: 'Honda Wave 110i ชาร์จไม่เข้า' }) === 'general');
  check('คิวงาน/นัดหมาย → แผนกรู้เรื่องร้าน', deptOf({ message: 'มื้อนี้มีกี่คิว' }) === 'shop' && deptOf({ message: 'พรุ่งนี้มีนัดกี่ราย' }) === 'shop');
  check('ของใกล้หมด/สถานะซิงค์/ตั้งค่าแอป/วันเวลา → แผนกรู้เรื่องร้าน',
    deptOf({ message: 'ของอะไรใกล้หมดบ้าง' }) === 'shop' && deptOf({ message: 'สถานะซิงค์เป็นยังไง' }) === 'shop'
    && deptOf({ message: 'ตั้งค่าเสียงพูดตรงไหน' }) === 'shop' && deptOf({ message: 'วันนี้วันอะไร' }) === 'shop');
  check('อาการรถทั่วไป → แผนกช่างคุย (Gemini server-side → Local-0.1 fallback)', deptOf({ message: 'เบรกดังทำไงดี' }) === 'general' && deptOf({ message: 'ควันขาวเกิดจากอะไร' }) === 'general');
  check('ทุกคำขอได้เหตุผลภาษาไทยอย่างน้อย 1 ข้อ (เอาไป log/โชว์ได้ ไม่ต้องเดาว่าทำไม)', ['ออกบิลให้หน่อย', 'ราคาเท่าไหร่', 'ดูรูปนี้ให้หน่อย', 'มื้อนี้มีกี่คิว', 'สวัสดี'].every((m) => {
    const r = routeDepartment({ message: m });
    return r.signals.length > 0 && r.signals.every(hasThai);
  }));
  check('ประวัติแชทช่วยจับบริบทงานเงินได้ ("ออกบิลตามนั้น" หลังคุยเรื่องราคา)', deptOf({ message: 'เอาตามนั้นเลย', history: [{ role: 'user', content: 'เปลี่ยนผ้าเบรกหน้าราคาเท่าไหร่' }] }) === 'money'
    || deptOf({ message: 'ออกบิลเลย', history: [{ role: 'user', content: 'ค่าแรงเท่าไหร่' }] }) === 'money');

  // ===== 3) แผนตามความสามารถจริงของรันไทม์ =====
  const prodGeneral = planForDepartment('general', FULL_CAPS);
  check('Chat plan ใช้ Gemini → Local-0.1',
    JSON.stringify(prodGeneral.steps.map((s) => s.tier)) === JSON.stringify(['gemini', 'offline-isan']));
  check('แคตตาล็อก executable chat tiers มี Gemini และ Local-0.1 เท่านั้น',
    JSON.stringify(tierIds) === JSON.stringify(['gemini', 'offline-isan']));
  check('ชั้น Gemini มี timeout จากแคตตาล็อก; Local-0.1 ไม่มี timeout',
    prodGeneral.steps.find((s) => s.tier === 'gemini')?.timeoutMs === 30_000
      && prodGeneral.steps.find((s) => s.tier === 'gemini')!.delayBeforeMs === 0
      && prodGeneral.steps.find((s) => s.tier === 'offline-isan')!.timeoutMs === 0);
  check('เพดานเวลาต่อชั้นไม่เกินงบของแผนกนั้น',
    AI_DEPARTMENTS.filter((d) => d.id !== 'transcribe').every((d) => planForDepartment(d.id, FULL_CAPS).steps.every((s) => s.timeoutMs <= d.budgetMs)));
  check('ทุกแผนกแชทจบ Local-0.1; Whisper speech-to-text เป็น route แยกที่ไม่มี chat plan',
    CHAT_DEPT_IDS.every((id) => {
      const p = planForDepartment(id, FULL_CAPS);
      return p.steps.length > 0 && p.steps[p.steps.length - 1].tier === 'offline-isan' && !p.steps[p.steps.length - 1].probe;
    }) && planForDepartment('transcribe', FULL_CAPS).steps.length === 0);
  check('ไม่มี Gemini server key → Local-0.1 โดยตรงพร้อมเหตุผลตั้ง secret ฝั่ง server', (() => {
    const p = planForDepartment('general', { geminiReady: false, workersAiReady: false });
    return JSON.stringify(p.steps.map((s) => s.tier)) === JSON.stringify(['offline-isan'])
      && p.skipped.some((s) => s.tier === 'gemini' && s.reason.includes('GEMINI_API_KEY') && s.reason.includes('cf:ai:check'));
  })());
  check('chat plan จำกัด providers ไว้เฉพาะ Gemini และ Local-0.1',
    CHAT_DEPT_IDS.every((id) => planForDepartment(id, FULL_CAPS).steps.every((s) => ['gemini', 'offline-isan'].includes(s.tier))));
  check('แผนกรู้เรื่องร้าน: Local-0.1 probe ก่อนเมื่อ Gemini พร้อม และมี final response', (() => {
    const p = planForDepartment('shop', FULL_CAPS);
    return p.steps[0].tier === 'offline-isan' && p.steps[0].probe === true
      && p.steps[p.steps.length - 1].tier === 'offline-isan' && p.steps[p.steps.length - 1].probe !== true;
  })());
  check('แผนกบัญชี/ประเมินราคา: probe ข้อมูลจริงก่อน Gemini', (() => {
    for (const id of ['money', 'estimate'] as DepartmentId[]) {
      const p = planForDepartment(id, FULL_CAPS);
      if (!p.steps.some((s) => s.probe)) return false;
    }
    return true;
  })());
  check('หาก Gemini ไม่พร้อม ทุกแผนกแชทยังจบด้วย Local-0.1 แบบไม่ใช่ probe',
    CHAT_DEPT_IDS.every((id) => {
      const p = planForDepartment(id, { geminiReady: false, workersAiReady: false });
      const last = p.steps[p.steps.length - 1];
      return last?.tier === 'offline-isan' && !last.probe;
    }));
  check('งานรูป: Gemini ใช้ model vision จาก catalog และ route Vision จริง', (() => {
    const p = planForDepartment('vision', FULL_CAPS, 'vision');
    const gemini = p.steps.find((s) => s.tier === 'gemini');
    return Boolean(gemini) && gemini!.model === GEMINI_MODELS.vision[0]
      && p.task === 'vision' && p.steps.every((s) => s.tier === 'gemini' || s.tier === 'offline-isan');
  })());
  check('แนบสื่อแต่แผนกเป็นงานข้อความ → ข้าม Gemini chat และไม่เดาจากสื่อ', (() => {
    const p = planForDepartment('general', { geminiReady: true, hasMedia: true }, 'chat');
    return !p.steps.some((s) => s.tier === 'gemini')
      && p.skipped.some((s) => s.reason.includes('โมเดลแชทอ่านข้อความไม่ได้'))
      && p.steps[p.steps.length - 1].tier === 'offline-isan';
  })());
  check('note ของแผนแชทเป็นภาษาไทย บอกแผนก ลำดับชั้น และงบเวลา; transcription ชี้ route แยก',
    CHAT_DEPT_IDS.every((id) => {
      const n = planForDepartment(id, FULL_CAPS).note;
      return hasThai(n) && n.includes('→') && n.includes('วิ');
    }) && /Whisper speech-to-text route แยกจาก chat/.test(planForDepartment('transcribe', FULL_CAPS).note));

  // ===== 4) กติกาความปลอดภัยของแต่ละแผนก =====
  check('ไม่มีแผนก chat ใดเรียก public provider endpoints',
    CHAT_DEPT_IDS.every((id) => planForDepartment(id, FULL_CAPS).steps.every((s) => String(s.tier) !== 'public-ai')));
  check('public-ai/status เป็น diagnostics-only โดยไม่ทดสอบ provider/ส่งข้อความผู้ใช้', (() => {
    const src = read('../functions/api/public-ai/status.ts');
    return src.includes("purpose: 'diagnostics-only'")
      && src.includes('GEMINI_API_KEY')
      && src.includes('ไม่ทดสอบ key')
      && !src.includes('getPublicAiStatus')
      && CHAT_DEPT_IDS.every((id) => !planForDepartment(id, FULL_CAPS).steps.some((s) => /pollinations|duckchat|public-ai/i.test(s.tier)));
  })());
  check('Whisper speech-to-text แยกจาก chat; Notebook/Android ใช้ route เดียวกัน; เมื่อ runtime ไม่มี binding ให้พิมพ์แทน', (() => {
    const p = planForDepartment('transcribe', FULL_CAPS, 'transcribe');
    const express = departmentSummary({ workersAiReady: false }).find((row) => row.id === 'transcribe');
    const aiSource = read('../src/lib/aiDepartments.ts');
    const androidService = read('../src/services/cloudSpeechRecognition.ts');
    return p.task === 'transcribe' && p.steps.length === 0 && p.skipped.length === 0
      && p.note.includes('route แยกจาก chat')
      && express?.plan.includes('พิมพ์ข้อความแทน') === true
      && aiSource.includes('Notebook และ Android speech input')
      && androidService.includes('transcribeVoiceNote(blob, mimeType)')
      && !/\bnew\s+(?:window\.)?SpeechRecognition\s*\(/.test(androidService);
  })());

  // ===== 5) คลังออฟไลน์: อะไรนับว่า "อิงของจริง" =====
  check('หัวข้อที่นับว่าอิงของจริง = คิวงาน/ราคาจากบิล/EV/วันเวลา/การใช้แอป/คลังความรู้ชิ้นส่วน (คำแนะนำทั่วไปและคำทักทายไม่นับ)',
    JSON.stringify(OFFLINE_GROUNDED_TOPICS.slice().sort()) === JSON.stringify(['appointments', 'app-usage', 'bill-price', 'datetime', 'ev', 'parts-knowledge'].sort()));
  // คลังความรู้ชิ้นส่วน (docs/PARTS_KNOWLEDGE.md) = ข้อมูลจริงที่ตรวจได้ในเครื่อง/ผังแท้ที่บันทึกไว้ → นับว่า grounded
  // แต่ถ้า "ไม่ฉีดความรู้" (ไม่รู้คำนั้นจริง) ต้องไม่นับ — กันคลังเดาชื่อชิ้นส่วนแล้วตอบมั่วแบบเคสโซ่ราวลิ้น
  check('คลังความรู้ชิ้นส่วน: ฉีดความรู้ที่รู้จักจริง → grounded · ไม่รู้จัก → ไม่นับ (ยกให้ชั้นออนไลน์)', (() => {
    const known = offlineIsanProbe('โซ่ราวลิ้น เวฟ 100s', undefined, 'น้องมีข้อมูลชิ้นส่วนจริงเด้อ: "โซ่ราวลิ้น"');
    const unknown = offlineIsanProbe('โซ่ราวลิ้น เวฟ 100s');
    return known.grounded === true && known.topic === 'parts-knowledge' && known.text.includes('โซ่ราวลิ้น')
      && unknown.grounded === false && unknown.topic !== 'parts-knowledge';
  })());
  check('ถามคิวงานพร้อมข้อมูลจริงในเครื่อง → grounded + หัวข้อ appointments', (() => {
    const p = offlineIsanProbe('มื้อนี้มีกี่คิว', { appointments: { today: 2, overdue: 1, next7Days: 3, upcoming: ['คุณสมชาย'] } });
    return p.grounded === true && p.topic === 'appointments' && p.text.includes('2 คิว');
  })());
  check('Local-0.1: ถามจำนวนของ/ของใกล้หมด → อ่านสต็อกจริงในเครื่องและไม่เดาตัวเลข', (() => {
    const ctx = { app: { inventory: {
      totalItems: 2,
      lowStockCount: 1,
      itemsComplete: true,
      items: [
        { name: 'น้ำมันเครื่อง 4T 0.8L', partNo: 'OIL-08', stock: 4, minThreshold: 5 },
        { name: 'หัวเทียน NGK', partNo: 'NGK-01', stock: 8, minThreshold: 2 },
      ],
    } } };
    const stock = offlineIsanProbe('สต็อกน้ำมันเครื่องเหลือกี่ขวด', ctx);
    const low = answerOfflineIsan('อะไหล่ไหนใกล้หมดบ้าง', ctx);
    const missing = offlineIsanProbe('สต็อกกรองอากาศเหลือกี่ชิ้น', ctx);
    return stock.grounded && stock.realShopData && stock.topic === 'app-usage' && stock.text.includes('เหลือ 4 หน่วย')
      && low.includes('อะไหล่ใกล้หมดจากคลังในเครื่อง 1 รายการ') && low.includes('น้ำมันเครื่อง 4T 0.8L')
      && missing.realShopData && missing.text.includes('ยังบ่พบอะไหล่ชื่อ');
  })());
  check('ถามแนวราคาอาการรถ → grounded จากบิลจริงของร้าน (ไม่ใช่การเดาของโมเดล)', (() => {
    const p = offlineIsanProbe('ไฟติดแต่บิดไม่ไป');
    return p.grounded === true && p.topic === 'bill-price' && /\d{2,}/.test(p.text);
  })());
  check('ถามงาน EV → grounded จากคู่มือ EV ในระบบ + มีค่ามาตรฐานและความปลอดภัย', (() => {
    const p = offlineIsanProbe('จักรยานไฟฟ้าชาร์จไม่เข้า');
    return p.grounded === true && p.topic === 'ev' && p.text.includes('ความปลอดภัย') && p.text.includes('54.6V');
  })());
  check('คู่มืออาการไม่แย่งคำถามหาเบอร์อะไหล่จากคลังความรู้ร้าน', (() => {
    const partLookup = offlineIsanProbe('เบรกดัง ใช้ผ้าเบรกเบอร์อะไร', undefined, 'ผ้าเบรกหน้ารุ่น Wave 110i — Part No. BP-110');
    return partLookup.topic === 'parts-knowledge' && partLookup.text.includes('BP-110');
  })());
  check('Local-0.1 มีคู่มือคัดกรองงานมอเตอร์ไซค์หลายระบบ แต่ไม่อ้างว่าเป็นผลวัดจริง', (() => {
    const samples = [
      ['Wave 110i สตาร์ทไม่ติด', 'เครื่องสตาร์ทไม่ติด'],
      ['ควันดำตอนเร่ง', 'ควันไอเสียผิดปกติ'],
      ['เบรกดังและสั่น', 'เบรกมีเสียง/สั่น'],
      ['โซ่หย่อนต้องเช็คอะไร', 'โซ่ขับ/สเตอร์'],
      ['รถ AT ออกตัวสั่น', 'ระบบ CVT รถ AT'],
      ['คลัตช์ลื่น', 'คลัตช์/เกียร์'],
      ['เครื่องร้อนจัด', 'เครื่องร้อนผิดปกติ'],
      ['รถส่ายล้อหน้า', 'ล้อ/ยาง/ช่วงล่าง'],
    ] as const;
    return samples.every(([query, expected]) => {
      const result = offlineIsanProbe(query);
      return result.topic === 'repair-guide' && result.grounded === false && result.text.includes(expected);
    });
  })());
  check('อาการชาร์จไม่เข้าแยกรถน้ำมันออกจาก EV; รถน้ำมันไม่โดนราคา/คู่มือ EV ของ 350W', (() => {
    const petrol = offlineIsanProbe('Honda Wave 110i ชาร์จไม่เข้า');
    const electric = offlineIsanProbe('จักรยานไฟฟ้า ชาร์จไม่เข้า');
    return petrol.topic === 'repair-guide' && petrol.text.includes('ระบบไฟ/ชาร์จของมอเตอร์ไซค์')
      && !petrol.text.includes('ลำดับวินิจฉัยมาตรฐาน 350W') && !petrol.text.includes('4400')
      && electric.topic === 'ev' && electric.text.includes('ลำดับวินิจฉัยมาตรฐาน 350W');
  })());
  check('Local-0.1 ตอบ DTC จากพจนานุกรม OBD-II ในเครื่องและไม่เดาอะไหล่', (() => {
    const known = answerOfflineGarage('P0130 ไฟเครื่องโชว์');
    const unknown = answerOfflineGarage('P1234');
    const withImage = answerOfflineGarage('P0130', { mediaAttached: true });
    const shopFirst = answerOfflineGarage('P0130 มื้อนี้มีกี่คิว', { appointments: { today: 2 } });
    const evFirst = answerOfflineGarage('P0130 จักรยานไฟฟ้าชาร์จไม่เข้า');
    return known.includes('P0130') && known.includes('ออกซิเจน') && known.includes('ไม่ได้ยืนยัน')
      && unknown.includes('P1234') && unknown.includes('ยังไม่มีคำแปลเฉพาะรุ่น')
      && withImage.includes('บ่ได้วิเคราะห์รูป/เฟรม') && shopFirst.includes('มื้อนี้ 2 คิว')
      && !shopFirst.includes('แนวอ่านรหัส OBD-II') && evFirst.includes('ลำดับวินิจฉัยมาตรฐาน 350W')
      && !evFirst.includes('แนวอ่านรหัส OBD-II');
  })());
  check('ถามวันเวลา → grounded จากนาฬิกาเครื่อง (ไม่ต้องต่อเน็ต)', offlineIsanProbe('วันนี้วันอะไร').grounded === true);
  check('คำทักทาย/คำถามนอกคลัง → ไม่ grounded (ต้องยกให้ชั้นออนไลน์ตอบ ไม่ใช่ตอบมั่วแทน)', (() => {
    const a = offlineIsanProbe('สวัสดีครับ');
    const b = offlineIsanProbe('ซอยด์เวอรัสคือหยัง');
    return a.grounded === false && a.topic === 'greeting' && b.grounded === false && b.topic === 'none';
  })());
  check('answerOfflineIsan ยังการันตีคำตอบพร้อมแท็กออฟไลน์เหมือนเดิม',
    answerOfflineIsan('สวัสดีครับ').includes('[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0.1]'));
  check('probe เตือนตรง ๆ เมื่อแนบสื่อมาแต่อ่านไม่ได้ (ยกเว้นคำตอบที่มาจากข้อมูลจริงในเครื่อง)', (() => {
    const a = offlineIsanProbe('เบรกดังทำไงดี', { mediaAttached: true });
    const b = offlineIsanProbe('มื้อนี้มีกี่คิว', { mediaAttached: true, appointments: { today: 1 } });
    return a.text.includes('ไม่ได้วิเคราะห์') || a.text.includes('ดูรูป') || a.text.includes('แนบ') ? b.text.includes('1 คิว') : false;
  })());

  // ===== 6) ยิง HTTP จริงเข้า handler (พิสูจน์ว่าแผนกเปลี่ยนพฤติกรรมจริง ไม่ใช่แค่ตารางสวย) =====
  const envBase = { DB: new MiniD1(), APP_NAME: 'MotorBoy' };
  {
    let aiCalls = 0;
    const envAi = { ...envBase, GEMINI_API_KEY: TEST_GEMINI_KEY };
    const res: any = await withGeminiMock('Gemini reply', () => chat(makeCtx(envAi, {
      message: 'มื้อนี้มีกี่คิว',
      storeContext: { appointments: { today: 4, overdue: 0, next7Days: 2, upcoming: ['คุณแดง 10:00'] }, inventoryStats: { totalItems: 120, lowStock: [{ name: 'ผ้าเบรก' }] } },
    })), () => { aiCalls++; });
    const { text, metas, done } = await readSse(res);
    check('แผนกรู้เรื่องร้าน: ตอบ 200 + ปิด [DONE] ครบ', res.status === 200 && done);
    check('แผนกรู้เรื่องร้าน: ตอบจากข้อมูลจริงในเครื่อง (คิว 4 คิว) โดยไม่เรียก Gemini', aiCalls === 0 && text.includes('4 คิว'), `aiCalls=${aiCalls}`);
    check('แผนกรู้เรื่องร้าน: meta บอกแผนก + grounded/topic',
      metas[0]?.department === 'shop' && metas[0]?.departmentName === 'เรื่องร้าน' && metas[0]?.grounded === true && metas[0]?.offlineTopic === 'appointments', JSON.stringify(metas[0]));
  }
  {
    let aiCalls = 0;
    const envAi = { ...envBase, GEMINI_API_KEY: TEST_GEMINI_KEY };
    const res: any = await withGeminiMock('Gemini reply', () => chat(makeCtx(envAi, {
      message: 'สต็อกน้ำมันเครื่องเหลือกี่ขวด',
      storeContext: { inventoryStats: {
        totalItems: 2,
        lowStock: [{ name: 'น้ำมันเครื่อง 4T 0.8L', partNo: 'OIL-08', stock: 4, minThreshold: 5 }],
        topItems: [{ name: 'หัวเทียน NGK', partNo: 'NGK-01', stock: 8, minThreshold: 2 }],
      } },
    })), () => { aiCalls++; });
    const { text, metas } = await readSse(res);
    check('Functions: ถามสต็อกตอบจำนวนในเครื่องก่อน โดยไม่เรียก Gemini และรายงาน grounded',
      aiCalls === 0 && text.includes('เหลือ 4 หน่วย') && metas[0]?.grounded === true && metas[0]?.offlineTopic === 'app-usage', JSON.stringify(metas[0]));
  }
  {
    let aiCalls = 0;
    const envAi = { ...envBase, GEMINI_API_KEY: TEST_GEMINI_KEY };
    const res: any = await withGeminiMock('ข้อมูลสต็อกยังไม่พอ', () => chat(makeCtx(envAi, { message: 'ของอะไรใกล้หมดบ้าง' })), () => { aiCalls++; });
    const { metas } = await readSse(res);
    check('แผนกรู้เรื่องร้านแต่ไม่มีข้อมูลจริง → ยกให้ Gemini ตอบต่อ', aiCalls > 0 && metas[0]?.department === 'shop', `aiCalls=${aiCalls}`);
  }
  {
    let capturedUrl = '';
    const envAi = { ...envBase, GEMINI_API_KEY: TEST_GEMINI_KEY };
    const res: any = await withGeminiMock('Gemini ตอบ', () => chat(makeCtx(envAi, { message: 'โซ่ตึงเท่าไหร่ถึงจะพอดี' })), (url) => { capturedUrl = url; });
    const { text, metas } = await readSse(res);
    check('แผนกช่างคุย → Gemini ได้ตอบ พร้อม metadata และ model จาก catalog',
      aiTextOk(text) && capturedUrl.includes(GEMINI_MODELS.chat[0]) && metas[0]?.source === 'gemini' && metas[0]?.department === 'general', `${capturedUrl} ${JSON.stringify(metas[0])}`);
  }
  {
    let capturedUrl = '';
    let capturedBody: any = null;
    let sentApiKey = '';
    const envAi = { ...envBase, GEMINI_API_KEY: TEST_GEMINI_KEY };
    const res: any = await withGeminiMock('มองเห็นรูปแล้ว', () => chat(makeCtx(envAi, { message: 'ดูรูปนี้ให้หน่อย', images: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='] })), (url, body, init) => {
      capturedUrl = url;
      capturedBody = body;
      sentApiKey = new Headers(init?.headers).get('x-goog-api-key') || '';
    });
    const { metas } = await readSse(res);
    check('แผนกตาช่าง → ใช้ Gemini vision พร้อมส่งภาพจริงและ meta mediaAnalyzed=true',
      capturedUrl.includes(GEMINI_MODELS.vision[0])
        && capturedBody?.contents?.[0]?.parts?.some((part: any) => part.inlineData?.mimeType === 'image/jpeg')
        && sentApiKey === TEST_GEMINI_KEY
        && metas[0]?.source === 'gemini' && metas[0]?.mediaAnalyzed === true && metas[0]?.department === 'vision', `${capturedUrl} ${JSON.stringify(metas[0])}`);
  }
  {
    const res: any = await chat(makeCtx(envBase, { message: 'ไฟติดแต่บิดไม่ไป ซ่อมราคาเท่าไหร่' }));
    const { text, metas } = await readSse(res);
    check('แผนกประเมินราคาแบบไม่มี Gemini server key → ได้ช่วงราคาจากบิลจริงของร้าน ไม่ใช่ตัวเลขมั่ว',
      metas[0]?.department === 'estimate' && metas[0]?.offlineTopic === 'bill-price' && /\d{2,}/.test(text) && text.includes('หน้างาน'), JSON.stringify(metas[0]));
  }
  {
    const res: any = await chat(makeCtx(envBase, { message: 'จักรยานไฟฟ้าชาร์จไม่เข้า' }));
    const { text, metas } = await readSse(res);
    check('แผนกรถไฟฟ้า → ได้คู่มือ EV จริง (ลำดับวินิจฉัย + ความปลอดภัย) ไม่ใช่คำตอบทั่วไป',
      metas[0]?.department === 'ev' && text.includes('ความปลอดภัย') && text.includes('สวิตช์ตัดไฟเบรก'), JSON.stringify(metas[0]));
  }

  // ===== 7) ทั้ง 3 รันไทม์ + เครื่องมือตรวจ ใช้ตารางแผนกชุดเดียวกัน =====
  const chatSrc = read('../functions/api/chat.ts');
  const serverSrc = read('../server.ts');
  const healthSrc = read('../functions/api/health.ts');
  const liveCheckSrc = read('../scripts/live-ai-check.mjs');
  const settingsSrc = read('../src/components/SettingsModal.tsx');
  const badgeSrc = read('../src/components/chat/AiSourceBadge.tsx');
  check('Functions: ถามแผนกก่อนเดินสาย + เดินตามแผน (ไม่ hard-code ลำดับชั้นใน handler)',
    chatSrc.includes('routeDepartment({') && chatSrc.includes('planForDepartment(route.department.id') && chatSrc.includes('for (const step of plan.steps)'));
  check('Functions: meta ทุกชั้นแนบแผนกให้ UI (department + departmentName)',
    chatSrc.includes('department: route.department.id') && chatSrc.includes('departmentName: DEPARTMENT_SHORT_NAME'));
  check('Functions: probe ยอมรับคำตอบจากเครื่องเฉพาะตอน "อิงของจริง" (grounded)', chatSrc.includes('if (probe.grounded)'));
  check('Functions: ไม่เหลือลำดับชั้นเก่าแบบ hard-code (if (!answered && env.AI && task === …))',
    !/if \(!answered && env\.AI && task ===/.test(chatSrc) && !/if \(!answered && publicBudget > 0\)/.test(chatSrc));
  check('Express: ใช้ตารางแผนกเดียวกันและส่ง readiness ของ server-side Gemini',
    serverSrc.includes('routeDepartment({') && serverSrc.includes('planForDepartment(route.department.id') && serverSrc.includes('geminiReady,'));
  check('Express: route รับ key จาก process.env เท่านั้นและมี Local-0.1 fallback',
    serverSrc.includes('apiKey: process.env.GEMINI_API_KEY ||')
      && serverSrc.includes('generateGeminiContent({')
      && serverSrc.includes('answerOfflineGarage(message, offlineContext, partsKnowledge)'));
  const expressChatSrc = serverSrc.slice(serverSrc.indexOf('app.post("/api/chat"'), serverSrc.indexOf('// --- ผังอะไหล่แท้ OEM'));
  check('Express: grounded probe/answer อยู่ใน Local-0.1 route และไม่เรียกเครือข่ายภายนอก',
    expressChatSrc.includes('const probe = offlineIsanProbe(message, offlineContext, partsKnowledge)')
      && expressChatSrc.includes('probe.grounded ? probe.text : answerOfflineGarage(message, offlineContext, partsKnowledge)')
      && !/fetch\s*\(/.test(expressChatSrc));
  check('Express: meta ของ Local-0.1 แนบแผนกให้ UI',
    serverSrc.includes('...deptMeta') && serverSrc.includes('department: route.department.id')
      && serverSrc.includes('departmentName: DEPARTMENT_SHORT_NAME'));
  check('health ทั้งสองฝั่งรายงานตารางแผนกจากความสามารถจริงของรันไทม์นั้น',
    healthSrc.includes('departments: departmentSummary({') && serverSrc.includes('departments: departmentSummary({'));
  check('cf:ai:check แสดงตารางแผนกและจับ public providers หากหลุดเข้า chat plan',
    liveCheckSrc.includes('แผนก AI') && liveCheckSrc.includes('/api/public-ai/status')
      && liveCheckSrc.includes('diagnostics only') && liveCheckSrc.includes('Notebook/Android speech-to-text'));
  check('หน้าตั้งค่าโชว์ตารางแผนกให้เจ้าของร้านเห็น (ไม่ต้องอ่านโค้ด)',
    settingsSrc.includes('AI_DEPARTMENTS.map') && settingsSrc.includes('แผนก AI ของร้าน'));
  check('หน้าตั้งค่าระบุเส้นทางแชทแบบตายตัวและไม่เปิดตัวเลือก provider สำรองเป็นผู้ตอบ',
    settingsSrc.includes('data-testid="active-ai-route"') && settingsSrc.includes('data-provider={provider}')
      && settingsSrc.includes("const provider: AIProvider = 'gemini'")
      && settingsSrc.includes('เส้นทางแชท (กำหนดตายตัว)')
      && !settingsSrc.includes('provider-key editor'));
  check('หน้าตั้งค่าแสดงสถานะ Whisper speech-to-text สำหรับ Notebook/Android และไม่เปิดช่อง provider key',
    settingsSrc.includes('Notebook / Android — ถอดเสียง Whisper')
      && settingsSrc.includes('Workers AI Whisper')
      && settingsSrc.includes('พิมพ์ข้อความแทนได้')
      && !/<input[^>]*(?:type=["']password["']|(?:name|id)=["'][^"']*(?:api.?key|credential))/i.test(settingsSrc));
  check('ป้ายใต้ฟองแชทบอกชื่อแผนกที่ตอบ', badgeSrc.includes('department?: string') && badgeSrc.includes('แผนก{department}'));
  check('เหตุผล Local-0.1 ที่ได้จาก SSE ถูกเก็บและแสดงใต้ป้ายคำตอบ',
    badgeSrc.includes('ai-src-fallback-reason') && badgeSrc.includes('เหตุผลที่ใช้ Local-0.1:')
      && read('../src/components/chat/aiSourceBadge.css').includes('.ai-src-fallback-reason')
      && read('../src/services/aiService.ts').includes('departmentNote: incoming.departmentNote')
      && read('../src/services/aiService.ts').includes('departmentName: incoming.departmentName')
      && read('../src/App.tsx').includes('aiNotice: meta.reason || meta.departmentNote'));
  check('ตารางแผนกถูกอ้างจากที่เดียวจริง (ไม่มีใครคัดลำดับชั้นไป hard-code ซ้ำ)', (() => {
    const dupes = [chatSrc, serverSrc].filter((src) => /'gemini',\s*'public-ai',\s*'offline-isan'/.test(src));
    return dupes.length === 0;
  })());

  // ===== 8) ตารางสรุปสำหรับ UI/health =====
  const summary = departmentSummary(FULL_CAPS);
  check('departmentSummary คืนครบทุกแผนก พร้อมแผน/ตัวหลัก/เหตุผลที่ข้าม/งบเวลา',
    summary.length === AI_DEPARTMENTS.length && summary.every((r) => r.plan.length > 0 && r.primary.length > 0 && r.budgetMs > 0 && hasThai(r.why)));
  check('departmentSummary ของ Express ที่ไม่มี Gemini key ใช้ Local-0.1 สำหรับ chat',
    departmentSummary({ workersAiReady: false }).filter((r) => r.id !== 'transcribe').every((r) => !r.plan.includes('gemini') && r.plan.includes('offline-isan')));
  check('departmentSummary บอกว่าแผนกไหนถามเครื่องก่อน', departmentSummary(FULL_CAPS).find((r) => r.id === 'shop')!.localFirst === true);

  // ---------- สรุป ----------
  console.log(`\n🧭 แผนก AI ของร้าน (แยกงานให้ AI ตัวที่เก่งจริงทำ): ${pass} passed, ${failures.length} failed\n`);
  if (failures.length) {
    for (const f of failures) console.log(`  ❌ ${f}`);
    console.log('');
    process.exit(1);
  }
  console.log('  ✅ ผ่านครบ — chat ใช้ Gemini server key → Local-0.1 fallback ในทั้ง Pages และ Express; Whisper speech-to-text สำหรับ Notebook/Android ยังคงเป็น route แยก\n');
  process.exit(0);
}

function aiTextOk(text: string): boolean {
  return text.includes('Gemini ตอบ');
}

main().catch((err) => {
  console.error('\nชุดเทสต์แผนก AI พังระหว่างรัน:', err);
  process.exit(1);
});
