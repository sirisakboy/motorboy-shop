/**
 * ไคลเอนต์ BigGo Open API "ฉบับทางการ" — ใช้ร่วมกันได้ทั้ง Node (Express) / Cloudflare Workers / เทสต์
 *
 * สเปกถอดจากไคลเอนต์ทางการ `biggo-api` (Funmula-Corp · npm biggo-api@0.5.2 · ใบรับรองออกที่ account.biggo.com):
 *  - ขอโทเคน:  POST {authDomain}/auth/v1/token
 *              header  Authorization: Basic base64(client_id:client_secret)
 *              body    urlencoded  grant_type=client_credentials
 *              ตอบ     { access_token, token_type, expires_in }
 *  - เรียก API: {apiDomain}/api/v1/...  header Authorization: Bearer <access_token>
 *  - อัปโหลดรูป:   POST /api/v1/spa/imagesearch/image        (multipart ฟิลด์ "image") → image_id
 *  - ค้นสินค้าจากรูป: POST /api/v1/search/similar_image       body { image_id, v:4, type, is_orientation, offline_filter }
 *                  ตอบ v4: { total, promo, list: สินค้า[] }  (v3: { data: สินค้า[] })
 *  - ประวัติราคา:  POST /api/v1/spa/product/history          body { days, history_id }
 *
 * ความปลอดภัย: client_secret อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น (env: BIGGO_CLIENT_ID / BIGGO_CLIENT_SECRET)
 * เบราว์เซอร์ไม่เคยเห็น — เรียกผ่าน /api/parts/biggo/* ของร้านเอง
 *
 * ไฟล์นี้ไม่มี import ใด ๆ (กติกาเดียวกับ offlineIsanAi) เพื่อให้รันได้ทั้ง Node และ Workers
 */

export const BIGGO_DEFAULT_DOMAIN = 'https://api.biggo.com';

export interface BigGoCredentials {
  clientId: string;
  clientSecret: string;
  apiDomain?: string;
  authDomain?: string;
}

/** สินค้าในตลาด BigGo แบบปรับเป็นภาษากลางแล้ว — พอสำหรับเรนเดอร์การ์ดในแอป */
export interface BigGoMarketPart {
  provider: string;
  id: string;
  index: string;
  title: string;
  price: number;
  originalPrice: number;
  currency: string;
  symbol: string;
  image: string;
  store: string;
  location: string;
  url: string;
  historyId: string;
  discounts: string[];
  isAd: boolean;
  isOffline: boolean;
}

export interface BigGoPriceStats {
  days: number;
  min: number;
  max: number;
  last: number;
  upTimes: number;
  downTimes: number;
  points: Array<{ x: number; y: number }>;
}

