// POST /api/voice-note/transcribe — ถอดเสียงด้วย Gemini แล้ว Workers AI Whisper (mirror สัญญาของฝั่ง Express)
// client (voiceNoteService.ts) ส่ง: { audioBase64: <raw base64>, mimeType: 'audio/webm'|..., provider }
// ตอบ: { text, provider: 'gemini'|'workers-ai', model } — ถ้าทุกชั้นล้ม: 502 พร้อมข้อความทางเลือกให้พิมพ์แทน
// คีย์: ใช้คีย์ที่ร้านใส่ไว้ในเมนูตั้งค่า (หัวขอ x-gemini-key) ก่อน แล้วค่อยคีย์ GEMINI_API_KEY ของเซิร์ฟเวอร์
import { json, readJson, clientIp, rateLimit, bumpQuota, resolveGeminiKey, geminiAuthHeaders, type Handler } from '../../_shared';
// โมเดลถอดเสียงสายฟรีลองเรียงอัตโนมัติ — ที่เดียวกับ server.ts และหน้าตั้งค่า
import { modelCascadeFor, GEMINI_PER_MODEL_TIMEOUT_MS, attemptBudget } from '../../../src/lib/aiModelCatalog';
// สมองกลางงานเสียง: ชื่อโมเดล whisper + เพดานขนาด + อายุแคช (ตัวเดียวกับที่เทสต์ออฟไลน์ล็อกไว้)
import {
  WHISPER_MODEL, WHISPER_MAX_RAW_BYTES, TRANSCRIBE_MAX_RAW_BYTES,
  TRANSCRIBE_CACHE_TTL_MS, TRANSCRIBE_CACHE_MAX, whisperFitsLimit,
} from '../../../src/lib/voiceEngine';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// แคชผลถอดเสียงลายเซ็นเสียงเดียวกัน 10 นาที — กดซ้ำ/ลองใหม่ไม่เผาโควต้า (Gemini tokens / Workers AI neurons) ซ้ำ
const transcribeCache = new Map<string, { text: string; provider: string; model: string; at: number }>();
async function audioCacheKey(b64: string, model: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${model}:${b64.length}:${b64.slice(0, 4096)}:${b64.slice(-4096)}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function cachePut(key: string, val: { text: string; provider: string; model: string }) {
  if (transcribeCache.size >= TRANSCRIBE_CACHE_MAX) transcribeCache.delete(transcribeCache.keys().next().value);
  transcribeCache.set(key, { ...val, at: Date.now() });
}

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
  // ปัดขึ้นเสมอ: กันเคสตกช่องว่างตรงเพดาน (เช่น b64 20,000,001 ตัว = 15,000,000.75 ไบต์ ต้องโดน 413)
  const rawBytes = Math.ceil((audioB64.length * 3) / 4);
  if (rawBytes > TRANSCRIBE_MAX_RAW_BYTES) return json({ error: 'คลิปเสียงใหญ่เกินไป (จำกัด ~15MB) อัดสั้นลงหรือแบ่งท่อนจ้า' }, 413);
  if (!/^audio\//.test(mime)) mime = 'audio/webm';

  // ---------- ชั้น 1: Gemini (คีย์เครื่องร้าน -> คีย์เซิร์ฟเวอร์) ----------
  const gemini = resolveGeminiKey(env, request);
  const tried: string[] = [];
  if (!gemini.key) {
    tried.push('gemini (ไม่มีคีย์)');
  }

  // แคสเคดโมเดลถอดเสียงสายฟรี: ตัวที่เซิร์ฟเวอร์ชอบก่อน แล้วตามด้วยแคตตาล็อก (โควต้าตัวไหนหมดขึ้นตัวถัดไปเอง)
  const models = gemini.key ? modelCascadeFor('transcribe', undefined, env.GEMINI_TRANSCRIBE_MODEL || '') : [];
  let lastErr = gemini.key ? '' : 'ไม่มีคีย์ Gemini — ข้ามไปชั้น Workers AI';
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
  if (gemini.key) tried.push(`gemini (${models.length} โมเดล)`);
  // ห้าม log ตัวคีย์ — บอกแค่ว่าคีย์มาจากไหน
  if (gemini.key) console.warn(`[VoiceNote] Gemini failed (key from ${gemini.source}):`, lastErr);

  // ---------- ชั้น 2: Workers AI whisper (ไม่ต้องมีคีย์ Gemini — โควต้า Neurons ฟรีรายวัน) ----------
  // ทำไม whisper-large-v3-turbo: รองรับภาษาไทย (ตระกูล turbo ถูกกว่า/เร็วกว่า large-v3 เต็ม)
  // และที่สำคัญ: ไม่เผา Gemini tokens เลย — ตรงโจทย์ลูกพี่ "ประหยัดโทเค่นและเวลา ไม่ต้องผ่านโมเดลแชท 100%"
  if (env.AI && whisperFitsLimit(rawBytes)) {
    const ck = await audioCacheKey(audioB64, WHISPER_MODEL);
    const hit = transcribeCache.get(ck);
    if (hit && Date.now() - hit.at < TRANSCRIBE_CACHE_TTL_MS) {
      return json({ text: hit.text, provider: hit.provider, model: hit.model, cached: true });
    }
    try {
      // รูปแบบอินพุตลอง 2 แบบแบบล้มแล้วลุก: base64 string (เบาต่อ isolate แผนฟรี CPU 10ms)
      // แล้วค่อย bytes array (รูปแบบในตัวอย่างเอกสาร CF) — ทั้งคู่อยู่ใต้เพดาน WHISPER_MAX_RAW_BYTES
      let out: any = null;
      try {
        out = await env.AI.run(WHISPER_MODEL, { audio: audioB64 });
      } catch (e1: any) {
        lastErr = `whisper base64: ${e1?.message || e1}`;
        out = await env.AI.run(WHISPER_MODEL, { audio: Array.from(Uint8Array.from(atob(audioB64), (c) => c.charCodeAt(0))) });
      }
      const text = String(out?.text || '').trim();
      if (text) {
        cachePut(ck, { text, provider: 'workers-ai', model: WHISPER_MODEL });
        waitUntil(bumpQuota(env, 'transcribe'));
        return json({ text, provider: 'workers-ai', model: WHISPER_MODEL });
      }
      lastErr = 'whisper ตอบกลับว่างเปล่า';
    } catch (err: any) {
      lastErr = err?.message || String(err);
    }
    tried.push('workers-ai whisper');
  } else if (env.AI) {
    tried.push(`whisper ข้าม (เสียง ${rawBytes} ไบต์ เกินเพดาน ${WHISPER_MAX_RAW_BYTES})`);
  } else {
    tried.push('whisper (ไม่มี binding AI)');
  }

  // ---------- จบทุกชั้น: บอกตรง ๆ ว่าลองอะไรไปบ้าง (ไม่พังเงียบ) ----------
  console.warn(`[VoiceNote] ทุกชั้นถอดเสียงล้มเหลว:`, tried.join(' · '), '| last:', lastErr);
  return json({
    error: 'ถอดเสียงไม่สำเร็จทุกทาง (ลองแล้ว: ' + tried.join(' · ') + ') — ใส่คีย์ Gemini ที่เมนูตั้งค่า > เชื่อมต่อ AI หรืออัดสั้นลง/พูดชัดขึ้น หรือใช้การพิมพ์แทนจ้า',
    reason: 'all_layers_failed',
    tried,
    lastError: lastErr,
  }, 502);
};
