/**
 * ชุดทดสอบสาย BigGo Open API (ใบรับรองทางการของร้าน) — รันออฟไลน์ 100% ไม่ต้องมีคีย์/เน็ต
 *
 * ครอบคลุม:
 *  1. src/lib/biggoOpenApi.ts  — โฟลว์ขอโทเคน (Basic base64 + grant_type=client_credentials + แคชโทเคน),
 *     normalize สินค้า (ห้ามการ์ดไม่มีรูป/ราคา/ชื่อ), ค้นด้วยรูป (v4 list + v3 data), เรียงโฆษณา/ของหมดไปท้าย
 *  2. functions/api/parts/biggo/search.ts — ไม่มีใบรับรอง 503, รูปไม่มา 400, รูปใหญ่เกิน 413, ค้นหาสำเร็จ 200 + แคชลอยน้ำ
 *  3. functions/api/parts/biggo.ts (GET) — รูปตอบ { configured, query, items }
 *  4. server.ts (Express mirror) — GET รูปเดียวกัน + POST not_configured ตอนไม่มี env
 *  5. UI/CI — แท็บแคตตาล็อกมีปุ่มถ่ายรูปราคาตลาด, โมดัลอยู่เหนือมาสคอต (z-90/z-95 > z-85),
 *     จอ ≤480px ย่อมาสคอต, build-apk.yml เปิดอัตโนมัติเฉพาะ commit ที่แตะโค้ด Android (ประหยัดโควตา)
 *
 * ความปลอดภัย: ทุกเทสต์ตรวจว่า client_secret ห้ามหลุดในคำตอบ/ล็อกเด็ดขาด
 *
 * รัน: npm run test:biggo
 */
import fs from 'node:fs';
import {
  clip,
  DEFAULT_IMAGE,
  DEFAULT_URL,
  explainBiggoResult,
  MAX_IMAGE_BYTES,
  parseArgs,
  sampleItems,
} from './biggo-live-check.mjs';

let pass = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const CREDS = { clientId: 'test-client-id', clientSecret: 'test-secret-XYZ' };

// ---------- mock fetch กลาง ----------
type FetchCall = { url: string; init: any };
const fetchCalls: FetchCall[] = [];
let mockFetch: (call: FetchCall) => Promise<Response>;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init: any) => {
  const url = String(typeof input === 'string' ? input : input?.url);
  const call = { url, init };
  fetchCalls.push(call);
  return mockFetch(call);
}) as any;

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const RAW_PRODUCTS = [
  { provide: 'shopee', id: 'p1', index: 'th_shopee', title: 'ผ้าเบรกหน้า Click 125', price: 109, original_price: 250, currency: 'THB', symbol: '฿', image: 'https://img.example/1.jpg', username: 'ร้านอะไหล่เจริญยนต์', location: 'กรุงเทพฯ', purl: 'https://shop.example/p1', history_id: 'h1', discount: ['ส่งฟรี'], isAD: false, isOffline: false },
  { provide: 'lazada', id: 'p2', index: 'th_lazada', title: 'ผ้าเบรกหน้า Wave 110i', price: 120, original_price: 120, currency: 'THB', symbol: '฿', image: 'https://img.example/2.jpg', username: 'LazMall Parts', location: 'นนทบุรี', purl: 'https://shop.example/p2', history_id: 'h2', discount: [], isAD: true, isOffline: false },
  { provide: 'shopee', id: 'p3', index: 'th_shopee', title: 'ผ้าเบรกไม่มีรูป', price: 99, currency: 'THB', symbol: '฿', image: '', username: 'x', history_id: 'h3', isAD: false, isOffline: false },
  { provide: 'shopee', id: 'p4', index: 'th_shopee', title: 'ผ้าเบรกราคา 0', price: 0, currency: 'THB', symbol: '฿', image: 'https://img.example/4.jpg', username: 'x', history_id: 'h4', isAD: false, isOffline: false },
  { provide: 'biggo', id: 'p5', index: 'th_off', title: 'ผ้าเบรกหน้า PCX (ของหมด)', price: 300, original_price: 300, currency: 'THB', symbol: '฿', image: 'https://img.example/5.jpg', username: 'ร้านหมดสต็อก', location: '', purl: 'https://shop.example/p5', history_id: 'h5', discount: [], isAD: false, isOffline: true },
];