export class BigGoApiError extends Error {
  reason: 'not_configured' | 'auth' | 'upstream' | 'bad_response';
  constructor(reason: BigGoApiError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

// แคชโทเคนต่อ isolate/process — Workers แยก isolate ต่อคำขออยู่แล้วจึงไม่รั่วข้ามร้าน
let tokenCache: { token: string; expiresAt: number } | null = null;

/** ล้างแคชโทเคน (ใช้ตอนเทสต์ หรืออยากบังคับขอโทเคนใหม่ทันทีหลังเปลี่ยนใบรับรอง) */
export function biggoResetTokenCache(): void {
  tokenCache = null;
}

export function biggoConfigured(c: Partial<BigGoCredentials> | undefined): c is BigGoCredentials {
  return Boolean(c && c.clientId && c.clientSecret);
}

function domains(c: BigGoCredentials) {
  const api = (c.apiDomain || BIGGO_DEFAULT_DOMAIN).replace(/\/+$/, '');
  const auth = (c.authDomain || c.apiDomain || BIGGO_DEFAULT_DOMAIN).replace(/\/+$/, '');
  return { api, auth };
}

/** ขอ/ต่ออายุโทเคนแบบ client_credentials (แคชจนกว่าจะหมดอายุ ลบ 60 วิกันชน) */
export async function biggoGetToken(c: BigGoCredentials): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now() / 1000) return tokenCache.token;
  const { auth } = domains(c);
  const basic = typeof btoa === 'function'
    ? btoa(`${c.clientId}:${c.clientSecret}`)
    : Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64');
  let res: Response;
  try {
    res = await fetch(`${auth}/auth/v1/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
  } catch (err) {
    throw new BigGoApiError('upstream', `ต่อใบรับรอง BigGo ไม่สำเร็จ (เครือข่าย): ${String(err)}`);
  }
  if (res.status === 401 || res.status === 403) {
    tokenCache = null;
    throw new BigGoApiError('auth', 'ใบรับรอง BigGo ถูกปฏิเสธ (401/403) — ตรวจ client_id/client_secret หรือกดอัปเดตใบรับรองแล้วตั้งใหม่');
  }
  if (!res.ok) {
    throw new BigGoApiError('auth', `ขอโทเคน BigGo ผิดพลาด HTTP ${res.status}`);
  }
  const body = (await res.json()) as any;
  if (!body || typeof body.access_token !== 'string') {
    throw new BigGoApiError('bad_response', 'เซิร์ฟเวอร์ใบรับรอง BigGo ตอบผิดรูปแบบ (ไม่มี access_token)');
  }
  const expiresIn = Number(body.expires_in) || 3600;
  tokenCache = { token: body.access_token, expiresAt: Date.now() / 1000 + Math.max(60, expiresIn - 60) };
  return tokenCache.token;
}

async function apiPost(c: BigGoCredentials, path: string, init: { body: BodyInit; headers?: Record<string, string> }): Promise<any> {
  const token = await biggoGetToken(c);
  const { api } = domains(c);
  let res: Response;
  try {
    res = await fetch(`${api}/api/v1/${path.replace(/^\/+/, '')}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
      body: init.body,
    });
  } catch (err) {
    throw new BigGoApiError('upstream', `เรียก BigGo API ไม่สำเร็จ (เครือข่าย): ${String(err)}`);
  }
  if (res.status === 401 || res.status === 403) {
    tokenCache = null; // โทเคนอาจหมดอายุ/ถูกเพิกถอน → บังคับขอใหม่ครั้งหน้า
    throw new BigGoApiError('auth', `BigGo ปฏิเสธโทเคน HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new BigGoApiError('upstream', `BigGo API ตอบ HTTP ${res.status} ที่ /${path}`);
  }
  return res.json();
}

/** อัปโหลดรูปอะไหล่ → ได้ image_id สำหรับค้นต่อ (multipart ฟิลด์ "image" ตามไคลเอนต์ทางการ) */
export async function biggoUploadImage(c: BigGoCredentials, bytes: Uint8Array, mime: string, fileName = 'part.jpg'): Promise<string> {
  const fd = new FormData();
  fd.append('image', new Blob([bytes as unknown as BlobPart], { type: mime || 'image/jpeg' }), fileName);
  const body = await apiPost(c, 'spa/imagesearch/image', { body: fd });
  const imageId = body?.image_id ?? body?.result?.image_id ?? body?.data?.image_id ?? body?.id;
  if (typeof imageId !== 'string' || !imageId) {
    throw new BigGoApiError('bad_response', 'อัปโหลดรูปขึ้น BigGo แล้วไม่ได้ image_id');
  }
  return imageId;
}

const BIGGO_IMAGE_FIELDS = [
  'origimage', 'image', 'original_image', 'originalImage', 'image_url', 'imageUrl',
  'img_url', 'imgUrl', 'thumbnail_url', 'thumbnailUrl', 'thumbnail', 'thumb', 'img', 'images',
];
const NESTED_IMAGE_FIELDS = ['url', 'src', 'original', 'origimage', 'image', 'large', 'medium', 'thumbnail', 'thumb'];

/** Accept only web image URLs; BigGo/CDN responses can use HTTP or protocol-relative links. */
function normalizeBigGoImageUrl(value: unknown, depth = 0): string {
  if (depth > 4) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    const upgraded = trimmed.startsWith('//')
      ? `https:${trimmed}`
      : /^http:\/\//i.test(trimmed)
        ? trimmed.replace(/^http:\/\//i, 'https://')
        : trimmed;
    if (!/^https:\/\//i.test(upgraded)) return '';
    try {
      const parsed = new URL(upgraded);
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) return '';
      return parsed.href;
    } catch {
      return '';
    }
  }
  if (Array.isArray(value)) {
    for (const candidate of value) {
      const url = normalizeBigGoImageUrl(candidate, depth + 1);
      if (url) return url;
    }
    return '';
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of NESTED_IMAGE_FIELDS) {
      if (record[key] === undefined) continue;
      const url = normalizeBigGoImageUrl(record[key], depth + 1);
      if (url) return url;
    }
  }
  return '';
}

function biggoProductImage(raw: Record<string, unknown>): string {
  for (const field of BIGGO_IMAGE_FIELDS) {
    if (raw[field] === undefined || raw[field] === null) continue;
    const image = normalizeBigGoImageUrl(raw[field]);
    if (image) return image;
  }
  return '';
}

/** แปลงสินค้าดิบ (struct ของ BigGo) → การ์ดภาษากลาง · ข้ามรายการที่ไม่มีราคา/รูป/ชื่อ */
export function normalizeBigGoProduct(raw: any): BigGoMarketPart | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || '').trim();
  const price = Number(raw.price);
  const image = biggoProductImage(raw as Record<string, unknown>);
  if (!title || !Number.isFinite(price) || price <= 0 || !image) return null;
  return {
    provider: String(raw.provide || 'biggo'),
    id: String(raw.id || ''),
    index: String(raw.index || ''),
    title,
    price,
    originalPrice: Number(raw.original_price) || price,
    currency: String(raw.currency || 'THB'),
    symbol: String(raw.symbol || '฿'),
    image,
    store: String(raw.username || raw.provide || 'ร้านค้าใน BigGo'),
    location: String(raw.location || ''),
    url: String(raw.purl || raw.url || ''),
    historyId: String(raw.history_id || ''),
    discounts: Array.isArray(raw.discount) ? raw.discount.map((d: any) => String(d)).slice(0, 3) : [],
    isAd: Boolean(raw.isAD),
    isOffline: Boolean(raw.isOffline),
  };
}

export interface BigGoSearchOptions {
  /** หมวดค้นรูป — ค่าทางการที่ไคลเอนต์บังคับให้มี (ตั้งผ่าน env BIGGO_SEARCH_TYPE ได้) */
  type?: string;
  region?: string;
  limit?: number;
}

/** ค้นสินค้าคล้ายรูปถ่าย (v4 = ได้รายชื่อสินค้าพร้อมรูป/ราคา/ร้านในตัว) */
export async function biggoSearchByImage(
  c: BigGoCredentials,
  bytes: Uint8Array,
  mime: string,
  opts: BigGoSearchOptions = {}
): Promise<BigGoMarketPart[]> {
  const imageId = await biggoUploadImage(c, bytes, mime);
  const body = await apiPost(c, 'search/similar_image', {
    body: JSON.stringify({
      image_id: imageId,
      v: 4,
      type: opts.type || 'all',
      is_orientation: false,
      offline_filter: false,
      ...(opts.region ? { region: opts.region } : {}),
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  const list: any[] = Array.isArray(body?.list) ? body.list : Array.isArray(body?.data) ? body.data : [];
  const parts = list.map(normalizeBigGoProduct).filter((p): p is BigGoMarketPart => p !== null);
  const limit = opts.limit && opts.limit > 0 ? opts.limit : 24;
  // ลำดับชั้น: (1) ของจริงพร้อมขายก่อน → (2) โฆษณา → (3) ของหมด/ออฟไลน์ · ในชั้นเดียวกันเรียงถูกสุดก่อน
  const rank = (p: BigGoMarketPart) => (p.isOffline ? 2 : p.isAd ? 1 : 0);
  return parts
    .sort((a, b) => rank(a) - rank(b) || a.price - b.price)
    .slice(0, limit);
}

/** ประวัติราคาของสินค้า (history_id จากผลการค้น) → สถิติสำหรับเตือนช่างว่า "ราคานี้ถูก/แพงผิดปกติ" */
export async function biggoPriceHistory(c: BigGoCredentials, historyId: string, days = 90): Promise<BigGoPriceStats> {
  if (!historyId) throw new BigGoApiError('bad_response', 'ไม่มี history_id ของสินค้านี้');
  const body = await apiPost(c, 'spa/product/history', {
    body: JSON.stringify({ days, history_id: historyId }),
    headers: { 'Content-Type': 'application/json' },
  });
  const stats = body?.statistics || {};
  const period = stats[`days${days}`] || stats.days90 || stats.days365 || stats.days30 || {};
  const rawPoints: any[] = Array.isArray(body?.price) ? body.price : Array.isArray(body?.history) ? body.history : [];
  const points = rawPoints
    .map((p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 }))
    .filter((p) => p.y > 0)
    .slice(-120);
  const values = points.map((p) => p.y);
  return {
    days,
    min: Number(period.min_price) || (values.length ? Math.min(...values) : 0),
    max: Number(period.max_price) || (values.length ? Math.max(...values) : 0),
    last: values.length ? values[values.length - 1] : 0,
    upTimes: Number(period.up_times) || 0,
    downTimes: Number(period.down_times) || 0,
    points,
  };
}

/** base64 → Uint8Array (ใช้ทั้งฝั่ง Workers และ Node) */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s/g, '');
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(clean, 'base64'));
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
