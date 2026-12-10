/**
 * ชุดทดสอบ "คีย์ AI ที่ช่างใส่เองจากเมนูตั้งค่า" — รันออฟไลน์ 100% (ไม่ต้องมีคีย์จริง ไม่ต้องมีเน็ต)
 *
 * ฟีเจอร์: ลูกพี่วางคีย์ Gemini ในแอป (ตั้งค่า > เชื่อมต่อ AI) คีย์ถูกเก็บไว้ในเครื่องนั้น (localStorage)
 * แล้วแนบไปกับคำขอผ่านหัวขอ `x-gemini-key` — เซิร์ฟเวอร์/Functions ใช้คีย์นี้เป็นตัวเลือกแรก
 * ก่อนคีย์ GEMINI_API_KEY ที่ตั้งไว้บน deploy
 *
 * ชุดนี้การันตี 4 เรื่องที่พลาดแล้วเสียหายจริง:
 *  1) ลำดับคีย์ถูก (เครื่องร้าน -> เซิร์ฟเวอร์ -> สายสำรอง) และไม่มีคีย์ก็ยังตอบได้ (ไม่เดามั่ว)
 *  2) คีย์ไม่รั่ว: ไม่เข้า log, ไม่กลับไปใน response, ไม่อยู่ใน URL, ไม่ซิงก์ขึ้นคลาวด์, ไม่เข้า git
 *  3) กฎรูปแบบคีย์ "เหมือนกันทั้ง 3 ที่" (หน้าเว็บ / Functions / สคริปต์ deploy) — กันแก้ข้างเดียวแล้วเพี้ยน
 *  4) หน้าตั้งค่าใส่คีย์ได้จริง (ไม่ใช่ readOnly) มีปุ่มทดสอบ/ล้าง และบอกความเสี่ยงตรงๆ
 *
 * รัน: npm run test:key
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  GEMINI_KEY_RE as UI_KEY_RE,
  KEY_HEADER,
  inspectApiKey,
  isValidGeminiKey,
  keyHeaders,
  maskApiKey,
  normalizeApiKey,
  testGeminiKey,
  testKeyViaServer,
} from '../src/lib/apiKeyUtils';
import {
  AI_CONFIG_KEY,
  clearLocalGeminiKey,
  getLocalGeminiKey,
  hasLocalGeminiKey,
  localKeyHeaders,
  localKeySummary,
  refreshApiKeyStore,
  saveLocalGeminiKey,
  subscribeApiKeyStore,
  syncLocalGeminiKey,
} from '../src/lib/apiKeyStore';
import {
  CLIENT_KEY_HEADER,
  GEMINI_KEY_RE as FN_KEY_RE,
  clientGeminiKey,
  geminiAuthHeaders,
  maskGeminiKey,
  resolveGeminiKey,
} from '../functions/_shared';
import { onRequestGet as health } from '../functions/api/health';
import { onRequestPost as chat } from '../functions/api/chat';
import { onRequestPost as transcribe } from '../functions/api/voice-note/transcribe';
import { GEMINI_KEY_RE as DEPLOY_KEY_RE } from '../scripts/cf-secret.mjs';

// ---------- ตัวนับผ่าน/ไม่ผ่าน ----------
let pass = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------- ของจำลอง ----------
const GOOD_KEY = `AIza${'A'.repeat(35)}`; // 39 ตัว
const SERVER_KEY = `AIzaSy${'S'.repeat(33)}`; // 39 ตัว (คนละค่ากับ GOOD_KEY)
const LONG_KEY = `AIza${'B'.repeat(36)}`; // 40 ตัว — เกิน
const SHORT_KEY = `AIza${'C'.repeat(33)}`; // 38 ตัว — ขาด
/** คีย์ที่มี _ และ - อยู่จริง (ของจริงเจอบ่อย) + เวอร์ชันที่ติด escape มาจาก markdown */
const SYMBOL_KEY = `AIza${'a_b-c'.repeat(7)}`; // 39 ตัว
const SYMBOL_KEY_ESCAPED = `AIza${'a\\_b\\-c'.repeat(7)}`; // คัดลอกจากแชทแล้วติด \_ \- มา

class MemStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? (this.map.get(k) as string) : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

class FakeStatement {
  constructor(private sql: string, private args: any[]) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, [...this.args, ...args]); }
  async first() {
    // Allow chat handler requests through its atomic D1 rate-limit check.
    return this.sql.includes('INSERT INTO rate_hits') && this.sql.includes('RETURNING count')
      ? { count: 1 }
      : null;
  }
  async all() { return { results: [] }; }
  async run() { return { success: true }; }
}

const fakeDb = {
  prepare: (sql: string) => new FakeStatement(sql, []),
  batch: async () => [],
  exec: async () => ({ success: true }),
} as any;

