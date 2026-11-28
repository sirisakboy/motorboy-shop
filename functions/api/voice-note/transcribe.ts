// POST /api/voice-note/transcribe — ถอดเสียงเป็นข้อความด้วย Gemini (mirror สัญญาของฝั่ง Express)
// client (voiceNoteService.ts) ส่ง: { audioBase64: <raw base64>, mimeType: 'audio/webm'|..., provider }
// ตอบ: { text, provider: 'gemini', model } — พัง/ไม่มีคีย์: 502 พร้อมข้อความเดียวกับฝั่ง Express
// คีย์: ใช้คีย์ที่ร้านใส่ไว้ในเมนูตั้งค่า (หัวขอ x-gemini-key) ก่อน แล้วค่อยคีย์ GEMINI_API_KEY ของเซิร์ฟเวอร์
import { json, readJson, clientIp, rateLimit, bumpQuota, resolveGeminiKey, geminiAuthHeaders, type Handler } from '../../_shared';
// โมเดลถอดเสียงสายฟรีลองเรียงอัตโนมัติ — ที่เดียวกับ server.ts และหน้าตั้งค่า
import { modelCascadeFor, GEMINI_PER_MODEL_TIMEOUT_MS, attemptBudget } from '../../../src/lib/aiModelCatalog';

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

  // ลำดับคีย์: เครื่องร้าน -> เซิร์ฟเวอร์ -> ไม่มี (ตอบ 502 ตรงๆ ไม่เดาข้อความถอดเสียงเอง)
  const gemini = resolveGeminiKey(env, request);
  if (!gemini.key) {
    return json({ error: 'ถอดเสียงด้วย Gemini ไม่สำเร็จ — ใส่คีย์ Gemini ที่เมนูตั้งค่า > เชื่อมต่อ AI แล้วลองใหม่ หรือใช้การพิมพ์แทนจ้า' }, 502);
  }

  // แคสเคดโมเดลถอดเสียงสายฟรี: ตัวที่เซิร์ฟเวอร์ชอบก่อน แล้วตามด้วยแคตตาล็อก (โควต้าตัวไหนหมดขึ้นตัวถัดไปเอง)
  const models = modelCascadeFor('transcribe', undefined, env.GEMINI_TRANSCRIBE_MODEL || '');
  let lastErr = '';
  // แผนแคสเคด v2 ต้องคลุมสายถอดเสียงด้วย (เดิมสายนี้ไม่มีเพดานเวลาเลย — เน็ตค้างคือคำขอค้าง)
  const startedAt = Date.now();
  for (const model of models) {
    const budget = attemptBudget(startedAt, GEMINI_PER_MODEL_TIMEOUT_MS);
    if (!budget) {
      lastErr = `หมดงบเวลารวมของสายถอดเสียง (${GEMINI_PER_MODEL_TIMEOUT_MS}ms/โมเดล)`;
      break;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), budget);
    try {
      // คีย์แนบทางหัวขอเท่านั้น (ไม่ใส่ใน URL) — คีย์มาจากเครื่องช่าง ยิ่งต้องไม่ให้ค้างใน log
      const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: geminiAuthHeaders(gemini.key),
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
      clearTimeout(timer);
      if (!res.ok) {
        lastErr = `Gemini HTTP ${res.status}`;
        // คีย์ถูกปฏิเสธ (400/401/403) หรือโควต้าฟรีหมด (429): ยิงโมเดลที่เหลือก็แพ้เหมือนกัน
        // เดิมสายนี้ continue ครบทุกโมเดล = เสียเวลาและเผาโควต้าฟรีเปล่าๆ
        if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429) {
          console.warn(`[VoiceNote] คีย์/โควต้าถูกปฏิเสธ (${res.status}) — หยุดลองโมเดลที่เหลือ`);
          break;
        }
        continue; // โมเดลนี้ไม่รองรับงานถอดเสียง — ลองตัวถัดไปในสายฟรี
      }
      const data: any = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts || [])
        .filter((p: any) => p?.thought !== true && typeof p?.text === 'string')
        .map((p: any) => p.text)
        .join('')
        .trim();
      if (!text) {
        lastErr = 'empty transcription';
        continue;
      }
      waitUntil(bumpQuota(env, 'transcribe'));
      return json({ text, provider: 'gemini', model });
    } catch (err: any) {
      clearTimeout(timer);
      lastErr = err?.message || String(err);
    }
  }
  // ห้าม log ตัวคีย์ — บอกแค่ว่าคีย์มาจากไหน
  console.warn(`[VoiceNote] Gemini failed (key from ${gemini.source}):`, lastErr);
  return json({ error: 'ถอดเสียงด้วย Gemini ไม่สำเร็จ ตรวจสอบการเชื่อมต่อหรือใช้การพิมพ์แทนจ้า' }, 502);
};