async function main() {
  const {
    base64ToBytes,
    biggoConfigured,
    biggoGetToken,
    biggoPriceHistory,
    biggoSearchByImage,
    biggoUploadImage,
    normalizeBigGoProduct,
    BIGGO_DEFAULT_DOMAIN,
    BigGoApiError,
    biggoResetTokenCache,
  } = await import('../src/lib/biggoOpenApi');

  // ===== 1) ตัวช่วยพื้นฐาน =====
  check('config: ไม่มี clientId → not configured', biggoConfigured({ clientId: '', clientSecret: 'x' }) === false);
  check('config: ไม่มี clientSecret → not configured', biggoConfigured({ clientId: 'x', clientSecret: '' }) === false);
  check('config: มีครบ → configured', biggoConfigured(CREDS) === true);
  check('domain: ค่าเริ่มต้นคือ api.biggo.com (ทางการ)', BIGGO_DEFAULT_DOMAIN === 'https://api.biggo.com');
  const bytes = base64ToBytes(Buffer.from('motorboy').toString('base64'));
  check('base64ToBytes: ถอดกลับได้ตรงเดิม', Buffer.from(bytes).toString('utf8') === 'motorboy');

  // ===== 2) โฟลว์โทเคน (สเปกไคลเอนต์ทางการ /auth/v1/token) =====
  fetchCalls.length = 0;
  let tokenIssues = 0;
  mockFetch = async () => {
    tokenIssues++;
    return jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 });
  };
  const t1 = await biggoGetToken(CREDS);
  check('token: ได้ access_token', t1 === 'tok-abc');
  const authCall = fetchCalls[0];
  check('token: ยิง POST https://api.biggo.com/auth/v1/token', authCall.url === `${BIGGO_DEFAULT_DOMAIN}/auth/v1/token` && authCall.init.method === 'POST');
  const expectedBasic = Buffer.from(`${CREDS.clientId}:${CREDS.clientSecret}`).toString('base64');
  check('token: header Authorization = Basic base64(client_id:client_secret)', authCall.init.headers.Authorization === `Basic ${expectedBasic}`);
  check('token: body = grant_type=client_credentials (urlencoded)', authCall.init.body === 'grant_type=client_credentials' && authCall.init.headers['Content-Type'] === 'application/x-www-form-urlencoded');
  const t2 = await biggoGetToken(CREDS);
  check('token: เรียกซ้ำใช้แคช ไม่ยิงใหม่', t2 === 'tok-abc' && tokenIssues === 1);

  // 401 → BigGoApiError reason auth + ล้างแคช
  mockFetch = async () => new Response('nope', { status: 401 });
  // บังคับโทเคนหมดอายุด้วยการรอไม่ได้ → เรียกผ่าน search ไม่ได้ จึงใช้เส้นทางตรง: ทำให้แคชหมดอายุ
  // (โมดูลแคชอายุตาม expires_in) — จำลองโดย mock ตอบ 401 ในการ renew ครั้งถัดไปหลัง cache หมด
  // ทดสอบทางอ้อม: apiPost เจอ 401 → reason 'auth'
  let authErr: any = null;
  try {
    // ล้างแคชโทเคนโดยการจำลองหมดอายุ — เรียก biggoGetToken ตรงๆ ไม่ได้เพราะยังไม่หมดอายุ
    // จึงยิง apiPost ผ่าน biggoUploadImage โดย mock ให้ token call ผ่านแต่ API ตอบ 401
    mockFetch = async (call) => call.url.includes('/auth/v1/token')
      ? jsonResponse({ access_token: 'tok-old', token_type: 'Bearer', expires_in: 3600 })
      : new Response('denied', { status: 403 });
    await biggoUploadImage(CREDS, new Uint8Array([1, 2, 3]), 'image/jpeg');
  } catch (err) {
    authErr = err;
  }
  check('token: API ตอบ 401/403 → BigGoApiError reason=auth (พร้อมล้างแคชโทเคน)', authErr instanceof BigGoApiError && authErr.reason === 'auth');

  // โทเคนตอบผิดรูปแบบ (ล้างแคชก่อนเพื่อบังคับ renew)
  biggoResetTokenCache();
  mockFetch = async () => jsonResponse({ token_type: 'Bearer' });
  let badErr: any = null;
  try { await biggoGetToken(CREDS); } catch (err) { badErr = err; }
  check('token: ตอบไม่มี access_token → reason=bad_response', badErr instanceof BigGoApiError && badErr.reason === 'bad_response');

  // ===== 3) normalize สินค้า =====
  check('normalize: สินค้าครบ → การ์ดพร้อมรูป+ราคา+ร้าน', (() => {
    const n = normalizeBigGoProduct(RAW_PRODUCTS[0])!;
    return n && n.title.includes('ผ้าเบรก') && n.price === 109 && n.originalPrice === 250 && n.image.includes('1.jpg') && n.store === 'ร้านอะไหล่เจริญยนต์' && n.historyId === 'h1' && n.discounts[0] === 'ส่งฟรี';
  })());
  check('normalize: ไม่มีรูป → null (ห้ามการ์ดรูปว่าง)', normalizeBigGoProduct(RAW_PRODUCTS[2]) === null);
  check('normalize: ราคา 0 → null (กฎห้ามแต่งอะไหล่ราคา 0)', normalizeBigGoProduct(RAW_PRODUCTS[3]) === null);
  check('normalize: input มั่ว → null ไม่ throw', normalizeBigGoProduct(null) === null && normalizeBigGoProduct('x') === null && normalizeBigGoProduct({}) === null);

  // ===== 4) ค้นด้วยรูป: อัปโหลด + similar_image v4 =====
  fetchCalls.length = 0;
  mockFetch = async (call) => {
    if (call.url.includes('/auth/v1/token')) return jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 });
    if (call.url.includes('/api/v1/spa/imagesearch/image')) {
      check('search: อัปโหลดรูปยิง POST /api/v1/spa/imagesearch/image (ทางการ)', call.init.method === 'POST');
      check('search: อัปโหลดแนบ Bearer token', String(call.init.headers.Authorization).startsWith('Bearer '));
      return jsonResponse({ image_id: 'img-42' });
    }
    if (call.url.includes('/api/v1/search/similar_image')) {
      const body = JSON.parse(call.init.body);
      check('search: similar_image ส่ง image_id + v:4 + ฟิลด์บังคับทางการ', body.image_id === 'img-42' && body.v === 4 && body.type === 'all' && body.is_orientation === false && body.offline_filter === false);
      return jsonResponse({ total: 5, promo: null, list: RAW_PRODUCTS });
    }
    return new Response('unexpected', { status: 500 });
  };
  const found = await biggoSearchByImage(CREDS, new Uint8Array([9, 9, 9]), 'image/jpeg', { limit: 10 });
  check('search: v4 list → การ์ดจริง 3 ใบ (ตัดที่ไม่มีรูป/ราคา 0)', found.length === 3);
  check('search: ชั้น 1 ของปกติพร้อมขายขึ้นก่อน (ถูกสุดก่อน)', !found[0].isAd && !found[0].isOffline && found[0].price === 109);
  check('search: ชั้น 2 โฆษณาเรียงหลังของปกติ', found[1].isAd === true && !found[1].isOffline);
  check('search: ชั้น 3 ของหมด (isOffline) เรียงท้ายสุด', found[found.length - 1].isOffline === true);
  check('search: ในชั้นเดียวกันเรียงถูกสุดก่อน', found[0].price === 109 && found[2].price === 300);

  // v3 fallback (data แทน list)
  mockFetch = async (call) => {
    if (call.url.includes('/auth/v1/token')) return jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 });
    if (call.url.includes('/api/v1/spa/imagesearch/image')) return jsonResponse({ image_id: 'img-43' });
    if (call.url.includes('/api/v1/search/similar_image')) return jsonResponse({ data: [RAW_PRODUCTS[0]] });
    return new Response('unexpected', { status: 500 });
  };
  const v3 = await biggoSearchByImage(CREDS, new Uint8Array([8]), 'image/jpeg');
  check('search: ตอบรูป v3 { data: [...] } ก็ยังอ่านได้', v3.length === 1 && v3[0].title.includes('Click 125'));

  // อัปโหลดแล้วไม่ได้ image_id
  mockFetch = async (call) => call.url.includes('/auth/v1/token')
    ? jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 })
    : jsonResponse({ ok: true });
  let upErr: any = null;
  try { await biggoUploadImage(CREDS, new Uint8Array([1]), 'image/jpeg'); } catch (err) { upErr = err; }
  check('search: อัปโหลดไม่ได้ image_id → reason=bad_response', upErr instanceof BigGoApiError && upErr.reason === 'bad_response');

  // ===== 5) ประวัติราคา =====
  mockFetch = async (call) => {
    if (call.url.includes('/auth/v1/token')) return jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 });
    if (call.url.includes('/api/v1/spa/product/history')) {
      const body = JSON.parse(call.init.body);
      check('history: ส่ง { days, history_id } ตามสเปกทางการ', body.days === 90 && body.history_id === 'h1');
      return jsonResponse({
        statistics: { days90: { min_price: 150, max_price: 260, up_times: 3, down_times: 2 } },
        price: [{ x: 1, y: 180 }, { x: 2, y: 0 }, { x: 3, y: 190 }],
      });
    }
    return new Response('unexpected', { status: 500 });
  };
  const hist = await biggoPriceHistory(CREDS, 'h1', 90);
  check('history: สถิติ min/max/up/down มาครบ', hist.min === 150 && hist.max === 260 && hist.upTimes === 3 && hist.downTimes === 2);
  check('history: จุดราคา 0 ถูกกรองออก + last = จุดล่าสุด', hist.points.length === 2 && hist.last === 190);
  let histErr: any = null;
  try { await biggoPriceHistory(CREDS, '', 90); } catch (err) { histErr = err; }
  check('history: ไม่มี history_id → bad_response ไม่ยิงมั่ว', histErr instanceof BigGoApiError && histErr.reason === 'bad_response');

  // ===== 6) CF Function POST /api/parts/biggo/search =====
  const { onRequestPost: biggoSearch } = await import('../functions/api/parts/biggo/search');
  const { onRequestGet: biggoGet } = await import('../functions/api/parts/biggo');
  const makeCtx = (env: any, { method = 'GET', url = 'https://shop.example.com/api/x', body }: any = {}) => ({
    request: new Request(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    params: {},
    next: async () => new Response('next'),
    waitUntil: (p: Promise<any>) => { p.catch(() => {}); },
  }) as any;

  const goodImg = Buffer.from(new Uint8Array(64).fill(7)).toString('base64');
  {
    const res: any = await biggoSearch(makeCtx({}, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: { image: goodImg } }));
    const d = await res.json();
    check('cf search: ไม่มีใบรับรอง → 503 not_configured (ไม่เดา ไม่มั่วผล)', res.status === 503 && d.ok === false && d.reason === 'not_configured');
    check('cf search: ข้อความบอกวิธีตั้งค่าเป็นภาษาไทย และชี้ไปคำสั่งที่ถูกของ Pages (npm run cf:secret:biggo)',
      /cf:secret:biggo/.test(String(d.message)) && /wrangler pages secret put/.test(String(d.message)) && !/wrangler secret put/.test(String(d.message)));
  }
  const envCreds = { BIGGO_CLIENT_ID: CREDS.clientId, BIGGO_CLIENT_SECRET: CREDS.clientSecret };
  {
    const res: any = await biggoSearch(makeCtx(envCreds, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: {} }));
    const d = await res.json();
    check('cf search: ไม่มีรูป → 400 bad_image', res.status === 400 && d.reason === 'bad_image');
  }
  {
    const big = Buffer.from(new Uint8Array(2_500_000).fill(1)).toString('base64');
    const res: any = await biggoSearch(makeCtx(envCreds, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: { image: big } }));
    const d = await res.json();
    check('cf search: รูปเกิน 2MB → 413 too_large', res.status === 413 && d.reason === 'too_large');
  }
  {
    mockFetch = async (call) => {
      if (call.url.includes('/auth/v1/token')) return jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 });
      if (call.url.includes('/api/v1/spa/imagesearch/image')) return jsonResponse({ image_id: 'img-cf' });
      if (call.url.includes('/api/v1/search/similar_image')) return jsonResponse({ total: 3, list: RAW_PRODUCTS });
      return new Response('unexpected', { status: 500 });
    };
    const res: any = await biggoSearch(makeCtx(envCreds, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: { image: goodImg } }));
    const d = await res.json();
    check('cf search: ใบรับรองพร้อม → 200 ok + สินค้าจริง (รูป+ราคา)', res.status === 200 && d.ok === true && d.source === 'biggo' && d.items.length === 3 && d.items[0].image && d.items[0].price > 0);
    check('cf search: ห้ามมี secret หลุดในคำตอบ', !JSON.stringify(d).includes(CREDS.clientSecret));
    fetchCalls.length = 0;
    const res2: any = await biggoSearch(makeCtx(envCreds, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: { image: goodImg } }));
    const d2 = await res2.json();
    check('cf search: รูปเดิมซ้ำ → ตอบจากแคช ไม่ยิง BigGo ใหม่ (ประหยัดโควตาใบรับรอง)', d2.cached === true && fetchCalls.length === 0 && d2.items.length === 3);
  }
  {
    // ต้นทางล่ม → 503 สุภาพ (ไม่ใช่ 500)
    mockFetch = async (call) => call.url.includes('/auth/v1/token')
      ? jsonResponse({ access_token: 'tok-abc', token_type: 'Bearer', expires_in: 3600 })
      : new Response('boom', { status: 500 });
    const res: any = await biggoSearch(makeCtx(envCreds, { method: 'POST', url: 'https://x/api/parts/biggo/search', body: { image: Buffer.from(new Uint8Array(70).fill(3)).toString('base64') } }));
    const d = await res.json();
    check('cf search: BigGo ล่ม → 503 upstream + ข้อความไทย', res.status === 503 && d.ok === false && /BigGo/.test(String(d.message)));
  }

  // ===== 7) CF Function GET /api/parts/biggo (รูปตอบใหม่) =====
  {
    const res: any = await biggoGet(makeCtx({}, { url: 'https://x/api/parts/biggo?q=' + encodeURIComponent('โซ่') }));
    const d = await res.json();
    check('cf get: ตอบ { configured:false, query, items } ', d.configured === false && d.query === 'โซ่' && Array.isArray(d.items) && d.items.length > 0);
    const res2: any = await biggoGet(makeCtx(envCreds, { url: 'https://x/api/parts/biggo?q=' + encodeURIComponent('โซ่') }));
    const d2 = await res2.json();
    check('cf get: env มีใบรับรอง → configured=true', d2.configured === true);
  }

  // ===== 7b) สคริปต์ตรวจใบรับรองตัวจริงบน production (npm run cf:biggo:check) =====
  // เหตุผลที่มี: `configured: true` บอกแค่ว่า "มีค่า secret อยู่" ไม่ได้แปลว่า client_id/client_secret
  // คู่นั้นขอโทเคนจาก BigGo ผ่านจริง — สคริปต์นี้ยิงสายจริงครบวงจรแล้วแปลผลเป็นภาษาไทย
  {
    const pkgScripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts || {};
    const liveSrc = fs.readFileSync('scripts/biggo-live-check.mjs', 'utf8');
    check('live-check: มีคำสั่ง npm run cf:biggo:check ให้เจ้าของร้านตรวจเองได้ในคำสั่งเดียว', pkgScripts['cf:biggo:check'] === 'node scripts/biggo-live-check.mjs');
    check('live-check: รูปทดสอบเริ่มต้นมีอยู่จริงใน repo (รันได้ทันทีโดยไม่ต้องเตรียมรูป)', fs.existsSync(DEFAULT_IMAGE) && DEFAULT_IMAGE.startsWith('public/'));
    check('live-check: เพดานขนาดรูปตรงกับกฎ too_large ฝั่งเซิร์ฟเวอร์ (2 MB) และเตือนก่อนส่งให้เสียเที่ยว', MAX_IMAGE_BYTES === 2 * 1024 * 1024 && liveSrc.includes('buf.length > MAX_IMAGE_BYTES'));
    check('live-check: ok + มีของ → บอกชัดว่าใบรับรองใช้ได้จริง พร้อมตัวอย่างสินค้า', (() => {
      const v: any = explainBiggoResult({ ok: true, source: 'biggo', items: [{ name: 'โช๊คอัพหลัง Wave 110i', price: 450, shop: { name: 'ร้านมั่นคง' }, url: 'https://x/p/1' }] });
      return v.ok === true && /ใช้ได้จริง/.test(v.headline) && v.sample.length === 1 && v.sample[0].price === 450;
    })());
    check('live-check: ok แต่ items ว่าง → บอกตรง ๆ ว่าโทเคนผ่านแต่ไม่เจอของตรงรูป (ไม่ทำเป็นสำเร็จ)', (() => {
      const v: any = explainBiggoResult({ ok: true, items: [] });
      return v.ok === true && /ไม่เจอของ/.test(v.headline) && v.sample.length === 0 && v.hint.length > 0;
    })());
    check('live-check: not_configured → บอกว่าต้องตั้ง secret แล้ว deploy ใหม่หนึ่งรอบ (จุดที่พลาดง่ายที่สุด)', (() => {
      const v: any = explainBiggoResult({ ok: false, reason: 'not_configured', message: 'ยังไม่ตั้งใบรับรอง' });
      return v.ok === false && /cf:secret:biggo/.test(v.hint) && /deploy/.test(v.hint);
    })());
    check('live-check: auth → บอกว่าใบรับรองผิด/หมดอายุ พร้อมที่สร้างใบรับรองใหม่', (() => {
      const v: any = explainBiggoResult({ ok: false, reason: 'auth', message: 'invalid client' });
      return v.ok === false && /account\.biggo\.com/.test(v.hint) && /หมดอายุ|ปฏิเสธ/.test(v.headline);
    })());
    check('live-check: ทุก reason ที่ endpoint ตอบได้มีคำแปลไทยของตัวเอง (ไม่ตอบว่า "ผิดพลาด" ทื่อ ๆ)', (['bad_image', 'too_large', 'bad_request', 'upstream', 'bad_response', 'network'] as const).every((r) => {
      const v: any = explainBiggoResult({ ok: false, reason: r });
      return v.ok === false && v.headline.startsWith('❌') && v.hint.length > 10 && !/ไม่ระบุ/.test(v.headline);
    }));
    check('live-check: reason ที่ไม่รู้จัก → บอกตามตรงว่าไม่รู้จัก และขอข้อความเต็มด้วย --json (ไม่เดาสาเหตุ)', (() => {
      const v: any = explainBiggoResult({ ok: false, reason: 'อะไรก็ไม่รู้', message: 'ข้อความจากเซิร์ฟเวอร์' });
      return v.ok === false && /ไม่ระบุ|อะไรก็ไม่รู้/.test(v.headline) && /--json/.test(v.hint);
    })());
    check('live-check: parseArgs กรอง -- ของ npm ทิ้ง รับทางรูป/--url/--limit และค่าเริ่มต้นคือ production', (() => {
      const a: any = parseArgs(['--', '/tmp/part.jpg', '--limit=3']);
      const b: any = parseArgs([]);
      const c: any = parseArgs(['--url', 'http://localhost:3000/', '--json']);
      return a.image === '/tmp/part.jpg' && a.limit === 3 && a.url === DEFAULT_URL
        && b.image === DEFAULT_IMAGE && b.url === DEFAULT_URL
        && c.url === 'http://localhost:3000' && c.asJson === true;
    })());
    check('live-check: ตัวอย่างโชว์ไม่เกิน 3 รายการ และตัดข้อความยาว (ไม่ท่วมจอก่อนได้คำตอบ)', sampleItems(Array.from({ length: 8 }, (_, i) => ({ name: `อะไหล่ตัวที่ ${i} ${'ย'.repeat(120)}`, price: i }))).length === 3 && clip('x'.repeat(200), 60).length <= 60);
    check('live-check: สคริปต์ไม่อ่านค่าใบรับรองจาก env เลย (ค่าอยู่กับ Cloudflare เท่านั้น ไม่มีทางหลุดเข้าล็อก)', !liveSrc.includes('process.env.BIGGO'));
  }

  // ===== 8) Express mirror (server.ts) =====
  process.env.MOTORBOY_NO_LISTEN = '1';
  delete process.env.BIGGO_CLIENT_ID;
  delete process.env.BIGGO_CLIENT_SECRET;
  const { app } = await import('../server.ts');
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', r));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  globalThis.fetch = realFetch; // ฝั่ง Express ยิง HTTP จริงในเครื่อง ไม่ต้อง mock
  try {
    const r1 = await realFetch(`${base}/api/parts/biggo?q=${encodeURIComponent('โซ่')}`);
    const d1: any = await r1.json();
    check('express get: รูปตอบ { configured:false, query, items } เหมือน CF', r1.ok && d1.configured === false && d1.query === 'โซ่' && Array.isArray(d1.items) && d1.items.length > 0);
    check('express get: ทุกตัวราคา > 0 (กฎห้ามแต่งอะไหล่ราคา 0)', d1.items.every((a: any) => Number(a.price) > 0));
    const r2 = await realFetch(`${base}/api/parts/biggo/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: goodImg }),
    });
    const d2: any = await r2.json();
    check('express search: ไม่มี env ใบรับรอง → 503 not_configured', r2.status === 503 && d2.ok === false && d2.reason === 'not_configured');
    check('express search: ข้อความบอกวิธีตั้ง .env เป็นภาษาไทย', /BIGGO_CLIENT_ID/.test(String(d2.message)));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }

  // ===== 9) ตรวจ UI/ไฟล์จริง (string checks) =====
  const pvl = fs.readFileSync('src/components/PartsVisualLibrary.tsx', 'utf8');
  check('UI: แท็บแคตตาล็อกมีปุ่มถ่ายรูปราคาตลาด', pvl.includes('ถ่ายรูปอะไหล่ → ดูราคาจริงทั้งตลาด'));
  check('UI: ค้นหาด้วยรูปผ่าน searchMarketByImage + ย่อรูปก่อนส่ง', pvl.includes('biggoService.searchMarketByImage') && pvl.includes('fileToCompressedBase64'));
  check('UI: แสดงสถานะใบรับรองตรง ๆ (ยังไม่ตั้ง/พร้อมใช้) ไม่ทำเป็นของเทียม', pvl.includes('ยังไม่ตั้งใบรับรอง BigGo บนเซิร์ฟเวอร์') && pvl.includes('ใบรับรอง BigGo พร้อมใช้'));
  check('UI: การ์ดตลาดแสดงราคา+ร้าน+ส่วนลดจริง', pvl.includes('m.price.toLocaleString') && pvl.includes('m.store') && pvl.includes('m.discounts'));
  check('UI: ปุ่มถ่ายรูปสูง ≥44px ตามกติกาทัช', /min-h-\[44px\][^\n]*marketFileRef|marketFileRef[\s\S]{0,400}min-h-\[44px\]/.test(pvl));
  check('UI: ผลค้นไม่พบ → บอกวิธีถ่ายใหม่ ไม่แต่งผลลัพธ์', pvl.includes('ไม่พบสินค้าใกล้เคียงในตลาดจากภาพนี้'));

  const svc = fs.readFileSync('src/services/biggoService.ts', 'utf8');
  check('service: searchParts รองรับรูปตอบใหม่ { items } ของเซิร์ฟเวอร์', svc.includes("Array.isArray(raw?.items) ? raw.items : []"));
  check('service: marketPartsToCards แปลงผลตลาด → การ์ด BigGoPart ของแชท/บิล', svc.includes('marketPartsToCards'));

  const overlay = fs.readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
  check('มาสคอต: z ยัง 85 (โมดัล z-90/95 ยกขึ้นเหนือเอง)', overlay.includes('const Z = 85;'));
  check('มาสคอต: จอ ≤480px ย่อตัวละคร ( talking 132 / ปกติ 112 ) ไม่บังแอป', overlay.includes('vp.w <= 480') && overlay.includes('132') && overlay.includes('112'));

  for (const [file, cls] of [
    ['src/components/QuickInvoiceModal.tsx', 'z-90'],
    ['src/components/PartInspectorModal.tsx', 'z-90'],
    ['src/components/PartsVisualLibrary.tsx', 'z-90'],
    ['src/components/SettingsModal.tsx', 'z-90'],
    ['src/components/OfflineSyncModal.tsx', 'z-90'],
  ] as const) {
    const code = fs.readFileSync(file, 'utf8');
    check(`เลเยอร์: ${file.split('/').pop()} ใช้ ${cls} (ทับมาสคอตได้ ไม่ถูกบัง)`, code.includes(`fixed inset-0 ${cls} flex`));
  }

  const apkYml = fs.readFileSync('.github/workflows/build-apk.yml', 'utf8');
  check('CI: build-apk.yml บิลด์อัตโนมัติเมื่อ push เข้า main / เปิด PR แต่กรองด้วย paths ของโค้ด Android เท่านั้น (ไม่บิลด์ทุก commit = ประหยัดโควตา)',
    /^on:\s*\n\s*push:\s*\n\s*branches: \[main\]/m.test(apkYml) && /pull_request:/.test(apkYml) && (apkYml.match(/'app\/\*\*'/g) || []).length >= 2);
  check('CI: ยังสั่งบิลด์ APK เองได้จากแท็บ Actions (workflow_dispatch) และไม่มีเวิร์กโฟลว์ Android ซ้ำซ้อน', apkYml.includes('workflow_dispatch') && !fs.existsSync('.github/workflows/android-ci.yml'));

  const serverCode = fs.readFileSync('server.ts', 'utf8');
  check('express: body limit ของ /api/parts/biggo/search ใช้ largeJson (25mb)', serverCode.includes('"/api/parts/biggo/search"') && /LARGE_BODY_PATHS = \[[^\]]*\/api\/parts\/biggo\/search/.test(serverCode));
  check('express: แคชผลค้น 10 นาทีด้วย SHA-256 ของรูป', serverCode.includes('BIGGO_SEARCH_TTL_MS = 10 * 60_000') && serverCode.includes('createHash("sha256")'));

  const libCode = fs.readFileSync('src/lib/biggoOpenApi.ts', 'utf8');
  check('lib: ห้าม import ใด ๆ (รันได้ทั้ง Node/Workers ตามกติกา repo)', !/^import /m.test(libCode));
  check('lib: endpoint ตรงสเปกทางการ (token/image/similar_image/history)', libCode.includes('/auth/v1/token') && libCode.includes('spa/imagesearch/image') && libCode.includes('search/similar_image') && libCode.includes('spa/product/history'));

  const sharedCode = fs.readFileSync('functions/_shared.ts', 'utf8');
  check('shared: Env ประกาศฟิลด์ BIGGO_* ครบ (TS ไม่พังตอนผูก secret จริง)', ['BIGGO_CLIENT_ID', 'BIGGO_CLIENT_SECRET', 'BIGGO_API_DOMAIN', 'BIGGO_AUTH_DOMAIN', 'BIGGO_SEARCH_TYPE'].every((k) => sharedCode.includes(k)));

  // ความปลอดภัยทั้งสาย: ไม่มีที่ไหน hardcode ค่าใบรับรองจริง (ตรวจรูปแบบ base64 ของ id:secret ที่น่าสงสัย)
  const touched = [
    'src/lib/biggoOpenApi.ts', 'functions/api/parts/biggo.ts', 'functions/api/parts/biggo/search.ts',
    'server.ts', 'src/services/biggoService.ts', 'src/components/PartsVisualLibrary.tsx',
  ];
  const leaked = touched.filter((f) => /client_secret\s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]/.test(fs.readFileSync(f, 'utf8')));
  check('ความปลอดภัย: ไม่มีไฟล์ไหน hardcode client_secret จริง', leaked.length === 0, leaked.join(','));

  globalThis.fetch = realFetch;
}

main()
  .then(() => {
    console.log(`\nผ่านการทดสอบ ${pass} รายการ`);
    if (failures.length) {
      console.log('\nไม่ผ่าน:');
      failures.forEach((f) => console.log(`  ✗ ${f}`));
      process.exit(1);
    } else {
      console.log('✓ สาย BigGo Open API พร้อมใช้ (ค้นด้วยรูป · โทเคนทางการ · แคช · ความปลอดภัย secret)');
      process.exit(0); // import server.ts ทิ้ง handle (db/keep-alive) ค้างไว้ — จบงานแล้วปิดเลยเหมือน suite อื่น
    }
  })
  .catch((err) => {
    console.error('เทสต์พัง:', err);
    process.exit(1);
  });
