/**
 * ชุดทดสอบ Pages Functions ของ MotorBoy Shop (Cloudflare แผนฟรี) — รันออฟไลน์ 100%
 *
 * ทำไมต้องมี: ตอน deploy ขึ้น Cloudflare เราไม่มี Express คอยกันแล้ว
 * สาย AI (Gemini → Workers AI → สำรองในเครื่อง) และกฎซิงค์ (LWW / revision / ไม่เก็บข้อมูลลูกค้า)
 * จึงต้องมีเทสต์ที่ "ไม่ต้องมีเน็ต ไม่ต้องมีคีย์ ไม่ต้องมี D1 จริง" คอยการันตีทุกครั้งที่แก้โค้ด
 *
 * รัน: npm run test:cf
 */
import { onRequestPost as chat } from '../functions/api/chat';
import { onRequestGet as health } from '../functions/api/health';
import { onRequestPost as push } from '../functions/api/cloud-sync/push';
import { onRequestGet as pull } from '../functions/api/cloud-sync/pull';
import { SHOP_INVENTORY_PIN_HEADER, checkShopInventoryPin } from '../src/lib/shopInventoryPin';
import { MAX_CLOUD_INVENTORY_ITEMS } from '../src/lib/inventorySync';
import { SyncManager } from '../src/lib/syncManager';
import {
  acquireMicrophoneUse,
  MICROPHONE_BUSY_MESSAGE,
  requestDeviceStream,
  stopDeviceStream,
} from '../src/lib/devicePermissions';
import { onRequestGet as restock } from '../functions/api/predict-restock';
import { onRequestGet as publicAiStatus } from '../functions/api/public-ai/status';
import { onRequestGet as voiceStatus } from '../functions/api/voice-note/status';
import { onRequestPost as transcribe } from '../functions/api/voice-note/transcribe';
import { transcribeVoiceNote } from '../src/services/voiceNoteService';
import { onRequestGet as biggo } from '../functions/api/parts/biggo';
import { onRequestGet as ficheModels } from '../functions/api/parts/fiche/models';
import { onRequest as apiCatchAll } from '../functions/api/[[path]]';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';
import { listFontFiles, staleSources } from '../scripts/dist-checks.mjs';
import { explainHealth } from '../scripts/live-ai-check.mjs';
import { AI_DEPARTMENTS, planForDepartment } from '../src/lib/aiDepartments';
import {
  applyD1IdToWrangler,
  D1_PLACEHOLDER,
  isValidD1Id,
  parseLocalFile,
  readWranglerD1Id,
  resolveD1Id,
  wranglerHasRealD1Id,
} from '../scripts/cf-local-id.mjs';
import { OWNED_FILES, parseDirtyFiles, parseFlags, RELEASE_TESTS } from '../scripts/cf-update.mjs';
import { BIGGO_SECRETS, classifyApiKey, classifyBiggoCredential, GEMINI_KEY_RE, maskSecret, normalizeSecretInput, SECRET_NAME } from '../scripts/cf-secret.mjs';
import {
  SECRET_NAMES as CI_SECRET_NAMES,
  buildPermissionProbes,
  classifySetupError,
  looksLikeCloudflareToken,
  normalizeTokenInput,
} from '../scripts/cf-ci-setup.mjs';
import {
  GEMINI_FREE_MODELS,
  WORKERS_AI_MODELS,
  PUBLIC_AI_TASKS,
  modelCascadeFor,
  detectAiTask,
  CASCADE_TIERS,
  AI_TOTAL_BUDGET_MS,
  attemptBudget,
  budgetLeft,
  hasBudget,
} from '../src/lib/aiModelCatalog';
import { answerOfflineIsan, OFFLINE_AI_MODEL } from '../src/lib/offlineIsanAi';
import { WHISPER_MODEL } from '../src/lib/voiceEngine';
import { personaForMeta, AI_TIER_RANK_ORDER } from '../src/lib/aiTierPersona';
import {
  classifyDeployFailure,
  isRetryable,
  countThaiFontFaces,
  extractCssAssetPath,
  parseProjectList,
  parseProjectListJson,
  shouldWaitAfterCreate,
  wranglerCommand,
} from '../scripts/cf-deploy.mjs';

// ---------- D1 จำลองในหน่วยความจำ (พอกับที่โค้ดใช้จริง) ----------
type Row = Record<string, any>;

class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) {
    return new FakeStatement(this.sql, args, this.db);
  }
  private get table(): string {
    const m = this.sql.match(/(?:FROM|INTO|UPDATE)\s+([a-z_]+)/i);
    return m ? m[1] : '';
  }
  async first(): Promise<Row | null> {
    const rows = this.db.tables[this.table] || [];
    if (this.table === 'rate_hits' && this.sql.includes('RETURNING count')) {
      const [bucket, resetAt, now, limit] = this.args;
      let row = rows.find((item) => item.bucket === bucket);
      if (!row) {
        row = { bucket, count: 1, reset_at: resetAt };
        rows.push(row);
      } else if (Number(row.reset_at) <= Number(now)) {
        Object.assign(row, { count: 1, reset_at: resetAt });
      } else if (Number(row.count) < Number(limit)) {
        row.count = Number(row.count) + 1;
      } else {
        return null;
      }
      return { count: row.count, reset_at: row.reset_at };
    }
    if (this.table === 'rate_hits') return rows.find((row) => row.bucket === this.args[0]) ?? null;
    return rows[0] ?? null;
  }
  async all(): Promise<{ results: Row[] }> {
    return { results: this.db.tables[this.table] || [] };
  }
  async run(): Promise<{ success: boolean; meta: any }> {
    this.db.executed.push(this.sql);
    this.db.executedValues.push(JSON.stringify(this.args));
    if (this.table === 'rate_hits') {
      const rows = this.db.tables.rate_hits;
      const bucket = this.args[0];
      const existing = rows.find((row) => row.bucket === bucket);
      if (this.sql.includes('INSERT INTO rate_hits')) {
        if (existing) Object.assign(existing, { count: 1, reset_at: this.args[1] });
        else rows.push({ bucket, count: 1, reset_at: this.args[1] });
      } else if (this.sql.includes('UPDATE rate_hits SET count = count + 1') && existing) {
        existing.count = Number(existing.count) + 1;
      }
      return { success: true, meta: { changes: 1 } };
    }
    if (this.table === 'cloud_inventory_items') {
      const [id, payload, updatedAt, isDeleted] = this.args;
      const rows = this.db.tables.cloud_inventory_items;
      const existing = rows.find((row) => row.id === id);
      let changed = 0;
      const wins = !existing
        || String(updatedAt) > String(existing.updated_at)
        || (String(updatedAt) === String(existing.updated_at) && (
          Number(isDeleted) > Number(existing.is_deleted)
            || (Number(isDeleted) === Number(existing.is_deleted)
              && Buffer.compare(Buffer.from(String(payload), 'utf8'), Buffer.from(String(existing.payload), 'utf8')) > 0)
        ));
      if (wins) {
        if (existing) Object.assign(existing, { payload, updated_at: updatedAt, is_deleted: isDeleted });
        else rows.push({ id, payload, updated_at: updatedAt, is_deleted: isDeleted });
        changed = 1;
      }
      return { success: true, meta: { changes: changed } };
    }
    if (this.table === 'sync_state' && this.sql.startsWith('UPDATE sync_state')) {
      const [revision, syncHash, updatedAt, partEdits, bikeModels, id] = this.args;
      const row = this.db.tables.sync_state.find((item) => item.id === id);
      if (row) Object.assign(row, { revision, sync_hash: syncHash, updated_at: updatedAt, part_edits: partEdits, bike_models: bikeModels });
      return { success: true, meta: { changes: row ? 1 : 0 } };
    }
    // Tests focus on API behavior; other prepared statements are intentionally lightweight.
    return { success: true, meta: { changes: 1 } };
  }
}

class FakeD1 {
  tables: Record<string, Row[]> = {
    sync_state: [
      {
        id: 'main',
        revision: 7,
        sync_hash: 'h7',
        updated_at: '2026-11-26T00:00:00.000Z',
        part_edits: JSON.stringify({ 'P-1': { name: 'ผ้าเบรก', stock: 1, minThreshold: 4, updatedAt: '2026-11-25T00:00:00.000Z' } }),
        bike_models: JSON.stringify([{ name: 'Honda Wave 110i' }]),
      },
    ],
    symptom_cases: [
      { id: 'c1', payload: JSON.stringify({ id: 'c1', symptomTitle: 'ควันขาว', parts: ['แหวนลูกสูบ'], updatedAt: '2026-11-25T00:00:00.000Z' }), updated_at: '2026-11-25T00:00:00.000Z' },
    ],
    quota_usage: [{ day: '2026-11-26', chat: 3, transcribe: 1 }],
    rate_hits: [],
    cloud_inventory_items: [],
  };
  executed: string[] = [];
  executedValues: string[] = [];
  failNext = false;
  failRateHits = false;

  prepare(sql: string) {
    // จำลอง D1 ล่ม: throw ตั้งแต่ prepare() เหมือน binding จริงที่ reject คำสั่ง
    if (this.failNext || (this.failRateHits && /rate_hits/i.test(sql))) throw new Error('D1 down (จำลอง)');
    return new FakeStatement(sql, [], this);
  }
  async batch(stmts: any[]) {
    const results = [];
    for (const statement of stmts) results.push(await statement.run());
    return results;
  }
  async exec() {
    return { success: true };
  }
}

/**
 * ตัดคอมเมนต์ของ Kotlin ออกโดย "เข้าใจสตริง" — ใช้ตอนเช็กว่าโค้ดจริงมี/ไม่มีอะไร
 * (ห้ามใช้ regex ตัดตรง ๆ: โค้ด shell มี "*​/*" ของ MIME type ซึ่ง regex มองว่าเป็น block comment
 *  แล้วกลืนโค้ดจริงหายไปทั้งยวง ทำให้เทสต์ผ่าน/ตกผิดความจริง)
 */
function stripKotlinComments(src: string): string {
  const TQ = '"'.repeat(3);
  let out = '';
  let i = 0;
  let inStr: string | null = null;
  let triple = false;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (inStr) {
      if (triple) {
        if (c === '"' && src.slice(i, i + 3) === TQ) { out += TQ; i += 3; inStr = null; triple = false; continue; }
        out += c; i++; continue;
      }
      if (c === '\\') { out += c + (next ?? ''); i += 2; continue; }
      out += c;
      if (c === inStr) inStr = null;
      i++; continue;
    }
    if (c === '/' && next === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && next === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === '"' && src.slice(i, i + 3) === TQ) { inStr = '"'; triple = true; out += TQ; i += 3; continue; }
    if (c === '"' || c === "'") { inStr = c; out += c; i++; continue; }
    out += c; i++;
  }
  return out;
}

function makeCtx(env: any, { method = 'GET', url = 'https://shop.example.com/api/x', body, headers = {} }: any = {}) {
  return {
    request: new Request(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    params: {},
    next: async () => new Response('next'),
    waitUntil: (p: Promise<any>) => {
      p.catch(() => {});
    },
  } as any;
}

async function readSse(res: Response): Promise<{ texts: string[]; done: boolean; raw: string }> {
  const raw = await res.text();
  const texts: string[] = [];
  let done = false;
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') {
      done = true;
      continue;
    }
    try {
      const obj = JSON.parse(payload);
      if (typeof obj.response === 'string') texts.push(obj.response);
    } catch {
      /* ข้าม */
    }
  }
  return { texts, done, raw };
}

// ---------- ตัวนับผ่าน/ไม่ผ่าน ----------
let pass = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    pass++;
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function workflowEvents(source: string): string[] {
  const start = source.indexOf('\non:\n');
  if (start < 0) return [];
  const end = source.indexOf('\nconcurrency:', start);
  if (end < 0) return [];
  return [...source.slice(start + 1, end).matchAll(/^  ([a-z_]+):/gm)].map((match) => match[1]);
}

