/**
 * ชุดทดสอบ "เชิงพฤติกรรม" ของสาย AI ฝั่ง Express (server.ts) — รันออฟไลน์ 100% ไม่ต้องมีคีย์/เน็ต
 *
 * ทำไมต้องมีไฟล์นี้: เดิมฝั่ง Express ถูกตรวจด้วย `src.includes(...)` ล้วนๆ (ai-key-test หัวข้อ 5)
 * จึงจับบั๊กเชิงพฤติกรรมไม่ได้เลย — ผลรีวิวเชิงลึก 2026-11-28 พบว่าฝั่งนี้ "ไม่ส่ง meta ให้ชั้น
 * Gemini/AI สาธารณะ" (ป้ายในแชทเลยบอกชั้นผิดเป็น Gemini ★★★★ ทั้งที่ AI สาธารณะตอบ) และ
 * "ไม่ส่งเพดานเวลาให้ชั้น AI สาธารณะ" หลุดผ่านเกตมาตลอดเพราะเทสต์ดูแค่ตัวอักษรในไฟล์
 *
 * วิธีจำลอง (ไม่ mock ตัว SDK เพราะ @google/genai มีชั้น HTTP/undici ของตัวเอง):
 *   1. Gemini  → เปิดเซิร์ฟเวอร์จำลองในเครื่อง แล้วชี้ SDK ไปหาด้วย GEMINI_BASE_URL (seam ที่มีไว้ให้พร็อกซี่ร้านด้วย)
 *   2. AI สาธารณะ → mock globalThis.fetch (publicAiService ใช้ fetch ตรงๆ อยู่แล้ว)
 *   3. ยิง HTTP จริงเข้า app จริง (app.listen(0) = พอร์ตสุ่ม ไม่ทับพอร์ตของร้าน) แล้วอ่าน SSE ที่ตอบกลับมาตรวจ
 *
 * รัน: npm run test:express
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// ---------- ตัวนับผ่าน/ไม่ผ่าน ----------
let pass = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------- เซิร์ฟเวอร์ Gemini จำลอง ----------
type GeminiMode = 'ok' | 'notfound' | 'partial-then-drop';
let geminiMode: GeminiMode = 'ok';
let geminiCalls = 0;
let geminiPaths: string[] = [];
const GEMINI_TEXT = 'GEMINI_ANSWER ระยะห่างวาล์วไอดี 0.10 มม. ไอเสีย 0.10 มม. ตอนเครื่องเย็นครับ';
const PARTIAL_TEXT = '@@PARTIAL_FROM_GEMINI@@ ข้อความช่วงแรกมาถึงร้านแล้ว';

function sseEvent(text: string): string {
  return `data: ${JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }],
  })}\n\n`;
}

const geminiServer = http.createServer((req, res) => {
  geminiCalls++;
  geminiPaths.push(String(req.url || ''));
  // ต้องอ่าน body ทิ้ง ไม่งั้น SDK อาจค้างรอ
  req.on('data', () => { /* drain */ });
  req.on('end', () => {
    if (geminiMode === 'notfound') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 404, message: 'models/unknown is not found', status: 'NOT_FOUND' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    if (geminiMode === 'partial-then-drop') {
      // ส่งข้อความบางส่วนให้ถึงร้านก่อน แล้วตัดการเชื่อมต่อกลางสตรีม (เหมือนเน็ตหลุดจริง)
      res.write(sseEvent(PARTIAL_TEXT));
      setTimeout(() => res.destroy(), 60);
      return;
    }
    // Gemini จริง "ไม่ส่ง" data: [DONE] (เป็นธรรมเนียมของ OpenAI) — จบสตรีมด้วยการปิดการเชื่อมต่อ
    // ถ้าใส่เข้าไป SDK จะตีความว่าเป็น chunk เสียแล้วกลายเป็นวัด path "สตรีมขาดกลางทาง" แทน "สำเร็จครบ"
    res.write(sseEvent(GEMINI_TEXT.slice(0, 30)));
    res.write(sseEvent(GEMINI_TEXT.slice(30)));
    res.end();
  });
});