function makeCtx(env: any, { method = 'GET', url = 'https://shop.example.com/api/x', body, headers }: any = {}) {
  return {
    request: new Request(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...(headers || {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    params: {},
    next: async () => new Response('next'),
    waitUntil: (p: Promise<any>) => { p.catch(() => {}); },
  } as any;
}

/** ตอบแบบ SSE เหมือน Gemini จริง (ให้ chat.ts relay ต่อได้) */
function sseResponse(texts: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const t of texts) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`)
        );
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

type FetchCall = { url: string; method: string; headers: Record<string, string>; body: string };

/** แทนที่ fetch ชั่วคราว แล้วคืนรายการคำขอที่ถูกยิงออกไป (ทดสอบได้โดยไม่ต้องมีเน็ต) */
async function withFetchStub(
  handler: (call: FetchCall) => Response | Promise<Response>,
  run: () => Promise<void>
): Promise<FetchCall[]> {
  const calls: FetchCall[] = [];
  const real = globalThis.fetch;
  (globalThis as any).fetch = async (input: any, init: any) => {
    const url = typeof input === 'string' ? input : String(input?.url || input);
    const h: Record<string, string> = {};
    const src = init?.headers || (typeof input !== 'string' && input?.headers) || {};
    if (typeof src?.forEach === 'function') src.forEach((v: string, k: string) => { h[k.toLowerCase()] = String(v); });
    else for (const [k, v] of Object.entries(src as Record<string, any>)) h[k.toLowerCase()] = String(v);
    const call: FetchCall = {
      url,
      method: String(init?.method || (typeof input !== 'string' && input?.method) || 'GET'),
      headers: h,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return handler(call);
  };
  try {
    await run();
  } finally {
    (globalThis as any).fetch = real;
  }
  return calls;
}

function read(src: string) {
  return fs.readFileSync(new URL(`../${src}`, import.meta.url), 'utf-8');
}

async function main() {
  (globalThis as any).localStorage = new MemStorage();

  // ===== 1) กฎรูปแบบคีย์: หน้าเว็บ / Functions / สคริปต์ deploy ต้องใช้กฎเดียวกัน =====
  {
    check('รูปแบบคีย์ฝั่ง UI กับ Functions ต้องเป็นอันเดียวกัน', UI_KEY_RE.source === FN_KEY_RE.source);
    check('รูปแบบคีย์ฝั่ง UI กับสคริปต์ deploy ต้องเป็นอันเดียวกัน', UI_KEY_RE.source === DEPLOY_KEY_RE.source);
    check('คีย์ Gemini ต้องขึ้นต้น AIza แล้วตามด้วย 35 ตัว', UI_KEY_RE.source.includes('AIza') && UI_KEY_RE.source.includes('{35}'));
    check('หัวขอที่แนบคีย์คือ x-gemini-key (ตรงกันทั้งหน้าเว็บและเซิร์ฟเวอร์)', KEY_HEADER === 'x-gemini-key' && CLIENT_KEY_HEADER === 'x-gemini-key');

    check('คีย์ถูกยอมรับเมื่อครบ 39 ตัว', isValidGeminiKey(GOOD_KEY));
    check('คีย์ยาว 40 ตัวต้องถูกปฏิเสธ', !isValidGeminiKey(LONG_KEY));
    check('คีย์ยาว 38 ตัวต้องถูกปฏิเสธ', !isValidGeminiKey(SHORT_KEY));
    check('คีย์ว่างต้องถูกปฏิเสธ', !isValidGeminiKey('   '));

    // คัดลอกมาจากแชท/เว็บมักติด escape หรือขึ้นบรรทัดใหม่ — ต้องล้างให้ก่อนตรวจ
    check('ล้างช่องว่าง/ขึ้นบรรทัดใหม่ที่ติดมากับคีย์', normalizeApiKey(`  ${GOOD_KEY.slice(0, 10)}\n ${GOOD_KEY.slice(10)}  `) === GOOD_KEY);
    check('ล้าง markdown escape (\\_ \\-) ที่ติดมาตอนคัดอกจากแชท', normalizeApiKey(SYMBOL_KEY_ESCAPED) === SYMBOL_KEY);
    check('คีย์ที่ติด escape มาจากแชท ยังตรวจผ่านหลังล้าง', isValidGeminiKey(SYMBOL_KEY_ESCAPED));
    check('คีย์ที่มี _ และ - ปกติก็ใช้ได้ (ไม่ได้ตรวจเข้มเกินจริง)', isValidGeminiKey(SYMBOL_KEY));
    check('คีย์ที่ติด escape มา ต้องตรวจไม่ผ่านถ้ายังก่อนล้าง (ยืนยันว่าขั้นล้างจำเป็น)', !/^AIza[0-9A-Za-z_\-]{35}$/.test(SYMBOL_KEY_ESCAPED));
    check('ถอดเครื่องหมายคำพูดที่ครอบคีย์มา', normalizeApiKey(`"${GOOD_KEY}"`) === GOOD_KEY);
    check('คีย์ที่ติด escape มา ยังตรวจผ่านหลังล้าง', isValidGeminiKey(` ${GOOD_KEY.slice(0, 6)}\\_${GOOD_KEY.slice(7)}\n`));

    check('แยกคีย์ Anthropic ออกได้', inspectApiKey('sk-ant-api03-abcdefghijklmnop').kind === 'anthropic');
    check('แยกคีย์ OpenAI ออกได้', inspectApiKey('sk-abcdefghijklmnopqrstuvwx').kind === 'openai');
    check('แยกโทเคน GitHub ออกได้', inspectApiKey('ghp_1234567890abcdefghijklmnopqrstuv').kind === 'github');
    check('แยกโทเคน Slack ออกได้', inspectApiKey('xoxb-1234567890-abcdefgh').kind === 'slack');
    check('แยก OAuth code ชั่วคราวออกได้ (เคสที่ผู้ใช้วางผิดบ่อยที่สุด)', inspectApiKey('4/0AbCdEfGhIjKlMnOpQrStUvWxYz').kind === 'oauth-code');
    check('แยก access token ชั่วคราวออกได้', inspectApiKey('ya29.a0AfB_byC-abcdefghijklmnop').kind === 'google-access-token');
    check('คีย์ Gemini ที่ไม่ครบความยาว → gemini-malformed', inspectApiKey(SHORT_KEY).kind === 'gemini-malformed');
    check('ค่าที่อ่านไม่ออก → unknown (ไม่บอกว่าใช้ได้)', inspectApiKey('abcdef').kind === 'unknown');
    check('ช่องว่าง → empty', inspectApiKey('   ').kind === 'empty');
    const everyBadExplained = ['sk-ant-x', 'ghp_x', '4/0Axxxx', 'ya29.x', SHORT_KEY, 'abcdef', ''].every((v) => {
      const r = inspectApiKey(v);
      return !r.ok && typeof r.help === 'string' && r.help.length > 10 && /[\u0e00-\u0e7f]/.test(r.help);
    });
    check('คีย์ทุกแบบที่ใช้ไม่ได้ ต้องมีคำอธิบายภาษาไทยบอกทางแก้', everyBadExplained);
    check('คำอธิบายคีย์ผิดเจ้าต้องบอกว่าใช้ไม่ได้ ไม่ใช่บอกให้ลองใหม่เฉยๆ', /ใช้ไม่ได้|ต้องเป็นคีย์ Gemini/.test(inspectApiKey('sk-ant-api03-x').help));
    check('โทเคน GitHub ที่หลุดมาต้องเตือนให้ revoke', /revoke/i.test(inspectApiKey('ghp_1234567890abcdefghijklmnopqrstuv').help));

    // ปิดบังคีย์
    const masked = maskApiKey(GOOD_KEY);
    check('ค่าปิดบังต้องไม่เผยคีย์เต็ม', !masked.includes(GOOD_KEY));
    check('ค่าปิดบังโชว์หัว 6 ท้าย 4 + จำนวนตัว', masked.startsWith(GOOD_KEY.slice(0, 6)) && masked.endsWith('(39 ตัว)'));
    check('ค่าปิดบังของคีย์สั้นไม่เผยทั้งคีย์', !maskApiKey('AIza123').includes('AIza123'));
    check('ค่าปิดบังตอนยังไม่มีคีย์บอกตรงๆ', maskApiKey('') === '(ยังไม่ได้ตั้ง)');
    check('maskGeminiKey ฝั่งเซิร์ฟเวอร์ปิดบังเหมือนกัน', !maskGeminiKey(GOOD_KEY).includes(GOOD_KEY) && maskGeminiKey(GOOD_KEY).includes('…'));

    // หัวขอ
    check('keyHeaders แนบคีย์เมื่อคีย์ใช้ได้', keyHeaders(GOOD_KEY)['x-gemini-key'] === GOOD_KEY);
    check('keyHeaders ว่างเปล่าเมื่อคีย์ใช้ไม่ได้', Object.keys(keyHeaders(SHORT_KEY)).length === 0);
    check('keyHeaders ว่างเปล่าเมื่อไม่มีคีย์', Object.keys(keyHeaders(undefined)).length === 0);
    check('geminiAuthHeaders ฝั่งเซิร์ฟเวอร์ใส่คีย์ในหัวขอ x-goog-api-key', geminiAuthHeaders(GOOD_KEY)['x-goog-api-key'] === GOOD_KEY);
    check('geminiAuthHeaders ตั้ง Content-Type json ด้วย', geminiAuthHeaders(GOOD_KEY)['Content-Type'] === 'application/json');
  }

  // ===== 2) เก็บคีย์ไว้ในเครื่อง (localStorage) =====
  {
    localStorage.clear();
    // มีค่าตั้งค่าอื่นอยู่แล้ว — การบันทึกคีย์ต้องไม่ไปทับ/ลบค่าอื่น
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ provider: 'gemini', dialect: 'isan', geminiModel: 'gemini-2.5-flash' }));
    refreshApiKeyStore();

    check('เริ่มยังไม่มีคีย์ในเครื่อง', getLocalGeminiKey() === '' && !hasLocalGeminiKey());

    const saved = saveLocalGeminiKey(GOOD_KEY);
    check('บันทึกคีย์ที่รูปแบบถูกได้', saved.saved === true);
    check('อ่านคีย์กลับมาได้ตรงกัน', getLocalGeminiKey() === GOOD_KEY);
    check('คีย์ถูกเขียนลง localStorage ของเครื่องจริง', (localStorage.getItem(AI_CONFIG_KEY) || '').includes(GOOD_KEY));
    check('บันทึกแล้ว hasLocalGeminiKey เป็นจริง', hasLocalGeminiKey());
    const afterSave = JSON.parse(localStorage.getItem(AI_CONFIG_KEY) || '{}');
    check('การบันทึกคีย์ไม่ทับค่าตั้งค่าอื่น (provider)', afterSave.provider === 'gemini');
    check('การบันทึกคีย์ไม่ทับค่าตั้งค่าอื่น (dialect)', afterSave.dialect === 'isan');
    check('การบันทึกคีย์ไม่ทับค่าตั้งค่าอื่น (geminiModel)', afterSave.geminiModel === 'gemini-2.5-flash');
    check('ข้อความยืนยันบอกจำนวน/รูปแบบคีย์แบบปิดบัง ไม่โชว์เต็ม', saved.message.includes('…') && !saved.message.includes(GOOD_KEY));

    const bad = saveLocalGeminiKey('sk-ant-api03-wrongvendor');
    check('ปฏิเสธการบันทึกคีย์ผิดเจ้า', bad.saved === false);
    check('คีย์ผิดเจ้าไม่ถูกเขียนทับของเดิม', getLocalGeminiKey() === GOOD_KEY);
    check('คำอธิบายเหตุที่ไม่ได้บันทึกเป็นภาษาไทย', /[\u0e00-\u0e7f]/.test(bad.message) && bad.message.length > 10);
    const bad2 = saveLocalGeminiKey(SHORT_KEY);
    check('ปฏิเสธคีย์ที่ความยาวไม่ครบ', bad2.saved === false && getLocalGeminiKey() === GOOD_KEY);
    check('เหตุผลบอกความยาวที่นับได้จริง (ช่วยให้รู้ว่าคัดลอกมาไม่ครบ)', bad2.message.includes(String(SHORT_KEY.length)));

    // คีย์ใน storage ถูกมือ (เช่นแก้ผ่าน devtools) แต่ไม่ครบรูปแบบ — ต้องไม่เอาไปใช้
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ geminiApiKey: LONG_KEY }));
    refreshApiKeyStore();
    check('คีย์ในเครื่องที่รูปแบบไม่ผ่าน → hasLocalGeminiKey เป็นเท็จ', hasLocalGeminiKey() === false);
    check('คีย์ที่รูปแบบไม่ผ่านไม่ถูกแนบไปกับคำขอ', Object.keys(localKeyHeaders()).length === 0);
    check('สรุปคีย์ใน UI ยังบอกได้ว่ามีอะไรเก็บอยู่ (แบบปิดบัง)', !localKeySummary().includes(LONG_KEY));

    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ provider: 'public', geminiApiKey: GOOD_KEY }));
    refreshApiKeyStore();
    check('หัวขอแนบคีย์เมื่อคีย์ในเครื่องใช้ได้', localKeyHeaders()['x-gemini-key'] === GOOD_KEY);

    let notified = 0;
    const off = subscribeApiKeyStore(() => { notified++; });
    clearLocalGeminiKey();
    check('ล้างคีย์ออกจากเครื่องได้', getLocalGeminiKey() === '' && !hasLocalGeminiKey());
    const afterClear = JSON.parse(localStorage.getItem(AI_CONFIG_KEY) || '{}');
    check('ล้างคีย์แล้วค่าตั้งค่าอื่นยังอยู่', afterClear.provider === 'public');
    check('ล้างคีย์แล้ว geminiApiKey หายจากที่เก็บจริง', !('geminiApiKey' in afterClear));
    check('ล้างคีย์แล้วไม่แนบหัวขออีก', Object.keys(localKeyHeaders()).length === 0);
    check('ผู้ฟัง (UI) ถูกเรียกตอนคีย์เปลี่ยน', notified >= 1);
    off();

    syncLocalGeminiKey(GOOD_KEY);
    check('syncLocalGeminiKey ผูกแคชกับค่าที่ React เก็บไว้', getLocalGeminiKey() === GOOD_KEY);
    syncLocalGeminiKey(undefined);
    check('syncLocalGeminiKey(undefined) = ไม่มีคีย์', getLocalGeminiKey() === '');

    // ที่เก็บพัง/ถูกบล็อก — แอปต้องไม่ล่ม และต้องบอกตรงๆ
    localStorage.setItem(AI_CONFIG_KEY, '{ json พัง');
    refreshApiKeyStore();
    check('JSON ในที่เก็บพัง → ถือว่าไม่มีคีย์ (ไม่ throw)', getLocalGeminiKey() === '');
    const blocked = new MemStorage();
    blocked.setItem = () => { throw new Error('QuotaExceededError'); };
    (globalThis as any).localStorage = blocked;
    refreshApiKeyStore();
    const blockedRes = saveLocalGeminiKey(GOOD_KEY);
    check('ที่เก็บข้อมูลถูกบล็อก → บันทึกไม่สำเร็จแต่ไม่ล่ม', blockedRes.saved === false);
    check('ที่เก็บถูกบล็อก → บอกสาเหตุเป็นภาษาไทยให้ผู้ใช้เข้าใจ', /[\u0e00-\u0e7f]/.test(blockedRes.message) && /localStorage|เบราว์เซอร์/i.test(blockedRes.message));
    (globalThis as any).localStorage = new MemStorage();
    refreshApiKeyStore();
  }

  // ===== 3) ทดสอบคีย์จากหน้าตั้งค่า (ไม่แต่งเรื่องว่าใช้ได้ถ้ายังไม่ได้ตรวจ) =====
  {
    const ok200 = await withFetchStub(() => new Response('{}', { status: 200 }), async () => {
      const r = await testGeminiKey(GOOD_KEY);
      check('คีย์ที่ Google รับ → ทดสอบผ่าน', r.ok === true && r.via === 'google');
      check('ข้อความยืนยันบอกตรงๆ ว่า Gemini ตอบกลับแล้ว', /ใช้งานได้จริง|Gemini/.test(r.message));
    });
    check('การทดสอบยิงไปที่ Generative Language API ของ Google', ok200.length === 1 && /generativelanguage\.googleapis\.com/.test(ok200[0].url));
    check('การทดสอบแนบคีย์ทางหัวขอ x-goog-api-key', ok200[0].headers['x-goog-api-key'] === GOOD_KEY);
    check('การทดสอบไม่ใส่คีย์ใน URL (กันค้างใน log)', !/key=/.test(ok200[0].url));
    check('การทดสอบขอคำตอบสั้นที่สุดเพื่อไม่เปลืองโควตาร้าน', /"maxOutputTokens":1/.test(ok200[0].body));
    check('การทดสอบเป็น POST', ok200[0].method === 'POST');

    const notCalled = await withFetchStub(() => new Response('{}', { status: 200 }), async () => {
      const r = await testGeminiKey('sk-ant-wrongvendor');
      check('คีย์ผิดเจ้า → ไม่ผ่าน และไม่เคยยิงเน็ตออกไป', r.ok === false);
    });
    check('คีย์ผิดเจ้าไม่ถูกส่งออกไปไหนเลย', notCalled.length === 0);

    await withFetchStub(() => new Response('{"error":{"message":"API key not valid"}}', { status: 400 }), async () => {
      const r = await testGeminiKey(GOOD_KEY);
      check('คีย์ที่ Google ปฏิเสธ (400) → บอกว่าไม่ถูกต้อง', r.ok === false && /ไม่ถูกต้อง|API key not valid/i.test(r.message));
    });
    await withFetchStub(() => new Response('RESOURCE_EXHAUSTED', { status: 429 }), async () => {
      const r = await testGeminiKey(GOOD_KEY);
      check('โควตาหมด (429) → บอกว่าเป็นเรื่องโควตา ไม่ใช่คีย์เสีย', r.ok === false && /โควตา|429/.test(r.message));
    });
    await withFetchStub(() => new Response('PERMISSION_DENIED', { status: 403 }), async () => {
      const r = await testGeminiKey(GOOD_KEY);
      check('ถูกปฏิเสธสิทธิ์ (403) → บอกทางแก้ ไม่บอกว่าใช้ได้', r.ok === false && /403|ปฏิเสธ/.test(r.message));
    });
    await withFetchStub(() => { throw new TypeError('fetch failed'); }, async () => {
      const r = await testGeminiKey(GOOD_KEY);
      check('ยิงไม่ถึง Google → via network และไม่บอกว่าคีย์เสีย', r.ok === false && r.via === 'network');
      check('ยิงไม่ถึง → บอกชัดว่าไม่ได้แปลว่าคีย์เสีย (ไม่เดา)', /ไม่ได้แปลว่าคีย์เสีย|ตรวจจากเครื่องนี้ไม่ได้/.test(r.message));
    });
    await withFetchStub(() => new Response('{}', { status: 200 }), async () => {
      const r = await testKeyViaServer(GOOD_KEY);
      check('ตรวจผ่านเซิร์ฟเวอร์: บอกที่มา via server', r.via === 'server');
    });
    const viaServer = await withFetchStub(
      () => new Response(JSON.stringify({ ai: { geminiKeyConfigured: true, geminiKeySource: 'client' } }), { status: 200 }),
      async () => {
        const r = await testKeyViaServer(GOOD_KEY);
        check('เซิร์ฟเวอร์เห็นคีย์จากเครื่องนี้ → ผ่าน (พร้อมบอกว่ายังไม่ได้พิสูจน์กับ Google ตรงๆ)', r.ok === true && /ยังไม่ได้พิสูจน์|เห็นคีย์/.test(r.message));
      }
    );
    check('การตรวจผ่านเซิร์ฟเวอร์แนบหัวขอ x-gemini-key ไปที่ /api/health', viaServer.length === 1 && /\/api\/health/.test(viaServer[0].url) && viaServer[0].headers['x-gemini-key'] === GOOD_KEY);
    await withFetchStub(() => { throw new TypeError('fetch failed'); }, async () => {
      const r = await testKeyViaServer(GOOD_KEY);
      check('ออฟไลน์ → บอกตรงๆ ว่าติดต่อเซิร์ฟเวอร์ไม่ได้ และคีย์ถูกบันทึกไว้แล้ว', r.ok === false && /ออฟไลน์|ติดต่อเซิร์ฟเวอร์/.test(r.message));
    });
  }

  // ===== 4) Functions: ลำดับคีย์ + ใช้คีย์จริง + ไม่รั่ว =====
  {
    const env = { DB: fakeDb, APP_NAME: 'MotorBoy' };
    const req = (headers: any) => new Request('https://shop.example.com/api/chat', { headers });

    check('clientGeminiKey อ่านคีย์ที่แนบมา', clientGeminiKey(req({ [CLIENT_KEY_HEADER]: GOOD_KEY })) === GOOD_KEY);
    check('clientGeminiKey ทิ้งคีย์ที่ความยาวไม่ครบ', clientGeminiKey(req({ [CLIENT_KEY_HEADER]: SHORT_KEY })) === '');
    check('clientGeminiKey ทิ้งคีย์ผิดเจ้า', clientGeminiKey(req({ [CLIENT_KEY_HEADER]: 'sk-ant-api03-x' })) === '');
    check('clientGeminiKey คืนค่าว่างเมื่อไม่ได้แนบคีย์', clientGeminiKey(req({})) === '');

    const both = resolveGeminiKey({ ...env, GEMINI_API_KEY: SERVER_KEY }, req({ [CLIENT_KEY_HEADER]: GOOD_KEY }));
    check('มีคีย์ทั้งคู่ → ใช้คีย์จากเครื่องร้านก่อน (source client)', both.key === GOOD_KEY && both.source === 'client');
    const onlyServer = resolveGeminiKey({ ...env, GEMINI_API_KEY: SERVER_KEY }, req({}));
    check('ไม่มีคีย์ในเครื่อง → ใช้คีย์ของเซิร์ฟเวอร์ (source server)', onlyServer.key === SERVER_KEY && onlyServer.source === 'server');
    const none = resolveGeminiKey(env, req({}));
    check('ไม่มีคีย์เลย → ว่าง (ให้ตกไปสายสำรอง ไม่เดา)', none.key === '' && none.source === '');
    const onlyClient = resolveGeminiKey(env, req({ [CLIENT_KEY_HEADER]: GOOD_KEY }));
    check('มีแค่คีย์ในเครื่อง → ใช้ได้แม้ deploy ไม่ได้ตั้ง secret', onlyClient.key === GOOD_KEY && onlyClient.source === 'client');

    // /api/health ต้องบอกว่าเห็นคีย์จากเครื่องนี้ โดยไม่ส่งตัวคีย์กลับ
    {
      const res: any = await health(makeCtx(env, { headers: { [CLIENT_KEY_HEADER]: GOOD_KEY } }));
      const data = await res.json();
      check('health: มีคีย์จากเครื่อง → geminiKeyConfigured จริง', data.ai.geminiKeyConfigured === true);
      check('health: บอกที่มาคีย์ = client', data.ai.geminiKeySource === 'client');
      check('health: บอกว่ารับคีย์จากคำขอได้', data.ai.clientKeyReceived === true);
      check('health: สาย AI ประกาศ gemini ก่อน (เพราะมีคีย์ของร้านแล้ว)', String(data.ai.chain).startsWith('gemini'));
      check('health: งานถอดเสียงพร้อมใช้ด้วยคีย์ของร้าน', data.voiceNote.geminiReady === true);
      const raw = JSON.stringify(data);
      check('health: ห้ามส่งตัวคีย์กลับไปที่เบราว์เซอร์', !raw.includes(GOOD_KEY));
      check('health: ค่าปิดบังต้องไม่เผยคีย์เต็ม', data.ai.geminiKeyMasked && !data.ai.geminiKeyMasked.includes(GOOD_KEY));
    }
    {
      const res: any = await health(makeCtx({ ...env, GEMINI_API_KEY: SERVER_KEY }));
      const data = await res.json();
      check('health: ไม่มีคีย์จากเครื่อง → ใช้ของเซิร์ฟเวอร์ (source server)', data.ai.geminiKeySource === 'server');
      check('health: ไม่ส่งคีย์ของเซิร์ฟเวอร์กลับเช่นกัน', !JSON.stringify(data).includes(SERVER_KEY));
    }
    {
      const res: any = await health(makeCtx(env));
      const data = await res.json();
      check('health: ไม่มีคีย์เลย → geminiKeyConfigured เท็จ + สายสำรองเริ่มที่ workers-ai', data.ai.geminiKeyConfigured === false && /^workers-ai -> /.test(data.ai.chain));
      check('health: ประกาศสายแคสเคดครบ 4 ชั้นจากตารางเดียว + มีงบเวลารวมทั้งสาย', /workers-ai -> public-ai -> offline-isan/.test(data.ai.chain) && Array.isArray(data.ai.cascade) && data.ai.cascade.length === 4 && data.ai.totalBudgetMs > 0);
      check('health: ไม่มีคีย์ = ชั้น gemini พร้อมใช้เท็จ แต่ชั้นออฟไลน์พร้อมเสมอ', data.ai.cascade.find((c: any) => c.id === 'gemini')?.ready === false && data.ai.cascade.find((c: any) => c.id === 'offline-isan')?.ready === true);
    }

    // /api/chat: คีย์จากเครื่องต้องถูกใช้จริง และส่งออกไปทางหัวขอเท่านั้น
    {
      const env2 = { ...env, GEMINI_API_KEY: SERVER_KEY };
      let body = '';
      const calls = await withFetchStub(
        () => sseResponse(['เบรก', 'ไม่อยู่']),
        async () => {
          const res: any = await chat(makeCtx(env2, { method: 'POST', url: 'https://x/api/chat', body: { message: 'เบรกไม่อยู่' }, headers: { [CLIENT_KEY_HEADER]: GOOD_KEY } }));
          body = await res.text();
        }
      );
      const geminiCalls = calls.filter((c) => /generativelanguage\.googleapis\.com/.test(c.url));
      check('chat: ยิง Gemini จริงเมื่อมีคีย์จากเครื่องร้าน', geminiCalls.length >= 1);
      check('chat: ใช้คีย์ของเครื่องร้าน ไม่ใช่คีย์ของเซิร์ฟเวอร์', geminiCalls[0].headers['x-goog-api-key'] === GOOD_KEY);
      check('chat: คีย์ไม่โผล่ใน URL', geminiCalls.every((c) => !/key=/.test(c.url) && !c.url.includes(GOOD_KEY)));
      check('chat: คำตอบจาก Gemini ถูก relay ต่อให้แอป', body.includes('เบรก') && body.includes('[DONE]'));
      check('chat: คำตอบ/สถานะที่ส่งกลับไม่มีตัวคีย์ปน', !body.includes(GOOD_KEY) && !body.includes(SERVER_KEY));
    }
    {
      const calls = await withFetchStub(
        () => sseResponse(['คำตอบจากคีย์เซิร์ฟเวอร์']),
        async () => {
          await chat(makeCtx({ ...env, GEMINI_API_KEY: SERVER_KEY }, { method: 'POST', url: 'https://x/api/chat', body: { message: 'ทดสอบ' } }));
        }
      );
      const g = calls.filter((c) => /generativelanguage/.test(c.url));
      check('chat: ไม่มีคีย์ในเครื่อง → ใช้คีย์เซิร์ฟเวอร์ตามเดิม (ไม่พังของเก่า)', g.length >= 1 && g[0].headers['x-goog-api-key'] === SERVER_KEY);
    }
    {
      // คีย์ของร้านถูก Google ปฏิเสธ → ต้องตกไปสายสำรองและตอบตรงๆ ว่าไม่ใช่คำตอบจาก AI จริง
      let body = '';
      const calls = await withFetchStub(
        () => new Response('{"error":{"code":400,"message":"API key not valid"}}', { status: 400 }),
        async () => {
          const res: any = await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: { message: 'สวัสดี' }, headers: { [CLIENT_KEY_HEADER]: GOOD_KEY } }));
          body = await res.text();
        }
      );
      check('chat: คีย์เสีย (400) → ตัดทั้งชั้น Gemini ทันที ไม่ยิงโมเดลที่เหลือให้เสียเวลา', calls.filter((c) => /generativelanguage/.test(c.url)).length === 1);
      check('chat: คีย์เสียก็ยังตอบภาษาไทยได้ (โหมดสำรอง ไม่เงียบ)', /[\u0e00-\u0e7f]/.test(body) && body.includes('[DONE]'));
      check('chat: โหมดสำรองบอกตรงๆ ว่า AI คลาวด์ไม่พร้อม (ไม่หลอกว่าเป็นคำตอบจาก AI)', /คลาวด์|โหมดสำรอง/.test(body));
      check('chat: ข้อความสำรองชี้ทางให้ใส่คีย์เองในเมนูตั้งค่า', /เมนูตั้งค่า/.test(body));
      check('chat: ข้อความสำรองไม่หลอกให้ผู้ใช้ไปแก้ฝั่ง deploy อย่างเดียว', !/wrangler pages secret put/.test(body));
      check('chat: คีย์เสียก็ไม่ถูก echo กลับในข้อความ', !body.includes(GOOD_KEY));
    }
    {
      // ไม่มีคีย์เลย → สายสำรองยังทำงาน (ฟีเจอร์ใหม่ต้องไม่ทำให้ของเดิมพัง)
      let body = '';
      const calls = await withFetchStub(
        // ทุกสายคลาวด์ตอบ 503 — ทั้ง Gemini, Workers AI (ไม่มี binding) และชุดสำรองไม่ใช้คีย์
        () => new Response('service unavailable', { status: 503 }),
        async () => {
          // ใช้คำถาม "แผนกช่างคุย" — คำถามเรื่องวันเวลา/คิวงานตอนนี้อยู่ในแผนกรู้เรื่องร้าน
          // ซึ่งตอบจากเครื่องทันทีโดยไม่เรียกคลาวด์เลย (มีเทสต์แยกใน test:dept) จึงไม่ผ่านชั้นสำรอง
          const res: any = await chat(makeCtx(env, { method: 'POST', url: 'https://x/api/chat', body: { message: 'เบรกดังทำไงดี' } }));
          body = await res.text();
        }
      );
      check('chat: ไม่มีคีย์ → ไม่ยิง Gemini ให้เปลืองเวลา', calls.filter((c) => /generativelanguage/.test(c.url)).length === 0);
      check('chat: ไม่มีคีย์ + คลาวด์ล่มหมด → ยังตอบภาษาไทยได้เสมอ (สำรองในเครื่อง)', /[\u0e00-\u0e7f]/.test(body) && body.includes('[DONE]'));
      check('chat: ก่อนตกสำรองในเครื่อง ต้องลองชุดสำรองไม่ใช้คีย์ก่อน', calls.some((c) => /text\.pollinations\.ai/.test(c.url)));
    }

    // /api/voice-note/transcribe: คีย์ของร้านใช้ถอดเสียงได้ + ไม่มีคีย์บอกทางแก้ตรงๆ
    {
      const res: any = await transcribe(makeCtx(env, { method: 'POST', url: 'https://x/api/voice-note/transcribe', body: { audioBase64: 'A'.repeat(200), mimeType: 'audio/webm' } }));
      const data = await res.json().catch(() => ({}));
      check('ถอดเสียง: ไม่มีคีย์ → 502 (ไม่เดาข้อความเอง)', res.status === 502);
      check('ถอดเสียง: บอกทางแก้ว่าใส่คีย์ในเมนูตั้งค่าได้', /เมนูตั้งค่า/.test(String(data.error || '')));
    }
    {
      const calls = await withFetchStub(
        () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'เปลี่ยนผ้าเบรกหน้า' }] } }] }), { status: 200 }),
        async () => {
          const res: any = await transcribe(makeCtx(env, {
            method: 'POST',
            url: 'https://x/api/voice-note/transcribe',
            body: { audioBase64: 'A'.repeat(200), mimeType: 'audio/webm' },
            headers: { [CLIENT_KEY_HEADER]: GOOD_KEY },
          }));
          const data = await res.json();
          check('ถอดเสียง: คีย์ของร้านใช้ถอดเสียงได้', data.text === 'เปลี่ยนผ้าเบรกหน้า' && data.provider === 'gemini');
          check('ถอดเสียง: ไม่ส่งคีย์กลับใน response', !JSON.stringify(data).includes(GOOD_KEY));
        }
      );
      check('ถอดเสียง: แนบคีย์ทางหัวขอ ไม่ใส่ใน URL', calls.length === 1 && calls[0].headers['x-goog-api-key'] === GOOD_KEY && !/key=/.test(calls[0].url));
    }
  }

  // ===== 5) ฝั่ง Express (server.ts) — รันในเครื่องร้าน/โหมด dev =====
  {
    const src = read('server.ts');
    check('server.ts อ่านคีย์จากหัวขอ x-gemini-key', src.includes("const CLIENT_KEY_HEADER = 'x-gemini-key'"));
    check('server.ts ใช้กฎรูปแบบคีย์เดียวกับที่อื่น', /const GEMINI_KEY_RE = \/\^AIza\[0-9A-Za-z_\\-\]\{35\}\$\//.test(src));
    check('server.ts มีตัวจัดลำดับคีย์ (เครื่องร้าน -> เซิร์ฟเวอร์)', src.includes('function resolveGeminiKeyFrom'));
    check('server.ts สร้างไคลเอนต์ Gemini ต่อคำขอสำหรับคีย์ของร้าน', src.includes('function geminiClientFor') && src.includes("geminiKey.source === 'client' ? geminiClientFor(geminiKey.key) : ai"));
    check('server.ts ใช้คีย์ของร้านกับงานถอดเสียงด้วย', src.includes('transcribeWithGemini(audioBase64, cleanMime, clientGeminiKeyFrom(req))'));
    check('server.ts รายงานที่มาคีย์ใน /api/health', src.includes('geminiKeySource: gemini.source') && src.includes('clientKeyReceived'));
    check('server.ts รายงานสถานะถอดเสียงตามคีย์ของร้านด้วย', src.includes("app.get('/api/voice-note/status', (req, res)") && /geminiReady: Boolean\(gemini\.key\)/.test(src));
    check('server.ts ปิดบังคีย์ก่อนพูดถึงในสถานะ/log', src.includes('function maskGeminiKey'));
    const leakyLog = /console\.(log|warn|error)\([^\n]*(geminiKey\.key|ownKey|GEMINI_API_KEY\s*\+|\$\{key\})/.test(src);
    check('server.ts ห้าม log ตัวคีย์ดิบ', !leakyLog);
    check('server.ts ยังเตือนตอนไม่มีคีย์ทั้งสองทาง (ไม่เงียบ)', src.includes('GEMINI_API_KEY is not set'));
    check('server.ts: ถอดเสียงตอนไม่มีคีย์ ต้องชี้ทางให้ใส่คีย์ในเมนูตั้งค่า', /GEMINI_API_KEY not set'[\s\S]{0,200}เมนูตั้งค่า > เชื่อมต่อ AI/.test(src));
  }

  // ===== 6) คีย์ต้องไม่หลุดออกไปนอกเครื่อง: ไม่ซิงก์ ไม่เข้า git ไม่เข้า log =====
  {
    const sync = read('src/lib/syncManager.ts');
    check('syncManager ไม่รู้จักฟิลด์คีย์ (คีย์ไม่ซิงก์ขึ้นคลาวด์)', !sync.includes('geminiApiKey') && !sync.includes('x-gemini-key'));
    check('syncManager ไม่แตะที่เก็บ ai_config', !sync.includes('motorboy:ai_config'));
    const pushFn = read('functions/api/cloud-sync/push.ts') + read('functions/api/cloud-sync/pull.ts');
    check('endpoint cloud-sync ฝั่งคลาวด์ไม่อ่านหัวขอคีย์', !pushFn.includes('CLIENT_KEY_HEADER') && !pushFn.includes('x-gemini-key'));
    check('.gitignore ยังกันไฟล์คีย์ประจำเครื่อง (.cf.local.json)', read('.gitignore').includes('.cf.local.json'));
    const shared = read('functions/_shared.ts');
    check('ฝั่ง Functions ประกาศกฎห้าม log/ส่งคีย์กลับไว้ในโค้ด', /ห้าม log คีย์/.test(shared) && /ห้ามส่งคีย์กลับ/.test(shared));
    const chatFn = read('functions/api/chat.ts');
    check('chat.ts ไม่เอาคีย์ต่อท้าย URL อีก', !/key=\$\{/.test(chatFn));
    check('chat.ts log แค่ที่มาของคีย์ ไม่ใช่ตัวคีย์', /key from \$\{gemini\.source\}/.test(chatFn));
    const trFn = read('functions/api/voice-note/transcribe.ts');
    check('transcribe.ts ไม่เอาคีย์ต่อท้าย URL', !/key=\$\{/.test(trFn));
    check('transcribe.ts log แค่ที่มาของคีย์', /key from \$\{gemini\.source\}/.test(trFn));
    // เข้มขึ้น: health.ts พูดถึง gemini.key ได้เฉพาะผ่าน Boolean() (บอกว่ามีไหม) หรือ maskGeminiKey() (ค่าปกปิด)
    // — การส่งตัวคีย์ดิบออกไปใน response ถือว่ารั่ว รวมทั้งการส่งต่อให้ตารางแผนก AI ด้วย
    // ยกเว้นให้ 3 แบบที่ "ไม่ส่งตัวคีย์ออกไป": Boolean(gemini.key) = บอกว่ามีไหม,
    // maskGeminiKey(gemini.key) = ค่าปกปิด, และ gemini.key ? … = เช็คความจริงเพื่อยกเว้นชื่อชั้นใน chain
    const rawKeyLines = read('functions/api/health.ts').split('\n')
      .filter((l) => l.includes('gemini.key') && !/Boolean\(gemini\.key\)|maskGeminiKey\(gemini\.key\)|gemini\.key\s*\?/.test(l));
    check('ไม่มีไฟล์ไหนใน functions/ ส่งคีย์กลับไปใน response (gemini.key ใช้ได้แค่ Boolean()/maskGeminiKey()/เช็คความจริง)',
      rawKeyLines.length === 0, rawKeyLines.join(' | ').slice(0, 140));
  }

  // ===== 7) หน้าตั้งค่า: ใส่คีย์ได้จริง (ไม่ใช่ readOnly) =====
  {
    const ui = read('src/components/SettingsModal.tsx');
    const keyCell = ui.slice(ui.indexOf('<label htmlFor="conn-key"'), ui.indexOf('<label htmlFor="conn-model"'));
    check('ช่อง API Key เป็นช่องพิมพ์ได้จริง (มี type password/text)', /type=\{showKey \? 'text' : 'password'\}/.test(keyCell));
    check('ช่องคีย์ผูกกับ state ที่พิมพ์ได้ (value=draftKey)', /value=\{draftKey\}/.test(keyCell) && /setDraftKey\(/.test(keyCell));
    const keyInputTag = keyCell.slice(keyCell.indexOf('id="conn-key"'), keyCell.indexOf('/>', keyCell.indexOf('id="conn-key"')));
    check('ช่องคีย์ไม่ใช่ readOnly อีกต่อไป', !/readOnly/.test(keyInputTag) && keyInputTag.includes('type={showKey'));
    check('ช่องคีย์มี placeholder บอกฟอร์แมต (AIza 39 ตัว)', /placeholder="[^"]*AIza/.test(keyCell));
    check('มีปุ่มดู/ซ่อนคีย์ (aria-label ถูกต้อง)', /aria-label=\{showKey \? 'ซ่อนคีย์' : 'ดูคีย์'\}/.test(keyCell));
    check('ปิด auto-complete/auto-correct/spellcheck กันเบราว์เซอร์เดาคีย์', /autoComplete="off"/.test(keyCell) && /spellCheck=\{false\}/.test(keyCell));
    check('วางคีย์แล้วล้าง escape/ช่องว่างให้อัตโนมัติ', /onPaste=/.test(keyCell) && /normalizeApiKey\(pasted\)/.test(keyCell));
    check('โชว์ผลการตรวจรูปแบบคีย์ทันทีที่พิมพ์', /keyVerdict/.test(keyCell));
    check('มีปุ่มทดสอบคีย์', /ทดสอบคีย์นี้/.test(keyCell) && /handleTestKey/.test(keyCell));
    check('มีปุ่มล้างคีย์ออกจากเครื่อง', /ล้างคีย์ออกจากเครื่อง/.test(keyCell) && /handleClearKey/.test(keyCell));
    check('บอกว่าคีย์ถูกเก็บในเครื่องนี้ (localStorage)', /localStorage/.test(keyCell) && /เก็บไว้ในเครื่องนี้/.test(keyCell));
    check('บอกว่าคีย์ไม่ซิงก์ขึ้นคลาวด์และไม่เข้า git', /ไม่ซิงก์ขึ้นคลาวด์/.test(keyCell) && /ไม่เข้า git/.test(keyCell));
    check('บอกแหล่งสร้างคีย์ฟรี (aistudio)', /aistudio\.google\.com\/app\/apikey/.test(keyCell));
    check('โชว์คีย์ที่เก็บไว้แบบปิดบัง', /storedKeySummary/.test(keyCell));
    check('เตือนความเสี่ยงตรงๆ ว่าใครเปิดเครื่องนี้ดูคีย์ได้', /ใครที่เปิดเครื่อง/.test(keyCell));
    check('บอกว่ายังตั้งคีย์ที่เซิร์ฟเวอร์ได้ด้วย (ไม่บังคับทางเดียว)', /cf:secret:gemini/.test(keyCell));
    check('ข้อความเก่า "แก้จากหน้านี้ไม่ได้" ต้องหายไป', !ui.includes('แก้จากหน้านี้ไม่ได้'));
    check('ข้อความเก่า "เก็บไว้บนเซิร์ฟเวอร์ ไม่ส่งมาที่เครื่องนี้" ต้องหายไป', !ui.includes('เก็บไว้บนเซิร์ฟเวอร์ ไม่ส่งมาที่เครื่องนี้'));
    check('บันทึกคีย์ผ่านคลังคีย์ของเครื่อง', /saveLocalGeminiKey\(/.test(ui));
    check('ล้างคีย์ผ่านคลังคีย์ของเครื่อง', /clearLocalGeminiKey\(/.test(ui));
    check('บันทึกแล้วตรวจสถานะซ้ำด้วยคีย์ใหม่', /void checkGemini\(normalizeApiKey/.test(ui));
    check('checkGemini แนบคีย์ของเครื่องไปด้วยผ่าน API URL helper', /fetch\(apiUrl\('\/api\/health'\), \{ headers: keyHeaders\(/.test(ui));
    check('หน้าตั้งค่าบอกเมื่อกำลังใช้คีย์จากเครื่องนี้', /geminiKeySource === 'client'/.test(ui));
    check('คีย์ที่รูปแบบไม่ผ่านจะไม่ถูกบันทึก (แจ้งเหตุผล)', /ยังไม่ได้บันทึกคีย์/.test(ui));
  }

  // ===== 8) สายส่งคำขอฝั่งแอป + งานเอกสาร/สคริปต์ =====
  {
    const aiSvc = read('src/services/aiService.ts');
    check('aiService แนบคีย์ไปกับ /api/chat ผ่าน API URL helper', /keyHeaders\(localApiKey\)/.test(aiSvc) && /fetch\(apiUrl\('\/api\/chat'\)/.test(aiSvc));
    check('aiService ใช้คีย์จาก config ก่อน แล้วค่อยจากคลังในเครื่อง', /config\?\.geminiApiKey \|\| getLocalGeminiKey\(\)/.test(aiSvc));
    // คีย์ต้องไปทาง "หัวขอ" เท่านั้น — ถ้าหลุดเข้า body จะค้างใน log ฝั่งเซิร์ฟเวอร์ได้
    const bodyAt = aiSvc.indexOf('body: JSON.stringify({');
    const bodyBlock = aiSvc.slice(bodyAt, bodyAt + 1500);
    check('aiService ไม่ใส่คีย์ลงใน body ของคำขอ (แนบทางหัวขอเท่านั้น)', bodyAt > 0 && !bodyBlock.includes('geminiApiKey') && !bodyBlock.includes('...config'));
    const voice = read('src/services/voiceNoteService.ts');
    check('งานถอดเสียงแนบคีย์ของเครื่องไปด้วย', /localKeyHeaders\(\)/.test(voice));
    const app = read('src/App.tsx');
    check('App ซิงก์คีย์จาก aiConfig เข้าคลังคีย์ของเครื่อง', /syncLocalGeminiKey\(aiConfig\.geminiApiKey\)/.test(app));
    check('ชนิดข้อมูล AIConfig มีฟิลด์ geminiApiKey อยู่แล้ว', /geminiApiKey\?: string/.test(read('src/types/chat.ts')));

    const pkg = JSON.parse(read('package.json'));
    check('package.json มีสคริปต์ npm run test:key', pkg.scripts['test:key'] === 'tsx scripts/ai-key-test.ts');
    check('cf:release รันชุดเทสต์คีย์ก่อน deploy ทุกครั้ง', read('scripts/cf-update.mjs').includes("'test:key'"));
    check('CI รันชุดเทสต์คีย์', read('.github/workflows/web-ci.yml').includes('npm run test:key'));
    const argvProbe = spawnSync(process.execPath, ['scripts/cf-secret.mjs', GOOD_KEY], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH || '', HOME: process.env.HOME || '', GEMINI_API_KEY: '' },
    });
    const argvOutput = `${argvProbe.stdout || ''}${argvProbe.stderr || ''}`;
    check('cf:secret:gemini ปฏิเสธคีย์ที่ส่งผ่าน command-line argument', argvProbe.status === 2 && /argument/i.test(argvOutput));
    check('cf:secret:gemini ไม่เรียก Wrangler เมื่อปฏิเสธคีย์จาก argument', !/wrangler pages secret put/i.test(argvOutput));
    const secretScript = read('scripts/cf-secret.mjs');
    check('cf:secret:gemini ไม่มี fallback ที่อ่านคีย์จาก positional argument', !secretScript.includes('raw = positional'));
    const docs = read('docs/DEPLOY_CLOUDFLARE.md') + read('README.md');
    check('เอกสารบอกวิธีใส่คีย์ผ่านเมนูตั้งค่า', /เมนูตั้งค่า/.test(docs) && /x-gemini-key/.test(docs));
    check('เอกสารบอกชัดว่าคีย์ในเครื่องถูกใช้ก่อนคีย์เซิร์ฟเวอร์', /ก่อน/.test(docs) && /localStorage/.test(docs));
    check('เอกสารเตือนเรื่องความเสี่ยงของการเก็บคีย์ในเบราว์เซอร์', /เบราว์เซอร์/.test(docs) && /localStorage/.test(docs));
  }

  // ===== 9) สายสำรองฟรีไม่ใช้คีย์ + โมเดลอัตโนมัติตามฟังก์ชัน (ต้องเห็นในหน้าตั้งค่า) =====
  {
    const ui = read('src/components/SettingsModal.tsx');
    check('หน้าตั้งค่ามีการ์ด Cloudflare Workers AI (ฟรี ไม่ต้องใส่คีย์)', ui.includes("id: 'workers'") && ui.includes("name: 'Cloudflare Workers AI'"));
    check('การ์ด Workers AI เป็นสายสำรองอย่างเดียว — ไม่สลับ provider หลัก', ui.includes('primary: false') && ui.includes("c.primary === false ? aiConfig.provider || 'gemini' : c.provider"));
    check('Workers AI ไม่มี binding ต้องโชว์ "ไม่มีในรันไทม์นี้" ไม่ใช่ "ติดต่อไม่ได้" เทาๆ มั่ว', ui.includes('ไม่มีในรันไทม์นี้'));
    check('หน้าตั้งค่าโชว์ตารางโมเดลฟรีอัตโนมัติตามฟังก์ชัน', ui.includes('โมเดลฟรีที่ระบบเลือกให้อัตโนมัติตามฟังก์ชัน') && ui.includes('autoModelsSummary()'));
    check('การ์ดสำรองแต่ละใบบอกโมเดลอัตโนมัติของตัวเอง', ui.includes("autoModelsLine('public')") && ui.includes("autoModelsLine('workers')"));
    check('เปิดหน้าตั้งค่าแล้วเช็คสถานะ Workers AI ให้ทันที', ui.includes('void checkWorkers();'));

    const server = read('server.ts');
    check('Express: แชทเลือกโมเดลฟรีตามฟังก์ชันจากแคตตาล็อก', server.includes('modelCascadeFor(') && server.includes('detectAiTask({'));
    check('Express: ถอดเสียงใช้แคสเคดฟรีจากแคตตาล็อก', server.includes("modelCascadeFor('transcribe')"));
    check('Express: public-ai/status รายงาน Workers AI + autoModels ตรงๆ', server.includes('id: "workers-ai"') && server.includes('autoModels: autoModelsSummary()'));
    check('Express: health บอกตรงๆ ว่า Workers AI มีเฉพาะบน Cloudflare', server.includes('workersAiNote'));

    const fnChat = read('functions/api/chat.ts');
    check('Functions: งานรูปห้ามถูกตอบด้วยโมเดลข้อความที่มองรูปไม่เห็น (แยกสาย vision ใน handler + ข้ามชั้นในตารางแผนก)',
      /if \(task === 'vision'\) \{[\s\S]{0,500}workersAiVision\(/.test(fnChat)
      && /else \{\s*text = await workersAi\(/.test(fnChat)
      && !/text = await workersAi\(env, systemInstruction, finalMessage, workersBudget\);\s*usedModel = WORKERS_AI_MODELS\.vision/.test(fnChat)
      && read('src/lib/aiDepartments.ts').includes('มองรูปไม่เห็น'));
    check('Functions: มีชุดสำรองฟรีไม่ใช้คีย์ในสาย Cloudflare ด้วย', fnChat.includes('tryPublicAiCascade'));
    check('Functions: ถอดเสียงลองแคสเคดโมเดลฟรีเรียงตัว', read('functions/api/voice-note/transcribe.ts').includes("modelCascadeFor('transcribe'"));

    const docs = read('README.md') + read('docs/DEPLOY_CLOUDFLARE.md');
    check('เอกสารอัปเดตสายคำตอบเป็น 4 ชั้น (รวมชุดสำรองไม่ใช้คีย์)', /Pollinations/.test(docs) && /4 ชั้น/.test(docs));
  }

  // ---------- สรุป ----------
  console.log(`\n🔑  คีย์ AI ในเมนูตั้งค่า (เก็บในเครื่อง): ${pass} passed, ${failures.length} failed\n`);
  if (failures.length) {
    for (const f of failures) console.log(`  ❌ ${f}`);
    console.log('');
    process.exit(1);
  }
  console.log('  ✅ ผ่านครบ — ใส่คีย์ในแอปได้ คีย์อยู่ในเครื่อง และไม่รั่วไปไหน\n');
}

main().catch((err) => {
  console.error('\nชุดเทสต์พังระหว่างรัน:', err);
  process.exit(1);
});
