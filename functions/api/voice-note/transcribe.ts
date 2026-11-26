// POST /api/voice-note/transcribe — ถอดเสียงเป็นข้อความด้วย Gemini (mirror สัญญาของฝั่ง Express)
// client (voiceNoteService.ts) ส่ง: { audioBase64: <raw base64>, mimeType: 'audio/webm'|..., provider }
// ตอบ: { text, provider: 'gemini', model } — พัง/ไม่มีคีย์: 502 พร้อมข้อความเดียวกับฝั่ง Express
import { json, readJson, clientIp, rateLimit, bumpQuota, type Handler } from '../../_shared';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_B64_CHARS = 20_000_000; // ~15MB ดิบ

export const onRequestPost: Handler = async ({ request, env, waitUntil }) => {
  if (!(await rateLimit(env, `transcribe:${clientIp(request)}`, 10, 600_000))) {
    return json({ error: 'ถอดเสียงถี่เกินไป (10 ครั้ง/10 นาที) รอสักครู่จ้า' }, 429);
  }

  const body = await readJson(request);

  // รับทั้ง raw base64 + mimeType แยก (ตาม client จริง) และ data URL เต็มรูป (กันเรียกจากที่อื่น)
  let audioB64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
  let mime = typeof body.mimeType === 'string' ? body.mimeType : '';
  if (!audioB64 && typeof body.audio === 'string') {
    const m = body.audio.match(/^data:([a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (m) { mime = m[1]; audioB64 = m[2]; }
  }
  if (!audioB64) return json({ error: 'ไม่พบข้อมูลเสียงที่ส่งมาจ้า' }, 400);
  if (audioB64.length > MAX_B64_CHARS) return json({ error: 'คลิปเสียงใหญ่เกินไป (จำกัด ~15MB) อัดสั้นลงหรือแบ่งท่อนจ้า' }, 413);
  if (!/^audio\//.test(mime)) mime = 'audio/webm';

  if (!env.GEMINI_API_KEY) {
    return json({ error: 'ถอดเสียงด้วย Gemini ไม่สำเร็จ ตรวจสอบการเชื่อมต่อหรือใช้การพิมพ์แทนจ้า' }, 502);
  }

  const model = env.GEMINI_TRANSCRIBE_MODEL || 'gemini-2.5-flash';
  try {
    const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType: mime, data: audioB64 } },
            { text: 'ถอดเสียงพูดในคลิปนี้เป็นข้อความภาษาไทย (ถ้าเป็นภาษาอีสานให้ถอดเป็นภาษาอีสานตามต้นเสียง) ถอดเฉพาะคำพูด ห้ามเติมความเห็น ห้ามแปล ให้ใช้ตัวสะกดแบบช่างซ่อมมอเตอร์ไซค์ (ชื่ออะไหล่/รุ่นรถทับศัพท์ตามที่ใช้พูดจริง) ตอบเป็นข้อความล้วน' },
          ],
        }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 1024 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data: any = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || [])
      .filter((p: any) => p?.thought !== true && typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('')
      .trim();
    if (!text) throw new Error('empty transcription');
    waitUntil(bumpQuota(env, 'transcribe'));
    return json({ text, provider: 'gemini', model });
  } catch (err: any) {
    console.warn('[VoiceNote] Gemini failed:', err?.message || err);
    return json({ error: 'ถอดเสียงด้วย Gemini ไม่สำเร็จ ตรวจสอบการเชื่อมต่อหรือใช้การพิมพ์แทนจ้า' }, 502);
  }
};
