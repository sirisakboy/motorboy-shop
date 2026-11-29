// POST /api/parts/biggo/search — ค้นราคาตลาดจากรูปถ่ายอะไหล่ ผ่าน BigGo Open API ใบรับรองทางการ
// body: { image: base64 (มี/ไม่มี data: prefix ก็ได้), mime?, limit? }
// ตอบ 200: { ok: true, source: 'biggo', items: BigGoMarketPart[], cachedAt }
// ตอบ 4xx/5xx: { ok: false, reason: 'not_configured'|'auth'|'too_large'|'bad_image'|'upstream'|..., message }
//
// ความปลอดภัย: client_id/client_secret อ่านจาก Secret ฝั่งเซิร์ฟเวอร์เท่านั้น (npm run cf:secret:biggo)
// — ไม่มีการส่งต่อให้เบราว์เซอร์ และล็อก/ตอบกลับไม่เคยมี secret
import { json, readJson, type Handler } from '../../../_shared';
import { cacheGet, cacheSet } from '../../../_fiche';
import {
  base64ToBytes,
  biggoConfigured,
  biggoSearchByImage,
  BigGoApiError,
} from '../../../../src/lib/biggoOpenApi';

const MAX_IMAGE_BYTES = 2_000_000; // ~2 MB หลังถอด base64 — รูปถ่ายมือถือบีบจากหน้าแอปเหลือไม่เกินนี้
const RESULT_TTL_MS = 10 * 60_000; // แคชผลค้น 10 นาที ต่อรูปเดียวกัน (ประหยัดโควตาใบรับรอง)

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const onRequestPost: Handler = async ({ request, env }) => {
  const creds = {
    clientId: String(env?.BIGGO_CLIENT_ID || ''),
    clientSecret: String(env?.BIGGO_CLIENT_SECRET || ''),
    apiDomain: env?.BIGGO_API_DOMAIN ? String(env.BIGGO_API_DOMAIN) : undefined,
    authDomain: env?.BIGGO_AUTH_DOMAIN ? String(env.BIGGO_AUTH_DOMAIN) : undefined,
  };
  if (!biggoConfigured(creds)) {
    return json(
      {
        ok: false,
        reason: 'not_configured',
        message:
          'ยังไม่ตั้งใบรับรอง BigGo บนเซิร์ฟเวอร์ — รัน npm run cf:secret:biggo (หรือนpx wrangler pages secret put BIGGO_CLIENT_ID / BIGGO_CLIENT_SECRET --project-name motorboy-shop) แล้ว deploy ใหม่หนึ่งรอบ',
      },
      503
    );
  }

  let payload: any;
  try {
    payload = await readJson(request);
  } catch {
    return json({ ok: false, reason: 'bad_request', message: 'body ไม่ใช่ JSON ที่อ่านได้' }, 400);
  }
  const raw = String(payload?.image || '');
  const base64 = raw.replace(/^data:[^;]+;base64,/, '');
  if (!base64 || base64.length < 64) {
    return json({ ok: false, reason: 'bad_image', message: 'ไม่มีรูปอะไหล่ส่งมาค้น' }, 400);
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    return json({ ok: false, reason: 'bad_image', message: 'รูปที่ส่งมาไม่ใช่ base64 ที่ถอดได้' }, 400);
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return json({ ok: false, reason: 'too_large', message: 'รูปใหญ่เกิน 2 MB — ถ่ายใหม่ให้ใกล้ชิ้นงานขึ้นจ้า' }, 413);
  }
  const mime = String(payload?.mime || 'image/jpeg');
  const limit = Math.min(Math.max(Number(payload?.limit) || 24, 1), 40);
  const searchType = env?.BIGGO_SEARCH_TYPE ? String(env.BIGGO_SEARCH_TYPE) : undefined;

  // แคชด้วยลายนิ้วมือของรูป — ถ่ายซ้ำใบเดิมไม่เผาโควตา API
  let key = '';
  try {
    key = `biggo:search:${await sha256Hex(bytes)}:${limit}`;
  } catch {
    key = '';
  }
  if (key) {
    const cached = cacheGet(key, RESULT_TTL_MS);
    if (cached && Array.isArray(cached.items)) return json({ ...cached, cached: true });
  }

  try {
    const items = await biggoSearchByImage(creds, bytes, mime, { limit, type: searchType });
    const out = { ok: true, source: 'biggo', items, cachedAt: Date.now() };
    if (key) cacheSet(key, out);
    return json(out);
  } catch (err) {
    if (err instanceof BigGoApiError) {
      const status = err.reason === 'auth' ? 502 : err.reason === 'bad_response' ? 502 : 503;
      return json({ ok: false, reason: err.reason, message: err.message }, status);
    }
    return json({ ok: false, reason: 'upstream', message: `ค้น BigGo ไม่ได้: ${String(err)}` }, 503);
  }
};