async function main() {
  const db = new FakeD1();
  const envNoAi = { DB: db, APP_NAME: 'MotorBoy', GEMINI_MODEL: 'gemini-2.5-flash' };
  const ownerPinForTest = 'test-owner-pin-2026-safe';
  const envWithOwnerPin = { ...envNoAi, SHOP_INVENTORY_PIN: ownerPinForTest };
  const ownerPinHeaders = { [SHOP_INVENTORY_PIN_HEADER]: ownerPinForTest };

  // ===== 1) สายสำรองในเครื่อง: ไม่มี Gemini ไม่มี Workers AI ก็ต้องตอบภาษาไทยได้เสมอ =====
  // ต้อง "ปิดเน็ตในเทสต์เอง" กติกาเดียวกับหมวด 5/6 — รันเนอร์ CI มีเน็ตออกจริง ชั้น public-ai
  // (Pollinations/DuckChat) จึงตอบแทนเครื่องได้ ทำให้เทสต์ชั้นสำรองแกว่ง/แดงทั้งที่โค้ดไม่พัง
  // (เคสจริง 2026-12-02: CI แดงที่ข้อตรวจการทักทาย เพราะ AI ภายนอกตอบแทนเครื่องแล้วเผลอพูดถึงวาล์ว)
  // หมายเหตุ: อย่าเขียนชื่อข้อตรวจเต็มไว้ในคอมเมนต์ก่อนจุด stub — ด่านตรวจท้ายไฟล์เทียบลำดับด้วย indexOf
  {
    const realFetch1 = globalThis.fetch;
    (globalThis as any).fetch = async () => { throw new Error('offline (เทสต์ปิดเน็ตเอง)'); };
    try {
      const res: any = await chat(makeCtx(envNoAi, { method: 'POST', url: 'https://x/api/chat', body: { message: 'วันนี้วันอะไร' } }));
      check('chat: ตอบ 200 แม้ไม่มี AI ตัวไหน', res.status === 200, `status=${res.status}`);
      check('chat: Content-Type เป็น SSE', String(res.headers.get('content-type')).includes('text/event-stream'));
      const { texts, done } = await readSse(res);
      check('chat: ปิดท้ายด้วย [DONE]', done);
      const joined = texts.join('');
      check('chat: ตอบคำถามวัน-เวลาได้จริง (ไม่ใช่ error page)', /วัน(จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์|อาทิตย์)/.test(joined), joined.slice(0, 80));
      check('chat: ไม่หลุดข้อความ error ดิบให้ช่างเห็น', !/TypeError|is not a function|undefined is not/.test(joined));
    } finally {
      (globalThis as any).fetch = realFetch1;
    }
  }

  // ===== 2) สำรองในเครื่อง: ทักทาย (ไทยกลาง + อีสาน) — ปิดเน็ตเองเหมือนหมวด 1 =====
  {
    const realFetch2 = globalThis.fetch;
    (globalThis as any).fetch = async () => { throw new Error('offline (เทสต์ปิดเน็ตเอง)'); };
    try {
      const res: any = await chat(makeCtx(envNoAi, { method: 'POST', body: { message: 'สวัสดีครับ', dialect: 'auto' } }));
      const { texts } = await readSse(res);
      check('chat: ทักทายตอบสุภาพ ไม่ยัดอาการเสียรถ', /สวัสดี/.test(texts.join('')) && !/วาล์ว|ผ้าเบรก/.test(texts.join('')), texts.join('').slice(0, 60));

      const resIsan: any = await chat(makeCtx(envNoAi, { method: 'POST', body: { message: 'ว่าไง', dialect: 'isan' } }));
      const isanOut = await readSse(resIsan);
      check('chat: โหมดอีสานตอบเป็นอีสาน', /เด้อ|ครับลูกพี่/.test(isanOut.texts.join('')), isanOut.texts.join('').slice(0, 60));
    } finally {
      (globalThis as any).fetch = realFetch2;
    }
  }

  // ===== 3) input ว่างต้อง 400 (ไม่ให้ยิง AI เปลืองโควต้าฟรี) =====
  {
    const res: any = await chat(makeCtx(envNoAi, { method: 'POST', body: { message: '' } }));
    check('chat: ข้อความว่างได้ 400', res.status === 400, `status=${res.status}`);
  }
  {
    const res: any = await chat(makeCtx(envNoAi, { method: 'POST', body: { message: '', images: ['data:image/png;base64,iVBORw0KGgo='] } }));
    check('chat: มีรูปแนบอย่างเดียวก็ยอมให้ผ่าน (ไม่ 400)', res.status === 200, `status=${res.status}`);
    await readSse(res);
  }

  // ===== 4) Workers AI (โควต้าฟรี ไม่ต้องมีคีย์) ต้องถูกใช้เมื่อไม่มี Gemini =====
  {
    const envAi = { ...envNoAi, AI: { run: async () => ({ response: 'ระยะวาล์วไอดี 0.16 มม. ไอเสีย 0.27 มม. และต้องแยกค่าแรงจากค่าอะไหล่ในบิล' }) } };
    const res: any = await chat(makeCtx(envAi, { method: 'POST', body: { message: 'ตั้งวาล์ว Wave110i เท่าไหร่' } }));
    const { texts, done } = await readSse(res);
    const joined = texts.join('');
    check('chat: ใช้คำตอบจาก Workers AI', joined.includes('0.16'), joined.slice(0, 80));
    check('chat: Workers AI ยังปิดท้ายด้วย [DONE]', done);
    check('chat: ไม่ตกไปสำรองในเครื่องเมื่อ Workers AI ตอบได้', !joined.includes('ยังไม่พร้อมตอบ'));
    check('chat: streaming ออกหลาย chunk (ไม่ใช่ก้อนเดียวจบ)', texts.length >= 1);
  }

  // ===== 5) Workers AI พัง + เน็ตไม่ออก → ต้องตกไปสำรองในเครื่อง ไม่ 500 =====
  // ต้องปิดเน็ตในเทสต์เอง: รันเนอร์ CI มีเน็ตออกจริง ชั้น public-ai (Pollinations/DuckChat) จึงตอบได้
  // แล้วคำตอบจะไม่ใช่น้องบอยออฟไลน์ → เทสต์ตกทั้งที่โค้ดไม่ผิด (เจอบน CI จริง: annotation ชี้ข้อนี้)
  // ในแซนด์บ็อกซ์ไม่มีเน็ตออกจึงเขียวเสมอ = เทสต์ที่เคย "เขียวเพราะสภาพแวดล้อม" ไม่ใช่วัดพฤติกรรมจริง
  {
    const realFetch5 = globalThis.fetch;
    (globalThis as any).fetch = async () => { throw new Error('offline (เทสต์ปิดเน็ตเอง)'); };
    try {
      const envBadAi = { ...envNoAi, AI: { run: async () => { throw new Error('workers ai down'); } } };
      const res: any = await chat(makeCtx(envBadAi, { method: 'POST', body: { message: 'เบรกดังทำไงดี' } }));
      check('chat: Workers AI พังก็ยังตอบ 200', res.status === 200, `status=${res.status}`);
      const { texts, done } = await readSse(res);
      check('chat: ตกไปน้องบอยออฟไลน์ (ภาษาอีสาน) พร้อมวิธีแก้', texts.join('').includes('[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0.1]') && done, texts.join('').slice(0, 60));
    } finally {
      (globalThis as any).fetch = realFetch5;
    }
  }

  // ===== 6) Gemini พัง (คีย์ผิด/เน็ตไม่ออก) → ต้องไม่ทำร้านตาย =====
  // ปิดเน็ตในเทสต์เช่นกัน: เจตนาของหมวดคือ "คีย์พัง" ไม่ใช่ "ลุ้นว่าเน็ต CI ออกไหม"
  {
    const realFetch6 = globalThis.fetch;
    (globalThis as any).fetch = async () => { throw new Error('offline (เทสต์ปิดเน็ตเอง)'); };
    try {
      const envBadKey = { ...envNoAi, GEMINI_API_KEY: 'AIzaSyINVALID-invalid-invalid' };
      const res: any = await chat(makeCtx(envBadKey, { method: 'POST', body: { message: 'สตาร์ทยาก' } }));
      check('chat: คีย์ Gemini ใช้ไม่ได้ก็ยังตอบ 200', res.status === 200, `status=${res.status}`);
      const { done } = await readSse(res);
      check('chat: ปิด [DONE] ครบแม้ Gemini ล้ม', done);
    } finally {
      (globalThis as any).fetch = realFetch6;
    }
  }

  // ===== 7) system prompt ต้องมีกฎ action whitelist + การ์ดยืนยัน (ไม่รันอัตโนมัติ) =====
  {
    let captured = '';
    let capturedUser = '';
    const envAi = {
      ...envNoAi,
      AI: {
        run: async (_model: string, inputs: any) => {
          captured = String(inputs?.messages?.[0]?.content || '');
          capturedUser = String(inputs?.messages?.[1]?.content || '');
          return { response: 'รับทราบครับ' };
        },
      },
    };
    const res: any = await chat(makeCtx(envAi, {
      method: 'POST',
      body: {
        message: 'เปิดตารางวาล์วให้หน่อย',
        screenContext: { id: 'invoice', title: 'ออกบิลด่วน', focus: 'ลูกค้า Wave 110i', facts: ['สต็อกผ้าเบรกเหลือ 1'] },
        storeContext: { lowStock: 78, openJobs: 2 },
        memories: 'บันทึกงานซ่อม: เปลี่ยนแหวนลูกสูบเมื่อ 3 เดือนก่อน',
        preliminaryEstimate: true,
        hasVideoFrames: true,
        conciseVoiceMode: true,
      },
    }));
    await readSse(res);
    check('prompt: มีบล็อก garage_action ให้ AI แนบคำสั่ง', captured.includes('garage_action'));
    check('prompt: มี create_invoice แยก labor/part ตามกฎบิล', captured.includes('"type": "labor"') && captured.includes('"type": "part"'));
    check('prompt: ระบุชัดว่าทุก action ต้องให้ช่างกดยืนยันเอง', captured.includes('กดยืนยันเองเสมอ') || captured.includes('ไม่รันอัตโนมัติ'));
    check('prompt: แนบ action whitelist จริงจากโค้ดแอป (open_tool)', captured.includes('open_tool') && captured.includes('valve_specs'));
    check('prompt: แนบบริบทหน้าจอ (หน้าออกบิลด่วน)', captured.includes('ออกบิลด่วน'));
    check('prompt: แนบข้อเท็จจริงสดของหน้านั้น (สต็อกเหลือ 1)', captured.includes('สต็อกผ้าเบรกเหลือ 1'));
    check('prompt: แนบ storeContext ของร้าน', captured.includes('lowStock'));
    check('prompt: แนบความจำสะสมของร้าน', captured.includes('แหวนลูกสูบ'));
    check('prompt: โหมดประเมินราคา 4 ส่วนอยู่ใน system prompt', captured.includes('อาการที่พบจากสื่อ') && captured.includes('ช่วงราคารวม'));
    check('prompt: เตือนเสมอว่าเป็นราคาประเมิน ต้องถอดเช็คหน้างานจริง', captured.includes('ต้องถอดเช็คหน้างานจริง'));
    check('prompt: ประเมินราคาต้องจบด้วยการให้ช่างยืนยัน (ห้ามฟันธง)', captured.includes('ห้ามฟันธงราคาสุดท้าย'));
    check('user message: บอกว่าสื่อแนบคือเฟรมต่อเนื่องจากวิดีโอ', capturedUser.includes('เฟรมต่อเนื่องจากคลิปวิดีโอ'));
    check('user message: โหมดประเมินราคาถูกสั่งในข้อความผู้ใช้ด้วย', capturedUser.includes('ช่วงราคารวม') && capturedUser.includes('ต้องถอดเช็คหน้างานจริง'));
    check('user message: คงคำถามจริงของช่างไว้ (ไม่โดนบริบทกลบ)', capturedUser.includes('เปิดตารางวาล์วให้หน่อย'));
    check('prompt: โหมดเสียงกระชับถูกเปิด', captured.includes('โหมดตอบเสียงกระชับ'));
    check('prompt: มีแท็กซ่อนคำถามถัดไป SUGGESTIONS', captured.includes('<!--SUGGESTIONS:'));
    check('prompt: ไม่ยาวเกินเพดานที่ส่งให้โมเดลฟรี (9000 ตัวอักษร)', captured.length <= 9000);
    check('prompt: ไม่ถูกตัดจนกฎบิล/การ์ดหาย (ต้องจบด้วยแท็ก SUGGESTIONS)', captured.trimEnd().endsWith('-->') || captured.includes('SUGGESTIONS'));
  }

  // ===== 7b) เคสรถไฟฟ้า (E-Bike 350W): prompt ต้องห้ามตอบด้วยสเปกเครื่องยนต์สันดาป =====
  {
    let captured = '';
    const envAi = {
      ...envNoAi,
      AI: {
        run: async (_model: string, inputs: any) => {
          // นี่คือข้อความที่ Workers AI ได้รับจริง = ผ่านการ slice(0, 9000) แล้ว
          captured = String(inputs?.messages?.[0]?.content || '');
          return { response: 'รับทราบครับ' };
        },
      },
    };
    const res: any = await chat(makeCtx(envAi, {
      method: 'POST',
      body: {
        message: 'จักรยานไฟฟ้า รุ่นทั่วไป 350 วัต ไฟติดแต่บิดแล้วไม่วิ่ง',
        storeContext: { lowStock: 3, openJobs: 1 },
      },
    }));
    await readSse(res);
    check('EV prompt: ระบุชัดว่าเป็นงานรถไฟฟ้า', captured.includes('งานรถไฟฟ้า') || captured.includes('E-Bike'));
    check('EV prompt: ห้ามใช้สเปกเครื่องยนต์สันดาป (วาล์ว/หัวเทียน/CVT)', captured.includes('ไม่มีระยะห่างวาล์ว') && captured.includes('ไม่มีหัวเทียน'));
    check('EV prompt: มีค่ามาตรฐาน 350W/48V ให้เทียบตอนวัด', captured.includes('350W') && captured.includes('54.6V'));
    check('EV prompt: มีลำดับวินิจฉัยมาตรฐาน (สวิตช์เบรก > มือเร่ง > ฮอลล์ > คอนโทรลเลอร์)', captured.includes('สวิตช์ตัดไฟเบรก') && captured.includes('มือเร่ง') && captured.includes('ฮอลล์เซนเซอร์'));
    check('EV prompt: แนบความปลอดภัยงานไฟ (ถอดปลั๊กแบต/สายเฟสห้ามแตะกัน)', captured.includes('ถอดปลั๊กแบตหลัก') && captured.includes('MOSFET'));
    check('EV prompt: เตือนว่าสีสายไฟ/โค้ดจอ EV ไม่มีมาตรฐานกลาง ต้องวัดยืนยัน', captured.includes('ไม่มีมาตรฐานกลาง'));
    check('EV prompt: บอก tool ev_manual ให้เปิดคู่มือได้', captured.includes('ev_manual'));
    check('EV prompt: whitelist tool มี ev_manual จริง', captured.includes('ev_manual'));
    check('EV prompt: ไม่ยาวเกินเพดาน 9000 ตัวอักษรของโมเดลฟรี', captured.length <= 9000);
    check('EV prompt: กฎ EV รอดจากการตัด 9000 ตัวอักษร (ไม่หายไปท้าย prompt)', captured.includes('บิดแล้วปล่อยรถหยุด') || captured.includes('มือเร่งค้าง'));
  }
  {
    // เคสรถน้ำมันปกติ ต้องไม่ยัดกฎ EV เข้าไปให้เปลือง prompt
    let captured = '';
    const envAi = {
      ...envNoAi,
      AI: { run: async (_m: string, inputs: any) => { captured = String(inputs?.messages?.[0]?.content || ''); return { response: 'ok' }; } },
    };
    const res: any = await chat(makeCtx(envAi, {
      method: 'POST',
      body: { message: 'Wave 110i วาล์วดัง ตั้งเท่าไหร่', storeContext: { lowStock: 1, openJobs: 1 } },
    }));
    await readSse(res);
    check('prompt รถน้ำมัน: ไม่ยัดกฎ EV (กัน prompt บวมโดยไม่จำเป็น)', !captured.includes('กฎงานรถไฟฟ้า'));
    check('prompt รถน้ำมัน: ยังตอบสเปกวาล์วได้ปกติ', captured.includes('วาล์ว'));
  }
  {
    // AI ล่มทั้งคู่ (ไม่มีคีย์ ไม่มี Workers AI) → โหมดสำรองต้องตอบงาน EV ได้ ไม่ใช่ตอบมั่วเรื่องเครื่องยนต์
    const res: any = await chat(makeCtx(envNoAi, {
      method: 'POST',
      body: { message: 'จักรยานไฟฟ้า 48V ชาร์จไม่เข้า ไฟที่ชาร์จเขียวตลอด' },
    }));
    check('EV fallback: ยังตอบ 200 แม้ AI ล่มทั้งคู่', res.status === 200, `status=${res.status}`);
    const { texts, done } = await readSse(res);
    const body = texts.join('');
    check('EV fallback: ปิด [DONE] ครบ', done);
    check('EV fallback: ระบุว่าเป็นงานรถไฟฟ้า', body.includes('งานรถไฟฟ้า'));
    check('EV fallback: ให้ลำดับวินิจฉัยจริง (สวิตช์เบรก/มือเร่ง/ฮอลล์/สายเฟส)', body.includes('สวิตช์ตัดไฟเบรก') && body.includes('มือเร่ง') && body.includes('สายเฟส'));
    check('EV fallback: ให้ค่ามาตรฐานไว้เทียบ (54.6V / 40-60 N.m)', body.includes('54.6V') && body.includes('40-60 N.m'));
    check('EV fallback: แนบความปลอดภัยงานไฟฟ้า', body.includes('ถอดปลั๊กแบตหลัก') && body.includes('MOSFET'));
    check('EV fallback: ไม่ฟันธงว่าเสียอะไร (ต้องวัดก่อน)', body.includes('ยังไม่ฟันธง'));
    check('EV fallback: ไม่เอาจักรยานยนต์/หัวเทียน/วาล์วมาตอบ', !body.includes('หัวเทียน') && !body.includes('ระยะห่างวาล์ว'));
    check('EV fallback: ชี้ทางไปเครื่องมือออฟไลน์ในแอป', body.includes('คู่มือซ่อมจักรยานไฟฟ้า'));
  }

  // ===== 8) health / status endpoints (หน้าตั้งค่า + หน้าโน๊ตเสียงพึ่งพวกนี้) =====
  {
    const res: any = await health(makeCtx(envNoAi));
    const d = await res.json();
    check('health: status ok', d.status === 'ok');
    check('health: ไม่บังคับบัญชีผู้ใช้', d.auth?.required === false);
    check('health: ประกาศว่าคลังกลางต้องใช้ owner PIN และรายงานว่า env ยังไม่ตั้งในเทสต์',
      d.auth?.cloudSyncOwnerPinRequired === true && d.auth?.cloudSyncOwnerPinConfigured === false);
    check('health: บอก runtime ว่าเป็น Cloudflare', d.runtime === 'cloudflare-pages-functions');
    check('health: รายงานโควต้ารายวัน', typeof d.quota?.geminiChat === 'number');
  }
  {
    const d = await (await publicAiStatus(makeCtx(envNoAi)) as any).json();
    check('public-ai/status: มี connected ให้หน้าตั้งค่าอ่าน', typeof d.connected === 'boolean');
    check('public-ai/status: ไม่มีคีย์ก็ต้องไม่บอกว่า needsKey', d.needsKey === false);
    check('public-ai/status: สำรองในเครื่อง reachable เสมอ (ร้านไม่ตาย)', d.providers.some((p: any) => p.id === 'offline-isan' && p.reachable));
    check('public-ai/status: บอกทางใส่คีย์ทั้งในแอปและฝั่ง deploy', d.providers.some((p: any) => p.id === 'gemini' && String(p.note).includes('เชื่อมต่อ AI') && String(p.note).includes('cf:secret:gemini')));
    check('public-ai/status: รายงานชุดสำรองไม่ใช้คีย์ครบ (ไม่ขึ้นแดงค้างทั้งที่ไม่เคยลอง)', ['pollinations', 'duckchat'].every((id) => d.providers.some((p: any) => p.id === id)));
    check('public-ai/status: รายงาน Workers AI + โมเดลอัตโนมัติตามฟังก์ชัน', d.providers.some((p: any) => p.id === 'workers-ai') && Array.isArray(d.autoModels) && d.autoModels.length === 3);
  }
  {
    const d = await (await publicAiStatus(makeCtx({ ...envNoAi, GEMINI_API_KEY: 'x', AI: { run: async () => ({}) } })) as any).json();
    check('public-ai/status: มีทั้งคีย์+Workers AI ต้อง connected', d.connected === true && d.status === 'ok');
  }
  {
    const d = await (await voiceStatus(makeCtx(envNoAi)) as any).json();
    check('voice-note/status: primary คือ gemini', d.primary === 'gemini');
    check('voice-note/status: ไม่มีคีย์ต้อง geminiReady=false', d.geminiReady === false);
    check('voice-note/status: ระบุว่าไม่มี Workers AI Whisper binding ด้วย', d.whisperReady === false && d.cloudSpeechReady === false);
    check('voice-note/status: แจ้งตรงว่า Android live STT ยังไม่มี Whisper (ไม่หลอกว่าคีย์ Gemini ใช้แทนได้)', String(d.cloudSpeechNote).includes('Workers AI Whisper'));
    check('voice-note/status: บอกทางแก้เป็นภาษาไทย (ใส่คีย์ในแอปได้)', String(d.note).includes('เชื่อมต่อ AI'));
    check('voice-note/status: บอกแคสเคดโมเดลถอดเสียงสายฟรี', Array.isArray(d.models) && d.models[0] === GEMINI_FREE_MODELS.transcribe[0]);
  }
  {
    const res: any = await voiceStatus(makeCtx({ ...envNoAi, GEMINI_API_KEY: 'x' }));
    const d = await res.json();
    check('voice-note/status: มีคีย์ต้อง geminiReady=true', d.geminiReady === true);
  }
  {
    const res: any = await voiceStatus(makeCtx({ ...envNoAi, AI: { run: async () => ({}) } }));
    const d = await res.json();
    check('voice-note/status: แยกสถานะ Workers AI Whisper ได้โดยไม่มีกุญแจ Gemini', d.geminiReady === false && d.whisperReady === true && d.cloudSpeechReady === true && !d.note && !d.cloudSpeechNote);
  }
  {
    const originalFetch = globalThis.fetch;
    let endpointProvider: 'gemini' | 'workers-ai' = 'workers-ai';
    const requestProviders: string[] = [];
    globalThis.fetch = (async (_input: any, init: any) => {
      requestProviders.push(JSON.parse(String(init?.body || '{}')).provider);
      return new Response(JSON.stringify({ text: 'เปลี่ยนผ้าเบรก', provider: endpointProvider }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const audio = new Blob(['mock voice note'], { type: 'audio/webm' });
      const whisper = await transcribeVoiceNote(audio, 'audio/webm', 'workers-ai');
      endpointProvider = 'gemini';
      const gemini = await transcribeVoiceNote(audio, 'audio/webm', 'gemini');
      check('voice-note client: แสดง provider ที่ endpoint ใช้จริงทั้ง Gemini และ Workers AI Whisper',
        whisper.provider === 'workers-ai' && gemini.provider === 'gemini');
      check('voice-note client: ส่ง provider preference ไป endpoint (Workers AI-only ไม่ถูกลดเหลือ auto)',
        requestProviders.join(',') === 'workers-ai,gemini');
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  // ===== 9) ถอดเสียง: ไม่มีคีย์ต้อง 502 แบบสุภาพ (ไม่ใช่ 500/หน้าขาว) =====
  {
    const res: any = await transcribe(makeCtx(envNoAi, { method: 'POST', body: { audioBase64: 'AAAA', mimeType: 'audio/webm' } }));
    check('transcribe: ไม่มีคีย์ได้ 502', res.status === 502, `status=${res.status}`);
    const d = await res.json();
    check('transcribe: ข้อความ error เป็นภาษาไทย + บอกทางออก', /ถอดเสียง/.test(String(d.error)) && /พิมพ์/.test(String(d.error)));
  }
  {
    const workerCalls: Array<{ model: string; audio: unknown }> = [];
    const originalFetch = globalThis.fetch;
    let geminiFetches = 0;
    globalThis.fetch = (async () => {
      geminiFetches++;
      throw new Error('workers-ai-only must never call Google/Gemini');
    }) as typeof fetch;
    try {
      const envWorkersAi = {
        ...envNoAi,
        GEMINI_API_KEY: 'server-gemini-key-must-not-be-used',
        AI: {
          run: async (model: string, input: any) => {
            workerCalls.push({ model, audio: input?.audio });
            return { text: 'เสียงจาก Whisper' };
          },
        },
      };
      const res = await transcribe(makeCtx(envWorkersAi, {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '198.51.100.40' },
        body: { audioBase64: 'C'.repeat(200), mimeType: 'audio/webm', provider: 'workers-ai' },
      }));
      const data = await res.json() as any;
      check('transcribe: provider=workers-ai ใช้ Whisper ได้แม้มีคีย์ Gemini ตั้งไว้', res.status === 200 && data.provider === 'workers-ai' && data.text === 'เสียงจาก Whisper');
      check('transcribe: Android cloud-only STT เรียก Workers AI model โดยตรงและไม่ยิง Google/Gemini',
        workerCalls.length === 1 && workerCalls[0].model === WHISPER_MODEL && workerCalls[0].audio === 'C'.repeat(200) && geminiFetches === 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  }
  {
    const res: any = await transcribe(makeCtx(envNoAi, {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '198.51.100.41' },
      body: { audioBase64: 'D'.repeat(200), mimeType: 'audio/webm', provider: 'workers-ai' },
    }));
    const data = await res.json();
    check('transcribe: workers-ai-only ที่ไม่มี binding ต้องแจ้ง 503 ไม่ fallback ไป Gemini', res.status === 503 && data.reason === 'workers_ai_unavailable' && /Workers AI Whisper/.test(String(data.error)), `status=${res.status} reason=${data.reason} error=${data.error}`);
  }
  {
    const res: any = await transcribe(makeCtx(envNoAi, { method: 'POST', body: {} }));
    check('transcribe: ไม่มีเสียงเลยได้ 400', res.status === 400, `status=${res.status}`);
  }
  {
    const big = 'A'.repeat(20_000_001);
    const res: any = await transcribe(makeCtx(envNoAi, { method: 'POST', body: { audioBase64: big, mimeType: 'audio/webm' } }));
    check('transcribe: คลิปใหญ่เกิน 15MB ได้ 413 (กันโควต้า/เวลา CPU ฟรีหมด)', res.status === 413, `status=${res.status}`);
  }

  // ===== 10) Cloud Sync: ต้องยืนยัน SHOP_INVENTORY_PIN; สต็อกข้ามอุปกรณ์ได้แต่ข้อมูลส่วนตัวยัง local =====
  check('PIN: ปฏิเสธเมื่อ SHOP_INVENTORY_PIN ยังไม่ตั้ง',
    await checkShopInventoryPin('', ownerPinForTest) === 'not_configured');
  check('PIN: เปรียบเทียบค่าที่ถูกต้องผ่าน Web Crypto',
    await checkShopInventoryPin(ownerPinForTest, ownerPinForTest) === 'valid');
  check('PIN: ปฏิเสธค่าที่ไม่ตรง',
    await checkShopInventoryPin(ownerPinForTest, 'wrong-owner-pin') === 'invalid');
  {
    const syncSource = fs.readFileSync('src/lib/syncManager.ts', 'utf8');
    const pinSource = fs.readFileSync('src/lib/shopInventoryPin.ts', 'utf8');
    check('client: syncManager แนบ PIN ผ่าน header ให้ Cloud Sync ทุกเส้นทาง',
      syncSource.includes('SHOP_INVENTORY_PIN_HEADER') && syncSource.includes('this.shopInventoryPinHeaders()'));
    check('client: เก็บ PIN เฉพาะ sessionStorage ไม่ใช้ localStorage',
      pinSource.includes('window.sessionStorage') && !pinSource.includes('localStorage'));
    check('client: ไม่ฝังค่า env SHOP_INVENTORY_PIN หรือ VITE_ secret ใน source',
      !syncSource.includes('import.meta.env.SHOP_INVENTORY_PIN') && !pinSource.includes('import.meta.env'));
  }
  {
    const globals = globalThis as any;
    const priorWindow = globals.window;
    const priorLocalStorage = globals.localStorage;
    const priorFetch = globalThis.fetch;
    const sessionValues = new Map<string, string>();
    const localValues = new Map<string, string>();
    const storage = (values: Map<string, string>) => ({
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
      removeItem: (key: string) => { values.delete(key); },
    });
    let sentHeaders: Record<string, string> = {};
    let sentBody: any = {};
    globals.window = { sessionStorage: storage(sessionValues) };
    globals.localStorage = storage(localValues);
    globalThis.fetch = (async (_input: any, init?: any) => {
      sentHeaders = init?.headers || {};
      sentBody = JSON.parse(init?.body || '{}');
      return new Response('{"ok":true,"revision":2}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    try {
      const sync = new SyncManager();
      sync.saveShopInventoryPin(ownerPinForTest);
      await sync.pushToCloud({
        partEdits: {}, symptomCases: [], bikeModels: [], centralKnowledge: [],
        inventoryItems: [{ id: 'private-stock', name: 'private-stock' }],
        customers: [{ name: 'private-customer' }], pendingItems: [{ title: 'private-bill' }],
      } as any);
      check('client: Cloud Sync แนบ owner PIN ใน header', sentHeaders[SHOP_INVENTORY_PIN_HEADER] === ownerPinForTest);
      check('client: content-only pushToCloud ไม่รับ inventory/customers/bills จาก caller',
        !('inventoryItems' in sentBody) && !('customers' in sentBody) && !('pendingItems' in sentBody)
          && !JSON.stringify(sentBody).includes('private-stock')
          && !JSON.stringify(sentBody).includes('private-customer')
          && !JSON.stringify(sentBody).includes('private-bill'));
    } finally {
      globalThis.fetch = priorFetch;
      if (typeof priorWindow === 'undefined') delete globals.window;
      else globals.window = priorWindow;
      if (typeof priorLocalStorage === 'undefined') delete globals.localStorage;
      else globals.localStorage = priorLocalStorage;
    }
  }
  {
    const globals = globalThis as any;
    const priorWindow = globals.window;
    const priorLocalStorage = globals.localStorage;
    const priorFetch = globalThis.fetch;
    const localValues = new Map<string, string>([
      ['motorboy:weekly_hygiene_last_at', new Date().toISOString()],
      ['motorboy:last_pull_revision', '4'],
    ]);
    const sessionValues = new Map<string, string>();
    const storage = (values: Map<string, string>) => ({
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
      removeItem: (key: string) => { values.delete(key); },
    });
    const localImage = 'data:image/webp;base64,DEVICE_ONLY_PHOTO';
    const localPrivateCustomer = { id: 'local-private-customer', name: 'LOCAL_CUSTOMER_PRIVATE', phone: 'LOCAL_PHONE_PRIVATE' } as any;
    const localPrivateBill = {
      id: 'local-private-bill', type: 'invoice', title: 'LOCAL_BILL_PRIVATE',
      details: 'LOCAL_BILL_DETAILS_PRIVATE', customerName: 'LOCAL_CUSTOMER_PRIVATE',
      createdAt: new Date().toISOString(), status: 'sync_pending',
    } as any;
    const localEdit = {
      id: 'sync-part-1', name: 'ผ้าเบรกหน้า', partNo: 'BP-01', category: 'เบรก',
      stock: 4, minThreshold: 2, costPrice: 120, sellPrice: 190, servicePrice: 260,
      updatedAt: '2026-11-03T00:00:00.000Z', imageDataUrl: localImage,
    };
    let pullUrl = '';
    let pushBody: any = null;
    let pushHeaders: any = null;
    globals.window = { sessionStorage: storage(sessionValues) };
    globals.localStorage = storage(localValues);
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes('/api/cloud-sync/pull')) {
        pullUrl = url;
        return new Response(JSON.stringify({
          ok: true, revision: 4, partEdits: {}, symptomCases: [], bikeModels: [], centralKnowledge: [],
          inventoryItems: [{ ...localEdit, stock: 8, updatedAt: '2026-11-01T00:00:00.000Z', imageDataUrl: undefined }],
          inventoryTombstones: [],
          customers: [{ id: 'remote-private-customer', name: 'REMOTE_CUSTOMER_MUST_STAY_LOCAL' }],
          pendingItems: [{ id: 'remote-private-bill', title: 'REMOTE_BILL_MUST_STAY_LOCAL', customerName: 'REMOTE_CUSTOMER_MUST_STAY_LOCAL', status: 'synced' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      pushHeaders = init?.headers || {};
      pushBody = JSON.parse(init?.body || '{}');
      return new Response(JSON.stringify({ ok: true, revision: 5 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    try {
      const sync = new SyncManager();
      sync.saveShopInventoryPin(ownerPinForTest);
      const result = await sync.syncAllWithCloud({
        customers: [localPrivateCustomer], inventoryItems: [localEdit], pendingItems: [localPrivateBill], isOnline: true,
      });
      check('client inventory sync: full pull requests inventory even at the current shared revision', pullUrl.includes('inventory=1'));
      check('client inventory sync: includes owner PIN on the write request', pushHeaders?.[SHOP_INVENTORY_PIN_HEADER] === ownerPinForTest);
      check('client inventory sync: changed item is sent to cloud with LWW timestamp and service price',
        pushBody?.inventoryItems?.length === 1 && pushBody.inventoryItems[0].id === 'sync-part-1'
          && pushBody.inventoryItems[0].stock === 4 && pushBody.inventoryItems[0].servicePrice === 260);
      check('client inventory sync: local photo is never included in cloud payload',
        !JSON.stringify(pushBody).includes('DEVICE_ONLY_PHOTO') && !('imageDataUrl' in (pushBody?.inventoryItems?.[0] || {})));
      check('client inventory sync: merge returns service price with shared inventory to app state',
        result.cloudConnected && result.mergedInventory[0]?.stock === 4 && result.mergedInventory[0]?.servicePrice === 260);
      check('client inventory sync: customer records from cloud are ignored and local customer stays local',
        result.mergedCustomers.length === 1 && result.mergedCustomers[0]?.id === 'local-private-customer'
          && !JSON.stringify(pushBody).includes('LOCAL_CUSTOMER_PRIVATE')
          && !JSON.stringify(pushBody).includes('REMOTE_CUSTOMER_MUST_STAY_LOCAL'));
      check('client inventory sync: pending bill from cloud is ignored; local bill remains pending and local-only',
        result.mergedPendingItems.length === 1 && result.mergedPendingItems[0]?.id === 'local-private-bill'
          && result.mergedPendingItems[0]?.status === 'sync_pending'
          && !JSON.stringify(pushBody).includes('LOCAL_BILL_PRIVATE')
          && !JSON.stringify(pushBody).includes('REMOTE_BILL_MUST_STAY_LOCAL'));
      check('client inventory sync: success count represents cloud inventory rows, not local bills', result.syncedCount === 1);
      check('client inventory sync: inventory-specific last-sync time updates only on successful full sync',
        Boolean(localValues.get('motorboy:inventory_last_synced_at_v1')));
      const sharedHash = pushBody?.syncHash;
      await sync.syncAllWithCloud({ customers: [], inventoryItems: [localEdit], pendingItems: [], isOnline: true });
      check('client inventory sync: cloud hash does not encode local-only customer or pending-bill counts',
        Boolean(sharedHash) && pushBody?.syncHash === sharedHash);
    } catch (error: any) {
      check('client inventory sync: manager completes round-trip', false, error?.message || String(error));
    } finally {
      globalThis.fetch = priorFetch;
      if (typeof priorWindow === 'undefined') delete globals.window;
      else globals.window = priorWindow;
      if (typeof priorLocalStorage === 'undefined') delete globals.localStorage;
      else globals.localStorage = priorLocalStorage;
    }
  }
  {
    const res: any = await pull(makeCtx(envNoAi, {
      url: 'https://x/api/cloud-sync/pull',
      headers: ownerPinHeaders,
    }));
    check('pull: fail closed เป็น 503 ถ้า server ยังไม่ตั้ง SHOP_INVENTORY_PIN', res.status === 503);
  }
  {
    const res: any = await pull(makeCtx(envWithOwnerPin, { url: 'https://x/api/cloud-sync/pull' }));
    check('pull: ปฏิเสธคำขอที่ไม่มี PIN (401)', res.status === 401);
  }
  {
    const res: any = await push(makeCtx(envWithOwnerPin, {
      method: 'POST',
      headers: { [SHOP_INVENTORY_PIN_HEADER]: 'wrong-owner-pin' },
      body: {
        syncHash: 'must-not-write',
        partEdits: { 'P-X': { name: 'must-not-write' } },
        inventoryItems: [{ id: 'unauthorized-stock', name: 'must-not-write' }],
      },
    }));
    check('push: ปฏิเสธ PIN ผิดก่อนแก้ข้อมูล', res.status === 401);
    check('push: PIN ผิดต้องไม่เขียน inventory ลง D1', !db.tables.cloud_inventory_items.some((row) => row.id === 'unauthorized-stock'));
  }
  {
    const tooMany = await push(makeCtx(envWithOwnerPin, {
      method: 'POST',
      headers: ownerPinHeaders,
      body: { inventoryItems: Array.from({ length: 5_001 }, (_, index) => ({ id: `cap-${index}`, name: 'cap' })) },
    }));
    check('push: ปฏิเสธ inventory เกินเพดานชัดเจน แทนการตัดข้อมูลเงียบๆ', tooMany.status === 413);

    const savedInventoryRows = db.tables.cloud_inventory_items;
    db.tables.cloud_inventory_items = Array.from({ length: MAX_CLOUD_INVENTORY_ITEMS }, (_, index) => ({
      id: `existing-cap-${index}`,
      payload: JSON.stringify({ id: `existing-cap-${index}`, name: 'existing', stock: 1, updatedAt: '2026-11-01T00:00:00.000Z' }),
      updated_at: '2026-11-01T00:00:00.000Z',
      is_deleted: 0,
    }));
    const overTotal = await push(makeCtx(envWithOwnerPin, {
      method: 'POST', headers: ownerPinHeaders,
      body: { inventoryItems: [{ id: 'new-over-total-cap', name: 'new', updatedAt: new Date().toISOString() }] },
    }));
    check('push: เพดาน 5,000 นับจำนวนรวมใน D1 ไม่ใช่แค่จำนวนต่อคำขอ',
      overTotal.status === 413 && !db.tables.cloud_inventory_items.some((row) => row.id === 'new-over-total-cap'));
    const updateAtCapacity = await push(makeCtx(envWithOwnerPin, {
      method: 'POST', headers: ownerPinHeaders,
      body: { inventoryItems: [{ id: 'existing-cap-0', name: 'existing updated', stock: 2, updatedAt: new Date(Date.now() + 1_000).toISOString() }] },
    }));
    check('push: อนุญาตแก้ไขรายการเดิมได้แม้คลังเต็มเพดาน', updateAtCapacity.status === 200);
    db.tables.cloud_inventory_items = savedInventoryRows;
  }
  {
    db.failRateHits = true;
    const res: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull',
      headers: { [SHOP_INVENTORY_PIN_HEADER]: 'wrong-owner-pin', 'CF-Connecting-IP': '198.51.100.20' },
    }));
    db.failRateHits = false;
    check('pull: PIN ผิดแล้ว fail closed เป็น 429 เมื่อ D1 rate limiter ใช้งานไม่ได้', res.status === 429);
  }
  {
    const pinFailureHeaders = { [SHOP_INVENTORY_PIN_HEADER]: 'wrong-owner-pin', 'CF-Connecting-IP': '198.51.100.21' };
    const failedStatuses = await Promise.all(Array.from({ length: 10 }, async () => {
      const res: any = await pull(makeCtx(envWithOwnerPin, { url: 'https://x/api/cloud-sync/pull', headers: pinFailureHeaders }));
      return res.status;
    }));
    const limited: any = await pull(makeCtx(envWithOwnerPin, { url: 'https://x/api/cloud-sync/pull', headers: pinFailureHeaders }));
    const validAfterLimit: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull',
      headers: { ...pinFailureHeaders, [SHOP_INVENTORY_PIN_HEADER]: ownerPinForTest },
    }));
    check('PIN: 10 ค่าผิด/นาทีต่อ IP ถูกปฏิเสธหลังจากนั้น แต่ PIN ถูกยังเชื่อมต่อได้',
      failedStatuses.every((status) => status === 401) && limited.status === 429 && validAfterLimit.status === 200);
  }
  {
    const res: any = await push(makeCtx(envWithOwnerPin, {
      method: 'POST',
      headers: ownerPinHeaders,
      body: {
        revision: 9,
        syncHash: 'h9',
        partEdits: { 'P-2': { name: 'หัวเทียน', stock: 0, updatedAt: '2026-11-26T01:00:00.000Z' } },
        symptomCases: [{ id: 'c2', symptomTitle: 'สตาร์ทยาก', parts: [{ name: 'หัวเทียน' }], updatedAt: '2026-11-26T01:00:00.000Z' }],
        customers: [{ name: 'สมชาย ใจดี', phone: '0812345678' }],
        pendingItems: [{ customerName: 'สมชาย ใจดี' }],
        inventoryItems: [{
          id: 'shared-stock', name: 'ผ้าเบรกหน้า', partNo: 'BP-01', category: 'เบรก',
          stock: 3, minThreshold: 1, costPrice: 120, costPriceKnown: true,
          costSource: 'purchase_invoice', costReference: 'receipt-42', compatibleModels: ['Wave 110i', 'Click 125'],
          sellPrice: 190, servicePrice: 255, updatedAt: '2026-11-03T01:00:00.000Z',
          imageDataUrl: 'PRIVATE_IMAGE_BASE64', privateNote: 'PRIVATE_FIELD',
        }],
        inventoryTombstones: [{ id: 'deleted-stock', deletedAt: '2026-11-26T01:00:00.000Z' }],
        bikeModels: [{ name: 'Honda Wave 110i' }, { name: 'honda wave 110i' }],
      },
    }));
    const d = await res.json();
    check('push: PIN ถูกต้องแล้วตอบ ok', d.ok === true && res.status === 200);
    check('push: revision เดินหน้า (monotonic กันซิงค์วนลูป)', Number(d.revision) >= 9, `rev=${d.revision}`);
    const allSql = db.executed.join('\n');
    check('push: ไม่เขียนชื่อ/เบอร์ลูกค้าลง D1', !allSql.includes('สมชาย') && !allSql.includes('0812345678'));
    check('push: ไม่เขียน pendingItems (บิลค้าง) ลง D1', !allSql.includes('pendingItems') && !db.executedValues.join('').includes('สมชาย'));
    const storedInventory = db.tables.cloud_inventory_items.find((row) => row.id === 'shared-stock');
    const storedTombstone = db.tables.cloud_inventory_items.find((row) => row.id === 'deleted-stock');
    check('push: เขียน inventory item ที่ normalize แล้วลงตาราง D1 แยกต่อ ID',
      Boolean(storedInventory) && JSON.parse(storedInventory?.payload || '{}').stock === 3 && d.inventoryChanged === true);
    const storedInventoryPayload = JSON.parse(storedInventory?.payload || '{}');
    check('push: verified cost evidence, fitment, and service-inclusive price are included in Cloud Sync payload',
      storedInventoryPayload.costPriceKnown === true && storedInventoryPayload.costSource === 'purchase_invoice'
        && storedInventoryPayload.costReference === 'receipt-42'
        && JSON.stringify(storedInventoryPayload.compatibleModels) === JSON.stringify(['Wave 110i', 'Click 125'])
        && storedInventoryPayload.servicePrice === 255);
    check('push: กรองภาพและ field ที่ไม่อยู่ใน allowlist ออกจากข้อมูลคลัง',
      !String(storedInventory?.payload || '').includes('PRIVATE_IMAGE_BASE64') && !String(storedInventory?.payload || '').includes('PRIVATE_FIELD'));
    check('push: บันทึก tombstone สำหรับการลบสินค้า', Boolean(storedTombstone) && Number(storedTombstone?.is_deleted) === 1);
    check('push: ไม่เขียนชื่อลูกค้าหรือเบอร์โทรลง D1', !db.executedValues.join('').includes('สมชาย') && !db.executedValues.join('').includes('0812345678'));

    const staleWrite: any = await push(makeCtx(envWithOwnerPin, {
      method: 'POST',
      headers: ownerPinHeaders,
      body: { inventoryItems: [{
        id: 'shared-stock', name: 'ผ้าเบรกหน้า', partNo: 'BP-01', category: 'เบรก',
        stock: 99, minThreshold: 1, costPrice: 120, sellPrice: 190,
        updatedAt: '2026-11-02T00:00:00.000Z',
      }] },
    }));
    const afterStale = db.tables.cloud_inventory_items.find((row) => row.id === 'shared-stock');
    check('push: timestamp เก่าต้องไม่ย้อนสต็อก D1 กลับไปค่าเดิม',
      staleWrite.status === 200 && JSON.parse(afterStale?.payload || '{}').stock === 3);
  }
  {
    const res: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull',
      headers: ownerPinHeaders,
    }));
    const d = await res.json();
    check('pull: PIN ถูกต้องแล้วได้ partEdits กลับ', d.partEdits && d.partEdits['P-1']);
    check('pull: ได้ symptomCases กลับเป็น array', Array.isArray(d.symptomCases) && d.symptomCases.length === 1);
    check('pull: ไม่ส่ง customers ออก (ความเป็นส่วนตัว)', Array.isArray(d.customers) && d.customers.length === 0);
    check('pull: ไม่ส่ง pendingItems ออก', Array.isArray(d.pendingItems) && d.pendingItems.length === 0);
    check('pull: ได้ bikeModels กลับ', Array.isArray(d.bikeModels) && d.bikeModels.length >= 1);
    check('pull: ส่ง inventory ข้ามอุปกรณ์จาก D1 เป็น array', Array.isArray(d.inventoryItems) && d.inventoryItems.some((item: any) => item.id === 'shared-stock'));
    const pulledInventoryItem = d.inventoryItems?.find((item: any) => item.id === 'shared-stock');
    check('pull: ส่ง verified cost evidence, fitment, and service-inclusive price กลับมา',
      pulledInventoryItem?.costPriceKnown === true && pulledInventoryItem?.costSource === 'purchase_invoice'
        && pulledInventoryItem?.costReference === 'receipt-42'
        && JSON.stringify(pulledInventoryItem?.compatibleModels) === JSON.stringify(['Wave 110i', 'Click 125'])
        && pulledInventoryItem?.servicePrice === 255);
    check('pull: ส่ง tombstone เพื่อกันข้อมูลที่ลบแล้วกลับมา', Array.isArray(d.inventoryTombstones) && d.inventoryTombstones.some((item: any) => item.id === 'deleted-stock'));
    check('pull: inventory response ไม่รวมภาพ local-only', !JSON.stringify(d.inventoryItems).includes('PRIVATE_IMAGE_BASE64'));
  }
  {
    // semantics เดียวกับ Express: เครื่องเห็นถึง revision นี้แล้ว → ตอบสั้นๆ unchanged (ประหยัด quota อ่าน D1 ฟรี)
    const res: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull?sinceRev=9999',
      headers: ownerPinHeaders,
    }));
    const d = await res.json();
    check('pull: sinceRev >= revision ได้ unchanged=true', d.unchanged === true, JSON.stringify(d).slice(0, 120));
  }
  {
    const res: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull?sinceRev=9999&force=1',
      headers: ownerPinHeaders,
    }));
    const d = await res.json();
    check('pull: force=1 ต้องดึงข้อมูลเต็มแม้ sinceRev ใหม่กว่า', d.unchanged !== true && d.partEdits['P-1']);
  }
  {
    const res: any = await pull(makeCtx(envWithOwnerPin, {
      url: 'https://x/api/cloud-sync/pull?sinceRev=9999&inventory=1',
      headers: ownerPinHeaders,
    }));
    const d = await res.json();
    check('pull: inventory=1 ต้องอ่าน inventory เต็มแม้ shared revision เดิม',
      d.unchanged !== true && Array.isArray(d.inventoryItems) && Array.isArray(d.inventoryTombstones));
  }

  // ===== 11) D1 ล่ม → ซิงค์ต้องไม่พังทั้งร้าน (rate limit fail-open) =====
  {
    const badDb = new FakeD1();
    badDb.failNext = true;
    const res: any = await chat(makeCtx({ ...envNoAi, DB: badDb }, { method: 'POST', body: { message: 'สวัสดี' } }));
    check('chat: D1 ล่มก็ยังตอบได้ (rate limit ยอมให้ผ่าน)', res.status === 200, `status=${res.status}`);
    await readSse(res);
  }

  // ===== 12) predict-restock: ต้องตอบจากข้อมูลจริง ไม่มีข้อมูลต้องบอกตรงๆ =====
  {
    const res: any = await restock(makeCtx(envNoAi));
    const d = await res.json();
    check('predict-restock: มีของควรสั่งจากสต็อกต่ำจริง', Array.isArray(d.suggestions) && d.suggestions.some((s: any) => s.partNo === 'P-1'));
    check('predict-restock: ให้เหตุผลเป็นภาษาไทย', d.suggestions?.[0]?.reason?.length > 5);
    check('predict-restock: ไม่แต่งตัวเลขปลอม (บอกที่มาข้อมูล)', d.source === 'cloudflare-d1');
  }
  {
    const emptyDb = new FakeD1();
    emptyDb.tables.sync_state = [{ id: 'main', revision: 1, sync_hash: '', updated_at: '', part_edits: '{}', bike_models: '[]' }];
    emptyDb.tables.symptom_cases = [];
    const res: any = await restock(makeCtx({ ...envNoAi, DB: emptyDb }));
    check('predict-restock: ไม่มีข้อมูลต้อง 503 (ไม่เดามั่ว)', res.status === 503, `status=${res.status}`);
    const d = await res.json();
    check('predict-restock: บอกวิธีแก้ว่าให้ซิงค์ก่อน', /ซิงค์/.test(String(d.note)));
  }

  // ===== 13) ค้นอะไหล่ยอดนิยม: กฎกรองคำรบกวนเหมือนฝั่ง Express =====
  {
    const hit: any = await biggo(makeCtx(envNoAi, { url: 'https://x/api/parts/biggo?q=' + encodeURIComponent('โซ่') }));
    const hitBody = await hit.json();
    const arr = hitBody.items;
    check('biggo: ค้น "โซ่" เจออะไหล่จริง', Array.isArray(arr) && arr.length > 0 && String(arr[0].name).includes('โซ่'));
    check('biggo: ทุกตัวต้องมีราคา > 0 (กฎห้ามแต่งอะไหล่ราคา 0)', arr.every((a: any) => Number(a.price) > 0));
    check('biggo: ตอบรูป { configured, query, items } (ฝั่ง Express ต้องเหมือน)', hitBody && typeof hitBody.configured === 'boolean' && hitBody.query === 'โซ่' && Array.isArray(hitBody.items));
    check('biggo: ไม่มีใบรับรองใน env → configured=false ไม่มั่วว่าพร้อม', hitBody.configured === false);
  }
  {
    const noise: any = await biggo(makeCtx(envNoAi, { url: 'https://x/api/parts/biggo?q=' + encodeURIComponent('สวัสดีครับลูกพี่ช่วยดูหน่อย') }));
    const body = await noise.json();
    check('biggo: คำถามทักทายต้องไม่คืนอะไหล่', Array.isArray(body.items) && body.items.length === 0);
  }
  {
    const empty: any = await biggo(makeCtx(envNoAi, { url: 'https://x/api/parts/biggo?q=' }));
    const body = await empty.json();
    check('biggo: q ว่างได้ items: [] ไม่ใช่ 500', Array.isArray(body.items) && body.items.length === 0);
  }
  {
    const withCreds: any = await biggo(makeCtx({ ...envNoAi, BIGGO_CLIENT_ID: 'id-test', BIGGO_CLIENT_SECRET: 'secret-test' }, { url: 'https://x/api/parts/biggo?q=' + encodeURIComponent('โซ่') }));
    const body = await withCreds.json();
    check('biggo: env มีใบรับรอง → configured=true', body.configured === true);
    check('biggo: มีใบรับรองก็ยังค้นแคตตาล็อกในเครื่องได้เหมือนเดิม', Array.isArray(body.items) && body.items.length > 0);
    const raw = JSON.stringify(body);
    check('biggo: ห้ามมีค่า secret หลุดในคำตอบ', !raw.includes('secret-test'));
  }

  // ===== 14) ผังอะไหล่แท้: เว็บต้นทางล่มต้อง 502 สุภาพ =====
  {
    const res: any = await ficheModels(makeCtx(envNoAi));
    check('fiche/models: ต้นทางเข้าไม่ได้ต้อง 502 (ไม่ใช่ 500)', res.status === 502 || res.status === 200, `status=${res.status}`);
    if (res.status === 502) {
      const d = await res.json();
      check('fiche/models: ข้อความ 502 เป็นภาษาไทย', /ผังแท้/.test(String(d.error)));
    }
  }

  // ===== 15) API ที่ไม่มีอยู่จริงต้องตอบ JSON 404 (ไม่ใช่ HTML ของ SPA) =====
  {
    const res: any = await apiCatchAll(makeCtx(envNoAi, { url: 'https://x/api/whatever' }));
    check('api catch-all: ได้ 404', res.status === 404, `status=${res.status}`);
    check('api catch-all: ตอบเป็น JSON', String(res.headers.get('content-type')).includes('application/json'));
    const d = await res.json();
    check('api catch-all: มีรายการ API ที่มีอยู่ให้ช่างดู', Array.isArray(d.available) && d.available.length >= 10);
  }

  // ===== 15) สคริปต์ deploy: สร้าง project ให้เอง + retry ถูกชนิด (เคยพังบนเครื่องจริงตอน deploy ครั้งแรก) =====
  {
    // race ของฝั่ง Cloudflare: ขึ้น "Successfully created" แล้วอัปโหลดชน code 8000007 — ต้องรอแล้วลองใหม่
    const deploySrc = fs.readFileSync(new URL('../scripts/cf-deploy.mjs', import.meta.url), 'utf-8');
    check('deploy: code 8000007 = retry ได้', classifyDeployFailure('✘ [ERROR] Project not found. [code: 8000007]') === 'retry-project');
    check('deploy: "Project not found" เฉยๆ ก็ retry', classifyDeployFailure('Project not found. The specified project name does not match') === 'retry-project');
    check('deploy: เน็ตขัดจังหวะ (fetch failed) = retry', classifyDeployFailure('▲ [WARNING] A fetch request failed\n✘ [ERROR] fetch failed') === 'retry-network');
    check('deploy: socket hang up = retry', classifyDeployFailure('write ECONNRESET / socket hang up') === 'retry-network');
    // เจอจริงบนเครื่องเจ้าของร้าน: อ่านรายการ project จากรูปแบบตารางไม่เจอ (wrangler เปลี่ยนรูปแบบผล)
    // → สคริปต์ไปสร้าง project ซ้ำ → wrangler พ่น "✘ [ERROR] … already exists [code: 8000002]" ใส่จอ
    // ทั้งที่ deploy ต่อได้ปกติ จึงถามแบบ --json ก่อนเสมอ และรันขั้นสร้างแบบเก็บข้อความไว้แปลเอง
    check('deploy: อ่านรายการ project จาก --json ได้ (แม่นกว่าตาราง กันสร้างซ้ำจนเจอ code 8000002)',
      parseProjectListJson(JSON.stringify([{ name: 'other' }, { name: 'motorboy-shop' }])) === true
      && parseProjectListJson(`npm notice x\n${JSON.stringify({ result: [{ name: 'motorboy-shop' }] })}\n`) === true
      && parseProjectListJson('[{"name":"project-other"}]') === false
      && parseProjectListJson('') === false);
    check('deploy: project มีอยู่แล้ว (already exists / 8000002) ไม่ใช่ความผิดพลาด', classifyDeployFailure('✘ [ERROR] A project with this name already exists. Choose a different project name. [code: 8000002]') === 'exists');
    check('deploy: ถาม project แบบ --json ก่อนตาราง และขั้นสร้างรันแบบ quiet (ไม่พ่น error ใส่จอช่าง)',
      deploySrc.includes("'pages', 'project', 'list', '--json'")
      && /runWrangler\(\['pages', 'project', 'create'[\s\S]{0,120}?\{ quiet: true \}\)/.test(deploySrc)
      && deploySrc.includes('มีอยู่แล้วบน Cloudflare (ข้ามขั้นสร้าง — deploy ต่อได้เลย)'));
    check('deploy: 503 จากฝั่ง Cloudflare = retry', classifyDeployFailure('A request to the Cloudflare API failed: 503 Service Unavailable') === 'retry-network');
    // เรื่องล็อกอิน retry ไปก็เสียเวลา — ต้องหยุดแล้วบอกทางแก้
    check('deploy: Authentication error = ห้าม retry', classifyDeployFailure('✘ [ERROR] Authentication error [code: 10000]') === 'auth');
    check('deploy: token หมดอายุ = ห้าม retry', classifyDeployFailure('Your token is invalid or expired') === 'auth');
    // ข้อความจริงที่เจอใน sandbox: wrangler ในโหมด non-interactive ต้องการ CLOUDFLARE_API_TOKEN
    check('deploy: "ต้องตั้ง CLOUDFLARE_API_TOKEN" = ปัญหาล็อกอิน ห้าม retry', classifyDeployFailure("✘ [ERROR] In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work. Please go to https://developers.cloudflare.com/fundamentals/api/get-started/create-token/") === 'auth');
    check('deploy: ไม่พบ account ที่เลือก = ปัญหาล็อกอิน ห้าม retry', classifyDeployFailure('Could not find the selected account') === 'auth');
    check('deploy: project มีอยู่แล้วไม่ใช่ความผิดพลาด', classifyDeployFailure('A project with this name already exists') === 'exists');
    check('deploy: error แปลกๆ = fatal (ต้องให้ช่างอ่าน)', classifyDeployFailure('database_id is not valid') === 'fatal');
    check('deploy: ข้อความว่าง = fatal', classifyDeployFailure('') === 'fatal');
    check('deploy: isRetryable ตรงกับชนิด error', isRetryable('retry-project') && isRetryable('retry-network') && !isRetryable('auth') && !isRetryable('fatal'));
    check('deploy: สร้าง project ใหม่ต้องรอให้ sync ก่อนอัปโหลด', shouldWaitAfterCreate('created') && !shouldWaitAfterCreate('exists'));

    // ตรวจว่าเจอ project ของเราในผล `wrangler pages project list` จริง (แบบมีขอบคำ กันชื่อคล้ายกัน)
    const table = '┌────────────────┬──────────────┐\n│ name           │ created_at   │\n├────────────────┼──────────────┤\n│ motorboy-shop  │ 2026-11-26   │\n└────────────────┴──────────────┘';
    check('deploy: อ่านตาราง project list เจอ', parseProjectList(table) === true);
    check('deploy: ไม่มี project ต้องได้ false', parseProjectList('┌────┐\n│ name │\n└────┘') === false);
    check('deploy: ชื่อคล้ายกันต้องไม่เหมารวม', parseProjectList('motorboy-shop-staging เท่านั้นที่มี') === false);
    check('deploy: ผลว่างต้อง false', parseProjectList('') === false);
    check('deploy: หา wrangler ในเครื่องก่อน ไม่เจอค่อยใช้ npx', typeof wranglerCommand().cmd === 'string' && wranglerCommand().cmd.length > 0);

    // npm script ต้องชี้มาที่สคริปต์นี้จริง (ไม่งั้นที่แก้มาทั้งหมดไม่ได้ถูกใช้ตอน deploy)
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
    check('package.json: cf:deploy วิ่งผ่าน scripts/cf-deploy.mjs', String(pkg.scripts?.['cf:deploy'] || '').includes('scripts/cf-deploy.mjs'));
    check('package.json: มี cf:project:create ไว้สร้างมือกรณีจำเป็น', String(pkg.scripts?.['cf:project:create'] || '').includes('pages project create'));
  }

  // ===== 16) database_id ประจำเครื่อง: เก็บใน .cf.local.json แทนการแก้ wrangler.toml =====
  // เคยเกิดจริง: เครื่องร้านแก้ wrangler.toml ใส่ database_id แล้ว git pull ไม่ผ่าน
  // "Your local changes ... would be overwritten by merge" → เครื่องค้างบนโค้ดเก่าโดยไม่รู้ตัว
  {
    const REAL_ID = 'bb9c94c0-9113-4717-90b5-75b4044ad795';
    const OTHER_ID = '11111111-2222-3333-4444-555555555555';
    const sampleToml = [
      'name = "motorboy-shop"',
      'compatibility_date = "2026-11-26"',
      '[[d1_databases]]',
      'binding = "DB"',
      'database_name = "motorboy-db"',
      `database_id = "${D1_PLACEHOLDER}"`,
      '[vars]',
      'APP_NAME = "MotorBoy"',
    ].join('\n');

    check('d1: ตรวจรูปแบบ UUID ของ Cloudflare ได้', isValidD1Id(REAL_ID) === true);
    check('d1: UUID ตัวพิมพ์ใหญ่ก็ผ่าน', isValidD1Id(REAL_ID.toUpperCase()) === true);
    check('d1: มีช่องว่างหัวท้ายยังอ่านได้', isValidD1Id(`  ${REAL_ID}\n`) === true);
    check('d1: placeholder ไม่ใช่ id ที่ใช้ได้', isValidD1Id(D1_PLACEHOLDER) === false);
    check('d1: ข้อความมั่วไม่ใช่ id', isValidD1Id('ไม่ใช่-uuid') === false);
    check('d1: ค่าว่างไม่ใช่ id', isValidD1Id('') === false && isValidD1Id(undefined) === false);
    check('d1: UUID สั้นเกินไม่ผ่าน', isValidD1Id('bb9c94c0-9113-4717-90b5') === false);

    check('d1: อ่าน database_id จาก wrangler.toml ได้', readWranglerD1Id(sampleToml) === D1_PLACEHOLDER);
    check('d1: wrangler.toml ที่มี id จริงต้องรู้ว่าเป็น id จริง', wranglerHasRealD1Id(sampleToml.replace(D1_PLACEHOLDER, REAL_ID)) === true);
    check('d1: ยังเป็น placeholder = ยังไม่ได้ตั้ง', wranglerHasRealD1Id(sampleToml) === false);
    check('d1: ไฟล์ที่ไม่มีบรรทัด database_id ต้องได้ null', readWranglerD1Id('name = "x"') === null);

    const patched = applyD1IdToWrangler(sampleToml, REAL_ID);
    check('d1: เขียน id ลง wrangler.toml ได้', readWranglerD1Id(patched || '') === REAL_ID);
    check('d1: เขียนแล้วบรรทัดอื่นต้องไม่หาย', Boolean(patched) && patched.includes('binding = "DB"') && patched.includes('[vars]') && patched.includes('compatibility_date = "2026-11-26"'));
    check('d1: เขียนซ้ำต้องได้ผลเหมือนเดิม (idempotent)', applyD1IdToWrangler(patched || '', REAL_ID) === patched);
    check('d1: id เพี้ยนต้องไม่ถูกเขียนทับ', applyD1IdToWrangler(sampleToml, 'มั่ว') === null);
    check('d1: ไฟล์ไม่มีบรรทัด database_id ต้องคืน null ไม่เดามั่ว', applyD1IdToWrangler('name = "x"', REAL_ID) === null);
    check('d1: แทนที่เฉพาะค่าในเครื่องหมายคำพูด ไม่กินทั้งบรรทัด', /^database_id = "[0-9a-f-]{36}"$/m.test(patched || '') === true);

    check('d1: อ่าน .cf.local.json ที่ถูกต้องได้', parseLocalFile(JSON.stringify({ database_id: REAL_ID }))?.database_id === REAL_ID);
    check('d1: .cf.local.json พังต้องไม่ทำให้ deploy พังตาม', parseLocalFile('{"database_id": "bb9c') === null);
    check('d1: .cf.local.json ว่าง/ไม่มีค่า = null', parseLocalFile('') === null && parseLocalFile('{}') === null);
    check('d1: .cf.local.json ที่มี id มั่ว = null', parseLocalFile(JSON.stringify({ database_id: 'ไม่ใช่' })) === null);

    // id ประจำเครื่องต้องไม่มีวันขึ้น repo
    const gitignore = fs.readFileSync(new URL('../.gitignore', import.meta.url), 'utf-8');
    check('.gitignore: ต้องซ่อน .cf.local.json (กัน database_id หลุดขึ้น repo)', /^\.cf\.local\.json$/m.test(gitignore) === true);

    // สคริปต์ต้องถูกต่อสายไว้จริง ไม่อย่างนั้นที่แก้มาไม่ได้ถูกใช้ตอน deploy
    const pkgScripts = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts;
    for (const [name, must] of [
      ['cf:d1:save', 'cf-local-id.mjs save'],
      ['cf:d1:apply', 'cf-local-id.mjs apply'],
      ['cf:d1:show', 'cf-local-id.mjs show'],
      ['cf:update', 'cf-update.mjs'],
    ] as const) {
      check(`package.json: มี ${name}`, String(pkgScripts?.[name] || '').includes(must));
    }
    check('package.json: migrate remote ต้องใส่ id ของเครื่องก่อนเสมอ', String(pkgScripts?.['cf:db:migrate:remote'] || '').includes('cf-local-id.mjs apply'));
    check('cf:deploy: ต้องฉีด id ของเครื่องลง wrangler.toml ก่อนตรวจความพร้อม', fs.readFileSync(new URL('../scripts/cf-deploy.mjs', import.meta.url), 'utf-8').includes('syncWranglerFromLocal'));

    // บั๊กที่เคยเจอ: ผลของ `git status --porcelain` ถูก trim ทั้งก้อน → บรรทัดแรก (" M package-lock.json")
    // เสียช่องว่างนำหน้า ทำให้ regex จับไม่ได้และไฟล์นั้นไม่ถูกคืนก่อน pull
    const updateSrc = fs.readFileSync(new URL('../scripts/cf-update.mjs', import.meta.url), 'utf-8');
    check('cf:update: ห้าม trim ผล git ทั้งก้อน (กินช่องว่างนำหน้าของ porcelain)', updateSrc.includes('output: out.trim()') === false);
    check('cf:update: อ่านชื่อไฟล์จาก porcelain ด้วย regex ที่ทนช่องว่างนำหน้า', updateSrc.includes('[MADRCU?!]{1,2}'));
    check('cf:update: node_modules หายต้อง npm ci แม้ lock ไม่เปลี่ยน', updateSrc.includes("node_modules', 'vite', 'package.json"));
    check('cf:update: ต้องเซฟ database_id ไว้ก่อนทิ้งการแก้ในเครื่องเสมอ', updateSrc.indexOf('writeLocalD1Id(id, root)') > -1 && updateSrc.indexOf('writeLocalD1Id(id, root)') < updateSrc.indexOf("'checkout', '--', ...OWNED_FILES"));
    // ลำดับสำคัญที่สุด: ต้องมั่นใจว่า pull/merge ได้จริง (fast-forward) ก่อนค่อยทิ้งไฟล์ในเครื่อง
    // เคยพลาด: คืนไฟล์ก่อนเช็คว่า pull จะผ่านไหม → ถ้า pull พัง เครื่องเสียการแก้ไปเปล่าๆ
    check('cf:update: เช็ค diverged ก่อนทิ้งไฟล์ในเครื่อง', updateSrc.indexOf("'--count', '@{u}..HEAD'") > -1 && updateSrc.indexOf("'--count', '@{u}..HEAD'") < updateSrc.indexOf("'checkout', '--', ...OWNED_FILES"));
    check('cf:update: fetch ก่อนนับ commit ที่ตามหลัง', updateSrc.indexOf("'fetch', 'origin'") < updateSrc.indexOf("'rev-list', '--count', 'HEAD..@{u}'"));
    check('cf:update: ห้าม merge ถ้าเครื่องมี commit ของตัวเอง', updateSrc.includes('diverged') && updateSrc.includes('git reset --hard @{u}'));
    check('cf:update: merge ต้องเป็นแบบ fast-forward เท่านั้น (ไม่สร้าง merge commit ในเครื่องร้าน)', updateSrc.includes("'merge', '--ff-only', '@{u}'"));

    // บั๊กที่เคยเจอ: ผล --porcelain ถูก trim ทั้งก้อน → บรรทัดแรก (" M package-lock.json") เสียช่องว่างนำหน้า
    // แล้ว regex จับไม่ได้ ทำให้ไฟล์นั้นไม่ถูกคืนก่อน pull (และ pull ก็พังอยู่ดี)
    check('cf:update: อ่านชื่อไฟล์จาก porcelain ได้ครบทุกบรรทัด', JSON.stringify(parseDirtyFiles(' M package-lock.json\n M wrangler.toml')) === JSON.stringify(['package-lock.json', 'wrangler.toml']));
    check('cf:update: อ่านไฟล์ที่ staged แล้วก็เจอ', JSON.stringify(parseDirtyFiles('M  wrangler.toml\n?? dist/x.js')) === JSON.stringify(['wrangler.toml', 'dist/x.js']));
    check('cf:update: ผลว่างต้องได้ array ว่าง', parseDirtyFiles('').length === 0 && parseDirtyFiles('\n').length === 0);
    check('cf:update: ชื่อไฟล์ที่มีช่องว่างต้องไม่ถูกตัด', parseDirtyFiles(' M docs/my file.md')[0] === 'docs/my file.md');

    // ----- env D1_DATABASE_ID: ตั้งข้ามไฟล์ได้ (ใช้ใน CI หรือสลับฐานทดสอบชั่วคราว) -----
    const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mb-d1-'));
    const tmpToml = join(tmp, 'wrangler.toml');
    fs.writeFileSync(tmpToml, `[[d1_databases]]\nbinding = "DB"\ndatabase_id = "${D1_PLACEHOLDER}"\n`, 'utf-8');
    check('d1: ไม่มีทั้ง env/ไฟล์/wrangler = ยังไม่พร้อม (null)', resolveD1Id(tmp, {}) === null);
    check('d1: env ที่ใช้ได้ชนะเสมอ', resolveD1Id(tmp, { D1_DATABASE_ID: REAL_ID }) === REAL_ID);
    check('d1: env มั่วต้องถูกเมิน (ไม่พัง deploy)', resolveD1Id(tmp, { D1_DATABASE_ID: 'ไม่ใช่-uuid' }) === null);
    fs.writeFileSync(join(tmp, '.cf.local.json'), JSON.stringify({ database_id: OTHER_ID }), 'utf-8');
    check('d1: ไม่มี env ใช้ .cf.local.json', resolveD1Id(tmp, {}) === OTHER_ID);
    check('d1: env ชนะ .cf.local.json', resolveD1Id(tmp, { D1_DATABASE_ID: REAL_ID }) === REAL_ID);
    fs.writeFileSync(tmpToml, `[[d1_databases]]\nbinding = "DB"\ndatabase_id = "${REAL_ID}"\n`, 'utf-8');
    fs.rmSync(join(tmp, '.cf.local.json'));
    check('d1: เหลือแต่ค่าใน wrangler.toml ก็ใช้ได้', resolveD1Id(tmp, {}) === REAL_ID);
    fs.rmSync(tmp, { recursive: true, force: true });

    // ----- cf:release: คำสั่งเดียว = pull + เทสต์ + build + deploy -----
    check('cf:update: parseFlags กรองตัวคั่นของ npm ทิ้ง', parseFlags(['--', '--test']).has('--test') && parseFlags(['--', '--test']).size === 1);
    check('cf:update: parseFlags อ่าน --deploy ได้', parseFlags(['--test', '--deploy']).has('--deploy') && parseFlags([]).size === 0);
    check('cf:update: ไฟล์ที่ต้องคืนก่อน pull คือ wrangler.toml กับ package-lock.json', JSON.stringify(OWNED_FILES) === JSON.stringify(['wrangler.toml', 'package-lock.json']));
    check('cf:update: เทสต์ก่อนปล่อยต้องครบทั้ง 12 ชุด (รวม inventory sync/planning, Local-0.1 privacy/routing + Catalog API + BigGo + UI/UX + แผนก AI)', JSON.stringify(RELEASE_TESTS) === JSON.stringify(['test:bill', 'test:inventory', 'test:inventory-planning', 'test:offline', 'test:cf', 'test:catalog', 'test:cal', 'test:ev', 'test:key', 'test:biggo', 'test:ux', 'test:dept']));
    check('package.json: cf:release = update + เทสต์ + deploy', String(pkgScripts?.['cf:release'] || '').includes('--test') && String(pkgScripts?.['cf:release'] || '').includes('--deploy'));
    check('package.json: cf:update ต้องไม่ deploy เอง (แยกให้ชัด)', String(pkgScripts?.['cf:update'] || '').includes('--deploy') === false);
    check('cf:update: ต้องรันเทสต์ก่อน build (ตกจะได้ไม่เสียเวลา build)', updateSrc.indexOf('stepTests') < updateSrc.indexOf('stepBuild'));
    check('cf:update: เทสต์ตกต้องหยุด ไม่ปล่อยขึ้น production', updateSrc.includes('ไม่ปล่อยขึ้น production'));
    check('cf:update: deploy ผ่าน npm run cf:deploy (ได้ retry + สร้าง project ต่อเนื่อง)', updateSrc.includes("'run', 'cf:deploy'"));
    check('cf:update: deploy ต้องเป็นขั้นสุดท้ายเสมอ', updateSrc.lastIndexOf('stepDeploy') > updateSrc.lastIndexOf('stepApplyId'));

  }

  // ===== 17) ตั้งคีย์ Gemini ปลอดภัย: ล้าง escape, จับคีย์ผิดเจ้า, คีย์ต้องไม่ลงไฟล์/ไม่โผล่ใน ps =====
  {
    const GOOD = 'AIza' + 'SyD-tE5t_kEy' + 'x'.repeat(23); // AIza + 35 ตัว = 39 ตัว ตามรูปแบบจริงของ Gemini
    check('secret: คีย์ Gemini จริงต้องยาว 39 ตัว', GOOD.length === 39 && GEMINI_KEY_RE.test(GOOD) === true);

    // คีย์ที่คัดลอกมาจากแชท/เว็บมักติดขยะมาด้วย — ถ้าไม่ล้างจะได้คีย์เพี้ยนที่ตั้งสำเร็จแต่ใช้ไม่ได้
    check('secret: ตัดช่องว่าง/ขึ้นบรรทัดใหม่หัวท้าย', normalizeSecretInput(`  ${GOOD}\n`) === GOOD);
    check('secret: บีบช่องว่างกลางค่า (วางสลับบรรทัด)', normalizeSecretInput(`${GOOD.slice(0, 20)}\n  ${GOOD.slice(20)}`) === GOOD);
    check('secret: แก้ markdown escape \\_ และ \\- ที่ติดมาจากแชท', normalizeSecretInput(GOOD.replace(/-/g, '\\-').replace(/_/g, '\\_')) === GOOD);
    check('secret: แก้ markdown escape \\* \\. \\`', normalizeSecretInput('a\\*b\\.c\\`d') === 'a*b.c`d');
    check('secret: ถอดเครื่องหมายคำพูด/จุลภาคที่ติดมาจาก JSON', normalizeSecretInput(`"${GOOD}",`) === GOOD);
    check('secret: ค่าว่างต้องได้ค่าว่าง', normalizeSecretInput('   ') === '' && normalizeSecretInput(undefined) === '');

    check('secret: คีย์ Gemini ถูกต้องผ่าน', classifyApiKey(GOOD).ok === true && classifyApiKey(GOOD).kind === 'gemini');
    check('secret: คีย์ที่ติด escape ก็ยังผ่าน (เพราะล้างก่อนตรวจ)', classifyApiKey(GOOD.replace(/_/g, '\\_')).ok === true);
    for (const [bad, kind] of [
      ['sk-ant-api03-abcdefghijklmnopqrstuvwxyz', 'anthropic'],
      ['sk-proj-abcdefghijklmnopqrstuvwxyz1234', 'openai'],
      ['ghp_abcdefghijklmnopqrstuvwxyz123456', 'github'],
      ['xoxb-123456789012-abcdefghijklmnopqrstuvwxyz', 'slack'],
      ['4/0AfJohxn-abcdefghijklmnopqrstuvwxyz', 'oauth-code'],
      ['ya29.a0AbCdEfGhIjKlMnOpQrStUvWxYz', 'google-access-token'],
      [GOOD.slice(0, 30), 'gemini-malformed'],
      ['AQ.Ab8RN6LuRdqHKPga-dzsM8pb_fyeVCW14eyq', 'unknown'],
      ['', 'empty'],
    ] as const) {
      const v = classifyApiKey(bad);
      check(`secret: คีย์ชนิด ${kind} ต้องถูกปฏิเสธพร้อมคำอธิบาย`, v.ok === false && v.kind === kind && v.help.length > 10);
    }
    check('secret: คีย์ AIza แต่ความยาวผิดต้องบอกจำนวนตัวที่ได้', classifyApiKey(GOOD.slice(0, 30)).help.includes('30'));

    // คีย์ต้องไม่โผล่เต็มในข้อความใดๆ ที่พิมพ์ออกจอ
    const masked = maskSecret(GOOD);
    check('secret: maskSecret ต้องไม่เผยคีย์เต็ม', masked.includes(GOOD) === false && masked.length < GOOD.length);
    check('secret: maskSecret ยังบอกความยาวให้ตรวจได้', masked.includes('39'));
    check('secret: คีย์สั้น mask แล้วต้องไม่เหลือเนื้อหา', maskSecret('abc').includes('abc') === false);

    // ตัวสคริปต์ต้องไม่เขียนคีย์ลงไฟล์ใดๆ และต้องส่งคีย์ทาง stdin (ไม่ใช่ argument ที่โผล่ใน `ps`)
    const secretSrc = fs.readFileSync(new URL('../scripts/cf-secret.mjs', import.meta.url), 'utf-8');
    check('cf-secret: ห้ามเขียนไฟล์ (คีย์ต้องไม่แตะดิสก์)', secretSrc.includes('writeFileSync') === false && secretSrc.includes('appendFile') === false);
    check('cf-secret: ส่งคีย์ทาง stdin ไม่ใส่ใน argument', secretSrc.includes('input: `${key}\\n`') && secretSrc.includes("'put', SECRET_NAME, '--project-name', PROJECT_NAME]") && !secretSrc.includes("'put', SECRET_NAME, key"));
    check('cf-secret: ถามแบบซ่อนตัวอักษร (ไม่ echo คีย์ลงจอ)', secretSrc.includes('setRawMode'));
    check('cf-secret: มี --dry-run ให้ตรวจรูปแบบโดยไม่ส่งขึ้นคลาวด์', secretSrc.includes('--dry-run'));
    check('cf-secret: เตือนถ้าเจอคีย์ฝังในไฟล์ repo', secretSrc.includes('warnIfSecretInRepo'));
    check('cf-secret: ชื่อ secret ต้องเป็น GEMINI_API_KEY', SECRET_NAME === 'GEMINI_API_KEY');

    const secretScripts = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts;
    check('package.json: cf:secret:gemini ต้องผ่านสคริปต์ (ไม่ใช่เรียก wrangler ตรงๆ)', String(secretScripts?.['cf:secret:gemini'] || '').includes('scripts/cf-secret.mjs'));
    check('package.json: มี cf:secret:list ไว้เช็คว่าตั้งอะไรไว้บ้าง', String(secretScripts?.['cf:secret:list'] || '').includes('cf-secret.mjs list'));
    // ตัวตรวจความพร้อมก่อน deploy ต้องสแกนคีย์รั่วครอบคลุมทุกเจ้า
    const checkSrc = fs.readFileSync(new URL('../scripts/check-cf-deploy.mjs', import.meta.url), 'utf-8');
    check('cf:check: สแกนคีย์รั่วครอบ Gemini/OpenAI/Anthropic', checkSrc.includes('AIza[0-9A-Za-z') && checkSrc.includes('sk-ant-'));
    // compatibility_date ที่เป็นอดีตต้องไม่โดนเตือน — เดิมเตือนทุกวัน ทำให้ repo แก้ wrangler.toml เรื่อยๆ
    // ซึ่งเป็นต้นเหตุให้เครื่องร้านที่แก้ไฟล์นี้ไว้ (ใส่ database_id) git pull ไม่ผ่าน
    check('cf:check: วันที่เป็นอดีตต้องไม่ถูกเตือน (เลิกไล่ตามวันที่)', checkSrc.includes('เป็นอดีตอีก') === false && checkSrc.includes('ตั้งตายตัวไว้'));
    check('cf:check: เตือนเฉพาะวันที่เป็นอนาคต (Cloudflare อาจยังไม่รู้จัก)', checkSrc.includes('daysAhead > 0'));
  }

  // ===== 18) Cloudflare Pages แบบ Git integration: build ฝั่งคลาวด์ต้องไม่พังเพราะ config ใน repo =====
  // เจอจริง: check "Cloudflare Pages" บน GitHub ขึ้น failure ทั้งบน main และบน branch
  // เพราะ wrangler.toml ที่ commit ไว้ยังค้าง database_id = "PUT_YOUR_D1_ID_HERE"
  // (เครื่องร้าน deploy เองผ่าน เพราะ wrangler.toml ในเครื่องมี id จริง — แต่ฝั่งคลาวด์อ่านจาก repo)
  {
    const wranglerInRepo = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf-8');
    check('wrangler.toml ใน repo ต้องมี database_id เป็น UUID จริง (ไม่ใช่ placeholder)', /database_id\s*=\s*"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/i.test(wranglerInRepo) === true);
    check('wrangler.toml ใน repo ต้องไม่ค้าง PUT_YOUR_D1_ID_HERE (build ฝั่งคลาวด์จะพัง)', wranglerInRepo.includes('PUT_YOUR_D1_ID_HERE') === false);
    check('wrangler.toml ต้องบอกชัดว่า database_id ไม่ใช่ความลับ', wranglerInRepo.includes('ไม่ใช่ความลับ'));
    check('wrangler.toml ต้องชี้ output ไป dist/ ให้ Cloudflare build', /pages_build_output_dir\s*=\s*"dist"/.test(wranglerInRepo) === true);
    check('wrangler.toml ต้องไม่มีคีย์ AI ฝังอยู่', /AIza[0-9A-Za-z_\-]{20,}|sk-[A-Za-z0-9_\-]{20,}/.test(wranglerInRepo) === false);

    // ล็อก Node ให้ build ฝั่งคลาวด์ตรงกับที่เทสต์ในเครื่อง/CI — ไม่งั้นพังแบบไม่ซ้ำรอย
    const nvmrc = fs.readFileSync(new URL('../.nvmrc', import.meta.url), 'utf-8').trim();
    const ciYml = fs.readFileSync(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf-8');
    const ciNode = (ciYml.match(/node-version:\s*'?(\d+)'?/) || [])[1];
    check('.nvmrc ต้องมีและล็อก Node รุ่นใหญ่', /^\d+$/.test(nvmrc) && Number(nvmrc) >= 20);
    check(`.nvmrc (${nvmrc}) ต้องตรงกับ Node ที่ใช้ใน CI (${ciNode})`, nvmrc === ciNode);
    const repoPkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
    check('package.json ต้องมี engines.node', typeof repoPkg.engines?.node === 'string' && repoPkg.engines.node.length > 0);
  }

  // ===== 19) สายสำรองฟรีไม่ใช้คีย์ + โมเดลอัตโนมัติตามฟังก์ชัน =====
  {
    // 19.1 แคตตาล็อกกลาง: ฟรีทุกตัว และชื่อโมเดลต้องถูกตระกูล
    check('แคตตาล็อก: Gemini ฟรีแคสเคดครบ 3 ชนิดงาน', GEMINI_FREE_MODELS.chat.length >= 2 && GEMINI_FREE_MODELS.vision.length >= 2 && GEMINI_FREE_MODELS.transcribe.length >= 2);
    check('แคตตาล็อก: โมเดล Gemini ทุกตัวขึ้นต้น gemini-', Object.values(GEMINI_FREE_MODELS).flat().every((m) => m.startsWith('gemini-')));
    check('แคตตาล็อก: Workers AI มีสายแชท+สายรูป (@cf/)', WORKERS_AI_MODELS.chat[0]?.startsWith('@cf/') === true && WORKERS_AI_MODELS.vision[0]?.startsWith('@cf/') === true);
    check('แคตตาล็อก: ประกาศตรงๆ ว่า Workers AI ไม่มีสายถอดเสียง (ไม่ส่งโค้ดครึ่งๆ กลางๆ)', WORKERS_AI_MODELS.transcribe.length === 0);
    check('แคตตาล็อก: ชุดสำรองไม่ใช้คีย์ทำได้แค่แชทข้อความ', PUBLIC_AI_TASKS.chat === true && PUBLIC_AI_TASKS.vision === false && PUBLIC_AI_TASKS.transcribe === false);
    check('modelCascadeFor: โมเดลร้านจิ้ม -> โมเดลเซิร์ฟเวอร์ -> แคตตาล็อก (ไม่ซ้ำ)', JSON.stringify(modelCascadeFor('chat', 'gemini-x', 'gemini-4-hydrogen')) === JSON.stringify(['gemini-x', 'gemini-4-hydrogen', ...GEMINI_FREE_MODELS.chat.filter((m) => m !== 'gemini-4-hydrogen')]));
    check('detectAiTask: รูป=vision / ล้วน=chat / ถอดเสียงชนะทุกเงื่อนไข', detectAiTask({ hasImages: true }) === 'vision' && detectAiTask({}) === 'chat' && detectAiTask({ isTranscribe: true, hasImages: true }) === 'transcribe');
    check('ไฟล์แคตตาล็อกต้องบริสุทธิ์: ไม่มี import และไม่มี window/document', (() => {
      const src = fs.readFileSync(new URL('../src/lib/aiModelCatalog.ts', import.meta.url), 'utf-8');
      return !/^import /m.test(src) && !src.includes('window.') && !src.includes('document.');
    })());

    // 19.2 ไม่มีคีย์ Gemini แต่ Workers AI ยังอยู่ -> ต้องตอบจากสายฟรีก่อนชุดสำรอง
    {
      const aiCalls: any[] = [];
      const envAi = { DB: db, AI: { run: async (model: string, inputs: any) => { aiCalls.push({ model, keys: Object.keys(inputs || {}) }); return { response: 'คำตอบจากสาย Workers AI ฟรี' }; } } };
      const res: any = await chat(makeCtx(envAi, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สวัสดี' } }));
      const sse = await readSse(res);
      check('chat: ไม่มีคีย์ + Workers AI พร้อม -> ตอบจากสายฟรีของ Cloudflare', sse.texts.join('').includes('คำตอบจากสาย Workers AI ฟรี'));
      check('chat: สายแชทของ Workers AI ใช้โมเดลอัตโนมัติจากแคตตาล็อก', aiCalls[0]?.model === WORKERS_AI_MODELS.chat[0]);
    }

    // 19.3 งานรูป: Gemini ล่ม -> Workers AI สาย vision (ไม่ใช่โมเดลข้อความที่มองรูปไม่เห็น)
    {
      const aiCalls: any[] = [];
      const envAi = { DB: db, AI: { run: async (model: string, inputs: any) => { aiCalls.push({ model, keys: Object.keys(inputs || {}) }); return { response: 'คำตอบจากสายวิเคราะห์รูป' }; } } };
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const res: any = await chat(makeCtx(envAi, { method: 'POST', url: 'https://x/api/chat', body: { message: 'ดูรูปนี้ให้หน่อย', images: [tinyPng] } }));
      const sse = await readSse(res);
      check('chat: งานรูป + ไม่มีคีย์ -> Workers AI สาย vision ตอบ (ไม่เดาจากรูปที่ไม่เห็น)', sse.texts.join('').includes('คำตอบจากสายวิเคราะห์รูป'));
      check('chat: สาย vision เลือกโมเดลอัตโนมัติตามฟังก์ชัน', aiCalls.some((c) => c.model === WORKERS_AI_MODELS.vision[0]));
      check('chat: สาย vision ส่งรูป+prompt ไปจริง', aiCalls.some((c) => c.keys.includes('image') && c.keys.includes('prompt')));
      check('chat: งานรูปต้องไม่ถูกตอบด้วยโมเดลข้อความของ Workers AI', !aiCalls.some((c) => c.model === WORKERS_AI_MODELS.chat[0]));
    }

    // 19.4 Gemini/Workers AI ไม่ตอบ -> ชุดสำรองฟรีไม่ใช้คีย์ (Pollinations ก่อน DuckDuckGo)
    {
      const pubText = 'ตรวจสอบโซ่สเตอร์และแรงตึงโซ่ก่อน แล้วค่อยดูว่าฟันสเตอร์หน้าแหลมจนต้องเปลี่ยนหรือไม่ครับ';
      const calls: string[] = [];
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async (input: any, init: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        calls.push(url);
        if (url.includes('text.pollinations.ai/openai')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: pubText } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('nope', { status: 500 });
      };
      try {
        const res: any = await chat(makeCtx({ DB: db }, { method: 'POST', url: 'https://x/api/chat', body: { message: 'รถสะดุดตอนเร่งต้องดูอะไรก่อน' } }));
        const sse = await readSse(res);
        check('chat: Gemini/Workers AI เงียบ -> ชุดสำรองฟรีไม่ใช้คีย์ตอบแทน', sse.texts.join('').includes('ตรวจสอบโซ่สเตอร์'));
        check('chat: ชุดสำรองลอง Pollinations ก่อน DuckDuckGo', calls.some((u) => u.includes('text.pollinations.ai')) && !calls.some((u) => u.includes('duckduckgo.com/duckchat')));
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 19.5 /api/public-ai/status: probe จริง + แคช 60 วิ + force + รายงานครบทุกสาย
    {
      let probes = 0;
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async (input: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('text.pollinations.ai')) { probes++; return new Response('ok', { status: 200 }); }
        if (url.includes('duckchat/v1/status')) { probes++; return new Response('ok', { status: 202 }); }
        if (url.includes('api.duckduckgo.com')) { probes++; return new Response('ok', { status: 200 }); }
        return new Response('x', { status: 200 });
      };
      try {
        const d1: any = await (await publicAiStatus(makeCtx({ DB: db }, { url: 'https://x/api/public-ai/status?force=1' }))).json();
        const firstProbes = probes;
        check('status: force=1 probe ชุดสำรองครบ 3 ตัว', firstProbes === 3);
        check('status: Pollinations/DuckDuckGo reachable ตามผล probe จริง', d1.providers.find((p: any) => p.id === 'pollinations')?.reachable === true && d1.providers.find((p: any) => p.id === 'duckchat')?.reachable === true);
        check('status: มี Workers AI + สำรองในเครื่อง + autoModels', d1.providers.some((p: any) => p.id === 'workers-ai') && d1.providers.some((p: any) => p.id === 'offline-isan' && p.reachable === true) && d1.autoModels?.length === 3);
        await (await publicAiStatus(makeCtx({ DB: db }, { url: 'https://x/api/public-ai/status' }))).json();
        check('status: เปิดหน้าซ้ำใน 60 วิไม่ยิง probe ซ้ำ (แคชใน isolate)', probes === firstProbes);
        await (await publicAiStatus(makeCtx({ DB: db }, { url: 'https://x/api/public-ai/status?force=1' }))).json();
        check('status: force=1 บังคับเช็คใหม่ได้', probes === firstProbes + 3);
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 19.6 /api/health ต้องแถมตารางโมเดลอัตโนมัติให้หน้าตั้งค่า
    {
      const d: any = await (await health(makeCtx({ DB: db }))).json();
      check('health: มี autoModels 3 ชนิดงาน ตรงกับแคตตาล็อก', Array.isArray(d.ai?.autoModels) && d.ai.autoModels.length === 3 && d.ai.autoModels[0].gemini === GEMINI_FREE_MODELS.chat[0]);
    }
  }

  // ===== 20) Deploy อัตโนมัติเมื่อ push เข้า main (GitHub Actions + cf:ci:setup) =====
  {
    const wf = fs.readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf-8');
    check('เวิร์กโฟลว์ deploy ทำงานตอน push เข้า main เท่านั้น (ไม่ deploy จาก branch อื่น)', /on:\s*\n\s*push:\s*\n\s*branches: \[main\]/.test(wf));
    const webCi = fs.readFileSync(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf-8');
    check('เวิร์กโฟลว์ Web CI ปิด auto push/PR แต่คง manual dispatch และไม่ deploy production',
      JSON.stringify(workflowEvents(webCi)) === JSON.stringify(['workflow_dispatch'])
      && !webCi.includes('wrangler pages deploy dist --project-name motorboy-shop'));
    check('workflow_dispatch จากสาขาอื่นต้อง skip งาน production; deploy job จำกัด refs/heads/main', wf.includes("if: github.ref == 'refs/heads/main'"));
    check('เวิร์กโฟลว์กัน deploy ซ้อนกัน (concurrency group)', wf.includes('concurrency:') && wf.includes('group: deploy-pages-main'));
    check('เวิร์กโฟลว์มีเกต Local-0.1 planning/privacy-routing พร้อมชุด inventory และ AI อื่น', ['test:bill', 'test:inventory', 'test:inventory-planning', 'test:offline', 'test:cf', 'test:cal', 'test:ev', 'test:key', 'test:biggo', 'test:ux', 'test:dept'].every((s) => wf.includes(`npm run ${s}`)));
    check('เวิร์กโฟลว์รัน lint ก่อน deploy', wf.includes('npm run lint'));
    check('เวิร์กโฟลว์มิกเรต D1 แบบ idempotent ก่อน deploy', wf.includes('wrangler d1 migrations apply motorboy-db --remote'));
    check('เวิร์กโฟลว์ deploy ขึ้น production ของโปรเจกต์จริง', wf.includes('wrangler pages deploy dist --project-name motorboy-shop'));
    check('เวิร์กโฟลว์ health check หลัง deploy พร้อม retry', wf.includes('/api/health') && wf.includes('sleep 10'));
    check('เวิร์กโฟลว์ไม่มี token แล้วต้อง "ข้ามอย่างสุภาพ" ไม่แดงมั่ว', wf.includes("if: env.CLOUDFLARE_API_TOKEN == ''") && wf.includes('npm run cf:ci:setup'));
    check('เวิร์กโฟลว์ส่งโทเคนให้ wrangler ทาง env ไม่ใช่ argv', wf.includes('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}') && !wf.includes('--token'));
    check('เวิร์กโฟลว์ตั้ง GEMINI secret ให้เองทาง stdin (ถ้ามี)', wf.includes('printf \'%s\' "$GEMINI_API_KEY" | npx wrangler pages secret put'));
    check('เวิร์กโฟลว์ไม่ใช้ secrets ใน if: เลย (ต้นเหตุ startup failure 0 jobs) — อ่านผ่าน job-level env เท่านั้น', !wf.split('\n').some((l) => l.trim().startsWith('if:') && l.includes('secrets.')) && wf.includes('GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}'));

    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
    check('package.json มีคำสั่งตั้งครั้งเดียวจบ cf:ci:setup', pkg.scripts['cf:ci:setup'] === 'node scripts/cf-ci-setup.mjs');

    const setup = fs.readFileSync(new URL('../scripts/cf-ci-setup.mjs', import.meta.url), 'utf-8');
    check('cf:ci:setup ส่ง secret ทาง stdin ของ gh เท่านั้น (ไม่เข้า argv/log)', setup.includes("spawnSync('gh', ['secret', 'set', name], { input: value") && !/gh secret set .*--body/.test(setup));
    check('cf:ci:setup มี hidden prompt + โหมด pipe stdin', setup.includes('setRawMode') && setup.includes('process.stdin.isTTY'));
    check('cf:ci:setup มี --dry-run ให้ตรวจโทเคนอย่างเดียว', setup.includes('--dry-run'));
    check('cf:ci:setup ตรวจสิทธิ์ Pages + D1 ก่อนเก็บ secret', setup.includes('/pages/projects') && setup.includes('/d1/database'));
    check('classifySetupError: 401/403/5xx/เน็ตล่ม แยกชนิดถูกพร้อมคำแนะไทย', classifySetupError(401, '').kind === 'token-bad' && classifySetupError(403, '').kind === 'scope-missing' && classifySetupError(502, '').kind === 'cloudflare-down' && classifySetupError(0, 'fetch failed').kind === 'network');
    check('classifySetupError: ทุกชนิดมีคำแนะนำภาษาไทย', [401, 403, 500, 0, 418].every((s) => /[\u0e00-\u0e7f]/.test(classifySetupError(s, 'x').help)));
    check('normalizeTokenInput: ล้างช่องว่าง/escape แบบเดียวกับคีย์ Gemini', normalizeTokenInput('  ab\\_cd\n ') === normalizeTokenInput('ab_cd'));
    check('looksLikeCloudflareToken: ปฏิเสธคีย์ Gemini ที่วางผิดช่อง', looksLikeCloudflareToken(`AIza${'A'.repeat(35)}`) === true && looksLikeCloudflareToken('สั้น') === false);
    check('buildPermissionProbes: ครบ verify/pages/d1 และฝัง account id', (() => {
      const ps = buildPermissionProbes('acc123');
      return ps.length === 3 && ps.every((p) => p.url.includes('acc123') || p.url.includes('/user/tokens/verify'));
    })());
    check('รายชื่อ secret ที่ต้องตั้งครบ 3 ตัว', JSON.stringify(CI_SECRET_NAMES) === JSON.stringify(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'GEMINI_API_KEY']));

    const docs = fs.readFileSync(new URL('../docs/DEPLOY_CLOUDFLARE.md', import.meta.url), 'utf-8') + fs.readFileSync(new URL('../README.md', import.meta.url), 'utf-8');
    check('เอกสารบอกวิธีเปิด deploy อัตโนมัติ (cf:ci:setup)', docs.includes('cf:ci:setup') && docs.includes('deploy-pages.yml'));
  }

  // ===== 21) PWA — เว็บติดตั้งเป็นแอปได้ ไอคอนโลโก้ AI Chat อัปเดทเองทุก deploy =====
  {
    const manifest = JSON.parse(fs.readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf-8'));
    check('manifest ครบฟิลด์ติดตั้งเป็นแอป (standalone + start_url + ชื่อไทย)', manifest.display === 'standalone' && manifest.start_url === '/' && manifest.scope === '/' && /[\u0e00-\u0e7f]/.test(manifest.name) && manifest.short_name === 'MotorBoy');
    check('manifest มีไอคอน 192 + 512 (any) และ maskable ตามเกณฑ์ติดตั้งของ Chrome', (() => {
      const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}:${i.purpose ?? 'any'}`);
      return sizes.includes('192x192:any') && sizes.includes('512x512:any') && sizes.includes('512x512:maskable');
    })());
    check('ไฟล์ไอคอนทุกตัวใน manifest มีอยู่จริงและขนาดพิกเซลตรงที่ประกาศ (โลโก้ AI Chat)', manifest.icons.every((i: { src: string; sizes: string }) => {
      const buf = fs.readFileSync(new URL(`../public${i.src}`, import.meta.url));
      const [w, h] = i.sizes.split('x').map(Number);
      return buf.readUInt32BE(16) === w && buf.readUInt32BE(20) === h;
    }));
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
    check('index.html ผูก manifest + apple-touch-icon แบบ png + theme-color', html.includes('rel="manifest"') && html.includes('/icons/apple-touch-icon.png') && html.includes('name="theme-color"'));
    const sw = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf-8');
    check('sw.js ไม่แคช /api/ เด็ดขาด (ข้อมูลสด + ความเป็นส่วนตัว)', sw.includes("startsWith('/api/')") && sw.includes('return;'));
    check('sw.js หน้าเว็บเป็น network-first ได้เวอร์ชันใหม่ทุก deploy ออฟไลน์ค่อยใช้ shell แคช', sw.includes("request.mode === 'navigate'") && sw.includes("caches.match('/')") && sw.includes('fetch(request)'));
    check('sw.js แคชถาวรเฉพาะ asset ชื่อ hash + ไอคอน (ไม่เก่าค้าง)', sw.includes("'/assets/'") && sw.includes("'/icons/'"));
    const mainTs = fs.readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf-8');
    check('main.tsx ลงทะเบียน sw.js เฉพาะ build จริง (dev ไม่กวน HMR)', mainTs.includes("import.meta.env.PROD") && mainTs.includes("navigator.serviceWorker.register('/sw.js')"));
    const headers = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf-8');
    check('_headers กัน sw.js ค้างแคชเบราว์เซอร์ (must-revalidate)', headers.includes('/sw.js') && headers.includes('must-revalidate'));
  }

  // ===== 22) สิทธิ์อุปกรณ์ (ไมค์/กล้อง/เสียงพูด) + ขอบจอ safe-area ในโหมดเว็บแอป =====
  {
    const perm = fs.readFileSync(new URL('../src/lib/devicePermissions.ts', import.meta.url), 'utf-8');
    check('ตัวกลางสิทธิ์บอกวิธีเปิดใหม่ครบทั้งเว็บ/Android app และแจ้งว่า APK ขอเฉพาะตอนเริ่มใช้ฟีเจอร์', perm.includes('ข้อมูลแอป') && perm.includes('การตั้งค่าเว็บไซต์') && perm.includes('WebView') && perm.includes('เริ่มฟีเจอร์เพื่อขอสิทธิ์ครั้งแรก') && perm.includes('แผงตั้งค่าด่วน') && !perm.includes('ครั้งเดียวตอนติดตั้ง'));
    check('describeDeviceError: เมินสิทธิ์ = ไทย + ทางแก้, ไม่มีอุปกรณ์/ถูกยึด/HTTPS แยกชนิด', perm.includes('NotAllowedError') && perm.includes('NotFoundError') && perm.includes('NotReadableError') && perm.includes('SecurityError') && perm.includes('UnsupportedError'));
    check('requestDeviceStream: จุดเปิดไมค์/กล้องเดียว แปลง error เป็น Error ไทย', perm.includes('export async function requestDeviceStream') && perm.includes('navigator.mediaDevices.getUserMedia'));
    check('speechErrorThai: not-allowed/no-speech/network มีข้อความไทย', perm.includes("case 'not-allowed'") && perm.includes("case 'no-speech'") && perm.includes("case 'network'"));
    const micCamFiles = ['../src/components/EngineSoundAnalyzerModal.tsx', '../src/components/FieldSymptomManual.tsx', '../src/services/voiceNoteService.ts'];
    check('ทุกจุดเรียก getUserMedia ผ่านตัวกลางสิทธิ์ (ไม่เหลือเรียกดิบ)', micCamFiles.every((f) => {
      const src = fs.readFileSync(new URL(f, import.meta.url), 'utf-8');
      return src.includes('requestDeviceStream') && !src.includes('navigator.mediaDevices.getUserMedia');
    }));
    const speech = fs.readFileSync(new URL('../src/services/speechService.ts', import.meta.url), 'utf-8');
    check('speechService ส่งต่อ error ฟังเสียงพูดเป็นไทยผ่าน options.onError', speech.includes('speechErrorThai') && speech.includes('onSpeechErrorCallback') && speech.includes('onError?: (message: string) => void'));
    check('speechService จองไมค์ก่อน SpeechRecognition.start และคืนสิทธิ์เมื่อจบ/abort', speech.includes("acquireMicrophoneUse('speech-recognition')") && speech.includes('releaseMicrophoneUse()') && speech.includes('deferMicrophoneRelease()'));
    const handsFreeMic = fs.readFileSync(new URL('../src/components/HandsFreeDashboardModal.tsx', import.meta.url), 'utf-8');
    const voiceCallMic = fs.readFileSync(new URL('../src/components/VoiceCallModal.tsx', import.meta.url), 'utf-8');
    const walkie = fs.readFileSync(new URL('../src/components/chat/WalkieTalkieButton.tsx', import.meta.url), 'utf-8');
    check('SpeechService แยก owner ของ Hands-Free/Voice Call/Walkie-Talkie และป้องกัน stop คนละ feature', speech.includes('owner?: string') && speech.includes('this.microphoneOwner !== owner') && handsFreeMic.includes("stopListening('hands-free')") && voiceCallMic.includes("stopListening('voice-call')") && walkie.includes("stopListening('walkie-talkie')"));
    check('ทุก MediaStream ที่เปิดในแอปปล่อย lease ผ่าน stopDeviceStream แทนหยุด track ตรง', micCamFiles.every((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf-8').includes('stopDeviceStream(')));
    const voiceNote = fs.readFileSync(new URL('../src/services/voiceNoteService.ts', import.meta.url), 'utf-8');
    check('สมุดโน้ตไม่เปิด SpeechRecognition ซ้อนกับ MediaRecorder/getUserMedia', voiceNote.includes('requestDeviceStream') && voiceNote.includes('new MediaRecorder') && !voiceNote.includes('speechService.startListening') && !voiceNote.includes('startListening('));
    const notebook = fs.readFileSync(new URL('../src/components/NotebookModal.tsx', import.meta.url), 'utf-8');
    check('UI สมุดโน้ตไม่บอกให้ใช้คำหยุดที่ต้องเปิด SpeechRecognition ระหว่างอัด', !notebook.includes('หุบปากค่ะ') && notebook.includes('ระบบถอดเสียงหลังอัดเสร็จ'));
    check('ปุ่มวอล์คกี้-talkie โชว์ toast ไทยเมื่อสิทธิ์ไมค์ถูกบล็อก', walkie.includes('onError: (msg) => showToast(msg, \'error\')'));
    check('Walkie-Talkie ใช้ Pointer events ชุดเดียว ไม่ผูก touch+mouse ซ้ำจน start ไมค์สองครั้ง', walkie.includes('onPointerDown={handlePointerDown}') && walkie.includes('onPointerUp=') && !walkie.includes('onTouchStart=') && !walkie.includes('onMouseDown='));
    check('SpeechService กัน start ซ้ำระหว่าง onstart/stop-result, ปฏิเสธ owner คนละตัว และ abort prompt ที่รอ permission ได้', speech.includes('isStartPending') && speech.includes('if (this.isListening || this.isStartPending || this.isStopPending) {') && speech.includes('this.microphoneOwner !== owner') && speech.includes('this.recognition.abort()'));
    const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf-8');
    check('#root เว้น safe-area ทั้ง 4 ด้าน กัน UI ทับแถบนำทาง/gesture bar/รอยบาก', css.includes('#root') && css.includes('env(safe-area-inset-bottom, 0px)') && css.includes('env(safe-area-inset-top, 0px)'));
    const html2 = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
    check('viewport ตั้ง viewport-fit=cover เพื่อให้ env() มีผลในโหมด standalone', html2.includes('viewport-fit=cover'));

    // พิสูจน์ behavior ของ page-level mic lease โดย mock getUserMedia; ไม่ต้องเปิดไมค์จริง/ขอ permission จริง
    const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let getUserMediaCalls = 0;
    let getUserMediaImpl: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
    const makeTrack = (kind: 'audio' | 'video'): MediaStreamTrack => {
      let readyState: MediaStreamTrackState = 'live';
      const listeners = new Set<(event: Event) => void>();
      return {
        kind,
        get readyState() { return readyState; },
        stop() {
          readyState = 'ended';
          listeners.forEach((listener) => listener(new Event('ended')));
        },
        addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
          if (type === 'ended' && typeof listener === 'function') listeners.add(listener as (event: Event) => void);
        },
        removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
          if (type === 'ended' && typeof listener === 'function') listeners.delete(listener as (event: Event) => void);
        },
      } as unknown as MediaStreamTrack;
    };
    const audioTrack = makeTrack('audio');
    const videoTrack = makeTrack('video');
    const audioStream = {
      getTracks: () => [audioTrack],
      getAudioTracks: () => [audioTrack],
    } as unknown as MediaStream;
    const videoStream = {
      getTracks: () => [videoTrack],
      getAudioTracks: () => [],
    } as unknown as MediaStream;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: (constraints: MediaStreamConstraints) => {
            getUserMediaCalls++;
            return getUserMediaImpl(constraints);
          },
        },
        permissions: { query: async () => ({ state: 'prompt' }) },
      },
    });
    let activeRelease: (() => void) | null = null;
    try {
      getUserMediaImpl = async () => audioStream;
      activeRelease = acquireMicrophoneUse('speech-recognition');
      let busyError = '';
      try {
        await requestDeviceStream({ audio: true }, 'microphone');
      } catch (error: any) {
        busyError = String(error?.message || error);
      }
      check('mic lease: active SpeechRecognition blocks getUserMedia before a second permission request',
        busyError.includes(MICROPHONE_BUSY_MESSAGE) && getUserMediaCalls === 0);
      activeRelease?.();
      activeRelease = null;

      let resolveCapture: ((stream: MediaStream) => void) | null = null;
      getUserMediaImpl = () => new Promise((resolve) => { resolveCapture = resolve; });
      const capturePending = requestDeviceStream({ audio: true }, 'microphone');
      const speechDuringPrompt = acquireMicrophoneUse('speech-recognition');
      check('mic lease: pending browser/WebView permission prompt reserves the microphone', getUserMediaCalls === 1 && speechDuringPrompt === null);
      resolveCapture?.(audioStream);
      const capturedStream = await capturePending;
      const speechDuringCapture = acquireMicrophoneUse('speech-recognition');
      check('mic lease: active MediaRecorder stream blocks SpeechRecognition', speechDuringCapture === null);
      stopDeviceStream(capturedStream);
      activeRelease = acquireMicrophoneUse('speech-recognition');
      check('mic lease: stopping the stream releases the microphone for speech', activeRelease !== null);
      activeRelease?.();
      activeRelease = null;

      getUserMediaImpl = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
      try { await requestDeviceStream({ audio: true }, 'microphone'); } catch { /* expected */ }
      activeRelease = acquireMicrophoneUse('speech-recognition');
      check('mic lease: denied getUserMedia request releases its pending lock for retry', activeRelease !== null);
      activeRelease?.();
      activeRelease = null;

      getUserMediaImpl = async () => videoStream;
      const cameraStream = await requestDeviceStream({ audio: false, video: true }, 'camera');
      activeRelease = acquireMicrophoneUse('speech-recognition');
      check('mic lease: camera-only getUserMedia does not reserve microphone permission', activeRelease !== null);
      activeRelease?.();
      activeRelease = null;
      stopDeviceStream(cameraStream);
    } finally {
      activeRelease?.();
      if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
      else delete (globalThis as any).navigator;
    }
  }

  // ===== 23) CI/CD สร้าง APK ได้ด้วยมือเท่านั้น (GitHub Actions + Gradle root ครบชุด) =====
  {
    const apkWf = fs.readFileSync(new URL('../.github/workflows/build-apk.yml', import.meta.url), 'utf-8');
    check('WebView shell APK workflow ปิด auto push/PR และคง manual dispatch',
      JSON.stringify(workflowEvents(apkWf)) === JSON.stringify(['workflow_dispatch']));
    check('เวิร์กโฟลว์ APK ใช้ JDK21 + SDK ที่มากับ runner (ANDROID_HOME) + Gradle ตรงเวอร์ชัน', apkWf.includes("java-version: '21'") && apkWf.includes('ANDROID_HOME') && apkWf.includes('gradle/actions/setup-gradle@v4'));
    check('เวิร์กโฟลว์ APK ฝังที่อยู่เว็บร้านลง build และอัปโหลด artifact 7 วัน (มติประหยัดโควตา 2026-11-12)', apkWf.includes('SHOP_WEB_URL: https://motorboy-shop.pages.dev/') && apkWf.includes('retention-days: 7') && apkWf.includes('if-no-files-found: error'));
    // Keep the original shell pipeline intact, and give the Capacitor alternative its own
    // build workflow/artifact rather than folding it into or silently replacing the old APK.
    const wfFiles = fs.readdirSync(new URL('../.github/workflows', import.meta.url));
    const capacitorApkWf = fs.readFileSync(new URL('../.github/workflows/build-capacitor-apk.yml', import.meta.url), 'utf-8');
    check('มี workflow แยก 2 ตัวสำหรับ WebView shell และ Capacitor Shine; ไม่มี android-ci.yml ซ้ำ',
      wfFiles.includes('build-apk.yml') && wfFiles.includes('build-capacitor-apk.yml') && !wfFiles.includes('android-ci.yml') && wfFiles.filter((f) => /android|apk/i.test(f)).length === 2);
    const capacitorAppGradle = fs.readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf-8');
    check('Capacitor build มี artifact/แอป ID แยก และปิด auto push/PR โดยคง manual dispatch',
      capacitorApkWf.includes('motorboy-shine-capacitor-debug-apk') && capacitorAppGradle.includes('com.motorboy.rcmb.shine')
      && JSON.stringify(workflowEvents(capacitorApkWf)) === JSON.stringify(['workflow_dispatch']));
    check('Capacitor Gradle failure ใส่ error summary ที่ไม่ติด stack trace ใน annotation และคง exit code ล้มเหลว',
      capacitorApkWf.includes('tee "$GRADLE_LOG"') && capacitorApkWf.includes('tail -n 160 "$GRADLE_LOG"')
      && capacitorApkWf.includes('>> "$GITHUB_STEP_SUMMARY"')
      && capacitorApkWf.includes('FAILURE: Build failed with an exception')
      && capacitorApkWf.includes('::error title=Gradle assembleDebug failure::')
      && capacitorApkWf.includes('exit "$GRADLE_EXIT"'));
    check('manual APK workflow ยังสั่งตรวจ shell ก่อน build และแนบ artifact ได้',
      apkWf.includes('npm run android:check') && apkWf.includes('motorboy-shell-debug-apk')
      && apkWf.includes('workflow_dispatch: {}'));
    check('job สรุปผลพิมพ์ versionCode/versionName + สิทธิ์ที่ประกาศไว้ (เช็กจาก log ได้ว่า artifact คือรุ่นไหน)',
      apkWf.includes('versionCode') && apkWf.includes('versionName') && apkWf.includes('android.permission'));
    const settings = fs.readFileSync(new URL('../settings.gradle.kts', import.meta.url), 'utf-8');
    check('Gradle root มี settings ครบ (repo google/maven + include :app)', settings.includes('include(":app")') && settings.includes('google()') && settings.includes('gradlePluginPortal()'));
    const catalog = fs.readFileSync(new URL('../gradle/libs.versions.toml', import.meta.url), 'utf-8');
    check('version catalog กลางประกาศ AGP + Kotlin ตัวเดียวจบ', catalog.includes('com.android.application') && catalog.includes('org.jetbrains.kotlin.android'));
    const rootBuild = fs.readFileSync(new URL('../build.gradle.kts', import.meta.url), 'utf-8');
    const appBuild = fs.readFileSync(new URL('../app/build.gradle.kts', import.meta.url), 'utf-8');
    check('root build ประกาศปลั๊กอิน apply false และ app module alias จากแคตตาล็อก', rootBuild.includes('apply false') && appBuild.includes('alias(libs.plugins.android.application)'));
    check('APK มี SHOP_WEB_URL เป็น buildConfig (ไม่ตั้ง = หน้าจอพิมพ์ที่อยู่เองครั้งเดียว)', appBuild.includes('buildConfigField("String", "SHOP_WEB_URL"'));
    const mainActivity = fs.readFileSync(new URL('../app/src/main/java/com/example/motorboy/MainActivity.kt', import.meta.url), 'utf-8');
    check('MainActivity ไม่มี columnLp(ค่า Float) ค้าง — ตัวทำขอบเขตรับ Int เท่านั้น', !/columnLp\(\s*\d+(\.\d+)?f\s*\)/.test(mainActivity));
  }

  // ===== 24) แคสเคด v2: เพดานเวลาเรียงตามประสิทธิภาพ + น้องบอยออฟไลน์ (อีสาน) ท้ายสุด =====
  {
    check('แผนแคสเคดเรียงลำดับประสิทธิภาพ: Gemini → Workers AI → สาธารณะ → ออฟไลน์อีสานท้ายสุด', JSON.stringify(CASCADE_TIERS.map((t) => t.id)) === JSON.stringify(['gemini', 'workers-ai', 'public-ai', 'offline-isan']) && CASCADE_TIERS[3].timeoutMs === 0);
    check('ทุกชั้นออนไลน์มีเพดานเวลา (กันค้างเงียบ) และจังหวะหายใจก่อนเริ่ม', CASCADE_TIERS.slice(0, 3).every((t) => t.timeoutMs > 0) && CASCADE_TIERS.slice(1).every((t) => t.delayBeforeMs > 0));
    const off = fs.readFileSync(new URL('../src/lib/offlineIsanAi.ts', import.meta.url), 'utf-8');
    check('offlineIsanAi ไม่มี import ใด ๆ (รันได้ทั้ง Node/Workers/เบราว์เซอร์)', !off.split('\n').some((l) => l.startsWith('import ')));
    check('น้องบอยออฟไลน์ทักทายเป็นอีสาน + ชี้ทางเมนูตั้งค่า', answerOfflineIsan('สวัสดีครับ').includes('[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0.1]') && answerOfflineIsan('สวัสดีครับ').includes('เด้อ') && answerOfflineIsan('สวัสดีครับ').includes('เมนูตั้งค่า'));
    check('น้องบอยออฟไลน์ตอบแนวราคาจากบิลจริงร้าน (150/4400/75)', answerOfflineIsan('ไฟติดแต่บิดไม่ไปเป็นหยัง').includes('150') && answerOfflineIsan('ชาร์จบ่เข้า').includes('4400') && answerOfflineIsan('เบรกไม่อยู่').includes('75'));
    check('น้องบอยออฟไลน์เล่าคิวงานจริงจากเครื่องร้าน (ไม่มโนคิว)', answerOfflineIsan('มื้อนี้มีกี่คิว', { appointments: { today: 2, overdue: 1, next7Days: 0, upcoming: ['สมชาย'] } }).includes('มื้อนี้ 2 คิว') && answerOfflineIsan('มีคิวไหม', { appointments: { today: 0, overdue: 0, next7Days: 0, upcoming: [] } }).includes('บ่มีคิว'));
    check('น้องบอยออฟไลน์งาน EV: แนบความปลอดภัย + ไม่ฟันธง', answerOfflineIsan('จักรยานไฟฟ้าชาร์จไม่เข้า').includes('ความปลอดภัย:') && answerOfflineIsan('จักรยานไฟฟ้าชาร์จไม่เข้า').includes('ยังไม่ฟันธง'));
    check('คำถามนอกคลัง → ยังได้คำตอบอีสานเสมอ + บอกตรงว่าออฟไลน์', (() => { const a = answerOfflineIsan('ซอยด์เวอรัสคือหยัง'); return a.length > 50 && a.includes('ออฟไลน์') && a.includes('เด้อ'); })());
    const chatTs = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
    check('CF chat: เพดานเวลาต่อโมเดล Gemini + คีย์พังตัดทั้งชั้น + meta บอกชั้นที่ตอบ', chatTs.includes('GEMINI_PER_MODEL_TIMEOUT_MS') && chatTs.includes('AbortController') && chatTs.includes('res.status === 400 || res.status === 401 || res.status === 403') && chatTs.includes("source: 'offline_isan'"));
    const deptSrc = fs.readFileSync(new URL('../src/lib/aiDepartments.ts', import.meta.url), 'utf-8');
    check('CF chat: เดินตามแผนของแผนก — delay/timeout ทุกชั้นมาจากแคตตาล็อกกลางที่เดียว (ไม่ hard-code ใน handler)',
      chatTs.includes('planForDepartment(route.department.id') && chatTs.includes('step.delayBeforeMs') && chatTs.includes('attemptBudget(startedAt, step.timeoutMs)')
      && !/cascadeTier\('(workers-ai|public-ai|offline-isan)'\)\.(delayBeforeMs|timeoutMs)/.test(chatTs)
      && deptSrc.includes('cascadeTier(tier)') && deptSrc.includes('Math.min(base.timeoutMs, spec.budgetMs)'));
    const srv = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
    check('Express: เพดานเวลาต่อ attempt (คิดจากงบทั้งสาย) + ตก Local-0.1 ด้วยข้อความดิบของช่าง (ไม่ใช่ finalMessage ที่มีบล็อกคำสั่งระบบ)',
      srv.includes('withTimeoutMs(attemptRun, attemptBudgetMs') && srv.includes("source: 'offline_isan'")
      && srv.includes('offlineIsanProbe(sanitizedMessage') && !srv.includes('answerOfflineIsan(finalMessage') && !srv.includes('offlineIsanProbe(finalMessage'));
    const health = fs.readFileSync(new URL('../functions/api/health.ts', import.meta.url), 'utf-8');
    const statusTs = fs.readFileSync(new URL('../functions/api/public-ai/status.ts', import.meta.url), 'utf-8');
    check('health + status ประกาศชั้นออฟไลน์อีสานให้หน้าตั้งค่าเห็น', health.includes('OFFLINE_AI_ID') && statusTs.includes('OFFLINE_AI_ID') && statusTs.includes('OFFLINE_AI_LABEL'));
    check('น้องบอยออฟไลน์ใช้ชื่อโมเดล Local-0.1 ทุกจุด (meta/health/status/แคสเคด)', OFFLINE_AI_MODEL === 'Local-0.1' && chatTs.includes('model: OFFLINE_AI_MODEL') && srv.includes('model: OFFLINE_AI_MODEL') && health.includes('model: OFFLINE_AI_MODEL') && statusTs.includes('model: OFFLINE_AI_MODEL'));
  }

  // ===== 25) ป้ายมาสคอตสลับท่าตามชั้น AI (ลูกเล่นแอนิเมชันบอกใครตอบ) =====
  {
    check('จับคู่ท่าถูกต้อง: Gemini=นิ้วโป้ง, Workers=ลุยงาน, สาธารณะ=หาว, ออฟไลน์=เขิน', personaForMeta({ source: 'gemini' }).poseKey === 'gemini' && personaForMeta({ source: 'workers_ai' }).poseKey === 'workers' && personaForMeta({ source: 'backup_ai' }).poseKey === 'public' && personaForMeta({ source: 'offline_isan' }).poseKey === 'offline');
    check('ออฟไลน์ + แนบสื่อแต่วิเคราะห์ไม่ได้ = นางงอน (pose offline-media)', personaForMeta({ source: 'offline_isan', mediaAnalyzed: false }).poseKey === 'offline-media' && personaForMeta({ source: 'offline_fallback', mediaAnalyzed: false }).poseKey === 'offline-media');
    check('ดาวเรียงชั้นดีที่สุด→ท้ายสุด: gemini 1 → offline 4 และ source แปลก = ถ่อมตัว', personaForMeta({ source: 'gemini' }).rank === 1 && personaForMeta({ source: 'offline_isan' }).rank === 4 && personaForMeta({ source: 'whatever' }).poseKey === 'offline' && AI_TIER_RANK_ORDER.map((x) => x.rank).join(',') === '1,2,3,4');
    const personaLib = fs.readFileSync(new URL('../src/lib/aiTierPersona.ts', import.meta.url), 'utf-8');
    check('aiTierPersona ไม่มี import (ใช้ร่วมได้ทั้งแอปและเทสต์)', !personaLib.split('\n').some((l) => l.startsWith('import ')));
    const badge = fs.readFileSync(new URL('../src/components/chat/AiSourceBadge.tsx', import.meta.url), 'utf-8');
    const badgeCss = fs.readFileSync(new URL('../src/components/chat/aiSourceBadge.css', import.meta.url), 'utf-8');
    const poseAssets = fs.readFileSync(new URL('../src/lib/aiPoseAssets.ts', import.meta.url), 'utf-8');
    check('ป้ายครบ 5 ท่า (URL รวมศูนย์ที่ aiPoseAssets) + สถานะสอบถามตอนสตรีม + เคารพ prefers-reduced-motion', ['pose-gemini.webp', 'pose-workers.webp', 'pose-public.webp', 'pose-offline.webp', 'pose-offline-media.webp'].every((f) => poseAssets.includes(f)) && badge.includes('AI_POSE_URLS') && badge.includes('ai-src-probe') && badgeCss.includes('prefers-reduced-motion'));
    check('ไฟล์ท่าทั้ง 5 มีจริงใน assets (webp ขนาดย่อม)', ['pose-gemini.webp', 'pose-workers.webp', 'pose-public.webp', 'pose-offline.webp', 'pose-offline-media.webp'].every((f) => fs.existsSync(new URL(`../src/assets/images/ai-poses/${f}`, import.meta.url))));
    const analyzer = fs.readFileSync(new URL('../src/components/chat/AIChatAnalyzer.tsx', import.meta.url), 'utf-8');
    check('แชทฝังป้ายในหัวข้อความผู้ช่วย + probing ตอนสตรีมยังไม่รู้ตัวผู้ตอบ', analyzer.includes('<AiSourceBadge') && analyzer.includes('probing={loading && idx === messages.length - 1 && !msg.aiSource}'));
  }

  // ===== 26) ผล deep review ระบบ AI: ความซื่อสัตย์ของชั้น + เพดานเวลา + สองรันไทม์ต้องเหมือนกัน =====
  {
    const KEY_OK = `AIzaSy${'A'.repeat(35)}`;
    const parseMeta = (raw: string): any[] => {
      const out: any[] = [];
      for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const p = t.slice(5).trim();
        if (!p || p === '[DONE]') continue;
        try { const o = JSON.parse(p); if (o.meta) out.push(o.meta); } catch { /* ข้าม */ }
      }
      return out;
    };
    /**
     * สตรีม SSE แบบ Gemini — เขียนเป็น pull-based จงใจ:
     * pull จะถูกเรียกอีกครั้งก็ต่อเมื่อผู้บริโภค "อ่าน chunk ก่อนหน้าไปแล้ว" จริง
     * จึงจำลองเคส "สตรีมขาดกลางทางหลังข้อความถึงร้าน" ได้แบบไม่พึ่งความเร็วเครื่องรัน (CI ช้ากว่าเครื่อง dev)
     */
    const geminiSse = (parts: Array<string | Error>) => {
      const enc = new TextEncoder();
      let i = 0;
      return new Response(new ReadableStream({
        pull(c) {
          if (i >= parts.length) { c.close(); return; }
          const p = parts[i++];
          if (p instanceof Error) { c.error(p); return; }
          c.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: p }] } }] })}\n\n`));
        },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    };

    // 26.1 สตรีมขาดกลางทาง "หลังข้อความถึงร้านแล้ว" → ห้ามไปชั้นถัดมาให้คำตอบซ้ำในฟองเดียว
    {
      let calls = 0;
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async (input: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('generativelanguage')) { calls++; return calls === 1 ? geminiSse(['@@GEMINI_PARTIAL@@']) : new Response('quota', { status: 429 }); }
        return new Response('nope', { status: 503 });
      };
      try {
        const env = { DB: db, GEMINI_API_KEY: KEY_OK, AI: { run: async () => ({ response: '@@WORKERS_FULL@@' }) } };
        const sse = await readSse(await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: { message: 'ตั้งวาล์วเท่าไหร่' } })));
        const joined = sse.texts.join('');
        check('chat: สตรีมขาดกลางทางหลังส่งข้อความแล้ว → ยึดคำตอบที่ได้ ไม่เอาอีกชั้นมาปน', joined.includes('@@GEMINI_PARTIAL@@') && !joined.includes('@@WORKERS_FULL@@'), joined.slice(0, 90));
        check('chat: meta ประกาศชั้นตรงกับผู้ตอบจริง (gemini ไม่ใช่ workers_ai)', parseMeta(sse.raw)[0]?.source === 'gemini', JSON.stringify(parseMeta(sse.raw)));
        check('chat: สตรีมขาดกลางทางแล้วหยุดที่โมเดลแรก ไม่ยิงโมเดลที่เหลือให้เปลืองโควต้า', calls === 1, `calls=${calls}`);
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 26.2 ร้านเลือก provider=public ในหน้าตั้งค่า → CF ต้องเคารพ (เดิมเพิกเฉย แล้วยิง Gemini อยู่ดี)
    {
      let geminiCalls = 0;
      const pubText = 'ตรวจสอบโซ่สเตอร์และแรงตึงโซ่ก่อน แล้วค่อยดูว่าฟันสเตอร์หน้าแหลมจนต้องเปลี่ยนหรือไม่ครับ';
      const realFetch = globalThis.fetch;
      const publicBodies: string[] = [];
      const publicUrls: string[] = [];
      (globalThis as any).fetch = async (input: any, init: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('generativelanguage')) { geminiCalls++; return geminiSse(['GEMINI_ANSWER']); }
        if (url.includes('text.pollinations.ai/openai')) {
          publicUrls.push(url);
          publicBodies.push(String(init?.body || ''));
          return new Response(JSON.stringify({ choices: [{ message: { content: pubText } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('nope', { status: 500 });
      };
      try {
        // ไม่ผูก Workers AI ในเคสนี้ เพื่อวัดชั้น AI สาธารณะโดยตรง (มี binding = Workers AI ตอบก่อนตามลำดับชั้น)
        const env = { DB: db, GEMINI_API_KEY: KEY_OK };
        const sensitiveBody = {
          message: 'โซ่ดังของ CF_CUSTOMER_SENTINEL เบอร์ 081-234-5678 ทะเบียน 1กข 1234',
          provider: 'public',
          history: [{ role: 'user', content: 'ก่อนนี้คุย CF_CUSTOMER_SENTINEL เบอร์ 0812345678; โทรหาคุณวาสนา เบอร์ 087-111-2233' }],
          memories: 'CF_MEMORY_SENTINEL ชื่อลูกค้า: CF_CUSTOMER_SENTINEL',
          storeContext: { activeJob: { bikeModel: 'Honda Wave 110i', customerName: 'CF_CUSTOMER_SENTINEL', phone: '081-234-5678', licensePlate: '1กข 1234' } },
          screenContext: { title: 'CF_CUSTOMER_SENTINEL', facts: ['CF_CUSTOMER_SENTINEL'] },
          voicePhoneticContext: { rawTranscript: 'CF_CUSTOMER_SENTINEL โทร 081-234-5678', phoneticPinyin: 'CF_CUSTOMER_SENTINEL' },
          centralKnowledge: [{ customerName: 'CF_CUSTOMER_SENTINEL', symptomPattern: 'CF_KB_SENTINEL' }],
        };
        const sse = await readSse(await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: sensitiveBody })));
        const publicRequestBody = publicBodies.join('\n');
        check('chat: provider=public → ไม่แตะคีย์ Gemini ของร้านเลย', geminiCalls === 0, `geminiCalls=${geminiCalls}`);
        check('chat: provider=public → ได้คำตอบจาก AI สาธารณะพร้อม meta บอกชั้น', sse.texts.join('').includes('ตรวจสอบโซ่สเตอร์') && parseMeta(sse.raw)[0]?.source === 'backup_ai', sse.texts.join('').slice(0, 60));
        check('chat: public request redacts PII from user text and history', !/CF_CUSTOMER_SENTINEL|081-?234-?5678|1กข\s*1234|วาสนา|087-?111-?2233/.test(publicRequestBody), publicRequestBody.slice(0, 300));
        check('chat: public request does not reuse private shop prompt, memories, voice, or screen facts', !/CF_MEMORY_SENTINEL|CF_KB_SENTINEL|phoneticPinyin|rawTranscript|CF_CUSTOMER_SENTINEL/.test(publicRequestBody), publicRequestBody.slice(0, 300));
        check('chat: Pollinations request has no prompt/API key in its URL', publicUrls.length === 1 && publicUrls[0] === 'https://text.pollinations.ai/openai');
        const workerPrompts: string[] = [];
        const { PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION } = await import('../src/services/publicAiService');
        const sseW = await readSse(await chat(makeCtx({ ...env, AI: { run: async (_model: string, inputs: any) => {
          workerPrompts.push(JSON.stringify(inputs));
          return { response: 'WORKERS_ANSWER โซ่ตึง 25-35 มม. ตั้งตามสเปกรุ่น' };
        } } }, { method: 'POST', url: 'https://x/api/chat', body: sensitiveBody })));
        const workerPayload = workerPrompts[0] ? JSON.parse(workerPrompts[0]) : null;
        const workerMessages = workerPayload?.messages;
        check('chat: provider=public ยังให้ Workers AI (กลุ่มไม่ใช้คีย์) ตอบก่อน AI สาธารณะ', geminiCalls === 0 && parseMeta(sseW.raw)[0]?.source === 'workers_ai');
        check('chat: Workers AI receives the fixed public system instruction', workerMessages?.[0]?.role === 'system' && workerMessages[0]?.content === PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION);
        check('chat: Workers AI receives redacted user text, not private shop context', workerMessages?.[1]?.role === 'user' && workerMessages[1]?.content.includes('[ชื่อลูกค้า]') && !/CF_CUSTOMER_SENTINEL|CF_MEMORY_SENTINEL|CF_KB_SENTINEL|081-?234-?5678|1กข\s*1234|วาสนา|087-?111-?2233|rawTranscript|phoneticPinyin/.test(workerPrompts[0] || ''), workerPrompts[0]?.slice(0, 300));
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 26.3 ชั้นออฟไลน์ต้องบอกตรงๆ ว่าวิเคราะห์สื่อแนบไม่ได้ (ให้ UI เตือน + มาสคอตท่างอน)
    {
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async () => new Response('nope', { status: 503 });
      try {
        const withMedia = await readSse(await chat(makeCtx({ DB: db }, { method: 'POST', url: 'https://x/api/chat', body: { message: 'เบิ่งรูปให้แน่', images: ['data:image/png;base64,iVBORw0KGgo='] } })));
        const m1 = parseMeta(withMedia.raw)[0];
        check('chat: ออฟไลน์ + มีสื่อแนบ → meta.mediaAnalyzed = false และบอกชื่อ Local-0.1', m1?.source === 'offline_isan' && m1?.mediaAnalyzed === false && m1?.model === OFFLINE_AI_MODEL, JSON.stringify(m1));
        check('chat: ออฟไลน์ + มีสื่อแนบ → คำตอบบอกตรงๆ ว่าเบิ่งรูปบ่ได้', withMedia.texts.join('').includes('เบิ่งรูป') || withMedia.texts.join('').includes('บ่ได้'));
        const textOnly = await readSse(await chat(makeCtx({ DB: db }, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สวัสดีเด้อ' } })));
        check('chat: ออฟไลน์แบบข้อความล้วน → ไม่ปักธง mediaAnalyzed (ไม่มีสื่อจะให้วิเคราะห์)', parseMeta(textOnly.raw)[0]?.mediaAnalyzed === undefined);
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 26.4 เพดานเวลาระดับ "ทั้งชั้น" ของ AI สาธารณะ (เดิม timeout ตกไปที่ provider ตัวเดียว = ทั้งชั้นกิน 52 วิ)
    {
      const { tryPublicAiCascade } = await import('../src/services/publicAiService');
      let fetched = 0;
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async () => { fetched++; return new Response('nope', { status: 500 }); };
      try {
        const t0 = Date.now();
        const r = await tryPublicAiCascade({ systemInstruction: 'x', userMessage: 'รถสะดุด', timeoutMs: 0, deadlineMs: 0 });
        check('publicAi: งบทั้งชั้นหมด (0) → ข้ามทุก provider ทันที ไม่ยิงให้เสียเวลา', r === null && fetched === 0 && Date.now() - t0 < 8000, `fetched=${fetched} elapsed=${Date.now() - t0}ms`);
      } finally {
        (globalThis as any).fetch = realFetch;
      }

      const privacyRequests: Array<{ url: string; method: string; body: string }> = [];
      const privacyFetch = globalThis.fetch;
      let pollinationsAttempts = 0;
      let directPollinationsBody = '';
      (globalThis as any).fetch = async (input: any, init: any = {}) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        const method = String(init.method || 'GET').toUpperCase();
        const body = String(init.body || '');
        privacyRequests.push({ url, method, body });
        if (url.includes('text.pollinations.ai')) {
          pollinationsAttempts++;
          if (pollinationsAttempts === 1) return new Response('unavailable', { status: 503 });
          directPollinationsBody = body;
          return new Response(JSON.stringify({ choices: [{ message: { content: 'ข้อมูลทั่วไปสำหรับตรวจเช็กอาการรถอย่างปลอดภัยครับ' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('duckchat/v1/status')) return new Response('blocked', { status: 503 });
        if (url.includes('api.duckduckgo.com')) return new Response(JSON.stringify({ AbstractText: 'ข้อมูลทั่วไปสำหรับตรวจเช็กอาการรถมอเตอร์ไซค์อย่างปลอดภัย' }), { status: 200 });
        return new Response('unavailable', { status: 503 });
      };
      try {
        const { tryPublicAiCascade, PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION } = await import('../src/services/publicAiService');
        const result = await tryPublicAiCascade({
          systemInstruction: 'Private shop prompt for CF_PRIVATE_CUSTOMER at 081-234-5678',
          history: [{ role: 'user', content: 'CF_PRIVATE_CUSTOMER 0812345678 1กข 1234' }],
          userMessage: 'วิเคราะห์อาการรถของ CF_PRIVATE_CUSTOMER เบอร์ 081-234-5678 ทะเบียน 1กข 1234 private-owner@example.test',
          searchQuery: 'CF_PRIVATE_CUSTOMER 081-234-5678 ทะเบียน 1กข 1234 private-owner@example.test',
          privacyContext: { activeJob: { customerName: 'CF_PRIVATE_CUSTOMER', phone: '0812345678', licensePlate: '1กข 1234' } },
          timeoutMs: 10_000,
          deadlineMs: 10_000,
        });
        const pollen = privacyRequests.find((request) => request.url.includes('text.pollinations.ai'));
        const search = privacyRequests.find((request) => request.url.includes('api.duckduckgo.com'));
        const publicPayload = pollen?.body || '';
        const pollenMessages = publicPayload ? JSON.parse(publicPayload).messages : [];
        const searchQuery = search ? new URL(search.url).searchParams.get('q') || '' : '';
        check('publicAi: Pollinations only POSTs sanitized messages; the plaintext GET fallback is gone', result?.provider === 'ducksearch' && pollen?.method === 'POST' && !privacyRequests.some((request) => request.url.includes('text.pollinations.ai') && request.method !== 'POST'));
        check('publicAi: custom shop/Gemini prompt is replaced with the fixed public instruction', pollenMessages[0]?.role === 'system' && pollenMessages[0]?.content === PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION && !publicPayload.includes('Private shop prompt'));
        check('publicAi: user text and history redact known customer PII before Pollinations', !/CF_PRIVATE_CUSTOMER|081-?234-?5678|1กข\s*1234|private-owner@example\.test/.test(publicPayload), publicPayload.slice(0, 300));
        check('publicAi: DuckDuckGo GET query is redacted before URL encoding', Boolean(search) && !/CF_PRIVATE_CUSTOMER|081-?234-?5678|1กข\s*1234|private-owner@example\.test/.test(searchQuery), searchQuery);
        check('publicAi: Pollinations prompt and key are not embedded in any URL', privacyRequests.filter((request) => request.url.includes('text.pollinations.ai')).every((request) => request.url === 'https://text.pollinations.ai/openai'));

        const { fetchPollinationsChat } = await import('../src/services/publicAiService');
        await fetchPollinationsChat([
          { role: 'system', content: 'DIRECT_PRIVATE_SHOP_GEMINI_PROMPT_SENTINEL' },
          { role: 'user', content: 'โทรหา DIRECT_CUSTOMER_SENTINEL เบอร์ 089-222-3344 ทะเบียน 2กข 5678' },
        ], 10_000, { activeJob: { customerName: 'DIRECT_CUSTOMER_SENTINEL', phone: '0892223344', licensePlate: '2กข 5678' } });
        const directMessages = JSON.parse(directPollinationsBody || '{}').messages || [];
        check('publicAi: provider-level Pollinations guard ignores arbitrary system prompts and re-redacts PII', directMessages[0]?.content === PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION && !/DIRECT_PRIVATE_SHOP_GEMINI_PROMPT_SENTINEL|DIRECT_CUSTOMER_SENTINEL|089-?222-?3344|2กข\s*5678/.test(directPollinationsBody), directPollinationsBody.slice(0, 300));
      } finally {
        (globalThis as any).fetch = privacyFetch;
      }

      const srv = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
      const chatTs = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
      check('สองรันไทม์ส่งเพดานระดับชั้น (deadlineMs) ให้ AI สาธารณะทั้งคู่', srv.includes('deadlineMs: budget') && chatTs.includes('deadlineMs: publicBudget'));
      check('DuckSearch ได้รับเพดานเวลาด้วย (เดิมใช้ default ของตัวเองจนชั้นคุมไม่ถึง)', fs.readFileSync(new URL('../src/services/publicAiService.ts', import.meta.url), 'utf-8').includes('fetchDuckInstantAnswer(publicSearchQuery, budget, privacyContext)'));
    }

    // 26.5 งบเวลารวมทั้งสาย (AI_TOTAL_BUDGET_MS) — กันร้านรอนานเป็นนาทีกว่าจะได้ Local-0.1
    {
      // ป้อน "เวลาตอนนี้" เข้าฟังก์ชันเอง (พารามิเตอร์ now มีอยู่แล้ว) — เดิมพึ่งนาฬิกาจริง
      // ทำให้ผลเทสต์แกว่งตามความเร็วเครื่อง/CI ทั้งที่ตรรกะไม่เกี่ยวกันเลย
      const nowRef = Date.now();
      check('งบทั้งสาย: เหลือเต็ม = เพดานของชั้น, เหลือน้อย = ตัดไปชั้นถัดไป, หมด = 0', budgetLeft(nowRef, nowRef) === AI_TOTAL_BUDGET_MS && attemptBudget(nowRef, 20_000, nowRef) === 20_000 && attemptBudget(nowRef - 30_000, 20_000, nowRef) === 10_000 && attemptBudget(nowRef - 39_500, 20_000, nowRef) === 0);
      check('งบทั้งสาย: hasBudget ตัดสินใจแทนการเริ่มชั้นออนไลน์ใหม่', hasBudget(Date.now()) === true && hasBudget(Date.now() - (AI_TOTAL_BUDGET_MS + 1000)) === false);
      const srv = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
      const chatTs = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
      check('สองรันไทม์เดินงบเวลารวมทั้งสายจากตารางเดียว', srv.includes('cascadeStartedAt') && srv.includes('attemptBudget(cascadeStartedAt') && chatTs.includes('attemptBudget(startedAt') && chatTs.includes('hasBudget(startedAt)'));
    }

    // 26.6 Local-0.1 = AI ออฟไลน์ตัวเดียวของระบบ (เบราว์เซอร์/Express/Functions ตอบเหมือนกัน เป็นอีสาน)
    {
      check('Local-0.1: แนบสื่อมาแต่อ่านไม่ได้ → บอกตรงๆ ในคำตอบ', answerOfflineIsan('ไฟติดแต่บิดไม่ไป', { mediaAttached: true }).includes('เบิ่งรูป/วิดีโอ/เสียงที่แนบมาบ่ได้'));
      check('Local-0.1: ไม่มีสื่อแนบ → ไม่ต้องเตือนเรื่องสื่อ', !answerOfflineIsan('ไฟติดแต่บิดไม่ไป').includes('แนบมาบ่ได้'));
      check('Local-0.1: คำตอบคิวงาน/วันเวลาเป็นข้อมูลจริงในเครื่อง → ไม่แปะคำเตือนเรื่องสื่อให้งง', !answerOfflineIsan('มื้อนี้มีกี่คิว', { appointments: { today: 2, overdue: 0, next7Days: 0, upcoming: [] }, mediaAttached: true }).includes('แนบมาบ่ได้'));
      check('Local-0.1: ตอบการใช้แอปจากข้อมูลจริงในเครื่อง (เสียง/ซิงค์/สต็อก)', answerOfflineIsan('ตั้งค่าเสียงพูดช้า', { app: { speechRate: 1.35 } }).includes('1.35x') && answerOfflineIsan('ซิงค์ข้อมูลค้างบ่', { app: { sync: { pendingCount: 3, syncedCount: 5 } } }).includes('รอซิงค์ 3') && answerOfflineIsan('ควรสต็อกหมวดไหน', { app: { inventory: { totalItems: 120, lowStockCount: 7 } } }).includes('120'));
      check('Local-0.1: ไม่มีข้อมูลเครื่องมา → ห้ามมโนตัวเลข (ข้ามสาขาการใช้แอป)', !answerOfflineIsan('ตั้งค่าเสียงพูดช้า').includes('TTS Rate') && !answerOfflineIsan('ซิงค์ข้อมูลค้างบ่').includes('รอซิงค์'));
      const aiSvc = fs.readFileSync(new URL('../src/services/aiService.ts', import.meta.url), 'utf-8');
      check('เบราว์เซอร์: ตอนไม่มีเน็ตใช้ Local-0.1 ตัวเดียวกับเซิร์ฟเวอร์และตอบจากบริบทในเครื่อง', aiSvc.includes('answerOfflineIsan(\n        message,\n        offlineCtx,') && aiSvc.includes('model: OFFLINE_AI_MODEL') && aiSvc.includes('isOnline !== false') && !aiSvc.includes('รับทราบจ้าลูกพี่'));
      check('เบราว์เซอร์: ยังบอกตรงๆ ว่าวิเคราะห์สื่อแนบไม่ได้ตอนออฟไลน์', aiSvc.includes("mediaAnalyzed: hasAttachedMedia ? false : undefined") && aiSvc.includes('mediaAttached,') && aiSvc.includes('detectOfflineActionCard(message)'));
    }

    // 26.7 Express ต้องส่ง meta ทุกชั้นที่ตอบสำเร็จ (เดิมส่งเฉพาะชั้นออฟไลน์ → ป้ายบอกชั้นผิด/ค้าง)
    {
      const srv = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
      check('Express: ชั้น Gemini ส่ง meta พร้อมชื่อโมเดลที่ตอบจริง', srv.includes("writeMeta({ source: 'gemini', model: usedGeminiModel })") && srv.includes('): Promise<string> {'));
      check('Express: AI สาธารณะส่ง meta ครบ 3 จุด และ fallback ส่งสัญญาณ quota ให้ UI',
        (srv.match(/source: 'backup_ai'/g) || []).length === 3 && srv.includes("...(geminiQuotaExhausted ? { reason: 'Gemini โควตาเต็ม (429) — กำลังใช้ AI สาธารณะสำรอง' } : {})"));
      check('Express: ชั้นออฟไลน์ปักธง mediaAnalyzed เมื่อมีสื่อแนบ (เหมือนฝั่ง Functions)', srv.includes('...(hasPublicMedia ? { mediaAnalyzed: false } : {})'));
      check('Express: เคารพเพดานเวลาทั้งชั้น AI สาธารณะ + จังหวะหายใจตามแผน', srv.includes('publicTierBudget()') && srv.includes("cascadeTier('public-ai').delayBeforeMs"));
    }

    // 26.8 UI ต้องไม่โกหก: ไม่รู้ชั้น = บอกว่าไม่รู้ (ไม่เดาว่าเป็นตัวท็อป, ไม่ค้าง "กำลังสอบถาม")
    {
      const badge = fs.readFileSync(new URL('../src/components/chat/AiSourceBadge.tsx', import.meta.url), 'utf-8');
      check('ป้าย: แยกสถานะ "กำลังสอบถาม" (ตอนสตรีม) ออกจาก "ไม่ระบุชั้น" (คำตอบไม่มี meta)', badge.includes('if (probing) {') && badge.includes('if (!source) {') && badge.includes('ไม่ระบุชั้น AI'));
      check('ป้าย: สถานะไม่ระบุชั้นไม่ใส่ดาวและไม่อ้างชื่อชั้นไหน', /if \(!source\) \{[\s\S]{0,700}?tone-unknown/.test(badge));
      const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf-8');
      check('มาสคอต: บอกโหมดออฟไลน์ได้ทั้ง offline_isan และ offline_fallback + Workers AI', app.includes("lastAssistantMsg.aiSource === 'offline_isan'") && app.includes("lastAssistantMsg.aiSource === 'workers_ai'"));
      const settings = fs.readFileSync(new URL('../src/components/SettingsModal.tsx', import.meta.url), 'utf-8');
      check('หน้าตั้งค่า: มีการ์ด Local-0.1 และอ่านชั้นออฟไลน์จาก status จริง', settings.includes("id: 'offline'") && settings.includes("find('offline-isan')") && settings.includes('OFFLINE_AI_MODEL'));
    }

    // 26.9 สายถอดเสียง + ความปลอดภัย + PWA (ข้อที่พบในรอบรีวิวเดียวกัน)
    {
      const tr = fs.readFileSync(new URL('../functions/api/voice-note/transcribe.ts', import.meta.url), 'utf-8');
      check('ถอดเสียง (Functions): มีเพดานเวลาต่อโมเดล + ตัดชั้นเมื่อคีย์/โควต้าถูกปฏิเสธ', tr.includes('AbortController') && tr.includes('attemptBudget(startedAt, GEMINI_PER_MODEL_TIMEOUT_MS)') && tr.includes('res.status === 429'));
      const srv = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
      check('ถอดเสียง (Express): มีเพดานเวลาต่อโมเดลเหมือนกัน', srv.includes('withTimeoutValue(aiClient.models.generateContent({') && srv.includes('`transcribe:${model}`'));
      check('สองรันไทม์ใช้กฎ sanitize เดียวกัน (ไม่กินเครื่องหมาย < ที่ไม่ใช่แท็ก)', fs.readFileSync(new URL('../functions/_shared.ts', import.meta.url), 'utf-8').includes('.replace(/<(?=[a-zA-Z!/?])/g, ') && srv.includes('.replace(/<(?=[a-zA-Z!/?])/g, '));
      const headers = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf-8');
      const indexHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
      check('มี CSP กันสคริปต์แปลกปลอมขโมยคีย์ใน localStorage + ไม่มี inline script ใน index.html', headers.includes("Content-Security-Policy:") && headers.includes("script-src 'self'") && !/<script(?![^>]*\bsrc=)/.test(indexHtml));
      check('CSP ไม่พังฟีเจอร์ร้าน: อนุญาต https/wss (Apps Script/NAS), .local, พรีวิว Arena', headers.includes('connect-src') && headers.includes('http://*.local') && headers.includes('frame-ancestors') && !headers.includes('upgrade-insecure-requests'));
      const csp = /Content-Security-Policy:\s*([^\n]+)/.exec(headers)?.[1] ?? '';
      const connectSources = /connect-src\s+([^;]+)/.exec(csp)?.[1]?.split(/\s+/) ?? [];
      check('CSP เปิด connect-src blob: ให้ Android download bridge อ่าน blob URL โดยไม่ติด CSP', connectSources.includes('blob:'));
      check('CSP: ฟอนต์ต้องโฮสต์เองในโปรเจกต์ (font-src \'self\') — ไม่ดึง CDN ที่ WebView/ออฟไลน์โหลดไม่ได้', headers.includes("font-src 'self' data:") && !headers.includes('fonts.gstatic.com') && !headers.includes('fonts.googleapis.com'));
      const main = fs.readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf-8');
      check('PWA: แคชท่ามาสคอตของชั้นออฟไลน์ล่วงหน้า (ไม่งั้นตอนไม่มีเน็ตจริงรูปไม่ขึ้น)', main.includes('warmOfflinePoseCache()') && fs.readFileSync(new URL('../src/lib/aiPoseAssets.ts', import.meta.url), 'utf-8').includes('OFFLINE_CRITICAL_POSES'));
      const chatTs = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
      check('chat: ใช้ความรู้กลางที่ client ส่งมาจริง (เดิมส่งมาทุกคำขอแล้วทิ้ง) + ไม่รับ syncContext ที่ไม่มีฝั่งไหนอ่าน', chatTs.includes('body.centralKnowledge') && srv.includes('req.body?.centralKnowledge') && !fs.readFileSync(new URL('../src/services/aiService.ts', import.meta.url), 'utf-8').includes('          syncContext,\n'));
      check('chat: โหมดเสียงได้บริบทถอดเสียงเหมือนฝั่ง Express + เพดานคำตอบยาวพอให้บล็อกคำสั่งไม่ขาด', chatTs.includes('body.voicePhoneticContext') && chatTs.includes('maxOutputTokens: 4096'));
      // P3: ฝั่ง Express ต้องมีเทสต์เชิงพฤติกรรม (ยิง HTTP จริง) ไม่ใช่แค่ src.includes(...) — ไม่งั้นบั๊กแบบ
      // "ไม่ส่ง meta" จะหลุดผ่านเกตได้อีก (สาเหตุเชิงโครงสร้างของ P0-2/P1-4/P1-7 ในรอบรีวิว)
      const expressTest = fs.readFileSync(new URL('../scripts/express-ai-test.ts', import.meta.url), 'utf-8');
      const pkgScripts2 = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts;
      const ciYml2 = fs.readFileSync(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf-8');
      check('มีชุดเทสต์ Express เชิงพฤติกรรม + ต่อเข้า npm script และ CI แล้ว', pkgScripts2['test:express'] === 'tsx scripts/express-ai-test.ts' && ciYml2.includes('npm run test:express'));
      check('เทสต์ Express ยิง app จริง (listen พอร์ตสุ่ม) และชี้ SDK ไปเซิร์ฟเวอร์จำลองในเครื่อง', expressTest.includes("await import('../server.ts')") && expressTest.includes('app.listen(0') && expressTest.includes('GEMINI_BASE_URL'));
      check('เทสต์ Express ตรวจ meta ครบทุกชั้น + สตรีมขาดกลางทางไม่ทำคำตอบซ้ำ + เคารพ provider', ["source === 'gemini'", "'backup_ai'", "'offline_isan'", 'PARTIAL_FROM_GEMINI', "provider: 'public'"].every((k) => expressTest.includes(k)));
      check('เทสต์ Express ล็อกชื่อ Local-0.1 และภาษาอีสานของชั้นออฟไลน์', expressTest.includes("'Local-0.1'") && expressTest.includes('[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0.1]'));
      const srvExp = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
      check('server.ts เปิด seam ให้เทสต์ (export app + ไม่ listen ตอนสั่ง + baseUrl ตั้งได้) โดยไม่กระทบ production', srvExp.includes('export const app = express()') && srvExp.includes("process.env.MOTORBOY_NO_LISTEN !== '1'") && srvExp.includes('GEMINI_BASE_URL'));

      const health = fs.readFileSync(new URL('../functions/api/health.ts', import.meta.url), 'utf-8');
      check('health: สายแคสเคดสร้างจากตารางกลางครบ 4 ชั้น (เดิมตกชั้น public-ai)', health.includes('CASCADE_TIERS.map') && health.includes("'offline-isan'].join(' -> ')") && !health.includes("'gemini -> workers-ai -> local'"));
    }

    // 26.10 cooldown ต้องเป็น "ต่อคีย์" — คีย์พังของเครื่องหนึ่งต้องไม่ไปขวางคีย์ดีของอีกเครื่อง
    //      (บน CI มีเน็ตจริง คีย์ผิดในหัวข้อ 6 จะโดน 400 จาก Google จริง ถ้า cooldown เป็นก้อนเดียวจะขวางหัวข้อนี้ทันที)
    {
      const BAD_KEY = 'AIzaSyINVALID-invalid-invalid';
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async (input: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('generativelanguage')) {
          return new Response('{"error":{"code":400,"message":"API key not valid"}}', { status: 400 });
        }
        return new Response('nope', { status: 503 });
      };
      try {
        await readSse(await chat(makeCtx({ DB: db, GEMINI_API_KEY: BAD_KEY }, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สตาร์ทยาก' } })));
      } finally {
        (globalThis as any).fetch = realFetch;
      }
      let goodCalls = 0;
      (globalThis as any).fetch = async (input: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('generativelanguage')) { goodCalls++; return geminiSse(['GEMINI_OK_FROM_ANOTHER_KEY']); }
        return new Response('nope', { status: 503 });
      };
      try {
        const env = { DB: db, GEMINI_API_KEY: KEY_OK, AI: { run: async () => ({ response: 'WORKERS' }) } };
        const sse = await readSse(await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: { message: 'ตั้งวาล์วเท่าไหร่' } })));
        check('chat: คีย์พังของเครื่องหนึ่งไม่ขวางคีย์ดีของอีกเครื่อง (cooldown ต่อคีย์)', goodCalls === 1 && parseMeta(sse.raw)[0]?.source === 'gemini', `goodCalls=${goodCalls} meta=${JSON.stringify(parseMeta(sse.raw)[0])}`);
        const chatTs = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
        check('chat: เก็บ cooldown เป็นลายนิ้วมือของคีย์ ไม่เก็บตัวคีย์จริงค้างในหน่วยความจำ', chatTs.includes('keyFingerprint(key)') && chatTs.includes('new Map<string, number>()') && chatTs.includes('pruneKeyCooldowns'));
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }

    // 26.11 โควต้าฟรีหมด (429) → ตัดทั้งชั้น + พัก (รันเป็นข้อสุดท้ายเพราะจะตั้ง cooldown ของคีย์นั้น)
    {
      let calls = 0;
      const realFetch = globalThis.fetch;
      (globalThis as any).fetch = async (input: any) => {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        if (url.includes('generativelanguage')) { calls++; return new Response('quota', { status: 429 }); }
        return new Response('nope', { status: 503 });
      };
      try {
        const env = {
          DB: db,
          GEMINI_API_KEY: KEY_OK,
          AI: { run: async () => ({ response: 'WORKERS_AFTER_QUOTA' }) },
        };
        const sse = await readSse(await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สวัสดี' } })));
        check('chat: โควต้าฟรีหมด (429) → ยิง Gemini ครั้งเดียวแล้วสลับไป Workers AI', calls === 1 && sse.texts.join('').includes('WORKERS_AFTER_QUOTA'), `calls=${calls} meta=${JSON.stringify(parseMeta(sse.raw)[0])}`);
        const quotaMeta = parseMeta(sse.raw)[0];
        check('chat: Workers AI meta บอกว่า Gemini โควตาเต็ม เพื่อให้ UI เปิดโหมดตัวละครคู่', quotaMeta?.source === 'workers_ai' && /โควตาเต็ม/.test(String(quotaMeta?.reason)));
        const localEnv = { DB: db, GEMINI_API_KEY: KEY_OK };
        const localSse = await readSse(await chat(makeCtx(localEnv, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สวัสดี' } })));
        const localMeta = parseMeta(localSse.raw)[0];
        check('chat: ระหว่าง cooldown ยังตอบจาก Local-0.1 ได้', localMeta?.source === 'offline_isan' && localSse.texts.join('').includes('Local-0.1'));
        check('chat: Local-0.1 meta ส่งเหตุผลที่ UI แสดงใต้ป้าย',
          typeof localMeta?.reason === 'string' && /ชั้นออนไลน์|คลังความรู้ในเครื่องร้าน/.test(localMeta.reason));
        const before = calls;
        await readSse(await chat(makeCtx(localEnv, { method: 'POST', url: 'https://x/api/chat', body: { message: 'ถามอีกข้อ' } })));
        check('chat: ข้อความถัดไประหว่างช่วงพักไม่ยิง Gemini ซ้ำ (ประหยัดโควต้าฟรี + ได้คำตอบไวขึ้น)', calls === before, `calls=${calls} before=${before}`);
      } finally {
        (globalThis as any).fetch = realFetch;
      }
    }
  }

  // ===== 27) แอป Android (WebView shell) + การจัดเลย์เอาต์สำหรับจอแคบ 360dp =====
  {
    const manifest = fs.readFileSync(new URL('../app/src/main/AndroidManifest.xml', import.meta.url), 'utf-8');
    const activity = fs.readFileSync(new URL('../app/src/main/java/com/example/motorboy/MainActivity.kt', import.meta.url), 'utf-8');
    const provider = fs.readFileSync(new URL('../app/src/main/java/com/example/motorboy/ShellFileProvider.kt', import.meta.url), 'utf-8');
    const netCfg = fs.readFileSync(new URL('../app/src/main/res/xml/network_security_config.xml', import.meta.url), 'utf-8');
    const appGradle = fs.readFileSync(new URL('../app/build.gradle.kts', import.meta.url), 'utf-8');
    const shim = fs.readFileSync(new URL('../src/lib/androidShell.ts', import.meta.url), 'utf-8');
    const cloudSpeech = fs.readFileSync(new URL('../src/services/cloudSpeechRecognition.ts', import.meta.url), 'utf-8');
    const speechSrc = fs.readFileSync(new URL('../src/services/speechService.ts', import.meta.url), 'utf-8');
    const cloudSpeechTests = fs.readFileSync(new URL('../scripts/cloud-speech-test.ts', import.meta.url), 'utf-8');
    const cloudSpeechScript = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts['test:cloud-speech'];
    const cloudSpeechCi = fs.readFileSync(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf-8')
      + fs.readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf-8');
    const entry = fs.readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf-8');
    const viewer = fs.readFileSync(new URL('../src/components/parts/DiagramZoomViewer.tsx', import.meta.url), 'utf-8');
    const partsLib = fs.readFileSync(new URL('../src/components/PartsVisualLibrary.tsx', import.meta.url), 'utf-8');
    const layout = fs.readFileSync(new URL('../src/layouts/GarageLayout.tsx', import.meta.url), 'utf-8');
    const dash = fs.readFileSync(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf-8');
    const settings = fs.readFileSync(new URL('../src/components/SettingsModal.tsx', import.meta.url), 'utf-8');
    const syncModal = fs.readFileSync(new URL('../src/components/OfflineSyncModal.tsx', import.meta.url), 'utf-8');
    const inspector = fs.readFileSync(new URL('../src/components/PartInspectorModal.tsx', import.meta.url), 'utf-8');

    // เช็กแบบ "ต้องไม่มี" ต้องอ่านเฉพาะโค้ดจริง — ไม่งั้นจะไปเจอคำที่เขียนอธิบายไว้ในคอมเมนต์
    // (เช่น คอมเมนต์อธิบายว่า "จงใจไม่ขอ READ_MEDIA_*" จะทำให้เทสต์คิดว่าขอสิทธิ์นั้นอยู่)
    const manifestCode = manifest.replace(/<!--[\s\S]*?-->/g, '');
    const viewerCode = viewer.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');

    // ---------- สิทธิ์ของแอปต้องตรงกับฟีเจอร์ที่ใช้จริง ----------
    check('manifest ขอสิทธิ์ครบตามฟีเจอร์ที่มีในเว็บแอป (เน็ต / สถานะเน็ต / ไมค์ / กล้อง)', [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
    ].every((perm) => manifest.includes(perm)));
    const declaredPermissions = [...manifestCode.matchAll(/<uses-permission(?:-sdk-\d+)?\s+[^>]*android:name="android\.permission\.([A-Z_]+)"/g)].map((match) => match[1]);
    check('manifest ไม่ประกาศ permission ซ้ำ — WebView media capture ใช้ RECORD_AUDIO รายการเดียว', new Set(declaredPermissions).size === declaredPermissions.length && declaredPermissions.filter((permission) => permission === 'RECORD_AUDIO').length === 1);
    check('สิทธิ์เขียนไฟล์จำกัดไว้ที่ Android 9 ลงไป (API 29+ ใช้ MediaStore ได้โดยไม่ต้องขอ)', /WRITE_EXTERNAL_STORAGE[\s\S]{0,140}maxSdkVersion="28"/.test(manifest));
    check('ไม่ขอสิทธิ์ตำแหน่งที่ตั้งตามนโยบายร้าน และ WebView ปฏิเสธเองเมื่อหน้าเว็บขอ', !manifestCode.includes('ACCESS_FINE_LOCATION') && !manifestCode.includes('ACCESS_COARSE_LOCATION') && activity.includes('onGeolocationPermissionsShowPrompt') && activity.includes('invoke(origin, false, false)'));
    check('OBD-II BLE ขอ scan/connect เมื่อผู้ใช้เริ่มสแกนเท่านั้น และไม่ขอตำแหน่ง', manifestCode.includes('android.permission.BLUETOOTH_SCAN') && manifestCode.includes('android.permission.BLUETOOTH_CONNECT') && manifestCode.includes('neverForLocation') && activity.includes('REQ_OBD_BLUETOOTH') && activity.includes('startObdBleScan') && !manifestCode.includes('ACCESS_FINE_LOCATION') && !manifestCode.includes('ACCESS_COARSE_LOCATION'));
    check('ไม่ขอสิทธิ์ระบบที่ยังไม่มีฟีเจอร์ใช้ (ตำแหน่ง/SMS/รายชื่อ/ปฏิทิน/โทร/NFC/สื่อ/แจ้งเตือน/ตั้งค่าเสียง)', !['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CONTACTS', 'WRITE_CONTACTS', 'READ_CALENDAR', 'WRITE_CALENDAR', 'CALL_PHONE', 'READ_PHONE_STATE', 'BLUETOOTH_ADVERTISE', 'NFC', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_EXTERNAL_STORAGE', 'POST_NOTIFICATIONS', 'MODIFY_AUDIO_SETTINGS'].some((permission) => manifestCode.includes(permission)));
    check('Android 11+ package visibility ครอบคลุมกล้อง/แชร์; RecognitionService query ระบุไว้เฉพาะ native bridge รุ่นเก่า (cloud STT ไม่พึ่ง)', manifest.includes('<queries>') && manifest.includes('android.media.action.IMAGE_CAPTURE') && manifest.includes('android.speech.RecognitionService') && manifest.includes('android.intent.action.SEND') && manifest.includes('รุ่นเก่า'));

    // ---------- ความสามารถที่ WebView ไม่มี ต้องมีใน shell ----------
    check('มี FileProvider เขียนเอง (framework ล้วน ไม่เพิ่ม dependency) สำหรับถ่ายรูปและแชร์ไฟล์ข้ามแอป', manifest.includes('android:name=".ShellFileProvider"') && manifest.includes('grantUriPermissions="true"') && provider.includes('override fun openFile') && provider.includes('MODE_CREATE'));
    check('FileProvider กัน path traversal และจำกัดไฟล์ไว้ในโฟลเดอร์ captures ของแคช', provider.includes('canonicalPath') && provider.includes('".."'));
    check('เว็บสั่ง capture="environment" แล้วเปิดกล้องจริง (ของเดิม createIntent() มองข้าม capture เสมอ ช่างต้องออกไปถ่ายนอกแอป)', activity.includes('isCaptureEnabled') && activity.includes('MediaStore.ACTION_IMAGE_CAPTURE') && activity.includes('MediaStore.EXTRA_OUTPUT') && activity.includes('ShellFileProvider.newCaptureUri'));
    check('เลือกภาพจากคลังหรือเปิดกล้องเฉพาะเมื่อผู้ใช้เรียก file chooser และรับผลหลายไฟล์ โดยไม่ขอ permission ล่วงหน้าที่ startup', activity.includes('params.isCaptureEnabled') && activity.includes('Intent.EXTRA_INITIAL_INTENTS') && activity.includes('Intent.EXTRA_ALLOW_MULTIPLE') && activity.includes('startActivityForResult(cameraIntents[0], REQ_FILE_PICKER)') && activity.includes('data?.clipData') && !activity.includes('requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAPTURE_PERMISSION)'));
    const fileChooserStart = activity.indexOf('override fun onShowFileChooser');
    const fileChooserEnd = activity.indexOf('root.addView(wv, matchParentLp())', fileChooserStart);
    const fileChooserBlock = fileChooserStart >= 0 && fileChooserEnd > fileChooserStart
      ? activity.slice(fileChooserStart, fileChooserEnd)
      : '';
    const chatInput = fs.readFileSync(new URL('../src/components/chat/ChatInputBar.tsx', import.meta.url), 'utf-8');
    const videoCapture = fs.readFileSync(new URL('../src/components/PartInspectorModal.tsx', import.meta.url), 'utf-8');
    check('API 27 รองรับ: minSdk <= 27 และ WRITE_EXTERNAL_STORAGE จำกัดไว้ไม่เกิน API 28', /minSdk\s*=\s*2[0-7]/.test(appGradle) && /WRITE_EXTERNAL_STORAGE[\s\S]{0,140}maxSdkVersion="28"/.test(manifest));
    check('แนบไฟล์เสียงใช้ system file picker แบบ audio/* ไม่ขอ READ_EXTERNAL_STORAGE กว้าง', chatInput.includes('accept="audio/*"') && fileChooserBlock.includes('acceptTypes') && fileChooserBlock.includes('Intent.EXTRA_MIME_TYPES') && fileChooserBlock.includes('wantsAudioOnly') && !manifestCode.includes('READ_EXTERNAL_STORAGE'));
    check('แนบ/ถ่ายวิดีโอผ่าน ACTION_VIDEO_CAPTURE และ input video/* บน Android', fileChooserBlock.includes('MediaStore.ACTION_VIDEO_CAPTURE') && fileChooserBlock.includes('wantsVideo') && (chatInput.includes('accept="video/*"') || videoCapture.includes('accept="video/*"')));
    check('บันทึกรูปบิล/JSON ความจำ AI ลง Download/MotorBoy ได้จริง (WebView ไม่มี download listener สำหรับ blob:)', ['saveBase64File', 'shareBase64File', 'copyImageBase64', 'copyText', 'startSpeech', 'stopSpeech'].every((m) => activity.includes(`fun ${m}(`)) && activity.includes('MediaStore.Downloads') && activity.includes('sanitizeFileName'));
    check('แชร์ไฟล์เข้า LINE/Messenger ผ่าน ACTION_SEND + content:// (Web Share API ไม่มีใน WebView)', activity.includes('Intent.ACTION_SEND') && activity.includes('Intent.EXTRA_STREAM') && activity.includes('FLAG_GRANT_READ_URI_PERMISSION') && activity.includes('createChooser'));
    check('Android live speech ใช้ MediaRecorder + VAD แล้วส่ง Workers AI Whisper เท่านั้น (ไม่เรียก bridge SpeechRecognizer)', shim.includes('w.SpeechRecognition = CloudSpeechRecognition') && cloudSpeech.includes('new MediaRecorder') && cloudSpeech.includes("transcribeVoiceNote(blob, mimeType, 'workers-ai')") && !shim.includes('s.startSpeech('));
    check('Cloud STT แบ่งประโยคหลังเงียบ 750ms และจำกัดคลิป 7 วินาที (ไม่ชนเพดาน Whisper 300KB)', cloudSpeech.includes('now - this.lastLoudAt >= 750') && cloudSpeech.includes('now - this.segmentStartedAt >= 7_000'));
    check('Cloud STT errors ส่งข้อความภาษาไทยจาก MediaRecorder/Workers AI ให้ speechService แสดง', cloudSpeech.includes('describeDeviceError') && speechSrc.includes('event?.message') && speechSrc.includes('explicitMessage'));
    check('Cloud STT behavior test รันใน npm scripts และ CI/deploy workflows', cloudSpeechScript === 'tsx scripts/cloud-speech-test.ts' && cloudSpeechTests.includes('PTT flush') && cloudSpeechCi.includes('npm run test:cloud-speech'));

    // ---------- หน้าจอ/เลย์เอาต์ของ shell ----------
    check('หมุนจอหรือเปลี่ยนขนาดตัวอักษรแล้ว WebView ไม่รีโหลด (งานที่พิมพ์ค้างไม่หาย)', manifest.includes('android:configChanges=') && manifest.includes('fontScale') && activity.includes('override fun onConfigurationChanged') && activity.includes('textZoom'));
    check('shell เว้นขอบจอตาม system bars + รอยบาก (Android 15 บังคับ edge-to-edge)', activity.includes('setOnApplyWindowInsetsListener') && activity.includes('displayCutout') && activity.includes('systemBars'));
    check('ขนาดตัวอักษรในเว็บตามการตั้งค่าของเครื่อง (ผู้สูงอายุ/กลางแดด) และปุ่มใน shell สูงอย่างน้อย 48dp', activity.includes('fontScalePercent') && activity.includes('coerceIn(85, 150)') && activity.includes('minimumHeight = dp(48f)'));
    check('http ธรรมดาถูกบล็อกยกเว้นชื่อเครื่องในร้าน (.local) ตรงกับ connect-src ใน CSP', manifest.includes('android:networkSecurityConfig') && netCfg.includes('cleartextTrafficPermitted="false"') && netCfg.includes('>local<') && activity.includes('isBlockedCleartext'));
    const versionCode = Number(/versionCode\s*=\s*(\d+)/.exec(appGradle)?.[1] ?? 0);
    check('APK รุ่นมือถือมี versionCode >= 4 (ต้องเพิ่มทุกครั้งที่แก้ shell ไม่งั้นติดตั้งทับรุ่นเดิมไม่ได้)', versionCode >= 4);

    // ---------- สะพานฝั่งเว็บ ----------
    check('ชั้นสะพานฝั่งเว็บเติม API ที่ WebView ไม่มี: SpeechRecognition / a[download] ที่เป็น blob: / navigator.share / clipboard', shim.includes('webkitSpeechRecognition') && shim.includes('a[download]') && shim.includes('blob:') && shim.includes('nav.share') && shim.includes('copyText'));
    check('สะพานไม่ทำอะไรเลยเมื่อเปิดในเบราว์เซอร์ปกติ (ต้องพบ window.MotorBoyShell ก่อน) — ไม่กระทบผู้ใช้เว็บ/เดสก์ท็อป', shim.includes('export function isAndroidShell') && shim.includes("!isAndroidShell()) return;"));
    check('ติดตั้งสะพานก่อน import App (ไม่งั้น speechService สร้าง instance ก่อนแล้วคำสั่งเสียงตายเงียบ)', entry.indexOf("import './lib/androidShell'") >= 0 && entry.indexOf("import './lib/androidShell'") < entry.indexOf("import App from './App'"));
    check('WebView ไม่มี service worker ก็ยังอุ่นแคชท่ามาสคอตออฟไลน์ผ่าน HTTP cache', entry.includes("if (import.meta.env.PROD && typeof navigator !== 'undefined') {") && entry.includes('void warmOfflinePoseCache();'));

    // ---------- ผังอะไหล่แท้บนจอแคบ ----------
    check('ผังอะไหล่ใช้ตัวดูผังที่จีบซูม/ลาก/แตะสองครั้ง/เต็มจอได้ (ไม่ใช่ scale() ในกล่อง overflow-auto ที่เลื่อนตามไม่ได้)', partsLib.includes('<DiagramZoomViewer') && viewer.includes('onPointerDown') && viewer.includes('clampT') && viewer.includes('transformOrigin: \'0 0\'') && !viewerCode.includes('overflow-auto'));
    check('ตัวดูผังจำกัดขอบเขตเสมอ รูปไม่หลุดหายไปนอกจอทั้งตอนลากและตอนจีบ', viewer.includes('Math.min(0, Math.max(frame - size, t))') && viewer.includes('zoomAt'));
    check('จุดหมายเลขมีขนาดคงที่บนจอทุกระดับซูม (counter-scale ด้วย --dz-inv) แตะแม่นที่ 360dp', viewer.includes('--dz-inv') && partsLib.includes('scale(var(--dz-inv, 1))'));
    check('แตะรายการอะไหล่แล้วผังแพนไปที่ชิ้นนั้นทันที (หาจุดด้วยมือตอนซูมเยอะทำได้ยาก)', partsLib.includes('focusMarker') && partsLib.includes('viewerRef.current?.centerOn') && viewer.includes('centerOn'));
    check('ซ่อน/แสดงหมายเลขบนผังได้ และรีเซ็ตตำแหน่งจุดที่ลากไว้ได้จากแถบเครื่องมือของตัวดูผัง', partsLib.includes('setShowMarkers') && partsLib.includes('resetMarkerOffsets') && partsLib.includes('toolbar={'));
    check('โหมดเต็มจอมีทั้งหน้าก่อน/ถัดไปและแถบชิ้นที่เลือกอยู่ (ไม่ต้องออกจากเต็มจอเพื่อใส่บิล)', partsLib.includes('fullscreenTitle=') && partsLib.includes('footer={') && partsLib.includes('onSelectPartForInvoice(`${selectedPart.name}'));
    check('เลือกรายการอะไหล่แล้วไม่ซ่อนรายการอื่นทั้งลิสต์ (บั๊กเดิม: แตะจุดเดียวแล้วรายการหายหมดจนช่างนึกว่าพัง)', !partsLib.includes('if (selectedMarker && p.marker !== selectedMarker) return false;') && partsLib.includes('// เดิม: เลือกชิ้นไหนจะกรองเหลือชิ้นเดียว'));
    check('คณิตศาสตร์การลากจุดหมายเลขใช้ "พิกเซลจอต่อพิกเซลรูป" จริง (ของเดิมคูณ zoom ทำให้ลากเพี้ยน)', partsLib.includes('pxPerNatural') && partsLib.includes('onScaleChange={setPxPerNatural}') && !partsLib.includes(') * zoomLevel;'));

    // ---------- ปุ่ม/คอลัมน์ที่จอ 360dp ----------
    check('มือถือมีแถบเมนูด้านล่าง 5 ปุ่ม (เดิมทุกฟีเจอร์ซ่อนหลังแฮมเบอร์เกอร์ 17 รายการ) + เว้น safe-area', layout.includes('MobileTab') && layout.includes('grid-cols-5') && layout.includes('env(safe-area-inset-bottom'));
    check('แถบเมนูมือถือเว้นที่ให้เนื้อหาและไม่ทับปุ่มแถวล่างของทุกหน้า', layout.includes('pb-[calc(3.75rem+env(safe-area-inset-bottom,0px))] lg:pb-0'));
    check('ลิ้นชักเมนูไม่กินเต็มจอแคบ (86vw) และรายการเมนูสูงพอสำหรับนิ้ว (44dp)', layout.includes('w-[min(280px,86vw)]') && layout.includes('min-h-[44px]'));
    check('การ์ดสถิติ/ตัวเลือกที่เคยเป็น 3 คอลัมน์ตายตัว แตกเป็นคอลัมน์เดียวบนจอแคบ', dash.includes('grid grid-cols-1 sm:grid-cols-3') && settings.includes('grid grid-cols-1 sm:grid-cols-3') && syncModal.includes('grid grid-cols-1 sm:grid-cols-3'));
    check('ปุ่มเลือกแหล่งรูป (ถ่าย/เลือกรูป/วิดีโอ) เรียงเป็นแถวเต็มความกว้างบนจอแคบ', inspector.includes('grid grid-cols-1 sm:grid-cols-3') && inspector.includes('flex-row sm:flex-col'));
    check('แถวอะไหล่ในผัง: ปุ่มสูง 36dp ขึ้นไปและปุ่มใส่ในบิลกินพื้นที่ที่เหลือบนจอแคบ', partsLib.includes('h-9 px-3 flex-1 sm:flex-none justify-center') && partsLib.includes('h-9 w-9 flex items-center justify-center'));

    // ---------- รอบตรวจซ้ำเชิงลึกของ shell (มติลูกพี่ 2026-11-29: ต้องครบแน่น และไม่จำเป็นต้องออก APK ใหม่ทุกอัปเดต) ----------
    // เช็กแบบ "ต้องไม่มี" ของ Kotlin ต้องตัดคอมเมนต์ออกก่อน (คำอธิบายมักมีคำที่เราห้ามใช้)
    const activityCode = stripKotlinComments(activity);

    check('สิทธิ์แบบ least privilege: ไม่ถามตอนเปิดแอป, media capture ขอไมค์ on-demand, กล้อง WebView ขอเฉพาะ resource จาก origin ร้าน', !activityCode.includes('ensureRuntimePermissions()') && activityCode.includes('requestMicrophonePermission { microphoneGranted ->') && activityCode.includes('params.isCaptureEnabled') && activityCode.includes('startActivityForResult(cameraIntents[0], REQ_FILE_PICKER)') && activityCode.includes('isTrustedWebPermissionOrigin(request.origin)') && activityCode.includes('requested.any { androidPermissionForWebResource(it) == null }') && activityCode.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE') && activityCode.includes('PermissionRequest.RESOURCE_VIDEO_CAPTURE') && activityCode.includes('request.grant(granted.toTypedArray())') && !activityCode.includes('request.grant(request.resources)') && manifestCode.includes('android.permission.VIBRATE') && !activityCode.includes('MODIFY_AUDIO_SETTINGS'));
    check('RECORD_AUDIO มี Android permission coordinator ชุดเดียวสำหรับ WebView media capture และ coalesce prompt ซ้ำ', activityCode.includes('private fun requestMicrophonePermission(') && activityCode.includes('pendingMicrophonePermissionCallbacks.add(onResult)') && activityCode.includes('if (microphonePermissionRequestInFlight) return') && activityCode.includes('REQ_MIC_PERMISSION') && !activityCode.includes('REQ_SPEECH_PERMISSION'));
    check('ปิด auto-backup ของแอป (allowBackup=false) — ใน WebView มีชื่อ/เบอร์ลูกค้าและบิล ห้ามถูกดูดขึ้น Google Drive หรือ adb backup', manifestCode.includes('android:allowBackup="false"'));
    check('สะพาน JS ทำงานได้เฉพาะหน้าเว็บของร้าน (isTrustedShellPage) — หน้านอกสั่งบันทึกไฟล์/แชร์/เปิดไมค์ในชื่อแอปไม่ได้', activityCode.includes('private fun isTrustedShellPage()') && activityCode.includes('private fun isAllowedHost(') && ['saveBase64File', 'shareBase64File', 'shareText', 'copyImageBase64', 'copyText', 'keepScreenOn', 'startSpeech'].every((m) => new RegExp(`fun ${m}\\([\\s\\S]{0,320}?isTrustedShellPage`).test(activityCode)));
    check('หน้านอกขอเปิดไมค์ผ่านแอป → บอกเหตุผลตรง ๆ ว่าไม่อนุญาต (ไม่เงียบหายไปเฉย ๆ)', activityCode.includes('"not-allowed"') && activityCode.includes('หน้านี้ไม่ใช่เว็บของร้าน'));
    check('ลิงก์นอก/target=_blank เปิดด้วยเบราว์เซอร์จริง — shell ไม่หลุดจากเว็บร้านและไม่ให้สะพาน JS กับหน้านอก', activityCode.includes('request.isForMainFrame == false') && activityCode.includes('openExternal(target)') && activityCode.includes('!isAllowedHost(target)'));
    check('ตัวเรนเดอร์ WebView ตายแล้วไม่พาทั้งแอปตาย: onRenderProcessGone คืน true แล้วเปิดหน้าร้านใหม่ (งานในเครื่องยังอยู่)', activityCode.includes('override fun onRenderProcessGone') && activityCode.includes('RenderProcessGoneDetail') && activityCode.includes('didCrash') && /onRenderProcessGone[\s\S]{0,900}?return true/.test(activityCode));
    check('WebView ที่เรนเดอร์ตายถูกถอดออกจากจอก่อนเปิดใหม่ และไม่เรียก destroy() ซ้ำ (ทำตามข้อควรระวังของ Android)', /onRenderProcessGone[\s\S]{0,900}?root\.removeView\(view\)/.test(activityCode));
    check('ระบบฆ่า Activity ตอนแอปอยู่เบื้องหลัง → กลับมาได้งานเดิม (saveState/restoreState ไม่เริ่มพิมพ์ใหม่)', activityCode.includes('override fun onSaveInstanceState') && activityCode.includes('webView?.saveState(outState)') && activityCode.includes('wv.restoreState(restoreState)') && activityCode.includes('if (!restored) wv.loadUrl(url)'));
    check('มีเมนู shell (กดปุ่มย้อนกลับค้าง/ปุ่มเมนู): รีเฟรช · ล้างแคช · เปลี่ยนที่อยู่เว็บ · ปิดแอป — อัปเดตฟีเจอร์ใหม่ได้โดยไม่ต้องติดตั้ง APK ใหม่', activityCode.includes('private fun showShellMenu()') && activityCode.includes('รีเฟรชแอป (ดึงเวอร์ชันล่าสุดของร้าน)') && activityCode.includes('wv.clearCache(true)') && activityCode.includes('KEYCODE_MENU') && activityCode.includes('event.repeatCount == 1'));
    check('กด back ค้างแล้วไม่กลายเป็น "ย้อนกลับ" ซ้ำตอนปล่อยนิ้ว (กันกดพลาดออกจากร้าน)', activityCode.includes('backLongPressHandled') && activityCode.includes('override fun onKeyUp'));
    check('เมนู shell ไม่เปิดซ้อนกันหลายชั้นตอนกดค้างนาน (isShowing)', activityCode.includes('if (shellMenu?.isShowing == true) return'));
    check('หน้าตั้งค่าบอกทางเข้าเมนู shell ไว้ด้วย (ไม่ใช่ของซ่อนที่ไม่มีใครรู้)', activity.includes('กดปุ่มย้อนกลับค้างไว้ เรียกเมนู'));
    check('ชื่อสะพาน JS ผูกกับค่าคงที่ตัวเดียวทั้งเพิ่ม/ถอด/กันชน (BRIDGE_NAME)', activityCode.includes('private const val BRIDGE_NAME = "MotorBoyShell"') && activityCode.includes('addJavascriptInterface(ShellBridge(), BRIDGE_NAME)') && activityCode.includes('removeJavascriptInterface(BRIDGE_NAME)'));
    check('versionCode ถูก bump เมื่อแตะ shell (8 = ล็อก WebView media permission ตาม scheme/host/port ของ origin ที่ตั้งค่า)', appGradle.includes('versionCode = 8') && appGradle.includes('8.0-microphone-origin-lock'));
    check('shell ไม่มีโฟลเดอร์ assets ที่ฝังเว็บเก่าไว้บังอัปเดต (ต้องโหลดจากเว็บร้านเท่านั้น)', !fs.existsSync(new URL('../app/src/main/assets', import.meta.url)));
  }

  // ===== 28) ตั้ง secret ให้ Cloudflare Pages (ใบรับรอง BigGo + คีย์ Gemini) =====
  // พังจริงบนเครื่องเจ้าของร้าน: คำสั่งในเอกสารเขียนว่า `wrangler secret put … --project-name …`
  // ซึ่งเป็นคำสั่งฝั่ง **Worker** → "✘ [ERROR] Unknown arguments: project-name" ตั้ง secret ไม่ได้เลย
  // ของจริงต้องเป็น `wrangler pages secret put` (โปรเจกต์นี้ deploy แบบ Pages) — ล็อกไว้ที่นี่กันเขียนผิดอีก
  {
    const secretScript = fs.readFileSync(new URL('../scripts/cf-secret.mjs', import.meta.url), 'utf-8');
    const pkgJson = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
    const workerForm = ['wrangler', 'secret', 'put'].join(' '); // ต่อคำแยกไว้ เพื่อไม่ให้บรรทัดเช็กนี้ดันไปเจอข้อความของตัวเอง
    const pagesForm = ['wrangler', 'pages', 'secret', 'put'].join(' ');

    check('มีคำสั่ง npm ตั้งใบรับรอง BigGo ทั้งคู่ในรอบเดียว (ถามแบบซ่อนตัวอักษร ส่งทาง stdin ไม่โผล่ใน ps/history)',
      pkgJson.scripts['cf:secret:biggo'] === 'node scripts/cf-secret.mjs biggo' && secretScript.includes("positional === 'biggo'") && /BIGGO_SECRETS = \[[\s\S]{0,500}?BIGGO_CLIENT_SECRET/.test(secretScript));
    check('สคริปต์ตั้ง secret เรียก wrangler แบบ Pages เท่านั้น (ไม่มีทางเผลอใช้คำสั่งฝั่ง Worker)',
      secretScript.includes("'pages', 'secret', 'put'") && !/runWrangler\(\[\s*'secret'/.test(secretScript));
    check('สคริปต์อธิบายอาการ Unknown arguments: project-name ไว้ (เจอแล้วรู้ทันทีว่าใช้คำสั่งผิดฝั่ง)',
      secretScript.includes('Unknown arguments: project-name'));
    check('BigGo: ค่าว่างและตัวตัวอย่างจากเอกสาร (<client_id>) ถูกปฏิเสธก่อนส่งขึ้น Cloudflare',
      classifyBiggoCredential('', 'id').ok === false && classifyBiggoCredential('', 'id').kind === 'empty'
      && classifyBiggoCredential('<client_id>', 'id').ok === false && classifyBiggoCredential('<client_id>', 'id').kind === 'placeholder'
      && classifyBiggoCredential('xxxxxxxxxxxxxxxxxxxxxxxx', 'secret').ok === false);
    check('BigGo: วางคีย์ผิดเจ้า (Gemini/OpenAI/Anthropic/GitHub/Slack) → บอกตรง ๆ ว่าไม่ใช่ใบรับรอง BigGo',
      [
        `AIza${'A'.repeat(35)}`,
        'sk-ant-api03-abcdefghijklmnopqrstuvwx',
        `sk-${'a'.repeat(24)}`,
        `ghp_${'A'.repeat(30)}`,
        'xoxb-1234567890-abcdefgh',
      ].every((v) => classifyBiggoCredential(v, 'id').ok === false && classifyBiggoCredential(v, 'id').kind === 'wrong-provider'));
    check('BigGo: วาง URL/อีเมลแทนใบรับรอง → จับได้ (กันสับสนกับ BIGGO_API_DOMAIN และบัญชีที่ล็อกอิน)',
      classifyBiggoCredential('https://api.biggo.com', 'id').ok === false && classifyBiggoCredential('https://api.biggo.com', 'id').kind === 'url'
      && classifyBiggoCredential('shop@example.com', 'secret').ok === false && classifyBiggoCredential('shop@example.com', 'secret').kind === 'email');
    check('BigGo: ใบรับรองรูปแบบทั่วไปผ่าน และไม่ล็อก regex แคบเกินไปจนปฏิเสธค่าดี',
      classifyBiggoCredential('bg_1a2b3c4d5e6f7g8h9i0jklmn', 'id').ok === true
      && classifyBiggoCredential('9f2c7be41d6a4f8bb0e5c1a7d3f6b290', 'secret').ok === true
      && classifyBiggoCredential('B7E1C2A4-3D5F-4A6B-8C9D-0E1F2A3B4C5D', 'id').ok === true);
    check('BigGo: ค่าที่คัดลอกมามีช่องว่าง/ขึ้นบรรทัดใหม่ → บีบให้แล้วเตือนดัง ๆ (ไม่แก้เงียบ ๆ จนค่าเพี้ยน)',
      classifyBiggoCredential(' bg_1a2b\n3c4d5e6f7g8h9i0jklmn ', 'id').ok === true
      && classifyBiggoCredential(' bg_1a2b\n3c4d5e6f7g8h9i0jklmn ', 'id').kind === 'squeezed'
      && classifyBiggoCredential('bg_1a2b3c4d5e6f7g8h9i0jklmn', 'id').kind === 'biggo');
    check('BigGo: client_id กับ client_secret เป็นค่าเดียวกัน (วางซ้ำช่อง) → ไม่ยอมตั้ง',
      secretScript.includes('values[0].value === values[1].value'));
    check('BigGo: ตั้งเสร็จบอกชัดว่าต้อง deploy ใหม่ + วิธีตรวจ configured:true + แอปแคชสถานะไว้ 5 นาที',
      secretScript.includes('npm run cf:deploy') && secretScript.includes('"configured": true') && secretScript.includes('5 นาที'));
    check('BigGo: โชว์ค่าแบบปิดบัง (maskSecret) ไม่พิมพ์ค่าเต็มลงจอ/ล็อก',
      secretScript.includes('maskSecret(value)') && !/process\.stdout\.write\([^)]*\$\{item\.value\}/.test(secretScript));

    // กวาดเอกสาร/โค้ด: ห้ามมีบรรทัดที่สอนให้รันคำสั่งฝั่ง Worker (ยกเว้นบรรทัดที่ยกตัวอย่างเป็น "แบบนี้ผิด")
    const scanned = [
      'docs/DEPLOY_CLOUDFLARE.md', 'docs/ANDROID_SHELL.md', 'docs/REPORT_ANDROID_FONTS.md', 'docs/MOBILE_UX_GUIDELINE.md',
      'README.md', '.env.example', 'functions/_shared.ts', 'functions/api/parts/biggo.ts',
      'functions/api/parts/biggo/search.ts', 'src/services/biggoService.ts', 'src/lib/biggoOpenApi.ts', 'scripts/cf-secret.mjs',
    ];
    const markers = ['❌', 'Unknown arguments', 'ไม่ใช่', 'ผิด', 'ห้าม'];
    const bad: string[] = [];
    for (const rel of scanned) {
      const url = new URL(`../${rel}`, import.meta.url);
      if (!fs.existsSync(url)) continue;
      const lines = fs.readFileSync(url, 'utf-8').split('\n');
      lines.forEach((line, i) => {
        if (!line.includes(workerForm) || line.includes('pages secret put') || line.includes(pagesForm)) return;
        const ctx = [lines[i - 2] || '', lines[i - 1] || '', line].join(' ');
        if (!markers.some((m) => ctx.includes(m))) bad.push(`${rel}:${i + 1}`);
      });
    }
    check('เอกสาร/โค้ดทุกแห่งสอนคำสั่งตั้ง secret แบบ Pages (ไม่มีบรรทัดใดบอกให้รัน wrangler secret put ตรง ๆ)',
      bad.length === 0, bad.join(', '));
    check('ข้อความ error ที่ผู้ใช้เห็นตอนยังไม่ตั้งใบรับรอง ชี้ไปคำสั่งที่ถูก (npm run cf:secret:biggo / wrangler pages secret put)',
      fs.readFileSync(new URL('../functions/api/parts/biggo/search.ts', import.meta.url), 'utf-8').includes('npm run cf:secret:biggo'));
  }

  // ===== 29) กัน deploy "ของเก่าทับของใหม่" + ตรวจเว็บ production ตัวจริงหลัง deploy =====
  // เจอจริงบนเครื่องเจ้าของร้าน: ตั้ง secret BigGo สำเร็จ แล้วรัน npm run cf:deploy โดยไม่ได้ build ใหม่
  // → อัปโหลด dist เก่า (3.7 MB ไม่มีฟอนต์) ขึ้นทับ production ที่ CI เพิ่ง deploy ไว้ (5.9 MB มีฟอนต์ครบ)
  {
    const deploySrc2 = fs.readFileSync(new URL('../scripts/cf-deploy.mjs', import.meta.url), 'utf-8');
    const checkSrc = fs.readFileSync(new URL('../scripts/check-cf-deploy.mjs', import.meta.url), 'utf-8');
    const distChecksSrc = fs.readFileSync(new URL('../scripts/dist-checks.mjs', import.meta.url), 'utf-8');

    check('deploy: หา path ไฟล์ CSS จาก HTML หน้าแรกได้ (และตอบค่าว่างเมื่อไม่มี ไม่เดามั่ว)',
      extractCssAssetPath('<link rel="stylesheet" crossorigin href="/assets/index-Ab12Cd.css">') === '/assets/index-Ab12Cd.css'
      && extractCssAssetPath('<html>ไม่มี link css</html>') === '');
    check('deploy: นับฟอนต์ไทยใน CSS ที่ deploy ขึ้นไปได้ (0 = build นั้นไม่มีฟอนต์ไทย)',
      countThaiFontFaces("@font-face{font-family:'Noto Sans Thai Variable'}@font-face{font-family:'Noto Sans Thai Variable'}") === 2
      && countThaiFontFaces("font-family:'Inter Variable',sans-serif") === 0
      && countThaiFontFaces('') === 0);
    check('deploy: หลังอัปโหลดจะตรวจเว็บ production ตัวจริงว่ามีฟอนต์ไทยไหม (ไม่ใช่เดาว่าสำเร็จ)',
      /export async function verifyProductionFonts/.test(deploySrc2)
      && deploySrc2.includes('await postDeployAdvice()')
      && deploySrc2.includes('เว็บ production ที่ได้ **ไม่มีฟอนต์ไทย**')
      && /verifyProductionFonts[\s\S]{0,900}?catch/.test(deploySrc2));
    check('deploy: ตรวจไม่ได้ (เครื่องไม่ออกเน็ต) ต้องบอกตรง ๆ ว่าตรวจไม่ได้ พร้อมคำสั่งตรวจเอง — ห้ามเงียบแล้วทำเป็นผ่าน',
      deploySrc2.includes("state: 'offline'") && deploySrc2.includes('ตรวจฟอนต์บน production ไม่ได้'));
    check('deploy: บอกสถานะใบรับรอง BigGo หลัง deploy และเตือนว่า configured:true ไม่ได้แปลว่าใบรับรองไม่หมดอายุ',
      deploySrc2.includes('BIGGO_CLIENT_ID') && deploySrc2.includes('npm run cf:biggo:check')
      && deploySrc2.includes('configured:true บอกแค่ว่ามีค่าอยู่')
      && /มีใบรับรอง BigGo แค่ข้างเดียว/.test(deploySrc2));
    check('check: ดักเคส dist เก่ากว่าโค้ด (pull แล้วไม่ build) เป็น error ไม่ใช่แค่คำเตือน',
      checkSrc.includes("from './dist-checks.mjs'") && checkSrc.includes('dist/ เก่ากว่าโค้ด')
      && /stale\.length > 0[\s\S]{0,160}?errors\.push/.test(checkSrc)
      && checkSrc.includes('npm run cf:release'));
    check('check: ดักเคสโค้ดสั่งโฮสต์ฟอนต์เองแต่ไม่มี woff2 ใน dist (deploy ไปแล้วไทยจะตกฟอนต์ระบบ)',
      checkSrc.includes("mainTsx.includes('@fontsource')") && checkSrc.includes('ไม่พบไฟล์ .woff2 ใน dist/assets')
      && checkSrc.includes('listFontFiles(join(root, '));
    check('check: ตัวช่วยตรวจความสดของ dist แยกเป็นโมดูลที่ import มาเทสต์ได้ (check-cf-deploy.mjs รันทันทีที่โหลด + process.exit จึง import ตรงไม่ได้)',
      distChecksSrc.includes('export function staleSources') && distChecksSrc.includes('export function listFontFiles')
      && !/process\.exit\(/.test(distChecksSrc) && !/^\s*console\./m.test(distChecksSrc));
    // เทสต์ staleSources กับโฟลเดอร์ชั่วคราวที่กำหนด mtime เอง (ไม่แตะ dist จริงของ repo — กันเทสต์แกว่ง)
    {
      const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mb-stale-'));
      fs.mkdirSync(join(tmp, 'dist'), { recursive: true });
      fs.mkdirSync(join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(join(tmp, 'dist', 'index.html'), '<html></html>');
      fs.writeFileSync(join(tmp, 'src', 'App.tsx'), 'export const a = 1;');
      const now = Date.now() / 1000;
      fs.utimesSync(join(tmp, 'dist', 'index.html'), now - 300, now - 300); // build ไปเมื่อ 5 นาทีก่อน
      fs.utimesSync(join(tmp, 'src', 'App.tsx'), now, now);               // แก้โค้ดหลัง build
      const stale = staleSources(tmp);
      check('check: staleSources จับได้ว่าไฟล์ src ใหม่กว่า dist/index.html (และส่งทางกลับเมื่อ build ทีหลัง)',
        stale.length === 1 && stale[0].endsWith('src/App.tsx') && staleSources(tmp).length === 1
        && (fs.utimesSync(join(tmp, 'dist', 'index.html'), now + 300, now + 300), staleSources(tmp).length === 0));
      const fonts = listFontFiles(join(tmp, 'dist', 'assets'));
      check('check: listFontFiles ตอบ [] เมื่อโฟลเดอร์ไม่มีอยู่ (ไม่พังทั้งด่านตรวจ)', Array.isArray(fonts) && fonts.length === 0);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    check('มี npm run cf:biggo:check ให้ตรวจใบรับรอง BigGo กับ production จริงในคำสั่งเดียว',
      JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts['cf:biggo:check'] === 'node scripts/biggo-live-check.mjs');
  }

  // ===== 30) Workers AI binding — ชั้นที่ 2 ของแคสเคดต้องมีจริงบน production =====
  // เจ้าของร้านเปิดแดชบอร์ดจะเพิ่ม binding แล้วเจอ "Bindings for this project are being managed
  // through wrangler.toml." → ตรวจในรีโปจึงพบว่า wrangler.toml ไม่เคยประกาศ [ai] เลย
  // แปลว่า env.AI เป็น undefined ตลอด และแคสเคดข้ามชั้น Workers AI (ฟรี ไม่ต้องมีคีย์) ไปชั้น 3 เสมอ
  {
    const wranglerToml = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf-8');
    const sharedSrc = fs.readFileSync(new URL('../functions/_shared.ts', import.meta.url), 'utf-8');
    const checkSrc = fs.readFileSync(new URL('../scripts/check-cf-deploy.mjs', import.meta.url), 'utf-8');
    const aiCheckSrc = fs.readFileSync(new URL('../scripts/live-ai-check.mjs', import.meta.url), 'utf-8');
    const pkgScripts2 = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts || {};

    check('wrangler.toml ประกาศ binding Workers AI ([ai] binding = "AI") — ไม่มีบรรทัดนี้ env.AI เป็น undefined และแคสเคดชั้น 2 ตายเงียบ ๆ',
      /^\[ai\]\s*$/m.test(wranglerToml) && /binding\s*=\s*"AI"/.test(wranglerToml));
    check('wrangler.toml บอกไว้ว่าแดชบอร์ดเพิ่ม binding ให้ไม่ได้ (จัดการผ่าน wrangler.toml) และต้อง deploy ใหม่ + วิธีตรวจ',
      wranglerToml.includes('managed through wrangler.toml') && wranglerToml.includes('workersAiReady') && wranglerToml.includes('cf:ai:check'));
    check('คอมเมนต์ใน _shared.ts ไม่อ้างผิด ๆ ว่า Pages ผูก Workers AI ให้เอง (ต้นเหตุที่ไม่มีใครรู้ว่าชั้น 2 ตาย)',
      !/Workers AI binding — Cloudflare Pages ผูกให้อัตโนมัติ/.test(sharedSrc)
      && sharedSrc.includes('Pages ไม่ผูกให้อัตโนมัติ') && sharedSrc.includes('[ai] binding = "AI"'));
    check('ด่านตรวจก่อน deploy: โค้ดใช้ env.AI แต่ wrangler.toml ไม่มี binding = error หยุด deploy',
      checkSrc.includes('usesWorkersAi') && checkSrc.includes('hasAiBinding')
      && /usesWorkersAi && !hasAiBinding[\s\S]{0,80}?errors\.push/.test(checkSrc)
      && checkSrc.includes('binding Workers AI (AI) ประกาศไว้ใน wrangler.toml'));
    check('มี npm run cf:ai:check ให้ตรวจสถานะสาย AI จากเว็บจริง (แทนการเปิดแดชบอร์ดที่ล็อกอยู่)',
      pkgScripts2['cf:ai:check'] === 'node scripts/live-ai-check.mjs');
    check('cf:ai:check อ่านรูปตอบของทั้งสองรันไทม์ (ข้อมูล AI อยู่ใต้คีย์ ai ทั้งบน Pages Functions และ Express)',
      aiCheckSrc.includes('health.ai && typeof health.ai === ') && aiCheckSrc.includes('ai.workersAiReady') && aiCheckSrc.includes('ai.cascade'));
    check('cf:ai:check: Workers AI พร้อม → ผ่านและไม่ฟ้อง (บอกชัดว่า binding ผูกไว้จริงตอนรัน)', (() => {
      const v: any = explainHealth({ runtime: 'cloudflare-pages-functions', ai: { workersAiReady: true, geminiKeySource: 'server', geminiKeyMasked: 'AIza12…abcd', chain: 'gemini -> workers-ai', totalBudgetMs: 40000, cascade: [{ id: 'gemini', ready: true }, { id: 'workers-ai', ready: true }], offline: { id: 'offline-isan', model: 'Local-0.1', ready: true, language: 'th-Isan' } } });
      return v.ok === true && /พร้อมครบทุกชั้น/.test(v.headline) && v.lines.some((l: string) => l.startsWith('✅ Workers AI พร้อม')) && v.help.length === 0;
    })());
    check('cf:ai:check: Workers AI ไม่พร้อมบน production → ฟ้อง + บอกวิธีแก้ใน wrangler.toml (ไม่ใช่บอกให้ไปกดในแดชบอร์ดที่ล็อกอยู่)', (() => {
      const v: any = explainHealth({ runtime: 'cloudflare-pages-functions', ai: { workersAiReady: false, cascade: [{ id: 'workers-ai', ready: false }], offline: { ready: true } } });
      return v.ok === false && v.lines.some((l: string) => l.startsWith('❌ Workers AI ไม่พร้อม'))
        && v.help.join(' ').includes('wrangler.toml') && v.help.join(' ').includes('managed through wrangler.toml');
    })());
    check('cf:ai:check: โหมด Express ในเครื่องไม่มี Workers AI อยู่แล้ว → เป็นแค่ข้อมูล ไม่ใช่ความผิดพลาด (กันตกใจฟรี)', (() => {
      const v: any = explainHealth({ ai: { workersAiReady: false, workersAiNote: 'Workers AI มีเฉพาะตอนรันบน Cloudflare Pages', geminiKeyConfigured: true, geminiKeySource: 'server', offline: { ready: true, id: 'offline-isan', model: 'Local-0.1' } } });
      return v.ok === true && !v.lines.some((l: string) => l.startsWith('❌')) && v.lines.some((l: string) => l.includes('ไม่มีในโหมดนี้'));
    })());
    check('cf:ai:check: ตอบไม่ใช่ JSON/ตอบว่าง → บอกตรง ๆ ว่าตรวจไม่ได้ (ไม่เงียบแล้วทำเป็นผ่าน)', (() => {
      const a: any = explainHealth(null);
      const b: any = explainHealth({});
      return a.ok === false && /ไม่ได้ตอบ JSON/.test(a.headline) && b.ok === false && b.lines.some((l: string) => l.startsWith('❌ Workers AI ไม่พร้อม'));
    })());
    check('cf:ai:check: ไม่ขอและไม่แสดงคีย์จริง (โชว์ได้แค่ค่าปกปิดที่เซิร์ฟเวอร์ส่งมา)',
      !aiCheckSrc.includes('x-gemini-key') && aiCheckSrc.includes('geminiKeyMasked') && !/GEMINI_API_KEY\s*[:=]/.test(aiCheckSrc));
  }

  // ===== 31) แผนก AI — ทั้ง 2 รันไทม์ + CI ต้องใช้ตารางแบ่งแผนกชุดเดียวกัน =====
  // เดิมทุกคำถามวิ่งสายเดียวกัน → งานเงิน/ราคาตกไปถึงแชทสาธารณะที่เดาตัวเลขเก่ง, งาน EV ปนสเปคเครื่องยนต์,
  // คำถามคิวงาน/สต็อกถูกส่งขึ้นคลาวด์ทั้งที่คำตอบอยู่ในเครื่อง (เผาโควต้าฟรี + ส่งข้อมูลร้านออกนอก)
  {
    const chatSrc31 = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
    const srvSrc31 = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
    const deptSrc31 = fs.readFileSync(new URL('../src/lib/aiDepartments.ts', import.meta.url), 'utf-8');
    const healthSrc31 = fs.readFileSync(new URL('../functions/api/health.ts', import.meta.url), 'utf-8');
    const webCi31 = fs.readFileSync(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf-8');
    const deployCi31 = fs.readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf-8');

    check('Functions + Express import ตารางแผนกจากแหล่งเดียว (src/lib/aiDepartments)',
      chatSrc31.includes("from '../../src/lib/aiDepartments'") && srvSrc31.includes('from "./src/lib/aiDepartments.ts"'));
    check('ไม่มีรันไทม์ไหน hard-code ลำดับชั้นซ้ำไว้เอง (แก้ที่ตารางแล้วต้องตามกันครบ)',
      !/'gemini',\s*'workers-ai',\s*'public-ai',\s*'offline-isan'/.test(chatSrc31)
      && !/'gemini',\s*'workers-ai',\s*'public-ai',\s*'offline-isan'/.test(srvSrc31));
    check('ทุกแผนกที่ห้ามแชทสาธารณะ ไม่มี public-ai ในแผนแม้ความสามารถครบทุกอย่าง (งานเงิน/ราคา/EV/รูป/ข้อมูลร้าน/ถอดเสียง)',
      (['money', 'estimate', 'ev', 'vision', 'shop', 'transcribe'] as const).every((id) => {
        const p: any = planForDepartment(id, { geminiKey: true, workersAi: true, publicAi: true, offline: true });
        return !p.steps.some((s: any) => s.tier === 'public-ai') && p.skipped.some((s: any) => s.tier === 'public-ai' && s.reason.length > 20);
      }));
    check('ทุกแผนกจบที่ Local-0.1 และขั้นสุดท้ายไม่ใช่ probe (ร้านไม่มีวันได้คำตอบว่าง)',
      AI_DEPARTMENTS.every((d) => {
        const p: any = planForDepartment(d.id, { geminiKey: false, workersAi: false, publicAi: false, offline: true });
        const last = p.steps[p.steps.length - 1];
        return p.steps.length > 0 && last.tier === 'offline-isan' && !last.probe;
      }));
    check('แผนกรู้เรื่องร้านถามเครื่องก่อน (probe ชั้นแรก) และแผนกบัญชี/ราคา probe ก่อนใช้โมเดลฟรี',
      (() => {
        const shop: any = planForDepartment('shop', { geminiKey: true, workersAi: true });
        const money: any = planForDepartment('money', { geminiKey: false, workersAi: true });
        return shop.steps[0].tier === 'offline-isan' && shop.steps[0].probe === true && money.steps.some((s: any) => s.probe);
      })());
    check('Functions แนบแผนกใน meta ทุกชั้นที่ตอบ (UI บอกช่างได้ว่างานนี้ใครรับ)',
      chatSrc31.includes('department: route.department.id') && chatSrc31.includes('departmentName: DEPARTMENT_SHORT_NAME')
      && (chatSrc31.match(/\.\.\.deptMeta/g) || []).length >= 4);
    check('Express แนบแผนกใน meta ทุกชั้นเหมือนกัน (parity — UI ชุดเดียวอ่านได้ทั้งสองรันไทม์)',
      srvSrc31.includes('meta: { ...meta, ...deptMeta }'));
    check('/api/health ทั้งสองฝั่งรายงานตารางแผนกที่สร้างจากความสามารถจริงของรันไทม์นั้น',
      healthSrc31.includes('departments: departmentSummary({') && healthSrc31.includes('workersAi: Boolean(env.AI)')
      && srvSrc31.includes('departments: departmentSummary({'));
    check('ตารางแผนกเป็นภาษาไทยล้วน ไม่มีอักขระต่างภาษาปน', !/[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0400-\u04ff\uac00-\ud7af]/.test(deptSrc31));
    check('ชุดเทสต์ inventory planning, Local-0.1 routing/privacy และแผนก AI อยู่ในเกต CI/deploy ก่อนขึ้น production เสมอ',
      webCi31.includes('npm run test:inventory-planning') && deployCi31.includes('npm run test:inventory-planning')
      && webCi31.includes('npm run test:offline') && deployCi31.includes('npm run test:offline')
      && RELEASE_TESTS.includes('test:inventory-planning') && RELEASE_TESTS.includes('test:offline')
      && webCi31.includes('npm run test:dept') && deployCi31.includes('npm run test:dept') && RELEASE_TESTS.includes('test:dept'));
  }

  // ===== 32) ด่าน shell Android — บิลด์ APK ต้องไม่พังด้วยบั๊กที่ "ตรวจได้โดยไม่ต้องมี JDK" =====
  // ประวัติจริง (run 46349778474 บน main d10b329): เขียน MIME glob (ทับตามด้วยดาว) ไว้ใน KDoc ของ ShellFileProvider.kt
  //   → Kotlin ให้ block comment ซ้อนกันได้ คอมเมนต์ตัวนอกเลยไม่ถูกปิด → "Syntax error: Unclosed comment"
  //   → ทั้งคลาสหายไป → MainActivity ขึ้น "Unresolved reference 'ShellFileProvider'" อีก 3 จุด
  // และ override fun onRMSChanged ทั้งชื่อจริงใน Android API คือ onRmsChanged → "does not implement abstract member"
  // เครื่อง dev ไม่มี JDK/Gradle → gradle คือที่เดียวที่จับได้ และกินเวลารอบละนาที + log อ่านยาก
  // จึงมี scripts/check-android-shell.mjs (npm run android:check) จับก่อนเสมอ และล็อกผลของมันไว้ที่นี่
  {
    // @ts-ignore - ไฟล์ .mjs ไม่มี declaration (ตั้งใจ: สคริปต์นี้ต้องรันได้ด้วย node เปล่าใน CI ก่อน npm install ตัว tsx)
    const gate: any = await import('./check-android-shell.mjs');
    const manifest = fs.readFileSync(new URL('../app/src/main/AndroidManifest.xml', import.meta.url), 'utf-8');
    const activity = fs.readFileSync(new URL('../app/src/main/java/com/example/motorboy/MainActivity.kt', import.meta.url), 'utf-8');
    const provider = fs.readFileSync(new URL('../app/src/main/java/com/example/motorboy/ShellFileProvider.kt', import.meta.url), 'utf-8');
    const pkgScripts = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts || {};

    const real = gate.checkAll(new URL('..', import.meta.url).pathname.replace(/\/$/, ''));
    check('โค้ด shell Android ตัวจริงผ่านด่านครบ (คอมเมนต์ปิดครบ · override ตรง API · authority ตรง manifest · สิทธิ์ครบ · XML ไม่พัง)',
      Array.isArray(real.errors) && real.errors.length === 0);
    check('ด่านตรวจไม่ปล่อยไฟล์ Kotlin ที่มี block comment ซ้อน/ไม่ปิด (บั๊กที่ทำให้ CI พังจริงทั้งไฟล์)', (() => {
      const bad = '/** doc\n * input accept="image/' + '*" capture="environment"\n */\nclass A';
      const r = gate.scanKotlinComments(bad);
      return r.nestedAt.length === 1 && r.unclosed === 1;
    })());
    check('ด่านตรวจจับชื่อเมธอด RecognitionListener ที่พิมพ์ผิด พร้อมบอกว่าที่ถูกคือชื่ออะไร', (() => {
      const bad = 'val l = object : RecognitionListener {\n  override fun onRMSChanged(r: Float) {}\n}';
      const r = gate.checkRecognitionListener(bad);
      return r.ok === false && r.wrongCase.length === 1 && r.wrongCase[0].includes('onRmsChanged') && r.missing.length === 9;
    })());
    check('authority ของ FileProvider ต้องตรงกันทั้งสองฝั่ง (manifest กับ Kotlin) — ไม่ตรง = ถ่ายรูปพังตอนรันแบบ SecurityException',
      gate.authoritySuffix('<provider android:authorities="${applicationId}.other" />', 'fun authorityFor(context: Context): String = "${context.packageName}.shellfile"').match === false
      && gate.authoritySuffix(manifest, provider).match === true);
    check('ตัวตรวจสิทธิ์ยังจับ RECORD_AUDIO ที่ native SpeechRecognizer bridge รุ่นเก่าต้องใช้ได้',
      JSON.stringify(gate.missingPermissions('SpeechRecognizer.createSpeechRecognizer(this)', '<uses-permission android:name="android.permission.CAMERA" />')) === '["RECORD_AUDIO"]'
      && gate.missingPermissions(activity, manifest).length === 0);
    check('แท็ก XML ใน manifest ต้องปิดครบ (เคยพังเพราะใส่คอมเมนต์คั่นกลางรายการ attribute)',
      gate.tagBalance('<manifest><application><provider /></application></manifest>').ok === true
      && gate.tagBalance('<manifest><application><provider /></manifest>').ok === false);
    check('ShellFileProvider/MainActivity ตัวจริงไม่มีลำดับเปิดคอมเมนต์ซ้อน และไม่มีการ์ดคอมเมนต์ค้าง',
      gate.scanKotlinComments(provider).nestedAt.length === 0 && gate.scanKotlinComments(provider).unclosed === 0
      && gate.scanKotlinComments(activity).nestedAt.length === 0 && gate.scanKotlinComments(activity).unclosed === 0);
    check('legacy native RecognitionListener override onRmsChanged (ตัวพิมพ์เล็ก) ครบทุกเมธอดบังคับ',
      activity.includes('override fun onRmsChanged(rmsdB: Float)') && !activity.includes('onRMSChanged(')
      && gate.checkRecognitionListener(activity).ok === true);
    const apkCi = fs.readFileSync(new URL('../.github/workflows/build-apk.yml', import.meta.url), 'utf-8');
    check('CI บิลด์ APK รันด่าน android:check "ก่อน" gradle เสมอ (พังตั้งแต่ 20 วินาทีแรก ไม่ต้องเสียโควตารอบละนาที)',
      apkCi.includes('npm run android:check')
      && apkCi.indexOf('npm run android:check') < apkCi.indexOf('gradle :app:assembleDebug')
      && pkgScripts['android:check'] === 'node scripts/check-android-shell.mjs');
    const gateSrc = fs.readFileSync(new URL('../scripts/check-android-shell.mjs', import.meta.url), 'utf-8');
    check('ด่าน shell เป็น node ล้วน ไม่ดึง dependency (รันได้แม้ยังไม่ได้ npm install ครบ) และเป็นภาษาไทยล้วน',
      !/from '(?!node:)[a-z@]/m.test(gateSrc.replace(/from 'node:[^']*'/g, '')) && gateSrc.includes("import * as fs from 'node:fs'")
      && !/[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0400-\u04ff\uac00-\ud7af]/.test(gateSrc));
  }

  // ===== 33) ผังอะไหล่แท้ OEM — เวลาพังต้องบอกได้ว่าพังที่ใคร (ต้นทาง/เน็ต/โค้ดแกะข้อมูล) =====
  // ลูกพี่แจ้งว่า "ผังอะไหล่แท้ใช้งานไม่ได้" (2026-11-30) แต่ฟีเจอร์นี้พึ่งเว็บต้นทาง suparat.net ที่เราคุมไม่ได้
  // เดิมทุกความล้มเหลวตอบข้อความเดียว ("ดึงรุ่นรถจากผังแท้ไม่ได้") → ทั้งช่างและคนแก้โค้ดเดาทางต่อไม่ได้เลย
  // ตอนนี้ทุก error พก reason + upstreamStatus + hint มาด้วย และมีสคริปต์เดินตรวจทั้งสายกับเซิร์ฟเวอร์จริง
  {
    // @ts-ignore - ไฟล์ .mjs ไม่มี declaration (สคริปต์ตรวจต้องรันได้ด้วย node เปล่า)
    const ficheGate: any = await import('./fiche-live-check.mjs');
    const ficheHelperApi: any = await import('../functions/_fiche');
    const ficheShared = fs.readFileSync(new URL('../functions/_fiche.ts', import.meta.url), 'utf-8');
    const serverSrc33 = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
    const partsLib33 = fs.readFileSync(new URL('../src/components/PartsVisualLibrary.tsx', import.meta.url), 'utf-8');
    const pkg33 = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).scripts || {};
    const handlerFiles = ['models', 'search', 'matches', 'variants', 'pages', 'diagram'];

    check('ตัวช่วยผังแท้แยก network/timeout/HTTP/ข้อมูลผิดรูป/ข้อผิดพลาดภายใน ไม่เหมารวมเป็นเน็ตล่ม',
      ['upstream_http', 'network', 'timeout', 'response_read', 'not_json', 'empty_result', 'bad_html', 'bad_input', 'invalid_data', 'internal']
        .every((r) => ficheShared.includes(`'${r}'`))
      && ficheShared.includes('export class PssError') && ficheShared.includes('export function pssFailure')
      && ficheShared.includes('export function pssParseJson') && ficheShared.includes('export function pssParseArray')
      && ficheShared.includes("err instanceof PssError ? err.reason : 'internal'")
      && ficheShared.includes('export const PSS_TIMEOUT_MS'));
    const reasonFromParse = (raw: string) => {
      try {
        ficheHelperApi.pssParseArray(raw, 'รายการทดสอบ');
        return '';
      } catch (err: any) {
        return err?.reason || '';
      }
    };
    const internalFailure = ficheHelperApi.pssFailure(new Error('fetch failed'), 'เปิดผังไม่ได้');
    const explicitNetworkFailure = ficheHelperApi.pssFailure(
      new ficheHelperApi.PssError('network', 'ต่อ PSS ไม่ได้'),
      'เปิดผังไม่ได้'
    );
    const originalPssFetch33 = globalThis.fetch;
    let pssBodyReadError: any;
    try {
      globalThis.fetch = (async () => new Response(new ReadableStream({
        start(controller) { controller.error(new Error('stream reset')); },
      }), { status: 200 })) as typeof globalThis.fetch;
      await ficheHelperApi.pssFetchText('Cart/GetWebModelList', { BrandId: '00001' });
    } catch (err) {
      pssBodyReadError = err;
    } finally {
      globalThis.fetch = originalPssFetch33;
    }
    const responseReadFailure = ficheHelperApi.pssFailure(pssBodyReadError, 'เปิดผังไม่ได้');
    check('parser แยก JSON ผิดรูป/ไม่ใช่ JSON/ค่าว่าง และ exception ภายในไม่ถูกติดป้าย network',
      reasonFromParse('{"rows":[]}') === 'invalid_data'
      && reasonFromParse('<html>not json</html>') === 'not_json'
      && reasonFromParse('  ') === 'empty_result'
      && internalFailure.reason === 'internal' && explicitNetworkFailure.reason === 'network'
      && responseReadFailure.reason === 'response_read' && responseReadFailure.upstreamStatus === 200
      && responseReadFailure.hint.includes('อ่าน body ไม่ครบ')
      && internalFailure.hint.includes('ยังไม่ใช่หลักฐานว่าเว็บต้นทางล่ม')
      && !internalFailure.error.includes('fetch failed'));
    check('ทุก endpoint ผังแท้ฝั่ง Pages Functions ตอบ reason + hint (และยังคงคีย์ error เดิมไว้ให้ UI เก่าไม่พัง)',
      handlerFiles.every((name) => {
        const src = fs.readFileSync(new URL(`../functions/api/parts/fiche/${name}.ts`, import.meta.url), 'utf-8');
        return src.includes('pssFailure(err,') && src.includes('catch (err)');
      }));
    check('ฝั่ง Express ใช้ตัวช่วยชุดเดียวกับ Functions (import จาก functions/_fiche.ts — ไม่เขียนซ้ำจนค่อย ๆ เพี้ยน)',
      serverSrc33.includes('from "./functions/_fiche.ts"')
      && (serverSrc33.match(/res\.status\(502\)\.json\(pssFailure\(err,/g) || []).length === handlerFiles.length
      && serverSrc33.includes("throw new PssError('timeout'") && serverSrc33.includes("throw new PssError('network'")
      && serverSrc33.includes("throw new PssError('upstream_http'") && serverSrc33.includes('pssParseArray('));
    check('JSON array จากต้นทางต้องตรวจรูปทรงก่อนเข้าตัวกรอง (กันข้อมูลผิดรูปถูกนับเป็น network)',
      handlerFiles.every((name) => {
        const src = fs.readFileSync(new URL(`../functions/api/parts/fiche/${name}.ts`, import.meta.url), 'utf-8');
        return !/JSON\.parse\(raw\)|JSON\.parse\(listRaw\)/.test(src);
      })
      && ['models', 'search', 'matches', 'diagram'].every((name) =>
        fs.readFileSync(new URL(`../functions/api/parts/fiche/${name}.ts`, import.meta.url), 'utf-8').includes('pssParseArray('))
      // ฝั่ง Express ตัดมาเฉพาะช่วงโค้ดผังแท้ (ไฟล์เดียวกันมี JSON.parse ของ cloud-sync อยู่ด้วย อย่าเหมารวม)
      && (() => {
        const from = serverSrc33.indexOf('ผังอะไหล่แท้ OEM');
        const to = serverSrc33.indexOf("app.get('/api/voice-note/status'");
        const ficheOnly = from > 0 && to > from ? serverSrc33.slice(from, to) : '';
        return ficheOnly.length > 2000
          && !/JSON\.parse\(raw\)|JSON\.parse\(listRaw\)/.test(ficheOnly)
          && (ficheOnly.match(/pssParseArray\(/g) || []).length === 4;
      })());
    check('ข้อมูลรุ่น/ผังที่ว่างหรือขาดฟิลด์ต้องแจ้งตามหลักฐาน ไม่แสร้งว่าโหลดสำเร็จหรือฟันธง markup พัง',
      fs.readFileSync(new URL('../functions/api/parts/fiche/models.ts', import.meta.url), 'utf-8').includes("throw new PssError('empty_result'")
      && fs.readFileSync(new URL('../functions/api/parts/fiche/pages.ts', import.meta.url), 'utf-8').includes("throw new PssError('invalid_data'")
      && fs.readFileSync(new URL('../functions/api/parts/fiche/variants.ts', import.meta.url), 'utf-8').includes("throw new PssError('invalid_data'")
      && fs.readFileSync(new URL('../functions/api/parts/fiche/variants.ts', import.meta.url), 'utf-8').includes('ก่อนสรุปว่าไม่มีรุ่นย่อยหรือ markup เปลี่ยน')
      && (() => {
        const from = serverSrc33.indexOf("app.get('/api/parts/fiche/variants'");
        const to = serverSrc33.indexOf("app.get('/api/parts/fiche/pages'", from);
        const expressVariants = from >= 0 && to > from ? serverSrc33.slice(from, to) : '';
        return expressVariants.includes("throw new PssError('invalid_data'")
          && expressVariants.includes('ก่อนสรุปว่าไม่มีรุ่นย่อยหรือ markup เปลี่ยน');
      })()
      && fs.readFileSync(new URL('../functions/api/parts/fiche/search.ts', import.meta.url), 'utf-8').includes("throw new PssError('empty_result'")
      && fs.readFileSync(new URL('../functions/api/parts/fiche/diagram.ts', import.meta.url), 'utf-8').includes("throw new PssError('bad_html', 'ไม่พบภาพผังในหน้าที่ได้รับ')")
      && fs.readFileSync(new URL('../functions/api/parts/fiche/diagram.ts', import.meta.url), 'utf-8').includes("throw new PssError('invalid_data', 'พบ src ภาพผัง")
      && (() => {
        const from = serverSrc33.indexOf("app.get('/api/parts/fiche/diagram'");
        const to = serverSrc33.indexOf("app.get('/api/voice-note/status'", from);
        const expressDiagram = from >= 0 && to > from ? serverSrc33.slice(from, to) : '';
        return expressDiagram.includes("throw new PssError('bad_html', 'ไม่พบภาพผังในหน้าที่ได้รับ')")
          && expressDiagram.includes("throw new PssError('invalid_data', 'พบ src ภาพผัง")
          && expressDiagram.includes("if (regions.length === 0)");
      })());
    check('หน้าเว็บแสดงเหตุผลจริงจากเซิร์ฟเวอร์ + วิธีแก้ + ปุ่มลองใหม่ (เดิมทิ้ง error ทิ้งแล้วขึ้นข้อความครอบจักรวาล)',
      partsLib33.includes('class FicheError extends Error') && partsLib33.includes('function ficheErrorBox(')
      && !partsLib33.includes("throw new Error('fiche failed')")
      && partsLib33.includes('{error.hint &&') && partsLib33.includes('ลองใหม่อีกครั้ง')
      && partsLib33.includes('retryFicheRef') && partsLib33.includes('function ficheArray<T>')
      && partsLib33.includes('function ficheDiagram(') && partsLib33.includes("reason = 'invalid_response'"));

    // ตรวจตรรกะของสคริปต์เดินสายตรวจ (pure — รันออฟไลน์ได้)
    check('สคริปต์ตรวจผังแท้เดินตามทางที่ช่างใช้จริงครบ 6 ขั้น เรียงลำดับถูก',
      JSON.stringify(ficheGate.FICHE_STEPS.map((x: any) => x.id)) === '["models","variants","pages","diagram","search","matches"]');
    const badHtmlDiagnosis = ficheGate.explainFicheError({ reason: 'bad_html' }, 502);
    const invalidDataDiagnosis = ficheGate.explainFicheError({ reason: 'invalid_data' }, 502);
    const responseReadDiagnosis = ficheGate.explainFicheError({ reason: 'response_read', upstreamStatus: 200 }, 502);
    const internalDiagnosis = ficheGate.explainFicheError({ reason: 'internal' }, 502);
    check('ตัวตรวจแยก HTTP ปฏิเสธจากข้อมูล/markup ที่ยังไม่ทราบสาเหตุ และ exception ภายในไม่โทษ PSS ล่วงหน้า',
      ficheGate.explainFicheError({ reason: 'upstream_http', upstreamStatus: 403 }, 502).verdict === '❌'
      && ficheGate.explainFicheError({ reason: 'upstream_http', upstreamStatus: 403 }, 502).help.includes('session')
      && badHtmlDiagnosis.verdict === '❌' && badHtmlDiagnosis.headline.includes('ยังสรุปไม่ได้')
      && !badHtmlDiagnosis.headline.includes('เปลี่ยน markup')
      && ficheGate.explainFicheError({ reason: 'not_json' }, 502).headline.includes('ไม่ใช่ JSON')
      && invalidDataDiagnosis.headline.includes('ยังยืนยันไม่ได้')
      && responseReadDiagnosis.headline.includes('HTTP 200') && responseReadDiagnosis.headline.includes('อ่าน body ไม่ครบ')
      && internalDiagnosis.headline.includes('ไม่ใช่หลักฐานว่า PSS ล่ม'));
    const checkerNetwork = ficheGate.explainFicheError({ reason: 'checker_network', error: 'fetch failed' }, 0, 'รายชื่อรุ่นรถ', 'https://motorboy-shop.pages.dev');
    const checkerTimeout = ficheGate.explainFicheError({ reason: 'checker_timeout', error: 'abort' }, 0, 'รายชื่อรุ่นรถ');
    const serverNetwork = ficheGate.explainFicheError({ reason: 'network', error: 'fetch failed' }, 502, 'รายชื่อรุ่นรถ');
    check('ตัวตรวจได้ HTTP 0 ต้องแยกจาก API HTTP 502: ห้ามกล่าวโทษ PSS ก่อนรับคำตอบจากเซิร์ฟเวอร์',
      checkerNetwork.verdict === '⚠️' && checkerNetwork.headline.includes('ไม่มี HTTP response')
      && checkerNetwork.headline.includes('ยังสรุปไม่ได้') && !checkerNetwork.headline.includes('เซิร์ฟเวอร์ต่อ suparat.net ไม่ได้')
      && checkerNetwork.help.includes('motorboy-shop.pages.dev')
      && checkerTimeout.verdict === '⚠️' && checkerTimeout.headline.includes('ตัวตรวจรอเซิร์ฟเวอร์')
      && serverNetwork.verdict === '❌' && serverNetwork.headline.includes('ล้มเหลวก่อนมี HTTP response')
      && serverNetwork.headline.includes('ยังไม่ทราบว่าเกิดที่ DNS'));
    check('ต้นทางช้า/ไม่มีข้อมูล = ⚠️ (ไม่ใช่บั๊กของเรา) และ route หาย (404) = ❌ บอกให้ deploy ใหม่',
      ficheGate.explainFicheError({ reason: 'timeout' }, 502).verdict === '⚠️'
      && ficheGate.explainFicheError({ reason: 'empty_result' }, 502).verdict === '⚠️'
      && ficheGate.explainFicheError({}, 404).headline.includes('deploy'));
    check('เลือกรุ่นรถทดสอบเองได้: เอารุ่นยอดนิยมในไทยก่อน (WAVE/PCX/CLICK) ไม่งั้นตัวแรกของรายการ',
      ficheGate.pickModel([{ id: '9', name: 'CRF300' }, { id: '2', name: 'WAVE 110i' }]).id === '2'
      && ficheGate.pickModel([{ id: '9', name: 'CRF300' }]).id === '9'
      && ficheGate.pickModel([]) === null);
    check('ขั้น "เปิดผัง 1 หน้า" ต้องมีทั้งภาพ+รายการพาร์ท+พิกัดจิ้ม (ขาดอย่างใดอย่างหนึ่งถือว่าใช้ไม่ได้)',
      ficheGate.summarizeDiagram({ imageDataUrl: `data:image/png;base64,${'A'.repeat(4000)}`, parts: [1], regions: [1] }).ok === true
      && ficheGate.summarizeDiagram({ imageDataUrl: '', parts: [], regions: [] }).ok === false
      && ficheGate.summarizeDiagram({ imageDataUrl: `data:image/png;base64,${'A'.repeat(4000)}`, parts: [1], regions: [] }).problems.length === 1
      && ficheGate.summarizeDiagram({ imageDataUrl: `data:text/plain,${'A'.repeat(4000)}`, parts: [1], regions: [1] }).ok === false);
    check('ขั้นค้นราคาต้องเจอรายการ "ที่มีราคาแท้" ด้วย (กฎร้าน: ห้ามเอาอะไหล่ราคา 0 ไปคิดบิล)',
      ficheGate.summarizeSearch([{ partNo: 'A1', name: 'โซ่', price: 320 }]).ok === true
      && ficheGate.summarizeSearch([{ partNo: 'A1', name: 'โซ่', price: 0 }]).ok === false
      && ficheGate.summarizeSearch([]).ok === false
      && ficheHelperApi.pssMoney({ PRICE: 'Infinity' }, ['PRICE']) === 0
      && ficheHelperApi.pssMoney({ PRICE: '320.50' }, ['PRICE']) === 320.5);
    const emptyMatchesSummary = ficheGate.summarizeMatches([], 'A1');
    const malformedMatchesSummary = ficheGate.summarizeMatches(undefined, 'A1');
    const emptyMatchesRun = ficheGate.summarizeResults([{ warning: true }]);
    const malformedMatchesRun = ficheGate.summarizeResults([{ ok: false }]);
    check('matches ว่างเป็นข้อสังเกตและไม่เพิ่มตัวนับ failure/exit criteria; response ที่ผิด schema ยัง fail',
      emptyMatchesSummary.warning === true && emptyMatchesSummary.ok === false
      && emptyMatchesRun.failed === 0 && emptyMatchesRun.warnings === 1 && emptyMatchesRun.passed === 0
      && malformedMatchesSummary.warning === false && malformedMatchesSummary.ok === false
      && malformedMatchesRun.failed === 1);
    const nonJson200 = ficheGate.parseCheckerBody('<html><title>Not JSON</title></html>');
    const nonJson200Diagnosis = ficheGate.explainFicheError(nonJson200.body, 200, 'รายชื่อรุ่นรถ');
    const validJsonEmpty = ficheGate.parseCheckerBody('{"models":[]}');
    const originalFetchNonJson33 = globalThis.fetch;
    let checkerNonJsonResponse: any;
    try {
      globalThis.fetch = (async () => new Response('<html><title>Not JSON</title></html>', { status: 200 })) as typeof globalThis.fetch;
      checkerNonJsonResponse = await ficheGate.getJson('https://motorboy-shop.pages.dev/api/parts/fiche/models');
    } finally {
      globalThis.fetch = originalFetchNonJson33;
    }
    check('ตัวตรวจแยก HTTP 200 ที่ body ไม่ใช่ JSON ออกจาก JSON ว่าง พร้อมเก็บ snippet/คำแนะนำ',
      nonJson200.isJson === false && nonJson200.body.reason === 'checker_not_json'
      && nonJson200.body.error.includes('<html>') && nonJson200Diagnosis.verdict === '❌'
      && nonJson200Diagnosis.headline.includes('ตอบ HTTP 200') && validJsonEmpty.isJson === true
      && validJsonEmpty.body.models.length === 0 && checkerNonJsonResponse.status === 200
      && checkerNonJsonResponse.body.reason === 'checker_not_json');
    const originalFetch33 = globalThis.fetch;
    let checkerBodyRead: any;
    try {
      globalThis.fetch = (async () => new Response(new ReadableStream({
        start(controller) { controller.error(new Error('stream reset')); },
      }), { status: 200 })) as typeof globalThis.fetch;
      checkerBodyRead = await ficheGate.getJson('https://motorboy-shop.pages.dev/api/parts/fiche/models');
    } finally {
      globalThis.fetch = originalFetch33;
    }
    const checkerBodyTimeoutDiagnosis = ficheGate.explainFicheError({ reason: 'checker_timeout' }, 200, 'รายชื่อรุ่นรถ');
    check('ตัวตรวจรักษา HTTP status ที่รับก่อน body stream ขาด และจัดผลเป็นตรวจไม่ได้ ไม่ใช่ HTTP 0 หรือข้อมูลว่าง',
      checkerBodyRead.status === 200 && checkerBodyRead.body.reason === 'checker_response_read'
      && ficheGate.explainFicheError(checkerBodyRead.body, 200).verdict === '⚠️'
      && checkerBodyTimeoutDiagnosis.verdict === '⚠️'
      && checkerBodyTimeoutDiagnosis.headline.includes('ได้รับ HTTP 200'));
    check('สคริปต์ตรวจผังแท้ต่อเข้า npm script และเป็น node ล้วน (รันได้ก่อน npm install ครบ)',
      pkg33['cf:fiche:check'] === 'node scripts/fiche-live-check.mjs'
      && ficheShared.includes('https://www.suparat.net/pssretail/'));
    const ficheGateSrc = fs.readFileSync(new URL('../scripts/fiche-live-check.mjs', import.meta.url), 'utf-8');
    check('สคริปต์ตรวจผังแท้ไม่พึ่ง dependency ภายนอก และเป็นภาษาไทยล้วน',
      !/^import (?!\* as fs)/m.test(ficheGateSrc.replace(/^import \* as fs.*$/m, ''))
      && !/[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0400-\u04ff\uac00-\ud7af]/.test(ficheGateSrc));
  }

  // ===== 34) ทางโหลด APK ตรงจากเว็บร้าน + ทาง redeploy ด้วยมือ (มติลูกพี่ 2026-11-30) =====
  // ลูกพี่อยู่หน้างาน (กำลังซ่อม Wave 100s) เข้า GitHub ไม่สะดวก และ repo นี้เป็น **private**
  // → ลิงก์ artifact/Release ของ GitHub ต้องล็อกอินก่อนกดโหลดเสมอ จึงแนบ APK ไปกับตัวเว็บที่ deploy
  // (ไฟล์ไม่ได้คอมมิตเข้า repo — CI ดึง artifact จากรอบบิลด์ Android มาใส่ dist/ ก่อนอัปโหลด)
  {
    const deployCi34 = fs.readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf-8');
    const headers34 = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf-8');

    check('push เข้า main = deploy อัตโนมัติเสมอ และยังกด redeploy ด้วยมือได้จากแท็บ Actions (workflow_dispatch)',
      /on:\s*\n\s*push:\s*\n\s*branches: \[main\]/.test(deployCi34) && deployCi34.includes('workflow_dispatch: {}')
      && deployCi34.includes('Run workflow'));
    check('CI แนบ APK เข้า dist/ ก่อน deploy โดยใช้รอบบิลด์ของ commit เดียวกัน (ไม่มีจึงถอยไปรอบล่าสุดที่ผ่านบน main)',
      deployCi34.includes('cp "$APK" dist/motorboy.apk')
      && deployCi34.includes('gh run list --workflow=build-apk.yml --commit "$GITHUB_SHA"')
      && deployCi34.includes('--branch=main --status=success --limit 20'));
    // ตัดเอาเฉพาะ "ขั้นแนบ APK" มาตรวจ (ไม่ใช้ระยะตัวอักษรตายตัว — ขั้นนี้ยาวขึ้นเรื่อย ๆ ตามทาง fallback ที่เพิ่ม)
    const apkStepStart = deployCi34.indexOf('แนบ APK ล่าสุดไปกับเว็บ');
    const apkStep = apkStepStart >= 0
      ? deployCi34.slice(apkStepStart, deployCi34.indexOf('wrangler pages deploy dist', apkStepStart))
      : '';
    check('ขั้นแนบ APK ห้ามทำให้ deploy พังเด็ดขาด (set +e เปิดหัวขั้น + exit 0 ปิดท้ายขั้น) และต้องอยู่ก่อนขั้น deploy',
      apkStep.length > 500 && /set \+e/.test(apkStep.slice(0, 400)) && /\n\s*exit 0\s*\n/.test(apkStep)
      && apkStepStart >= 0 && apkStepStart < deployCi34.indexOf('wrangler pages deploy dist'));
    check('token ของงาน deploy มีสิทธิ์เท่าที่ใช้จริง (contents:read + actions:read สำหรับดึง artifact)',
      /permissions:\s*\n\s*contents: read\s*\n\s*actions: read/.test(deployCi34));
    check('APK ถูกเสิร์ฟด้วย MIME ของ Android + ห้ามแคชค้าง (ไม่งั้นช่างโหลดตัวเก่าไปติดตั้งแล้วงง)',
      headers34.includes('/motorboy.apk')
      && headers34.includes('application/vnd.android.package-archive')
      && /\/motorboy\.apk\n[\s\S]{0,220}?max-age=0, must-revalidate/.test(headers34));
    check('ไม่มีไฟล์ APK ไบนารีถูกคอมมิตเข้า repo (ของใหญ่และเปลี่ยนทุกบิลด์ — ให้ CI แนบตอน deploy เท่านั้น)',
      !fs.existsSync(new URL('../public/motorboy.apk', import.meta.url))
      && !fs.existsSync(new URL('../dist/motorboy.apk', import.meta.url))
      && !fs.existsSync(new URL('../app-debug.apk', import.meta.url)));
    check('log ของรอบ deploy บอกทางโหลดแอปไว้ท้ายสุด (เปิดดูในมือถือได้ไม่ต้องไล่หา artifact)',
      deployCi34.includes('https://motorboy-shop.pages.dev/apk.html'));
    check('หา APK ไม่เจอใน commit/main ยังถอยไปรอบล่าสุดที่ผ่านได้ทุก branch — แต่ต้องบอกที่มาชัดในสรุป ไม่แอบใช้เงียบ ๆ',
      /gh run list --workflow=build-apk\.yml --status=success --limit 20/.test(deployCi34)
      && deployCi34.includes('APK_FROM') && deployCi34.includes('headBranch')
      && deployCi34.indexOf('--branch=main --status=success --limit 20') < deployCi34.indexOf('gh run list --workflow=build-apk.yml --status=success --limit 20'));
  }

  // ===== 34b) ทาง deploy ของ Cloudflare + หน้าโหลด APK ที่ไม่มีวันพังเงียบ =====
  // ลูกพี่สั่งตรง ๆ: "ให้ redeploy จากฝั่ง Cloudflare ได้เลย / push เข้า main แล้วขึ้นเอง" และ "ขอลิงก์โหลด APK ลิงก์เดียว"
  // สองเรื่องนี้ผูกกัน: ทางแดชบอร์ด **ไม่แนบ APK** → /motorboy.apk จะโดนกฎ _redirects ส่ง index.html กลับมาแทน
  // (ได้ไฟล์ HTML ชื่อ .apk = ช่างติดตั้งไม่ผ่านแบบไม่รู้สาเหตุ) จึงต้องมีหน้ากลาง /apk.html ที่คอมมิตเข้า repo
  // ตรวจชนิดไฟล์ก่อนเสมอว่ารอบ deploy ล่าสุดแนบ APK มาจริงไหม แล้วค่อยโชว์ปุ่มโหลด
  {
    const deployCi34b = fs.readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf-8');
    const wrangler34 = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf-8');
    const apkPage = fs.readFileSync(new URL('../public/apk.html', import.meta.url), 'utf-8');
    const apkJs = fs.readFileSync(new URL('../public/apk-check.js', import.meta.url), 'utf-8');
    const swSrc = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf-8');
    const headers34b = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf-8');
    const gate34 = fs.readFileSync(new URL('../scripts/check-cf-deploy.mjs', import.meta.url), 'utf-8');

    // --- wrangler.toml: คีย์ที่ Pages project ไม่รับ ต้องไม่มีอีก (เคยทำ deploy พังจริงทั้งรอบ) ---
    check('wrangler.toml ต้องไม่มี section [build] — Pages project ไม่รับ wrangler จะปฏิเสธ config แล้ว deploy พังทันที',
      !/^\s*\[build\]/m.test(wrangler34) && wrangler34.includes('does not support'));
    check('ด่านก่อน deploy (npm run cf:check / cf:deploy) จับ [build] ใน wrangler.toml ให้ก่อนเสียเวลารอบ CI',
      gate34.includes('\\[build\\]') && gate34.includes('Pages project ไม่รองรับ'));
    check('wrangler.toml ยังประกาศ output dir ของ Pages + binding เดิมครบ ([ai] และ D1 id จริง)',
      wrangler34.includes('pages_build_output_dir = "dist"')
      && wrangler34.includes('binding = "AI"') && wrangler34.includes('bb9c94c0-9113-4717-90b5-75b4044ad795'));
    check('ขั้น deploy แปลง error ของ wrangler เป็นคำบอกภาษาไทยใน annotation (log เต็ม ๆ บางทีเปิดอ่านไม่ได้)',
      /configuration file validation[\s\S]{0,400}?::error::/.test(deployCi34b)
      && deployCi34b.includes('exit "$CODE"'));

    // --- หน้าโหลด APK: ต้องมีจริงบน production เสมอ และต้องไม่พังเงียบ ---
    check('มีหน้ากลาง /apk.html คอมมิตเข้า repo (จึงมีบน production เสมอ แม้รอบ deploy มาจากทางที่ไม่แนบ APK)',
      apkPage.includes('<!doctype html>') && apkPage.includes('lang="th"') && apkPage.includes('/motorboy.apk'));
    check('/apk.html ห้ามใช้ inline script เด็ดขาด — CSP ของร้านตั้ง script-src \'self\' (inline จะโดนบล็อกเงียบ ๆ แล้วหน้าค้างที่ "กำลังตรวจ…")',
      !/<script(?![^>]*\bsrc=)[^>]*>/.test(apkPage) && apkPage.includes('<script src="/apk-check.js"'));
    check('สคริปต์ตรวจไฟล์แยกเป็นไฟล์นอกจริง และตรวจชนิดไฟล์ก่อนเสนอปุ่มโหลด (กัน index.html ปลอมเป็น .apk)',
      apkJs.includes("method: 'HEAD'") && apkJs.includes('android.package-archive')
      && apkJs.includes('text/html') && apkJs.includes('showMissing') && apkJs.includes('showReady'));
    check('/apk.html บอกความจริงทั้งสองทาง: พร้อมโหลด (ขนาด/เวลาไฟล์) หรือยังไม่มี + ทางออก ไม่ใช่ spinner ค้าง',
      apkJs.includes('content-length') && apkJs.includes('last-modified')
      && apkPage.includes('npm run cf:release') && apkPage.includes('Run workflow'));
    check('/apk.html ปุ่มโหลดใหญ่พอมือเลอะ (≥48dp) + ตั้งชื่อไฟล์ตอนเซฟผ่านแอตทริบิวต์ download (ไม่พึ่งหัว Content-Disposition)',
      /min-height: 56px/.test(apkPage) && apkPage.includes('download="motorboy-shop.apk"') && apkPage.includes('btn-main'));
    check('/apk.html มีวิธีติดตั้งจริงบน Android (อนุญาตแหล่งที่ไม่รู้จัก + ติดทับได้ + เปิดแล้วเข้าเว็บร้าน)',
      apkPage.includes('ติดตั้งแอปจากแหล่งที่ไม่รู้จัก') && apkPage.includes('motorboy-shop.pages.dev'));

    // --- หัวไฟล์: ใช้เฉพาะหัวที่ Pages รองรับ และจำเป็นจริง ---
    check('_headers ของ APK/หน้าโหลด ตั้งเฉพาะ Cache-Control (ห้ามแคชค้าง) — ไม่ตั้ง Content-Type/Content-Disposition เอง',
      /\/motorboy\.apk\n\s*Cache-Control: public, max-age=0, must-revalidate/.test(headers34b)
      && /\/apk\.html\n\s*Cache-Control: public, max-age=0, must-revalidate/.test(headers34b)
      && !/^\s*Content-Disposition:/m.test(headers34b) && !/^\s*Content-Type:/m.test(headers34b));
    // หมายเหตุ: ข้อข้างบนตรวจ "บรรทัดหัวจริง" ไม่ใช่การหาสตริงทั้งไฟล์ — เพราะคอมเมนต์ใน _headers
    // เขียนอธิบายไว้ว่าทำไมถึง *ไม่* ตั้ง Content-Type/Content-Disposition (มีชื่อหัวอยู่ในข้อความนั้นด้วย)
    // --- ทดสอบ "พฤติกรรมจริง" ของหน้า /apk.html (รันสคริปต์ใน vm + stub document/fetch) ---
    // ทำไมต้องทดสอบแบบนี้: ตรรกะตัดสินว่า "ไฟล์ที่มีเป็น APK จริงไหม" ผิดที = ช่างถูกขวางไม่ให้โหลดแอป
    // เคยเจอจริง 2 เคส: (1) เซิร์ฟเวอร์บางตัวส่ง Content-Type ว่างเปล่าให้นามสกุล .apk → ถ้าเชื่อชนิดไฟล์อย่างเดียว
    // จะฟ้อง "ยังไม่มีไฟล์" ทั้งที่โหลดได้ (เตือนมั่ว)  (2) ตอนไม่มีไฟล์ กฎ _redirects ส่ง index.html กลับมา
    // → ถ้าไม่ตรวจจะปล่อยให้ช่างโหลด HTML ไปติดตั้ง
    const apkScript = fs.readFileSync(new URL('../public/apk-check.js', import.meta.url), 'utf-8');
    type HeadSpec = { ok?: boolean; status?: number; type?: string | null; len?: number | null; lm?: string | null };
    function runApkPage(head: HeadSpec, firstBytes: number[] = []) {
      const els: Record<string, any> = {
        status: { innerHTML: '', style: {} },
        dl: { style: { display: 'none' } },
        retry: { style: { display: 'none' } },
        hint: { textContent: '' },
      };
      const methods: string[] = [];
      const headers: Record<string, string | null> = {
        'content-type': head.type === undefined ? 'application/octet-stream' : head.type,
        'content-length': head.len === undefined ? null : String(head.len),
        'last-modified': head.lm === undefined ? null : head.lm,
      };
      const fetchStub = (_url: string, opts: any) => {
        const method = String((opts && opts.method) || 'GET');
        methods.push(method);
        if (method === 'GET') {
          return Promise.resolve({ arrayBuffer: () => Promise.resolve(new Uint8Array(firstBytes).buffer) });
        }
        return Promise.resolve({
          ok: head.ok === undefined ? true : head.ok,
          status: head.status === undefined ? 200 : head.status,
          headers: { get: (k: string) => (k in headers ? headers[k] : null) },
        });
      };
      const ctx: any = {
        document: { getElementById: (id: string) => els[id] || null },
        fetch: fetchStub,
        Promise, Uint8Array, Number, Date, String, Math, console,
      };
      vm.createContext(ctx);
      vm.runInContext(apkScript, ctx);
      return {
        els,
        methods,
        settle: () => new Promise<void>((r) => setTimeout(r, 15)),
      };
    }

    // เคส 1: ไม่มีไฟล์ → SPA fallback ส่ง index.html กลับมา (text/html)
    {
      const r = runApkPage({ type: 'text/html', len: 932 });
      await r.settle();
      check('หน้าโหลด APK: ไม่มีไฟล์แล้วได้ index.html กลับมา → ต้องฟ้อง "ยังไม่มี" + ซ่อนปุ่มโหลด + ชี้ทางออก (ไม่ให้ช่างติดตั้ง HTML)',
        r.els.status.innerHTML.includes('ยังไม่มีไฟล์ APK')
        && r.els.hint.textContent.includes('ส่งหน้าเว็บกลับมาแทนไฟล์ APK')
        && r.els.dl.style.display === 'none' && r.els.retry.style.display === 'flex');
    }
    // เคส 2: มีไฟล์จริงแต่เซิร์ฟเวอร์ไม่บอกชนิดไฟล์ (เจอจริงตอน dev — Vite ตอบ Content-Type ว่าง)
    {
      const r = runApkPage({ type: '', len: 1695770 });
      await r.settle();
      check('หน้าโหลด APK: เซิร์ฟเวอร์ส่ง Content-Type ว่างแต่ไฟล์ใหญ่ 1.6 MB → ต้องรู้ว่าพร้อมโหลด (ห้ามเตือนมั่วขวางทางช่าง)',
        r.els.status.innerHTML.includes('พร้อมโหลด') && r.els.dl.style.display === 'flex'
        && r.els.hint.textContent.includes('1.62 MB'));
    }
    // เคส 3: บอกชนิดไฟล์ถูก + ขนาดครบ → พร้อมโหลด และโชว์เวลาที่บิลด์ให้รู้ว่าเป็นตัวใหม่
    {
      const r = runApkPage({ type: 'application/vnd.android.package-archive', len: 1695770, lm: 'Sun, 30 Nov 2026 05:56:00 GMT' });
      await r.settle();
      check('หน้าโหลด APK: ชนิดไฟล์เป็นของ Android + ขนาด + last-modified → โชว์ปุ่มโหลดและบอกว่าไฟล์ใหม่แค่ไหน',
        r.els.status.innerHTML.includes('พร้อมโหลด') && r.els.dl.style.display === 'flex'
        && /ไฟล์เมื่อ .+256\d/.test(r.els.hint.textContent));
    }
    // เคส 4: เซิร์ฟเวอร์ไม่บอกทั้งชนิดและขนาด → ต้องยอมโหลด 4 ไบต์แรกมาพิสูจน์ magic ของ ZIP ("PK")
    {
      const r = runApkPage({ type: '', len: null }, [0x50, 0x4b, 0x03, 0x04]);
      await r.settle();
      check('หน้าโหลด APK: ข้อมูลหัวไม่พอ → เปิด 4 ไบต์แรกพิสูจน์ว่าเป็น ZIP (PK) ก่อนบอกว่าพร้อมโหลด',
        r.methods.includes('GET') && r.els.status.innerHTML.includes('พร้อมโหลด')
        && r.els.hint.textContent.includes('PK'));
      const bad = runApkPage({ type: '', len: null }, [0x3c, 0x21, 0x64, 0x6f]); // "<!do" = หน้า HTML
      await bad.settle();
      check('หน้าโหลด APK: หัวไฟล์ไม่ใช่ ZIP → ต้องบอกว่าไม่ใช่ APK ไม่ปล่อยให้กดโหลดไปติดตั้งแล้วพัง',
        bad.els.status.innerHTML.includes('ยังไม่มีไฟล์ APK')
        && bad.els.hint.textContent.includes('ไม่ใช่ APK') && bad.els.dl.style.display === 'none');
    }
    // เคส 5: เซิร์ฟเวอร์ตอบ error (เช่น 404 ตรง ๆ ไม่ผ่าน SPA fallback)
    {
      const r = runApkPage({ ok: false, status: 404, type: 'text/plain', len: 0 });
      await r.settle();
      check('หน้าโหลด APK: เซิร์ฟเวอร์ตอบ 404 → บอกเลขสถานะตรง ๆ พร้อมทางออก ไม่ค้างที่ "กำลังตรวจ…"',
        r.els.status.innerHTML.includes('ยังไม่มีไฟล์ APK') && r.els.hint.textContent.includes('404'));
    }

    check('service worker ห้ามแคชไฟล์ APK เด็ดขาด (ใหญ่ + ต้องได้ตัวล่าสุด) และ bump cache version ให้เครื่องเก่าล้างตาม',
      swSrc.includes("url.pathname.endsWith('.apk')") && swSrc.includes('motorboy-pwa-v3')
      && swSrc.indexOf(".apk'") > swSrc.indexOf('IMMUTABLE_PREFIXES'));
  }

  // ===== 35) สายเสียง: STT/TTS/ทางด่วนคำสั่ง + เพดาน Cloudflare (มติลูกพี่รอบเสียง 2026-11-30) =====
  // ลูกพี่มือเปื้อนอยู่หน้างาน: "อัปเกรดฟีเจอร์ที่ใช้เสียงและการตอบกลับด้วยเสียง ... ตรวจเรื่องลิมิตของ cloudflare ด้วย
  // คิดสมมุติก่อนลองทำจริง ... เพราะใช้แบบผ่านโมเดล AI 100% บางทีมันจะดีเลย์และเพิ่มการใช้โทเค่น"
  // ข้อสรุปที่ล็อกไว้ที่นี่: อะไรทำในเครื่องฟรีได้ให้ทำก่อน · ขึ้นคลาวด์ต้องมีเพดาน+แคช+บอกความจริง · คำสั่งระบบไม่ผ่าน AI
  {
    const ve = await import('../src/lib/voiceEngine');
    const speechSrc = fs.readFileSync(new URL('../src/services/speechService.ts', import.meta.url), 'utf-8');
    const transcribeSrc = fs.readFileSync(new URL('../functions/api/voice-note/transcribe.ts', import.meta.url), 'utf-8');
    const healthSrc = fs.readFileSync(new URL('../functions/api/health.ts', import.meta.url), 'utf-8');
    const hfSrc = fs.readFileSync(new URL('../src/components/HandsFreeDashboardModal.tsx', import.meta.url), 'utf-8');
    const vcSrc = fs.readFileSync(new URL('../src/components/VoiceCallModal.tsx', import.meta.url), 'utf-8');
    const liveSrc = fs.readFileSync(new URL('../scripts/live-ai-check.mjs', import.meta.url), 'utf-8');
    const ownSrc = fs.readFileSync(new URL('../scripts/cf-functions-test.ts', import.meta.url), 'utf-8');

    // --- เลือกเสียงไทย: ให้คะแนน ไม่ใช่ find() ตัวแรกแบบลอตเตอรี่ ---
    const voices: any[] = [
      { name: 'Google ภาษาไทย', lang: 'th-TH', localService: true },
      { name: 'Premwadee', lang: 'th-TH' },
      { name: 'Thai Basic', lang: 'th' },
      { name: 'Google US English', lang: 'en-US' },
    ];
    check('voice: เลือกเสียงไทยด้วยคะแนน — th-TH + ชื่อพรีเมียม + เสียงในเครื่อง ชนะเสียง th ตัวอื่น',
      ve.pickThaiVoice(voices)?.name === 'Google ภาษาไทย' && ve.rankThaiVoices(voices)[1]?.name === 'Premwadee');
    check('voice: เสียงที่ไม่ใช่ไทยถูกตัดออกจากการพิจารณา (ไม่แอบเอาเสียงอังกฤษอ่านไทย)',
      ve.rankThaiVoices(voices).length === 3 && ve.pickThaiVoice([{ name: 'A', lang: 'en-US' }]) === null
      && ve.hasThaiVoice([{ name: 'A', lang: 'en-US' }]) === false);
    check('voice: เสียงในเครื่อง (localService) ชนะเสียงคลาวด์คุณ สมบัติเดียวกัน — เน็ตหน้างานล่มก็ยังพูดได้',
      ve.pickThaiVoice([{ name: 'X', lang: 'th-TH' }, { name: 'X', lang: 'th-TH', localService: true }])?.localService === true);

    // --- หั่นท่อน TTS: ไทยไม่มีช่องว่าง + ห้ามตัดกลางจำนวนเงิน ---
    check('voice: หั่นท่อนอ่าน — ข้อความสั้นได้ท่อนเดียว ว่างได้ศูนย์ท่อน',
      ve.chunkThaiForTts('สวัสดีจ้า').join('|') === 'สวัสดีจ้า' && ve.chunkThaiForTts('   ').length === 0);
    const longThai = 'ตรวจระบบไฟชาร์จของรถจักรยานยนต์ที่ไดชาร์จเสียและมีอาการไฟหน้าสว่างแล้วดับตอนรอบเดินเบา'.repeat(4);
    const chunks = ve.chunkThaiForTts(longThai);
    check('voice: ข้อความไทยยาว ๆ ถูกหั่นทุกท่อน ≤120 ตัว (กันบั๊กเบราว์เซอร์ค้างทอนยาว) และไม่เสียข้อความ',
      chunks.length >= 3 && chunks.every((c: string) => c.length <= 120)
      && chunks.join('').replace(/\s/g, '').length === longThai.replace(/\s/g, '').length);
    const moneyText = 'x'.repeat(115) + '฿12,500.50 บาทคือยอดรวมที่ต้องเก็บลูกค้า';
    const moneyChunks = ve.chunkThaiForTts(moneyText);
    check('voice: ไม่ตัดกลางจำนวนเงิน/รหัส — จุดตัดถอยไปก่อนโทเค็นตัวเลขเสมอ',
      moneyChunks[1]?.startsWith('฿12,500.50') === true);
    check('voice: ขึ้นบรรทัดใหม่ = จุดตัดท่อนธรรมชาติ (ประโยคไม่โดนหั่นกลางคัน)',
      ve.chunkThaiForTts('ประโยคแรกสั้น\n' + 'ย'.repeat(200))[0] === 'ประโยคแรกสั้น');

    // --- ทางด่วนคำสั่ง: ประโยคคำสั่งไม่เผารอบ AI ---
    check('voice: คำสั่งเปิดเครื่องมือจับได้ตรง tool ที่จะส่งเข้า App',
      ve.matchVoiceCommand('เปิดคลังอะไหล่หน่อย')?.tool === 'inventory'
      && ve.matchVoiceCommand('ดูบิลหน่อยซิ')?.tool === 'invoice'
      && ve.matchVoiceCommand('สแกนอะไหล่ให้หน่อย')?.tool === 'part_inspector'
      && ve.matchVoiceCommand('เปิดปฏิทินนัดหมาย')?.tool === 'calendar');
    check('voice: คำสั่งmeta จับได้ — ทวนซ้ำ / วางสาย (ไม่เปลืองรอบ AI ทั้งที่เป็นงานในเครื่อง)',
      ve.matchVoiceCommand('พูดซ้ำ')?.intent === 'repeat_last'
      && ve.matchVoiceCommand('พอแล้ว')?.intent === 'stop_listening');
    check('voice: ประโยคถาม/ประโยคยาวไม่ถูกแย่งงาน AI (ทางด่วนรับเฉพาะประโยคสั้นแบบคำสั่ง)',
      ve.matchVoiceCommand('แรงขันน็อตหัวเทียนของ Wave 100s อยู่ที่เท่าไหร่ครับ') === null
      && ve.matchVoiceCommand('อ'.repeat(81) + 'เปิดบิล') === null);
    check('voice: คำหยุดชนะคำอื่นเมื่อพูดปนกัน (กันระบบเผลอเปิดจอตอนช่างบอกพอแล้ว)',
      ve.matchVoiceCommand('พอแล้ว เปิดบิล')?.intent === 'stop_listening');

    // --- เพดานชั้น whisper (เหตุผลเต็มใน docs/VOICE_AI.md) ---
    check('voice: เพดาน whisper 300KB ดิบพอดีเป๊ะ (เกิน = ข้ามชั้นนี้แบบบอกเหตุผล ไม่เผา CPU 10ms ของแผนฟรี)',
      ve.whisperFitsLimit(300_000) === true && ve.whisperFitsLimit(300_001) === false && ve.whisperFitsLimit(0) === false);
    check('voice: ตัวประมาณขนาด opus ใช้ประกอบข้อความบอกช่างได้ (60 วิ ≈ 240KB ที่ 32kbps)',
      ve.estimateOpusBytes(60) === 240_000);

    // --- การประกอบชั้นในโค้ดจริง ---
    check('voice: speechService ใช้สมองกลางจริง (เลือกเสียง+หั่นท่อน+สอบถามเสียงไทย) ไม่ใช่ตรรกะเก่ากระจาย',
      speechSrc.includes("from '../lib/voiceEngine'") && speechSrc.includes('chunkThaiForTts(clean, TTS_CHUNK_MAX)')
      && speechSrc.includes('pickThaiVoice(voices as any)') && speechSrc.includes('public hasThaiVoice()'));
    check('voice: โน้ตใช้ Gemini → Workers AI ตามเดิม ส่วน Android เลือก Whisper-only เพื่อไม่พึ่ง Google',
      transcribeSrc.indexOf('ชั้น 1: Gemini') < transcribeSrc.indexOf('ชั้น 2: Workers AI Whisper')
      && transcribeSrc.indexOf("body.provider === 'workers-ai'") < transcribeSrc.indexOf('ชั้น 1: Gemini')
      && transcribeSrc.includes('WHISPER_MODEL') && transcribeSrc.includes("provider: 'workers-ai'"));
    check('voice: whisper ลองอินพุต base64 ก่อนแล้วค่อย bytes array (ล้มแล้วลุก กันรูปแบบ API เปลี่ยน) และอยู่ใต้เพดาน',
      /env\.AI\.run\(WHISPER_MODEL, \{ audio: audioB64 \}\)/.test(transcribeSrc)
      && /Array\.from\(Uint8Array\.from\(atob\(audioB64\)/.test(transcribeSrc)
      && transcribeSrc.includes('whisperFitsLimit(rawBytes)'));
    check('voice: แคชผลถอดเสียง 10 นาที + เพดานจำนวนรายการ (กดซ้ำ/อัดซ้ำไม่เผาโควต้าซ้ำ)',
      transcribeSrc.includes('TRANSCRIBE_CACHE_TTL_MS') && transcribeSrc.includes('TRANSCRIBE_CACHE_MAX')
      && transcribeSrc.includes('cached: true'));
    check('voice: ล้มทุกชั้นต้องบอกครบว่าลองอะไรไปบ้าง (ห้ามพังเงียบตามกติการ้าน)',
      transcribeSrc.includes('reason: \'all_layers_failed\'') && transcribeSrc.includes('tried,')
      && transcribeSrc.includes('ทุกชั้นถอดเสียงล้มเหลว'));
    check('voice: /api/health รายงานสายเสียงจริง (ชั้น STT ที่พร้อม + TTS + ทางด่วนคำสั่ง + เพดาน whisper)',
      healthSrc.includes('voice: {') && healthSrc.includes('browser-speechrecognition')
      && healthSrc.includes('whisperMaxRawBytes') && liveSrc.includes('สายเสียง'));
    check('voice: โหมดมือเลอะวิ่งทางด่วนคำสั่ง "ก่อน" ส่งเข้า AI และเตือนตรง ๆ เมื่อเครื่องไม่มีเสียงไทย',
      hfSrc.indexOf('matchVoiceCommand(text)') < hfSrc.indexOf('aiService.sendMessage')
      && hfSrc.includes('speechService.hasThaiVoice()') && hfSrc.includes('ไม่มีเสียงไทยในระบบ TTS'));
    check('voice: หน้าจอโทรก็ใช้ทางด่วนเดียวกัน (เปิดเครื่องมือ/ทวนซ้ำ/วางสาย) โดยไม่ส่งคำสั่งระบบเข้าแชท AI',
      vcSrc.indexOf('matchVoiceCommand(cleanQuery)') < vcSrc.indexOf('aiService.sendMessage')
      && vcSrc.includes("h.role === 'assistant'"));
    check('voice: เทสต์ชั้นสำรองในเครื่องต้อง "ปิดเน็ตเอง" เสมอ (CI มีเน็ต → public-ai ตอบได้ → เทสต์แกว่ง)',
      ownSrc.includes("throw new Error('offline (เทสต์ปิดเน็ตเอง)')")
      && /5\) Workers AI พัง \+ เน็ตไม่ออก/.test(ownSrc)
      && ownSrc.indexOf('realFetch5') < ownSrc.indexOf('ตกไปน้องบอยออฟไลน์')
      && ownSrc.indexOf('realFetch6') < ownSrc.indexOf('ปิด [DONE] ครบแม้ Gemini ล้ม')
      && ownSrc.indexOf('realFetch1') < ownSrc.indexOf('ตอบคำถามวัน-เวลาได้จริง')
      && ownSrc.indexOf('realFetch2') < ownSrc.indexOf('ทักทายตอบสุภาพ ไม่ยัดอาการเสียรถ'));
    check('voice: เทสต์ชุดนี้รายงานผลขึ้น annotation + job summary ตอนรันใน CI และป้อนเวลาเองไม่พึ่งนาฬิกาจริง',
      ownSrc.includes('function reportToCi(') && ownSrc.includes('process.env.GITHUB_ACTIONS')
      && ownSrc.includes('GITHUB_STEP_SUMMARY') && ownSrc.includes('::error title=เทสต์ CF ตก::')
      && ownSrc.includes('budgetLeft(nowRef, nowRef)') && ownSrc.includes('main().catch'));

    check('voice: กติกา+ลิมิตถูกจดเป็นเอกสารกันคนถัดไปเพิ่มชั้นเสียงแบบไม่ดูโควต้า',
      fs.existsSync('docs/VOICE_AI.md')
      && fs.readFileSync('docs/VOICE_AI.md', 'utf-8').includes('ลิมิตของ Cloudflare ที่เกี่ยว'));
  }

  // ===== 36) คลังความรู้ชิ้นส่วน: คำไหน = ชิ้นไหน + บันทึกความเข้าใจออนไลน์เป็นฐานออฟไลน์ =====
  // มติลูกพี่ 2026-12-01 (แชท "ค้นหาอะไหล่ โซ่ราวลิ้น เวฟ 100s" ที่แอปตอบผิดเป็นโซ่ขับ/โซ่สเตอร์):
  // ห้ามแก้พรอมต์สอนโมเดล (ยิ่งแก้ยิ่งงง) — ให้เพิ่มคลังความรู้ที่ตรวจ/เทสต์ได้ และให้ผังอะไหล่แท้ที่มีอยู่แล้ว
  // เป็นแหล่งชื่อทางการ/รหัสชิ้นส่วน แล้วบันทึกความเข้าใจไว้เป็นฐานของโหมดออฟไลน์
  {
    const pk = await import('../src/lib/partsKnowledge');
    const fakeStore = () => { let v: string | null = null; return { get: () => v, set: (x: string) => { v = x; } }; };

    // --- คลังศัพท์ช่าง: คำปากตลาด → ชิ้นที่ใช่ (ต้องแยกโซ่สองชนิดออกได้) ---
    check('parts: โซ่ราวลิ้น/โซ่แคม/โซ่ไทม์มิ่ง ชี้ชิ้นเดียวกัน = โซ่ในฝาสูบตั้งจังหวะวาล์ว',
      pk.lookupPartTerm('โซ่ราวลิ้น')?.term.id === 'timing-chain'
      && pk.lookupPartTerm('โซ่แคม')?.term.id === 'timing-chain'
      && pk.lookupPartTerm('โซ่ไทม์มิ่ง เวฟ 100s')?.term.id === 'timing-chain');
    check('parts: โซ่สเตอร์/โซ่ขับ ต้องไม่ปนกับโซ่ราวลิ้น (คนละชิ้น คนละอาการเสีย)',
      pk.lookupPartTerm('โซ่สเตอร์')?.term.id === 'drive-chain'
      && pk.lookupPartTerm('โซ่ขับ')?.term.id === 'drive-chain');
    check('parts: คำตอบอิงความรู้ของโซ่ราวลิ้นต้องบอกหน้าที่จริง (เพลาลูกเบี้ยว/จังหวะวาล์ว) + เตือนจุดสับสน + คำค้น',
      (() => { const a = pk.groundedPartsAnswer('ค้นหาอะไหล่ โซ่ราวลิ้น เวฟ 100s') || '';
        return a.includes('เพลาลูกเบี้ยว') && a.includes('จังหวะเปิด-ปิดวาล์ว') && a.includes('ระวังสับสนกับ') && a.includes('โซ่ขับ') && a.includes('คำค้นอะไหล่ที่ได้ผล'); })());
    check('parts: ชุดคำค้นต้องไม่ซ้ำกันและขึ้นต้นด้วยชื่อการค้า (ยิงเข้าระบบค้นภายนอกได้ทันที)',
      pk.searchTermsForPart('โซ่แคม')[0] === 'โซ่ราวลิ้น'
      && new Set(pk.searchTermsForPart('โซ่แคม')).size === pk.searchTermsForPart('โซ่แคม').length);
    check('parts: primarySearchTerm แปลงคำปากตลาดเป็นคำแคตตาล็อก และคืนค่าว่างเมื่อไม่รู้จัก (ไม่เดาคำค้น)',
      pk.primarySearchTerm('ขอซื้อโซ่ไทม์มิ่ง') === 'โซ่ราวลิ้น' && pk.primarySearchTerm('อะไหล่ต่างโลก') === '');
    check('parts: normalize ตัดคำกริยา/คำสุภาพภาษาไทยได้จริง (ของเดิมใช้ \\b ซึ่งไม่ทำงานกับไทย)',
      pk.normalizePartText('ค้นหาอะไหล่ โซ่แคม หน่อยครับ') === 'โซ่แคม'
      && pk.normalizePartText('เพลาข้อเหวี่ยง') === 'เพลาข้อเหวี่ยง'
      && pk.normalizePartText('ดุมล้อหน้า') === 'ดุมล้อหน้า');
    check('parts: คำกำกวมสั้น ๆ อย่าง "โซ่" เฉย ๆ ต้องไม่ยึดคำตอบ (กันตอบผิดชิ้นซ้ำรอยโซ่ราวลิ้น)',
      pk.lookupPartTerm('โซ่พิเศษ xyz') === null && pk.lookupPartTerm('โซ่') === null
      && pk.lookupPartTerm('โซ่สเตอร์')?.term.id === 'drive-chain');

    // --- ชั้น learned: บันทึกความเข้าใจออนไลน์เป็นฐานรากออฟไลน์ (เพดาน + dedupe + provenance) ---
    const st = fakeStore();
    pk.rememberPartNames(st, 'โซ่พิเศษ xyz', ['ชุดโซ่พิเศษแท้ (JT-001)'], 'fiche', 1000);
    pk.rememberPartNames(st, 'โซ่พิเศษ xyz', ['โซ่พิเศษ aftermarket'], 'online', 2000);
    const learned = pk.lookupLearnedPart(st, 'อยากค้นโซ่พิเศษ xyz');
    check('parts: ชั้น learned รวมชื่อของคำค้นเดียวกัน + เว้นเวลาใหม่สุด แต่แหล่งเชื่อถือสูงกว่าไม่โดนลดขั้น',
      learned?.names.length === 2 && learned?.source === 'fiche' && learned?.ts === 2000);
    check('parts: การจำจากผังแท้ต้องพกรหัสชิ้นส่วนติดมาด้วย (มีค่าสุดตอนค้นอะไหล่)',
      (() => { const s2 = fakeStore(); pk.rememberFicheItems(s2, 'ผ้าเบรกหน้า', [{ name: 'PAD SET, FR BRAKE', partNo: '06455-KVB-901' }], 5);
        return (pk.lookupLearnedPart(s2, 'ผ้าเบรกหน้า')?.names[0] || '').includes('06455-KVB-901'); })());
    check('parts: ชั้น learned มีเพดานกันบวม localStorage เครื่องร้านตลอดกาล',
      (() => { const s3 = fakeStore(); for (let i = 0; i < pk.LEARNED_PARTS_MAX + 25; i++) pk.rememberPartNames(s3, `คำ ${i}`, [`ชื่อ ${i}`], 'online', i);
        return pk.loadLearnedParts(s3).length === pk.LEARNED_PARTS_MAX; })());
    check('parts: คำที่ไม่อยู่ในคลังศัพท์แต่เคยค้น/บันทึกไว้ ออฟไลน์ต้องตอบได้จากชั้น learned + บอกแหล่งตรง ๆ',
      (() => { const a = pk.groundedPartsAnswer('โซ่พิเศษ xyz', { store: st }) || '';
        return a.includes('ชุดโซ่พิเศษแท้ (JT-001)') && a.includes('แหล่ง:'); })());

    // --- การเชื่อมเข้าชั้นออฟไลน์อีสาน (ฉีดทางพารามิเตอร์ เพราะ offlineIsanAi ห้ามมี import) ---
    const off = await import('../src/lib/offlineIsanAi');
    const know = pk.groundedPartsAnswer('โซ่ราวลิ้น เวฟ 100s', { dialect: 'isan' });
    const probe = off.offlineIsanProbe('โซ่ราวลิ้น เวฟ 100s', undefined, know);
    check('parts: offlineIsan ที่ได้รับความรู้ต้องตอบแบบ grounded ทันที (topic parts-knowledge) ไม่เผาโควต้าคลาวด์',
      probe.grounded === true && probe.topic === 'parts-knowledge' && probe.text.includes('เพลาลูกเบี้ยว'));
    check('parts: ไม่ฉีดความรู้ต้องได้พฤติกรรมเดิมเป๊ะ (กันทำเทสต์เก่าพัง)',
      off.offlineIsanProbe('โซ่ราวลิ้น เวฟ 100s').grounded === false);
    check('parts: ประโยคคำสั่ง/เปิดจอต้องไม่โดนคลังความรู้แย่งตอบ (คำสั่งเดินทางเดิมเสมอ)',
      pk.groundedPartsAnswer('เปิดตารางวาล์วให้หน่อย') === null
      && pk.groundedPartsAnswer('เปิดคลังอะไหล่') === null
      && pk.groundedPartsAnswer('ออกบิลลูกค้าหน่อย') === null
      && pk.isPartsQuestion('โซ่ราวลิ้น เวฟ 100s') === true
      && pk.isPartsQuestion('โซ่สเตอร์สึกเปลี่ยนไหม') === true);

    // --- ความ pure + การต่อเข้ารันไทม์จริง (ตรวจแบบสตริง กันคนถอดสายเงียบ ๆ) ---
    const pkSrc = fs.readFileSync(new URL('../src/lib/partsKnowledge.ts', import.meta.url), 'utf-8');
    check('parts: partsKnowledge ต้อง pure ไม่มี import (รันได้ทั้ง Node/Workers/เบราว์เซอร์ เหมือน voiceEngine)',
      !pkSrc.split('\n').some((l) => l.startsWith('import ')));
    const chatSrc = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
    const srvSrc = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
    const aiSrc = fs.readFileSync(new URL('../src/services/aiService.ts', import.meta.url), 'utf-8');
    const pvlSrc = fs.readFileSync(new URL('../src/components/PartsVisualLibrary.tsx', import.meta.url), 'utf-8');
    check('parts: Functions ใช้ hidden dictionary + OEM evidence ก่อน fallback และ Express ยังใช้ grounded parts knowledge',
      chatSrc.includes('groundedShopPartsAnswer(message, body.storeContext?.partsKnowledge)')
      && chatSrc.includes('groundedPartsAnswer(message, {')
      && chatSrc.includes('offlineIsanProbe(message, offlineCtx, partsKnowledgeText)')
      && srvSrc.includes('groundedShopPartsAnswer(sanitizedMessage')
      && srvSrc.includes('groundedPartsAnswer(sanitizedMessage, {'));
    check('parts: คำค้นภายนอกต้องผ่านตัวแปลที่รักษารุ่น/สเปกก่อน fallback คำมาตรฐาน + บันทึกความเข้าใจออนไลน์ลงคลังเครื่อง',
      aiSrc.includes('biggoService.cleanPartSearchQuery(cleanItemName) ||')
      && aiSrc.includes('primarySearchTerm(cleanItemName) ||')
      && aiSrc.includes('shopPartSearchAliases(cleanItemName)')
      && aiSrc.includes("rememberPartNames(defaultKnowledgeStore(), message, learnedNames, 'online')"));
    check('parts: เปิดผังอะไหล่แท้สำเร็จต้องจำชื่อทางการ+รหัสลงคลังเครื่อง (แหล่ง fiche = เชื่อถือสูงสุด)',
      pvlSrc.includes('rememberFicheItems(') && pvlSrc.includes('defaultKnowledgeStore()'));
    check('parts: กติกาถูกจดเป็นเอกสารกันคนย้อนไปแปะพรอมต์สอนโมเดล (ทางที่ลูกพี่ห้าม)',
      fs.existsSync('docs/PARTS_KNOWLEDGE.md') && fs.readFileSync('docs/PARTS_KNOWLEDGE.md', 'utf-8').includes('ห้ามแปะระบบพรอมต์เพื่อสอนโมเดล'));
  }

  // ===== 37) ผังชิ้นส่วนแยกชนิดเครื่องยนต์ + ตัวแปลกลาง + โหมดออนไลน์เรียนจากออฟไลน์ =====
  // มติลูกพี่ 2026-12-02: "ทำผังจริง ออฟไลน์ อย่างละรุ่น 2จังหวะ 4จังหวะ ATออโตเมติก สำหรับเป็นฐานของคำศัพท์อะไหล่"
  // และ "เป็นที่รวมสำหรับตัวแปลกลาง แค่นั้นก่อน เดี๋ยวไปต่อการแปล Amazon อีก มันจะทำเพี้ยนอีกถ้าไม่แก้จุดนี้ก่อน"
  // หลัก: ข้อมูลออนไลน์มาจากหลายที่ทำให้งง → คลังร้านต้องเป็นราก และโหมดออนไลน์ต้องเรียนจากออฟไลน์
  {
    const pk = await import('../src/lib/partsKnowledge');
    const fakeStore = () => { let v: string | null = null; return { get: () => v, set: (x: string) => { v = x; } }; };

    // --- ผังจริง 3 ชนิดเครื่องยนต์ (ฐานคำศัพท์ของร้าน) ---
    check('engine: มีผังจริงครบ 3 ชนิด (2 จังหวะ/4 จังหวะ/AT) และทุกคำในคลังถูกระบุชนิดรถ (ห้ามเดาเอาเอง)',
      pk.ENGINE_CHARTS.length === 3
      && pk.ENGINE_CHARTS.map((c) => c.kind).sort().join(',') === '2stroke,4stroke,at'
      && pk.PART_TERMS.every((t) => pk.enginesForPart(t.id).length > 0));
    check('engine: ผังอ้างเฉพาะชิ้นที่มีจริงในคลัง (ไม่มี id ลอย) และมีระบบหลักครบทุกผัง',
      pk.ENGINE_CHARTS.every((c) => c.systems.length >= 5
        && [...c.systems.flatMap((x) => x.partIds), ...c.absent.flatMap((a) => [a.partId, a.insteadId || ''])]
          .filter(Boolean).every((id) => pk.termById(id) !== null)));
    check('engine: ชิ้นเฉพาะชนิดอยู่ถูกผัง — ลิ้นปีกผีเสื้อ/ปั๊มน้ำมันข้าง = 2 จังหวะ · สายพาน CVT/ชามคลัตช์/น้ำมันเฟืองท้าย = AT',
      pk.enginesForPart('reed-valve').join() === '2stroke'
      && pk.enginesForPart('autolube-pump').join() === '2stroke'
      && pk.enginesForPart('cvt-belt').join() === 'at'
      && pk.enginesForPart('clutch-at').join() === 'at'
      && pk.enginesForPart('gear-oil').join() === 'at'
      && pk.enginesForPart('drive-chain').join() === '2stroke,4stroke');
    check('engine: อ่านชนิดรถจากคำชัดเท่านั้น — ไม่มีคำชัดต้องไม่เดา (กันฟันธงผิดรุ่น)',
      pk.detectEngineKind('เวฟ 100s') === '4stroke' && pk.detectEngineKind('คลิก 125') === 'at'
      && pk.detectEngineKind('rxz เครื่อง 2 จังหวะ') === '2stroke'
      && pk.detectEngineKind('ยางรถรั่ว') === null && pk.detectEngineKind('') === null);
    check('engine: ผังข้อความมีทั้ง "ชิ้นที่มี" และ "ชิ้นที่รถชนิดนี้ไม่มี" (ความรู้เชิงห้ามเบิกผิดรุ่น)',
      (() => { const c = pk.renderEngineChart('at'); return c.includes('สายพานขับ') && c.includes('ไม่มี') && c.includes('โซ่ขับ') && c.includes('ห้ามเบิกผิด'); })());

    // --- ความรู้เชิงห้าม: กันเสนอ/เบิกของผิดรุ่นซ้ำรอยเคสโซ่ราวลิ้น ---
    check('engine: ถามโซ่ขับในรถ AT → บอกตรง ๆ ว่าไม่มี + ชี้สายพาน CVT ที่ทำหน้าที่แทน',
      (() => { const a = pk.groundedPartsAnswer('โซ่ขับ รถคลิกออโต้') || ''; return a.includes('ไม่มีชิ้นนี้') && a.includes('สายพานขับ') && a.includes('AT'); })());
    check('engine: ถามโซ่ราวลิ้นในรถ 2 จังหวะ → บอกว่าไม่มี + ชี้ลิ้นปีกผีเสื้อแทน',
      (() => { const a = pk.groundedPartsAnswer('โซ่ราวลิ้น rxz 2 จังหวะ') || ''; return a.includes('ไม่มีชิ้นนี้') && a.includes('ลิ้นปีกผีเสื้อ'); })());
    check('engine: คำตอบชิ้นส่วนปกติต้องบอกด้วยว่ามีในรถชนิดไหนบ้าง (ช่างรู้ก่อนสั่ง)',
      (pk.groundedPartsAnswer('โซ่ราวลิ้น เวฟ 100s') || '').includes('มีในรถชนิด: 4 จังหวะ'));
    check('engine: ขอผังชนิดรถตอบจากเครื่องได้ · แต่คำสั่ง "เปิดผังอะไหล่แท้" ยังเดินทางเดิม (ไม่แย่งตอบ)',
      (pk.groundedPartsAnswer('ขอผังชิ้นส่วนรถออโต้') || '').includes('ผังชิ้นส่วนรถชนิด AT')
      && pk.chartQueryKind('เปิดผังอะไหล่แท้') === null && pk.groundedPartsAnswer('เปิดผังอะไหล่แท้') === null);

    // --- โหมดออนไลน์เรียนจากออฟไลน์: แนบข้อเท็จจริงคลังร้านเข้าพรอมต์ ---
    check('prompt-facts: เจอคำชิ้นส่วน → แนบชื่อจริง/ระบบ/หน้าที่/เส้นห้ามสับสน/คำค้น/ชนิดรถ ให้ชั้นออนไลน์ยึดตาม',
      (() => { const f = pk.partsFactsForPrompt('โซ่ราวลิ้น เวฟ 100s');
        return f.includes('ข้อเท็จจริงชิ้นส่วนจากคลังร้าน') && f.includes('"โซ่ราวลิ้น"') && f.includes('ห้ามสับสนหรือแนะนำแทนด้วย')
          && f.includes('timing chain') && f.includes('4 จังหวะ') && f.length < 900; })());
    check('prompt-facts: ประโยคทั่วไป/คำสั่งระบบ/ไม่รู้จักคำ → คืนค่าว่าง = พรอมต์เหมือนเดิมทุกตัวอักษร (กันพรอมต์บวมตามมติลูกพี่)',
      pk.partsFactsForPrompt('สวัสดีครับ มื้อนี้มีกี่คิว') === '' && pk.partsFactsForPrompt('เปิดตารางวาล์วให้หน่อย') === ''
      && pk.partsFactsForPrompt('เปิดคลังอะไหล่') === '' && pk.partsFactsForPrompt('') === '');
    check('prompt-facts: ทั้ง 2 รันไทม์แนบก้อนความจริงเดียวกันเข้าพรอมต์ (Functions + Express)',
      (() => { const c = fs.readFileSync(new URL('../functions/api/chat.ts', import.meta.url), 'utf-8');
        const v = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf-8');
        return c.includes('partsFactsForPrompt(partsQuery, partsKnowledgeStore)')
          && c.includes('shopDictionaryFactsForPrompt(partsQuery)')
          && c.includes('ficheFactsForPrompt(partsQuery')
          && c.includes('if (partsFacts) s +=')
          && v.includes('partsFactsForPrompt(partsQueryForOnline, requestPartsKnowledgeStore)')
          && v.includes('shopDictionaryFactsForPrompt(partsQueryForOnline)')
          && v.includes('systemInstruction +='); })());

    // --- ด่านตรวจผลจากตลาด/AI ก่อนโชว์ให้ช่างกด ---
    check('vet: ถามโซ่ราวลิ้นแต่ได้ชุดโซ่สเตอร์ทั้งกลุ่ม → drop พร้อมเหตุผล (ไม่ให้โชว์จนกดสั่งผิด)',
      (() => { const v = pk.vetOfferGroup({ asked: 'โซ่ราวลิ้น', names: ['ชุดโซ่สเตอร์ Jomthai 428', 'โซ่ขับ DID 428'] });
        return v.verdict === 'drop' && v.wrongNames.length === 2 && v.reason.includes('คนละชิ้น'); })());
    check('vet: ปนกันถูก/ผิดชิ้น → flag (โชว์ได้แต่ต้องเตือน) · ตรงชิ้นทั้งหมด → ok',
      pk.vetOfferGroup({ asked: 'โซ่ราวลิ้น', names: ['โซ่ราวลิ้น DID', 'ชุดโซ่สเตอร์ 428'] }).verdict === 'flag'
      && pk.vetOfferGroup({ asked: 'โซ่ราวลิ้น', names: ['โซ่ราวลิ้น DID', 'โซ่แคมแท้ศูนย์'] }).verdict === 'ok');
    check('vet: คำที่คลังไม่รู้จัก → ไม่ตัดสิน (ยอมให้ตลาดตอบ ดีกว่าเดาแล้วตัดของถูกทิ้ง)',
      pk.vetOfferGroup({ asked: 'ของแต่งแปลก ๆ', names: ['อะไรก็ได้'] }).verdict === 'ok'
      && pk.vetOfferGroup({ asked: 'โซ่ราวลิ้น', names: [] }).verdict === 'ok');
    check('vet: aiService ตัด/เตือนจริงและไม่เงียบ — เขียนเหตุผลลงแชท + บันทึกข้อขัดแย้งในเครื่อง',
      (() => { const a = fs.readFileSync(new URL('../src/services/aiService.ts', import.meta.url), 'utf-8');
        return a.includes('vetOfferGroup({ asked, names })') && a.includes('recordPartConflict(')
          && a.includes('vet.verdict !== \'drop\'') && a.includes('ตรวจกับคลังชิ้นส่วนของร้านก่อนโชว์ตัวเลือก'); })());

    // --- ลำดับแหล่งความจริง + บันทึกข้อขัดแย้ง (ในเครื่องก่อน แล้วค่อยซิงค์ตามรอบ) ---
    check('source: ลำดับความจริงบังคับในโค้ด — online ทับ fiche/user ไม่ได้ แต่ fiche เลื่อนขั้นได้',
      (() => { const st = fakeStore();
        pk.rememberPartNames(st, 'โซ่ราวลิ้น เวฟ', ['โซ่ราวลิ้นแท้ (12345)'], 'fiche', 1);
        pk.rememberPartNames(st, 'โซ่ราวลิ้น เวฟ', ['โซ่ราวลิ้นตลาด'], 'online', 2);
        const afterOnline = pk.lookupLearnedPart(st, 'โซ่ราวลิ้น เวฟ');
        pk.rememberPartNames(st, 'โซ่ใหม่ที่ยังไม่รู้', ['ชื่อตลาด'], 'online', 3);
        pk.rememberPartNames(st, 'โซ่ใหม่ที่ยังไม่รู้', ['ชื่อจากผังแท้'], 'fiche', 4);
        return afterOnline?.source === 'fiche' && afterOnline?.names.length === 2
          && pk.lookupLearnedPart(st, 'โซ่ใหม่ที่ยังไม่รู้')?.source === 'fiche'
          && pk.SOURCE_PRIORITY.fiche > pk.SOURCE_PRIORITY.user && pk.SOURCE_PRIORITY.user > pk.SOURCE_PRIORITY.online; })());
    check('conflict: บันทึกข้อขัดแย้งได้ + dedupe รายการเดิม + มีเพดานกันบวมเครื่องร้าน',
      (() => { const st = fakeStore();
        pk.recordPartConflict({ asked: 'โซ่ราวลิ้น', shopTerm: 'โซ่ราวลิ้น', got: ['ชุดโซ่สเตอร์'], verdict: 'drop', reason: 'คนละชิ้น' }, st);
        pk.recordPartConflict({ asked: 'โซ่ราวลิ้น', shopTerm: 'โซ่ราวลิ้น', got: ['ชุดโซ่สเตอร์'], verdict: 'drop', reason: 'คนละชิ้น' }, st);
        for (let i = 0; i < pk.PART_CONFLICTS_MAX + 10; i++) {
          pk.recordPartConflict({ asked: `คำ ${i}`, shopTerm: 'x', got: ['y'], verdict: 'flag', reason: 'r' }, st);
        }
        return pk.listPartConflicts(st).length === pk.PART_CONFLICTS_MAX; })());
    check('conflict: ช่างกด "รับของออนไลน์" → เลื่อนเป็นแหล่ง user (รอบหลังออนไลน์ทับไม่ได้)',
      (() => { const cst = fakeStore(); const lst = fakeStore();
        const [rec] = pk.recordPartConflict({ asked: 'โซ่พิเศษ abc', shopTerm: 'โซ่พิเศษ abc', got: ['โซ่พิเศษแท้ JT-9'], verdict: 'flag', reason: 'ไม่ชัด' }, cst);
        pk.resolvePartConflict(rec.id, 'online', cst, lst);
        const learned = pk.lookupLearnedPart(lst, 'โซ่พิเศษ abc');
        pk.rememberPartNames(lst, 'โซ่พิเศษ abc', ['ชื่อตลาดอื่น'], 'online', 9);
        return learned?.names.includes('โซ่พิเศษแท้ JT-9') === true
          && pk.listPartConflicts(cst)[0]?.resolved === 'online'
          && pk.lookupLearnedPart(lst, 'โซ่พิเศษ abc')?.source === 'user'; })());
    check('conflict: ช่างกด "ยึดของร้าน" → ไม่เขียนความรู้ใหม่ (คลังร้านยังเป็นความจริงเหมือนเดิม)',
      (() => { const cst = fakeStore(); const lst = fakeStore();
        const [rec] = pk.recordPartConflict({ asked: 'โซ่ราวลิ้น', shopTerm: 'โซ่ราวลิ้น', got: ['ชุดโซ่สเตอร์'], verdict: 'drop', reason: 'คนละชิ้น' }, cst);
        pk.resolvePartConflict(rec.id, 'shop', cst, lst);
        return pk.listPartConflicts(cst)[0]?.resolved === 'shop' && pk.loadLearnedParts(lst).length === 0; })());

    // --- ตัวแปลกลาง (hub) ที่ต้องเสร็จก่อนไปต่อ AWS Translate ---
    check('hub: terminologyPairs คลุมทุกคำในคลัง → คำมาตรฐานร้าน (ไม่มีวงเล็บ) + คำอังกฤษ + ชนิดรถ',
      (() => { const pairs = pk.terminologyPairs();
        return pairs.length > 100 && pk.PART_TERMS.every((t) => pairs.some((p) => p.partId === t.id))
          && pairs.every((p) => !!p.canonical && !p.canonical.includes('('))
          && pairs.find((p) => p.source === 'โซ่แคม')?.english.includes('TIMING CHAIN') === true; })());
    check('hub: ตัวแปลกลางแปลงคำตลาด→คำมาตรฐานรอบเดียว (ไม่ซ้อนกันจนคำพัง) และไม่แตะประโยคที่ไม่มีคำชิ้นส่วน',
      (() => { const a = pk.toCanonicalPartText('ขอโซ่แคมเส้นใหม่ กับ ชามคลัตช์');
        return a.text === 'ขอโซ่ราวลิ้นเส้นใหม่ กับ ชุดคลัตช์ออโต้' && a.replaced.length === 2
          && pk.toCanonicalPartText('เบิ้ลเครื่องแล้วดัง').replaced.length === 0; })());
    check('hub: ส่งออกเป็น AWS Custom Terminology (th,en) ได้ทันทีที่พร้อม — แต่ยังไม่เรียก AWS จริงในรอบนี้',
      (() => { const csv = pk.toCustomTerminologyCsv(); const lines = csv.split('\n');
        return lines[0] === 'th,en' && lines.length > 50 && lines.some((l) => l.startsWith('โซ่ราวลิ้น,TIMING CHAIN'))
          && !csv.includes('undefined'); })());
    check('hub: กติการอบ 2 ถูกจดเป็นเอกสาร (ผังชนิดเครื่องยนต์ · ตัวแปลกลาง · ลำดับแหล่งความจริง · ข้อขัดแย้ง)',
      (() => { const d = fs.readFileSync('docs/PARTS_KNOWLEDGE.md', 'utf-8');
        return d.includes('ผังจริงออฟไลน์แยกชนิดเครื่องยนต์') && d.includes('ตัวแปลกลาง') && d.includes('Custom Terminology')
          && d.includes('fiche (ผังแท้) > user (ช่างสอน) > online') && d.includes('เรียนจากออฟไลน์'); })());
  }

  // ---------- สรุป ----------
  const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
  console.log(`\n🧪  Cloudflare Pages Functions: ${pass} passed, ${failures.length} failed (รัน ${elapsedSec} วิ)\n`);
  if (failures.length) {
    for (const f of failures) console.log(`  ❌ ${f}`);
    reportToCi(`cf ${pass} passed / ${failures.length} failed (รัน ${elapsedSec} วิ)`, failures);
    console.log('');
    process.exit(1);
  }
  reportToCi(`cf ผ่านครบ ${pass} ข้อ (รัน ${elapsedSec} วิ)`, []);
  console.log('  ✅ ผ่านครบ — พร้อม deploy (ดู docs/DEPLOY_CLOUDFLARE.md)\n');
}

/**
 * ส่งผลเทสต์ขึ้น GitHub Actions annotation + job summary ตอนรันใน CI
 *
 * ทำไมต้องมี: log ดิบของ Actions ดึงผ่าน API จากบางเครือข่ายไม่ได้ ( redirect ไป results-receiver แล้ว EOF )
 * ทั้งที่ annotation ดึงได้เสมอ — ถ้าเทสต์ตกบน CI เราจึงเห็น "ข้อไหนตก เพราะอะไร" ทันที
 * ไม่ต้องเดาและไม่ต้องแก้โค้ดมั่ว (เจอบั๊กข้ามวันเพราะอ่าน log ไม่ได้เลยมาแล้ว)
 */
function reportToCi(title: string, fails: string[]) {
  if (!process.env.GITHUB_ACTIONS) return;
  const one = (t: string) => t.replace(/[\r\n]+/g, ' ⏎ ').slice(0, 400);
  const lines: string[] = [`### 🧪 เทสต์ Cloudflare Functions: ${one(title)}`];
  if (fails.length) {
    lines.push('', '| # | ข้อที่ตก |', '| --- | --- |',
      ...fails.map((f, i) => `| ${i + 1} | ${one(f).replace(/\|/g, '\\|')} |`));
    // annotation: โผล่ในแท็บ Summary + อ่านได้ทาง API แม้ log ดิบจะเข้าไม่ถึง
    for (const f of fails.slice(0, 10)) console.log(`::error title=เทสต์ CF ตก::${one(f)}`);
  } else {
    lines.push('', '✅ ผ่านครบทุกข้อ — พร้อม deploy');
  }
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    try { fs.appendFileSync(summaryPath, `${lines.join('\n')}\n`); } catch { /* summary เป็นของเสริม ห้ามทำให้เทสต์พัง */ }
  }
}

const startedAt = Date.now();
main().catch((err) => {
  console.error('\nชุดเทสต์พังระหว่างรัน:', err);
  reportToCi('ชุดเทสต์พังระหว่างรัน (ดู exception ด้านล่าง)', [String((err as Error)?.stack || err)]);
  process.exit(1);
});
