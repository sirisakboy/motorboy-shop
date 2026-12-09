// GET /api/voice-note/status — สถานะ provider ถอดเสียง (Gemini และ Workers AI Whisper)
// voice-note/transcribe มี Whisper path เฉพาะแยกจาก cascade model ทั่วไป
// คีย์: นับคีย์จากเครื่องร้าน (x-gemini-key) ก่อน แล้วค่อย secret ของเซิร์ฟเวอร์ — เหมือน /api/chat
import { json, resolveGeminiKey, type Handler } from '../../_shared';
import { modelCascadeFor } from '../../../src/lib/aiModelCatalog';

export const onRequestGet: Handler = async ({ env, request }) => {
  const gemini = resolveGeminiKey(env, request);
  const whisperReady = Boolean(env.AI);
  return json({
    primary: 'gemini',
    geminiReady: Boolean(gemini.key),
    whisperReady,
    // The live Android/WebView speech path is Workers AI-only; it does not call on-device speech providers.
    cloudSpeechReady: whisperReady,
    cloudSpeechNote: whisperReady
      ? undefined
      : 'โหมดคุยเสียง Android ใช้ Cloudflare Workers AI Whisper — ยังไม่เปิด binding จึงคุยด้วยไมค์ไม่ได้ใน APK แม้จะมีคีย์ Gemini',
    geminiKeySource: gemini.source || undefined,
    // แคสเคด Gemini; route ถอดเสียงจะลอง Workers AI Whisper ต่อเมื่อมี binding
    models: modelCascadeFor('transcribe', undefined, env.GEMINI_TRANSCRIBE_MODEL || ''),
    note: gemini.key || whisperReady
      ? undefined
      : 'ยังไม่มี provider ถอดเสียงบนเซิร์ฟเวอร์ — พิมพ์โน้ตเองได้ หรือใส่คีย์ที่ ตั้งค่า > เชื่อมต่อ AI / รัน npm run cf:secret:gemini',
  });
};
