// POST /api/ai/check — explicit low-cost Gemini connectivity probe; never includes shop/user data.
import { clientIp, json, rateLimitDetailed, type Handler } from '../../_shared';
import { testGeminiConnection } from '../../../src/lib/geminiProbe';

export const onRequestPost: Handler = async ({ request, env }) => {
  const rate = await rateLimitDetailed(env, `gemini-check:${clientIp(request)}`, 3, 60_000, true);
  if ('retryAfterSeconds' in rate) {
    return new Response(JSON.stringify({
      ok: false,
      code: 'rate_limited',
      message: 'ระบบจำกัดการทดสอบชั่วคราว — คำขอนี้ยังไม่ได้เรียก Gemini',
      nextStep: `ลองทดสอบใหม่ได้ใน ${rate.retryAfterSeconds} วินาที`,
      retryAfterSeconds: rate.retryAfterSeconds,
      diagnosticOnly: true,
      runtime: 'cloudflare-pages-functions',
    }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': String(rate.retryAfterSeconds),
      },
    });
  }
  if (!rate.allowed) {
    return json({
      ok: false,
      code: 'rate_limit_unavailable',
      message: 'ตรวจสอบขีดจำกัดการทดสอบไม่ได้ จึงยังไม่ส่งคำขอไป Gemini',
      nextStep: 'ลองใหม่ภายหลัง; หากยังเกิดซ้ำให้ตรวจสถานะ D1 ของ Cloudflare',
      diagnosticOnly: true,
      runtime: 'cloudflare-pages-functions',
    }, 503);
  }

  const result = await testGeminiConnection(env.GEMINI_API_KEY);
  return json({ ...result, runtime: 'cloudflare-pages-functions' });
};
