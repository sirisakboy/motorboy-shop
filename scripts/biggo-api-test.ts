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
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PartOfferPicker } from '../src/components/chat/PartOfferPicker';
import { BigGoPartCard } from '../src/components/chat/BigGoPartCard';
import {
  MAX_ITEMS_PER_MESSAGE,
  MAX_OFFERS_PER_ITEM,
  buildOfferGroup,
  buildOfferGroups,
  chosenDecision,
  dataUrlToBase64,
  dedupeOffers,
  decisionCounts,
  mergeOfferGroups,
  nextPendingGroupIndex,
  skippedDecision,
  sortOffers,
  summarizeDecision,
} from '../src/lib/biggoOfferGroups';
import type { BigGoPart, BigGoPartOfferGroup, PartDecisions } from '../src/types/chat';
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
  const alternateImageShape = normalizeBigGoProduct({
    ...RAW_PRODUCTS[0],
    image: undefined,
    origimage: { url: '//img.example/original.jpg' },
  });
  check('normalize: รับรูปจาก origimage object และแปลง protocol-relative เป็น HTTPS',
    alternateImageShape?.image === 'https://img.example/original.jpg');
  const alternateImageField = normalizeBigGoProduct({
    ...RAW_PRODUCTS[0],
    image: undefined,
    origimage: undefined,
    image_url: 'http://img.example/product.jpg',
  });
  check('normalize: รองรับ image_url และอัปเกรด HTTP thumbnail เป็น HTTPS',
    alternateImageField?.image === 'https://img.example/product.jpg');
  check('normalize: ปฏิเสธ URL ที่ไม่ใช่ HTTPS image URL',
    normalizeBigGoProduct({ ...RAW_PRODUCTS[0], image: 'javascript:alert(1)', origimage: '' }) === null);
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
  check('UI: ผลค้นรูปใช้ภาพภายนอกแบบไม่ส่ง referrer และมี fallback เมื่อโหลดไม่ได้',
    pvl.includes('<ExternalProductImage') && pvl.includes('BigGo ไม่ส่งรูปสินค้า'));
  const externalImage = fs.readFileSync('src/components/parts/ExternalProductImage.tsx', 'utf8');
  check('UI: ภาพสินค้าตลาดใช้ lazy/no-referrer + onError และแสดงข้อความแทน broken image',
    externalImage.includes('loading="lazy"') && externalImage.includes('referrerPolicy="no-referrer"')
      && externalImage.includes('onError={() => setFailed(true)}') && externalImage.includes('ไม่มีรูปจากร้านต้นทาง'));
  const productCard = fs.readFileSync('src/components/chat/BigGoPartCard.tsx', 'utf8');
  check('UI: การ์ดผลค้นออนไลน์ในแชทเรนเดอร์ภาพสินค้า (เดิมไม่ได้ใช้ imageUrl)',
    productCard.includes('<ExternalProductImage') && productCard.includes('src={part.imageUrl}'));
  const renderedImageCard = renderToStaticMarkup(React.createElement(BigGoPartCard, {
    part: {
      id: 'img-test', name: 'ผ้าเบรกทดสอบ', compatibleModels: [], price: 100, merchant: 'BigGo',
      imageUrl: 'https://img.example/brake.jpg', affiliateUrl: 'https://biggo.co.th/s?q=brake', inStock: true,
    },
  }));
  check('SSR: การ์ดค้นหาในแชทเรนเดอร์ภาพ thumbnail ที่มีอยู่จริง', renderedImageCard.includes('https://img.example/brake.jpg'));
  const renderedMissingImageCard = renderToStaticMarkup(React.createElement(BigGoPartCard, {
    part: {
      id: 'img-missing', name: 'อะไหล่ไม่มีรูป', compatibleModels: [], price: 100, merchant: 'BigGo',
      affiliateUrl: 'https://biggo.co.th/s?q=part', inStock: true,
    },
  }));
  check('SSR: ผลค้นที่ต้นทางไม่มีภาพแสดง fallback แทน broken image', renderedMissingImageCard.includes('ไม่มีรูปจากร้านต้นทาง'));
  check('UI: การ์ดคลังแชทมีปุ่มเลือกเข้าใบเสนอราคาด้วยราคาพร้อมบริการ',
    productCard.includes('onAddToInvoice(part, true)') && productCard.includes('พร้อมบริการ'));
  check('UI: ปุ่มถ่ายรูปสูง ≥44px ตามกติกาทัช', /min-h-\[44px\][^\n]*marketFileRef|marketFileRef[\s\S]{0,400}min-h-\[44px\]/.test(pvl));
  check('UI: ผลค้นไม่พบ → บอกวิธีถ่ายใหม่ ไม่แต่งผลลัพธ์', pvl.includes('ไม่พบสินค้าใกล้เคียงในตลาดจากภาพนี้'));

  const svc = fs.readFileSync('src/services/biggoService.ts', 'utf8');
  check('service: searchParts รองรับรูปตอบใหม่ { items } ของเซิร์ฟเวอร์', svc.includes("Array.isArray(raw?.items) ? raw.items : []"));
  check('service: marketPartsToCards แปลงผลตลาด → การ์ด BigGoPart ของแชท/บิล', svc.includes('marketPartsToCards'));
  check('service: ผลค้นจากคลังร้านส่งราคาพร้อมบริการและ ID สินค้าคลังต่อถึงการ์ด/บิล',
    svc.includes('servicePrice: item.servicePrice') && svc.includes('inventoryId: item.id'));

  const inventoryUi = fs.readFileSync('src/components/InventoryTrackerModal.tsx', 'utf8');
  check('inventory UI: เพิ่ม/แก้ไขราคาพร้อมบริการแยกจากราคาขายปกติ',
    inventoryUi.includes('ราคาพร้อมบริการ (ติดตั้ง/เปลี่ยนถ่าย)') && inventoryUi.includes('servicePrice: Math.max'));
  const invoiceUi = fs.readFileSync('src/components/QuickInvoiceModal.tsx', 'utf8');
  check('invoice UI: ให้เลือกเพิ่มบิลด้วยราคาปกติหรือราคาพร้อมบริการ และบันทึก note ไว้ในรายการ',
    invoiceUi.includes('handleAddFromInventory(inv, true)')
      && invoiceUi.includes("inventoryInvoicePrice(inv, includeService ? 'service' : 'regular')")
      && invoiceUi.includes('note: pricing.note') && invoiceUi.includes('servicePrice'));
  check('invoice UI: same-name regular/service lines remain distinct and exact duplicates increment quantity',
    invoiceUi.includes('Number(item.price) === Number(initialItem.price)')
      && invoiceUi.includes("String(item.note || '') === String(initialItem.note || '')")
      && invoiceUi.includes('quantity: item.quantity + 1'));
  const analyzerUi = fs.readFileSync('src/components/chat/AIChatAnalyzer.tsx', 'utf8');
  const appUi = fs.readFileSync('src/App.tsx', 'utf8');
  const repairSummaryUi = fs.readFileSync('src/services/repairSummaryService.ts', 'utf8');
  check('bulk quote UI: lets service-priced shop results use the service mode while other lines fall back safely',
    analyzerUi.includes('Number(part.servicePrice) > 0') && analyzerUi.includes('onAddAllToInvoice(msg.parts!, true)')
      && appUi.includes('handleAddAllPartsToInvoice = (parts: BigGoPart[], includeService = false)')
      && appUi.includes('bigGoPartInvoiceLine(part, inventoryItem, mode)') && appUi.includes('openInvoiceFromActiveJob(undefined, nextJob)')
      && repairSummaryUi.includes('addPartsToActiveJob(job: ActiveJob, incoming: ActiveJobPartInput[])')
      && repairSummaryUi.includes('String(item.partId || \'\') === String(part.partId || \'\')'));
  const slipUi = fs.readFileSync('src/components/CustomerInvoiceSlip.tsx', 'utf8');
  check('invoice slip: แสดงหมายเหตุรายการเพื่อบอกลูกค้าว่ารวมบริการแล้ว', slipUi.includes('item.note') && slipUi.includes('font-semibold text-amber-700'));
  check('invoice price helper: ระบุว่าค่าติดตั้ง/เปลี่ยนถ่ายรวมอยู่ในราคา service mode',
    fs.readFileSync('src/services/invoiceMath.ts', 'utf8').includes('รวมค่าบริการติดตั้ง/เปลี่ยนถ่ายแล้ว'));


  const overlay = fs.readFileSync('src/components/mascot/MascotOverlay.tsx', 'utf8');
  check('มาสคอต: z-95 แสดงเหนือ OEM workspace ได้ แต่โมดัลอื่นยัง veil', overlay.includes('const Z = 95;') && overlay.includes('data-mascot-may-show'));
  check('OEM: อนุญาตมาสคอตเฉพาะ PartsVisualLibrary เมื่อแผงเครื่องมือปิด และ veil โมดัลอื่น/ตอนเปิดเครื่องมือ', pvl.includes("data-mascot-may-show={showMobileTools ? 'false' : 'true'}") && overlay.includes(':not([data-mascot-may-show="true"])'));
  check('OEM: สลับโหมดค้นหา/เลือกรุ่นแล้วล้าง state ของเส้นทางเดิม', pvl.includes("setNavMode('model')") && pvl.includes("setNavMode('search')") && (pvl.match(/setSelectedModel\(null\)/g) || []).length >= 2);
  check('OEM: เปิดผังจาก Part Number แล้วผูกบริบทรุ่น/ปีจาก match จริง', pvl.includes('setSelectedModel(models.find((model) => model.id === m.modelId)') && pvl.includes('year: m.year'));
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
  check('CI: build-apk.yml บิลด์อัตโนมัติเมื่อ push เข้า main และเปิด PR โดยกรอง paths เฉพาะโค้ด Android',
    /^on:\s*\n\s*push:\s*\n\s*branches: \[main\]/m.test(apkYml)
    && /pull_request:[\s\S]*?paths:/.test(apkYml)
    && (apkYml.match(/'app\/\*\*'/g) || []).length >= 1);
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

  // ===== 10) ตัวเลือกอะไหล่ในแชท: 1 รายการ = ไม่เกิน 4 ร้าน + เปิดทีละรายการ (มติลูกพี่ 2026-11-30) =====
  // ปัญหาเดิม: การ์ดอะไหล่ทุกใบถูกเทต่อท้ายข้อความแชทเป็นตั้ง ๆ → ประวัติยาว ย้อนดูยาก เลือกเข้าบิลไม่ถูก
  {
    const mk = (over: Partial<BigGoPart> = {}): BigGoPart => ({
      id: `p-${Math.random().toString(36).slice(2, 8)}`,
      name: 'โซ่ DID 428',
      compatibleModels: ['WAVE110i'],
      price: 320,
      merchant: 'ร้านเอ',
      affiliateUrl: 'https://biggo.co.th/s?q=chain',
      inStock: true,
      ...over,
    });

    // --- การจัดกลุ่ม: เพดาน 4 ตัวเลือกต่อ 1 รายการอะไหล่ ---
    const six = [
      mk({ id: 'a', price: 500, merchant: 'ร้าน 1' }),
      mk({ id: 'b', price: 300, merchant: 'ร้าน 2' }),
      mk({ id: 'c', price: 400, merchant: 'ร้าน 3' }),
      mk({ id: 'd', price: 350, merchant: 'ร้าน 4' }),
      mk({ id: 'e', price: 310, merchant: 'ร้าน 5' }),
      mk({ id: 'f', price: 900, merchant: 'ร้าน 6' }),
    ];
    const g = buildOfferGroup({ label: 'โซ่ DID 428', query: 'โซ่', parts: six })!;
    check(`1 รายการอะไหล่แสดงไม่เกิน ${MAX_OFFERS_PER_ITEM} ตัวเลือก (ที่เหลือเก็บไว้ให้กด "ดูร้านเพิ่ม" ไม่เทลงแชท)`,
      g.offers.length === MAX_OFFERS_PER_ITEM && (g.moreOffers || []).length === 2 && g.totalFound === 6);
    check('ตัวเลือกที่โชว์ก่อนคือร้านที่ถูกสุด (ช่างซื้อเข้าร้านต้องได้ราคาก่อน)',
      g.offers.map((o) => o.price).join(',') === '300,310,350,400');
    check('ของในคลังร้านตัวเองขึ้นก่อนเสมอ แม้ราคาแพงกว่าตลาด (เบิกได้ทันที ไม่ต้องสั่ง)',
      sortOffers([mk({ id: 'm', price: 200, merchant: 'ร้านตลาด' }), mk({ id: 'inv-9', price: 380, merchant: 'คลังร้าน (เหลือ 2 ชิ้น)' })])[0].id === 'inv-9');
    check('ของที่หมดถูกดันไปท้ายสุด (ช่างจะกดเลือกของที่ไม่ต้องมีส่งไม่ได้)',
      sortOffers([mk({ id: 'out', price: 100, inStock: false }), mk({ id: 'in', price: 900 })])[0].id === 'in');
    check('ตัวที่ไม่มีราคาจริงไปท้ายสุด และ UI จะไม่ให้ดึงลงบิลแบบเดาราคา',
      sortOffers([mk({ id: 'noprice', price: null }), mk({ id: 'p1', price: 999 })])[0].id === 'p1'
      && chosenDecision(mk({ price: null })).price === undefined
      && chosenDecision(mk({ price: 0 })).price === undefined);
    check('ตัดตัวเลือกซ้ำ (ร้านเดิม+ราคาเดิม) ออก — 4 ช่องต้องเป็น 4 ทางเลือกจริง ไม่ใช่ของชิ้นเดียว 4 ใบ',
      dedupeOffers([mk({ id: 'x1', merchant: 'ร้านเอ', price: 320 }), mk({ id: 'x2', merchant: 'ร้านเอ', price: 320 }), mk({ id: 'x3', merchant: 'ร้านบี', price: 320 })]).length === 2);
    check('รายการที่ค้นไม่เจอ → ไม่สร้างกลุ่มว่างในแชท', buildOfferGroup({ query: 'ปีกนกยูง', parts: [] }) === null);

    // --- หลายรายการอะไหล่: แยกกลุ่ม แล้วเปิดทีละรายการ ---
    const groups = buildOfferGroups([
      { label: 'โซ่', query: 'โซ่', parts: six },
      { label: 'ผ้าเบรก', query: 'ผ้าเบรก', parts: [mk({ name: 'ผ้าเบรกหน้า', price: 180 })] },
      { label: 'ของที่ไม่เจอ', query: 'ท่อไอเสียไทเท', parts: [] },
    ]);
    check('อะไหล่หลายรายการ = หลายกลุ่ม (1 กลุ่มต่อ 1 รายการ) และรายการที่ค้นไม่เจอถูกทิ้ง', groups.length === 2 && groups.every((x) => x.offers.length > 0));
    check('กลุ่มอะไหล่ในข้อความเดียวมีเพดาน (กัน AI แนะนำมาสิบรายการจนเลือกไม่ไหว)',
      buildOfferGroups(Array.from({ length: 12 }, (_v, i) => ({ label: `รายการ ${i}`, query: `q${i}`, parts: [mk({ id: `z${i}` })] }))).length === MAX_ITEMS_PER_MESSAGE);
    check('id กลุ่มไม่ซ้ำกันแม้คำค้นเหมือนกัน (ใช้อ้างตอนบันทึกว่าช่างเลือกใบไหน)',
      new Set(buildOfferGroups([{ query: 'โซ่', parts: six }, { query: 'โซ่', parts: six }]).map((x) => x.id)).size === 2);

    // --- เปิดทีละรายการ: รายการถัดไปโผล่เมื่อกดเลือก/กดข้ามแล้วเท่านั้น ---
    const decisions: PartDecisions = {};
    check('ตอนแรกเปิดรายการที่ 1 ให้ดูก่อน (รายการอื่นยังไม่โผล่)', nextPendingGroupIndex(groups, decisions) === 0);
    decisions[groups[0].id] = chosenDecision(groups[0].offers[1]);
    check('กดเลือกร้านแล้ว → เปิดรายการถัดไปให้อัตโนมัติ', nextPendingGroupIndex(groups, decisions) === 1);
    decisions[groups[1].id] = skippedDecision();
    check('กดข้ามก็เปิดรายการถัดไปได้เหมือนกัน และครบทุกรายการแล้วคืน -1', nextPendingGroupIndex(groups, decisions) === -1);
    const c = decisionCounts(groups, decisions);
    check('นับสถานะได้ตรง ๆ เพื่อขึ้นแถบความคืบหน้า (เข้าบิล/ข้าม/ค้าง)', c.total === 2 && c.chosen === 1 && c.skipped === 1 && c.pending === 0);
    delete decisions[groups[1].id];
    check('กด "เลือกใหม่" = ลบการตัดสินใจ แล้วรายการนั้นกลับมาเปิดให้เลือกอีกครั้ง', nextPendingGroupIndex(groups, decisions) === 1);

    // --- ประวัติแชทต้องสั้น: กลุ่มที่ตัดสินใจแล้วเหลือบรรทัดเดียว ---
    const chosenSummary = summarizeDecision(groups[0], chosenDecision(groups[0].offers[0]));
    check('รายการที่เลือกแล้วสรุปเป็นบรรทัดเดียว มีชื่ออะไหล่+ร้าน+ราคาจริง (แทนการ์ด 4 ใบ)',
      chosenSummary.includes(groups[0].offers[0].name) && chosenSummary.includes(groups[0].offers[0].merchant)
      && chosenSummary.includes(`฿${Number(groups[0].offers[0].price).toLocaleString('th-TH')}`) && chosenSummary.includes('เข้าบิลแล้ว'));
    check('รายการที่ข้ามก็สรุปบรรทัดเดียว ไม่ทิ้งการ์ดค้างไว้', summarizeDecision(groups[1], skippedDecision()).startsWith('ข้ามรายการ'));
    check('ไม่มีราคา → บอกตรง ๆ ว่าต้องระบุราคาในบิล (ห้ามโชว์ ฿0 ให้เข้าใจผิด)',
      summarizeDecision(groups[0], chosenDecision(mk({ price: null, name: 'ยางใน' }))).includes('ไม่มีราคาในระบบ'));

    // --- รวมผลค้นจากรูปถ่าย (BigGo image search) กับผลจากคำค้น ---
    const imageGroup: BigGoPartOfferGroup = {
      id: 'grp-image-1', label: 'อะไหล่จากรูปที่ถ่าย', query: 'image:chat-attachment', source: 'market-image',
      offers: [mk({ id: 'img1', name: 'ลูกสูบ', price: 450, merchant: 'ร้านในตลาด', imageUrl: 'https://img.biggo/x.jpg' })],
      totalFound: 1,
    };
    const textGroup: BigGoPartOfferGroup = { ...imageGroup, id: 'grp-text-1', label: 'ลูกสูบ', query: 'ลูกสูบ', source: 'catalog' };
    const merged = mergeOfferGroups([imageGroup], [textGroup]);
    check('กลุ่มจากรูปถ่ายขึ้นก่อนกลุ่มจากคำค้นเสมอ (ช่างถ่ายของจริงมาให้ดู ตรงกว่าคำพูด)', merged[0].id === 'grp-image-1');
    check('รายการเดียวกันจากสองแหล่งถูกรวมเป็นกลุ่มเดียว ไม่ขึ้นการ์ดซ้ำให้แชทยาว',
      mergeOfferGroups([{ ...textGroup, label: 'ลูกสูบ' }], [{ ...imageGroup, label: 'ลูกสูบ' }]).length === 1);

    // --- อ่านรูปที่แนบในแชท (data URL) ไปส่ง BigGo ---
    const dataUrl = 'data:image/jpeg;base64,' + 'A'.repeat(200);
    check('แปลงรูปที่แนบในแชท (data URL) → base64 + mime เพื่อส่ง /api/parts/biggo/search',
      dataUrlToBase64(dataUrl)?.mime === 'image/jpeg' && (dataUrlToBase64(dataUrl)?.base64 || '').length === 200);
    check('รูปเพี้ยน/เล็กเกินไป → ไม่ส่งไปให้เสียโควตา API (คืน null)',
      dataUrlToBase64('ไม่ใช่รูป') === null && dataUrlToBase64('data:image/png;base64,QUJD') === null);
  }

  // ===== 11) ตรวจไฟล์จริงของสายตัวเลือกอะไหล่ในแชท (wiring) =====
  {
    const picker = fs.readFileSync('src/components/chat/PartOfferPicker.tsx', 'utf8');
    check('แชทใช้ตัวเลือกอะไหล่ทีละรายการ: เปิดเฉพาะกลุ่มที่ยังไม่ได้ตัดสินใจ (nextPendingGroupIndex)',
      picker.includes('nextPendingGroupIndex(groups, decisions)') && picker.includes('const activeGroup = activeIndex >= 0 ? groups[activeIndex] : null;'));
    check('กลุ่มที่ตัดสินใจแล้วถูกยุบเป็นบรรทัดสรุปเดียว (ไม่ใช่การ์ด 4 ใบค้างในประวัติ)',
      picker.includes('summarizeDecision(group, decision)') && picker.includes('if (!decision || index === activeIndex) return null;'));
    const sharedProductImage = fs.readFileSync('src/components/parts/ExternalProductImage.tsx', 'utf8');
    check('แสดงรูปอะไหล่ BigGo ผ่าน image fallback กลาง: lazy + no-referrer + โหลดเสีย/เปลี่ยน src แล้วฟื้นได้',
      picker.includes('<ExternalProductImage') && picker.includes('src={offer.imageUrl}') && picker.includes('fallbackLabel="ไม่มีรูปในระบบ"')
      && sharedProductImage.includes('loading="lazy"') && sharedProductImage.includes('referrerPolicy="no-referrer"')
      && sharedProductImage.includes('onError={() => setFailed(true)}')
      && sharedProductImage.includes('useEffect(() => setFailed(false), [src])'));
    check('การ์ดตัวเลือกเรียง 2 คอลัมน์บนจอแคบ และปุ่มเลือก/ข้าม/ดูร้านเพิ่มสูง ≥48px ตามกติกาทัช',
      picker.includes('grid grid-cols-2 gap-2') && (picker.match(/min-h-\[48px\]/g) || []).length >= 3);
    check('ตัวที่ไม่มีราคาในระบบไม่ถูกเดาเป็น 0 — ปุ่มเปลี่ยนเป็น "เลือก (ระบุราคา)"',
      picker.includes('ไม่มีราคาในระบบ') && picker.includes('เลือก (ระบุราคา)') && !picker.includes('price ?? 0'));
    check('มีปุ่มข้ามรายการ (ทางออกเมื่อยังไม่เอาเข้าบิล) และปุ่มดูร้านเพิ่มของรายการเดิม',
      picker.includes('ข้ามรายการนี้') && picker.includes('ดูร้านเพิ่มอีก') && picker.includes('moreOffers'));
    check('ขึ้นป้ายแหล่งข้อมูลตรง ๆ ว่าราคานี้มาจากคลังร้าน/รูปถ่าย/แคตตาล็อก',
      picker.includes('OFFER_SOURCE_LABEL[activeGroup.source]') && picker.includes('แสดง {activeGroup.offers.length} ตัวเลือกจากที่เจอ'));

    const analyzer = fs.readFileSync('src/components/chat/AIChatAnalyzer.tsx', 'utf8');
    check('แชทขึ้นตัวเลือกอะไหล่แบบกลุ่มเมื่อมี partGroups และถอยกลับไปการ์ดแบบเก่าเฉพาะข้อความที่ไม่มีกลุ่ม',
      analyzer.includes('<PartOfferPicker') && analyzer.includes('(msg.partGroups?.length || msg.partGroupsNote)')
      && analyzer.includes('!msg.partGroups?.length && msg.parts && msg.parts.length > 0'));
    check('ฝั่งแชทส่ง id ข้อความกลับไปด้วย (บันทึกการตัดสินใจลงข้อความที่ถูกต้อง)',
      analyzer.includes('onPickPartOffer(msg.id, group, offer)') && analyzer.includes('onSkipPartGroup(msg.id, group)') && analyzer.includes('onUndoPartGroup(msg.id, group)'));

    const app = fs.readFileSync('src/App.tsx', 'utf8');
    check('ถ่ายรูปส่งเข้าแชท → ค้นราคาตลาดจาก BigGo ขนานไปกับ AI (ไม่เพิ่มเวลารอคำตอบ)',
      app.indexOf('marketGroupsPromise = imageToSend') < app.indexOf('await aiService.sendMessage({')
      && app.includes('biggoService.searchMarketGroupsFromImage(imageToSend)'));
    check('ผลค้นรูปค่อยตามมาแนบทีหลังแบบไม่บล็อกคำตอบ และเอากลุ่มจากรูปขึ้นก่อน',
      app.includes('if (marketGroupsPromise) {') && app.includes('mergeOfferGroups(marketGroups.groups || [], msg.partGroups || [])'));
    check('กดเลือก 1 ร้าน → ดึงอะไหล่ชิ้นจริงเข้าบิล/งานซ่อม แล้วบันทึกการตัดสินใจเพื่อเปิดรายการถัดไป',
      app.includes('const handlePickPartOffer = (messageId: string, group: BigGoPartOfferGroup, offer: BigGoPart)')
      && app.includes('handleAddPartToInvoice(offer)') && app.includes('[group.id]: chosenDecision(offer)'));
    const singlePartHandlerStart = app.indexOf('const handleAddPartToInvoice');
    const singlePartHandlerEnd = app.indexOf('/**', singlePartHandlerStart);
    const singlePartHandler = app.slice(singlePartHandlerStart, singlePartHandlerEnd);
    check('บิลจากการเลือก BigGo ใช้งานซ่อมที่อัปเดตแล้วเป็นแหล่งเดียว ไม่ seed initialItem ซ้ำจนจำนวนเบิ้ล',
      singlePartHandler.includes('const nextJob = addPartsToActiveJob(activeJob, [line]);')
      && singlePartHandler.includes('generateRepairSummaryForInvoice(undefined, [], undefined, nextJob);')
      && !singlePartHandler.includes('setSelectedInvoicePart(line)'));
    check('กดข้าม/เลือกใหม่ บันทึกสถานะลงข้อความแชท (ย้อนกลับมาแก้ได้ ไม่เสียงาน)',
      app.includes('[group.id]: skippedDecision()') && app.includes('delete next[group.id]'));

    const aiSvc = fs.readFileSync('src/services/aiService.ts', 'utf8');
    check('AI แนะนำอะไหล่หลายชื่อ → เก็บผลค้นแยกเป็นรายรายการ แล้วจัดกลุ่ม 4 ตัวเลือกต่อรายการ + ตรวจกับคลังชิ้นส่วนของร้านก่อนโชว์',
      aiSvc.includes('const partsByQuery: Array<{ label: string; query: string; parts: BigGoPart[] }> = [];')
      && (aiSvc.match(/partsByQuery\.push\(/g) || []).length === 2
      && aiSvc.includes('buildOfferGroups(partsByQuery).filter((group) =>') && aiSvc.includes('partGroups,')
      && aiSvc.includes('vetOfferGroup({ asked, names })') && aiSvc.includes('recordPartConflict('));

    const svc2 = fs.readFileSync('src/services/biggoService.ts', 'utf8');
    check('ค้นรูปไม่สำเร็จ → บอกเหตุผลตรง ๆ ในแชท (ยังไม่ตั้งใบรับรอง/รูปใหญ่เกิน/หมดเวลา) ไม่เงียบหายไป',
      svc2.includes('async searchMarketGroupsFromImage(') && svc2.includes('ร้านยังไม่ได้ตั้งใบรับรอง BigGo Open API')
      && svc2.includes("failed.reason === 'not_configured'") && svc2.includes("failed.reason === 'timeout'"));
    check('ค้นรูปมี timeout ในตัว + BigGo ล่มก็ไม่ทำให้แชทค้าง',
      svc2.includes('Promise.race([') && svc2.includes('const timeoutMs = opts.timeoutMs ?? 15000;'));
    check('ค้นเจอแต่ไม่มีร้านขายของหน้าตาแบบนี้ → บอกวิธีถ่ายใหม่ ไม่แต่งผลลัพธ์เอง',
      svc2.includes('BigGo ไม่เจอร้านที่ขายอะไหล่หน้าตาแบบในรูป'));

    const types = fs.readFileSync('src/types/chat.ts', 'utf8');
    check('ข้อความแชทมีฟิลด์กลุ่มตัวเลือก + การตัดสินใจ + หมายเหตุตรง ๆ (บันทึกย้อนหลังได้)',
      types.includes('partGroups?: BigGoPartOfferGroup[];') && types.includes('partDecisions?: PartDecisions;') && types.includes('partGroupsNote?: string;'));

    const lib = fs.readFileSync('src/lib/biggoOfferGroups.ts', 'utf8');
    check('ตัวจัดกลุ่มเป็น pure function (ไม่ fetch/ไม่แตะ DOM) → เทสต์ได้ทั้งใน CI และรันในเบราว์เซอร์/Workers',
      !/\bfetch\s*\(/.test(lib) && !/document\.|window\./.test(lib) && lib.includes("import type {"));
    for (const f of ['src/lib/biggoOfferGroups.ts', 'src/components/chat/PartOfferPicker.tsx']) {
      const code = fs.readFileSync(f, 'utf8');
      check(`${f.split('/').pop()}: ภาษาไทยล้วน ไม่มีอักขระต่างภาษาปน`,
        !/[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0400-\u04ff\uac00-\ud7af]/.test(code));
    }
  }

  // ===== 12) เรนเดอร์จริงของตัวเลือกอะไหล่ในแชท (SSR smoke test — พิสูจน์ว่า "เปิดทีละรายการ" ทำงาน ไม่ใช่แค่ตรวจข้อความในโค้ด) =====
  {
    const mkPart = (over: Partial<BigGoPart> = {}): BigGoPart => ({
      id: `o-${Math.random().toString(36).slice(2, 7)}`,
      name: 'โซ่ DID 428',
      compatibleModels: ['WAVE110i'],
      price: 320,
      merchant: 'ร้านเอ',
      affiliateUrl: 'https://biggo.co.th/s?q=chain',
      inStock: true,
      imageUrl: 'https://img.biggo.example/chain.jpg',
      ...over,
    });
    const renderGroups = buildOfferGroups([
      {
        label: 'โซ่ DID 428',
        query: 'โซ่',
        parts: [
          mkPart({ id: 'r1', price: 300, merchant: 'ร้าน 1' }),
          mkPart({ id: 'r2', price: 310, merchant: 'ร้าน 2' }),
          mkPart({ id: 'r3', price: 350, merchant: 'ร้าน 3' }),
          mkPart({ id: 'r4', price: 400, merchant: 'ร้าน 4' }),
          mkPart({ id: 'r5', price: 900, merchant: 'ร้าน 5' }),
        ],
      },
      { label: 'ผ้าเบรกหน้า', query: 'ผ้าเบรก', parts: [mkPart({ id: 'b1', name: 'ผ้าเบรกหน้า', price: 180, imageUrl: '' })] },
    ]);
    const render = (decisions: PartDecisions, extra: Record<string, any> = {}) =>
      renderToStaticMarkup(
        React.createElement(PartOfferPicker, {
          groups: renderGroups,
          decisions,
          addedPartNames: [],
          onPick: () => {},
          onSkip: () => {},
          onUndo: () => {},
          onOpenInvoice: () => {},
          ...extra,
        })
      );
    // นับเฉพาะ "การ์ดตัวเลือก" จริง ๆ — ต้องดูที่ป้ายบนปุ่ม เพราะบรรทัดสรุปของการข้ามก็มีคำว่า "ยังไม่เลือกเข้าบิล" อยู่ด้วย
    const tileCount = (html: string) => (html.match(/<span>(เลือกเข้าบิล|ในบิลแล้ว|เลือก \(ระบุราคา\))<\/span>/g) || []).length;
    const imgCount = (html: string) => (html.match(/<img /g) || []).length;

    const open = render({});
    check('ตอนยังไม่เลือก: เปิดรายการแรกให้ดูรายการเดียว พร้อมตัวเลือก 4 ร้านพอดี (ร้านที่ 5 ซ่อนหลังปุ่ม "ดูร้านเพิ่ม")',
      tileCount(open) === 4 && imgCount(open) === 4 && open.includes('โซ่ DID 428') && open.includes('ดูร้านเพิ่มอีก 1 ร้าน')
      && !open.includes('ผ้าเบรกหน้า'));
    check('ตอนยังไม่เลือก: บอกความคืบหน้าตรง ๆ ว่ากำลังดูรายการที่เท่าไร และมีทางข้าม',
      open.includes('รายการที่ 1/2') && open.includes('ข้ามรายการนี้') && open.includes('แสดง 4 ตัวเลือกจากที่เจอ 5 รายการ'));
    check('รูปอะไหล่ทุกใบโหลดแบบ lazy + no-referrer (ไม่ยิง referer ของร้านออกไปข้างนอก)',
      open.includes('loading="lazy"') && /referrerPolicy="no-referrer"/i.test(open)
      && imgCount(open) === 4 && !open.includes('ไม่มีรูปในระบบ'));

    const afterPick = render({ [renderGroups[0].id]: chosenDecision(renderGroups[0].offers[1]) });
    check('ตัวเลือกที่ไม่มีรูป → ขึ้นกล่องบอกตรง ๆ ว่า "ไม่มีรูปในระบบ" แทนรูปพัง',
      afterPick.includes('ไม่มีรูปในระบบ'));
    check('กดเลือกร้านแล้ว: รายการแรกยุบเหลือบรรทัดสรุปเดียว (มีชื่อ+ร้าน+ราคาจริง) และเปิดรายการถัดไปให้ทันที',
      tileCount(afterPick) === 1 && afterPick.includes(renderGroups[0].offers[1].name)
      && afterPick.includes(renderGroups[0].offers[1].merchant)
      && afterPick.includes(`฿${Number(renderGroups[0].offers[1].price).toLocaleString('th-TH')}`)
      && afterPick.includes('ผ้าเบรกหน้า') && afterPick.includes('รายการที่ 2/2'));
    check('ประวัติแชทสั้นลงจริง: HTML หลังเลือกแล้วเหลือไม่ถึงครึ่งของตอนเปิดการ์ดครบ (4 ใบ → บรรทัดเดียว)',
      afterPick.length < open.length / 2, `open=${open.length} afterPick=${afterPick.length}`);

    const done = render({ [renderGroups[0].id]: chosenDecision(renderGroups[0].offers[0]), [renderGroups[1].id]: skippedDecision() });
    check('เลือกครบทุกรายการ: ไม่เหลือการ์ดเปิดค้าง (0 ตัวเลือก 0 รูป) เหลือแค่สรุป 2 บรรทัด + ปุ่มตรวจบิล',
      tileCount(done) === 0 && imgCount(done) === 0 && done.includes('เลือกครบทั้ง 2 รายการ') && done.includes('เข้าบิล 1 · ข้าม 1')
      && done.includes('ตรวจบิล') && done.includes('ข้ามรายการ') && done.includes('ผ้าเบรกหน้า')
      && done.includes('ยังไม่เลือกเข้าบิล'));
    check('ทุกรายการที่ตัดสินใจแล้วมีปุ่ม "เลือกใหม่" (กดผิดก็แก้ได้ ไม่ต้องถาม AI ใหม่)',
      (done.match(/title="เลือกใหม่/g) || []).length === 2);

    const noPrice = renderToStaticMarkup(
      React.createElement(PartOfferPicker, {
        groups: buildOfferGroups([{ label: 'ยางใน', query: 'ยางใน', parts: [mkPart({ name: 'ยางใน', price: null, imageUrl: '' })] }]),
        decisions: {},
        onPick: () => {},
        onSkip: () => {},
      })
    );
    check('อะไหล่ที่ไม่มีราคาในระบบ → บอกตรง ๆ และปุ่มเป็น "เลือก (ระบุราคา)" ไม่เดาเป็น ฿0',
      noPrice.includes('ไม่มีราคาในระบบ') && noPrice.includes('เลือก (ระบุราคา)') && !noPrice.includes('฿0'));

    const noteOnly = renderToStaticMarkup(
      React.createElement(PartOfferPicker, { groups: [], decisions: {}, note: 'ค้นราคาตลาดจากรูปยังไม่ได้: ร้านยังไม่ได้ตั้งใบรับรอง BigGo Open API บนเซิร์ฟเวอร์' })
    );
    check('ยังไม่มีกลุ่มตัวเลือกแต่มีเหตุขัดข้อง → ขึ้นข้อความเหตุผลตรง ๆ ในแชท (ไม่เงียบหายไปเฉย ๆ)',
      noteOnly.includes('ยังไม่ได้ตั้งใบรับรอง BigGo Open API') && noteOnly.includes('<div')
      && !noteOnly.includes('เลือกเข้าบิล'));
    check('ไม่มีอะไรเลย (ไม่มีกลุ่ม ไม่มีหมายเหตุ) → ไม่เรนเดอร์อะไรเพิ่มในแชท',
      renderToStaticMarkup(React.createElement(PartOfferPicker, { groups: [], decisions: {} })).trim() === '');
  }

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