// ---------- AI สาธารณะ (mock globalThis.fetch) ----------
const realFetch = globalThis.fetch;
const PUBLIC_TEXT = 'ตรวจสอบโซ่สเตอร์และแรงตึงโซ่ก่อน แล้วค่อยดูว่าฟันสเตอร์หน้าแหลมจนต้องเปลี่ยนหรือไม่ครับ';
let publicOk = false;
let publicCalls: string[] = [];
let appBase = '';
let geminiBase = '';

function installFetchMock() {
  (globalThis as any).fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : String(input?.url || '');
    // คำขอของตัวเทสต์เอง (ยิงเข้าแอป / Gemini จำลอง) ต้องปล่อยให้วิ่งจริง
    if ((appBase && url.startsWith(appBase)) || (geminiBase && url.startsWith(geminiBase)) || url.startsWith('http://127.0.0.1')) {
      return realFetch(input, init);
    }
    publicCalls.push(url);
    if (url.includes('pollinations')) {
      if (!publicOk) return new Response('nope', { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: PUBLIC_TEXT } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('nope', { status: 503 }); // DuckChat / DuckSearch ล่ม
  };
}
function restoreFetch() {
  (globalThis as any).fetch = realFetch;
}

// ---------- ยิงแอปจริงแล้วอ่าน SSE ----------
interface SseResult {
  status: number;
  texts: string[];
  text: string;
  metas: any[];
  done: boolean;
}
async function postChat(body: any): Promise<SseResult> {
  const res = await realFetch(`${appBase}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const texts: string[] = [];
  const metas: any[] = [];
  let done = false;
  let buffer = '';
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') { done = true; continue; }
    try {
      const o = JSON.parse(payload);
      if (typeof o.response === 'string') texts.push(o.response);
      if (o.meta && typeof o.meta === 'object') metas.push(o.meta);
    } catch { buffer += payload; }
  }
  return { status: res.status, texts, text: texts.join(''), metas, done };
}

async function main() {
  // 1) เปิด Gemini จำลองก่อน เพื่อรู้พอร์ต แล้วค่อยตั้ง env ก่อน import server.ts (baseUrl ถูกอ่านตอน import)
  await new Promise<void>((r) => geminiServer.listen(0, '127.0.0.1', () => r()));
  const geminiPort = (geminiServer.address() as AddressInfo).port;
  geminiBase = `http://127.0.0.1:${geminiPort}`;

  process.env.MOTORBOY_NO_LISTEN = '1';        // ห้าม server.ts listen ทับพอร์ตของร้าน
  process.env.NODE_ENV = 'production';          // ไม่ต้องเปิด vite middleware
  process.env.GEMINI_API_KEY = `AIzaSy${'T'.repeat(35)}`; // คีย์ปลอมรูปแบบถูก (dotenv ไม่เขียนทับ process.env)
  process.env.GEMINI_BASE_URL = geminiBase;     // ชี้ SDK ไปที่เซิร์ฟเวอร์จำลองในเครื่อง
  process.env.RATE_LIMIT_MAX = '500';           // เทสต์ยิงหลายครั้งติด อย่าติด rate limit ของตัวเอง

  const mod: any = await import('../server.ts');
  const app = mod.app;
  check('server.ts ต้อง export app ให้เทสต์ยิงจริงได้ (และไม่ listen เองตอน MOTORBOY_NO_LISTEN=1)', typeof app?.listen === 'function');

  const appServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  appBase = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;
  installFetchMock();

  // ===== 1) ชั้น Gemini ตอบสำเร็จ → ต้องส่ง meta บอกชั้นและชื่อโมเดลจริง =====
  {
    geminiMode = 'ok';
    const before = geminiCalls;
    const r = await postChat({ message: 'ตั้งวาล์ว Wave110i เท่าไหร่' });
    check('Express: Gemini ตอบสำเร็จได้ 200 + SSE ปิดท้าย [DONE]', r.status === 200 && r.done, `status=${r.status}`);
    check('Express: ข้อความจาก Gemini ถึงร้านครบ (สตรีมหลาย chunk ต่อเป็นคำตอบเดียว)', r.text.includes('ระยะห่างวาล์วไอดี 0.10'), r.text.slice(0, 90));
    check('Express: ส่ง meta บอกว่าชั้น gemini ตอบ พร้อมชื่อโมเดลที่ใช้ได้จริง', r.metas[0]?.source === 'gemini' && typeof r.metas[0]?.model === 'string' && r.metas[0].model.length > 0, JSON.stringify(r.metas));
    check('Express: เรียก Gemini จริงผ่าน base URL ที่ตั้ง (seam ใช้ได้)', geminiCalls > before && geminiPaths.some((p) => p.includes('models/')));
  }

  // ===== 2) สตรีมขาดกลางทางหลังข้อความถึงร้านแล้ว → ต้องยึดคำตอบที่ได้ ไม่ไปชั้นถัดมาให้ซ้ำ =====
  {
    geminiMode = 'partial-then-drop';
    publicOk = true; // ถ้าหลุดไปชั้นสาธารณะจริงจะเห็นข้อความนี้ปนมา = บั๊ก
    const r = await postChat({ message: 'โซ่ดังทำไงดี' });
    check('Express: สตรีมขาดกลางทาง → ยึดข้อความบางส่วนที่ส่งไปแล้ว', r.text.includes('@@PARTIAL_FROM_GEMINI@@'), r.text.slice(0, 90));
    check('Express: สตรีมขาดกลางทาง → ไม่เอาคำตอบชั้นอื่นมาปนในฟองเดียว', !r.text.includes(PUBLIC_TEXT), r.text.slice(0, 120));
    check('Express: สตรีมขาดกลางทาง → meta ยังบอกตรงๆ ว่าชั้น gemini เป็นผู้ตอบ', r.metas[0]?.source === 'gemini', JSON.stringify(r.metas));
    publicOk = false;
  }

  // ===== 3) ร้านเลือก provider=public → ต้องข้ามชั้น Gemini (parity กับฝั่ง Functions) =====
  {
    geminiMode = 'ok';
    publicOk = true;
    const before = geminiCalls;
    const r = await postChat({ message: 'โซ่ตึงเท่าไหร่', provider: 'public' });
    check('Express: provider=public → ไม่เรียก Gemini เลย', geminiCalls === before, `geminiCalls ${before} → ${geminiCalls}`);
    check('Express: provider=public → ได้คำตอบจาก AI สาธารณะพร้อม meta backup_ai', r.text.includes(PUBLIC_TEXT) && r.metas[0]?.source === 'backup_ai' && r.metas[0]?.model === 'pollinations', JSON.stringify(r.metas));
    publicOk = false;
  }

  // ===== 4) Gemini ล้ม (404 ทุกโมเดล) → ตกไป AI สาธารณะ พร้อม meta บอกชั้น =====
  {
    geminiMode = 'notfound';
    publicOk = true;
    const r = await postChat({ message: 'เบรกดังทำไงดี' });
    check('Express: Gemini ล้ม → AI สาธารณะตอบแทนได้', r.text.includes(PUBLIC_TEXT), r.text.slice(0, 90));
    check('Express: Gemini ล้ม → meta บอก backup_ai + ชื่อ provider (ไม่ใช่ gemini)', r.metas[0]?.source === 'backup_ai' && r.metas[0]?.model === 'pollinations', JSON.stringify(r.metas));
    check('Express: Gemini ล้ม → ลองแคสเคดโมเดลฟรีหลายตัวก่อนยอมแพ้', geminiCalls >= 2, `geminiCalls=${geminiCalls}`);
    publicOk = false;
  }

  // ===== 5) ทุกชั้นออนไลน์ล่ม → Local-0.1 (ภาษาอีสาน) ตอบเสมอ พร้อม meta =====
  {
    geminiMode = 'notfound';
    publicOk = false;
    const r = await postChat({ message: 'สวัสดีครับ' });
    check('Express: ทุกชั้นล่ม → ยังตอบ 200 และปิด [DONE] (ไม่มีวันเงียบ)', r.status === 200 && r.done, `status=${r.status}`);
    check('Express: ทุกชั้นล่ม → ได้ Local-0.1 ภาษาอีสาน', r.text.includes('[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0.1]') && r.text.includes('เด้อ'), r.text.slice(0, 90));
    check('Express: ทุกชั้นล่ม → meta บอก offline_isan + ชื่อโมเดล Local-0.1 + เหตุผลตรงๆ', r.metas[0]?.source === 'offline_isan' && r.metas[0]?.model === 'Local-0.1' && typeof r.metas[0]?.reason === 'string' && r.metas[0].reason.length > 10, JSON.stringify(r.metas));
    check('Express: ชั้นออฟไลน์ได้ข้อความดิบของช่าง (ไม่ใช่ finalMessage ที่ต่อบล็อกคำสั่งระบบ)', !r.text.includes('โหมดประเมินราคาซ่อมเบื้องต้น'));
  }

  // ===== 6) แนบสื่อมาแต่ทุกชั้นล่ม → ต้องปักธง mediaAnalyzed=false ให้ UI เตือน =====
  {
    geminiMode = 'notfound';
    publicOk = false;
    const r = await postChat({ message: 'เบิ่งรูปให้แน่', images: ['data:image/png;base64,iVBORw0KGgo='] });
    check('Express: ออฟไลน์ + มีสื่อแนบ → meta.mediaAnalyzed = false', r.metas[0]?.mediaAnalyzed === false, JSON.stringify(r.metas));
    check('Express: ออฟไลน์ + มีสื่อแนบ → คำตอบบอกตรงๆ ว่าเบิ่งรูปบ่ได้', r.text.includes('เบิ่งรูป/วิดีโอ/เสียงที่แนบมาบ่ได้'), r.text.slice(0, 120));
    const r2 = await postChat({ message: 'สวัสดีเด้อ' });
    check('Express: ออฟไลน์แบบข้อความล้วน → ไม่ปักธง mediaAnalyzed (ไม่มีสื่อให้วิเคราะห์)', r2.metas[0]?.mediaAnalyzed === undefined, JSON.stringify(r2.metas));
  }

  // ===== 7) ทุกคำตอบต้องมี meta พอดี 1 ชุด ไม่ซ้ำไม่หาย =====
  {
    geminiMode = 'ok';
    const r = await postChat({ message: 'วันนี้วันอะไร' });
    check('Express: หนึ่งคำตอบมี meta exactly 1 ชุด (ไม่ประกาศซ้อน)', r.metas.length === 1, JSON.stringify(r.metas));
    check('Express: ไม่มีข้อความ error ดิบหลุดให้ช่างเห็น', !/TypeError|is not a function|Cannot read/.test(r.text), r.text.slice(0, 120));
  }

  // ---------- สรุป ----------
  restoreFetch();
  appServer.close();
  geminiServer.close();
  console.log(`\n🚚 สาย AI ฝั่ง Express (ยิง HTTP จริง): ${pass} passed, ${failures.length} failed\n`);
  if (failures.length) {
    for (const f of failures) console.log(`  ❌ ${f}`);
    console.log('');
    process.exit(1);
  }
  console.log('  ✅ ผ่านครบ — ฝั่ง Express ส่ง meta ครบทุกชั้นและเดินแคสเคดเหมือนฝั่ง Functions\n');
  process.exit(0);
}

main().catch((err) => {
  restoreFetch();
  console.error('\nชุดเทสต์ Express พังระหว่างรัน:', err);
  process.exit(1);
});
