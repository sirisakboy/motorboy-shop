// POST /api/ai/check — explicit low-cost Gemini connectivity probe; never includes shop/user data.
import { clientIp, json, rateLimit, type Handler } from '../../_shared';
import { testGeminiConnection } from '../../../src/lib/geminiProbe';

export const onRequestPost: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `gemini-check:${clientIp(request)}`, 3, 60_000))) {
    return json({
      ok: false,
      code: 'rate_limited',
      message: 'ทดสอบ Gemini ถี่เกินไป กรุณารอสักครู่แล้วลองอีกครั้ง',
      diagnosticOnly: true,
      runtime: 'cloudflare-pages-functions',
    }, 429);
  }

  const result = await testGeminiConnection(env.GEMINI_API_KEY);
  return json({ ...result, runtime: 'cloudflare-pages-functions' });
};
