// GET /api/voice-note/status — สถานะ provider ถอดเสียง (หน้าสมุดโน๊ตโชว์สถานะ Gemini)
// ถอดเสียงใช้แคสเคดฟรีของ Gemini (Workers AI แผนฟรีไม่มีสาย speech-to-text ที่ตรวจจริงแล้ว)
// คีย์: นับคีย์จากเครื่องร้าน (x-gemini-key) ก่อน แล้วค่อย secret ของเซิร์ฟเวอร์ — เหมือน /api/chat
import { json, resolveGeminiKey, type Handler } from '../../_shared';
import { modelCascadeFor } from '../../../src/lib/aiModelCatalog';

export const onRequestGet: Handler = async ({ env, request }) => {
  const gemini = resolveGeminiKey(env, request);
  return json({
    primary: 'gemini',
    geminiReady: Boolean(gemini.key),
    geminiKeySource: gemini.source || undefined,
    // แคสเคดโมเดลถอดเสียงสายฟรีที่ระบบจะลองเรียงให้เอง
    models: modelCascadeFor('transcribe', undefined, env.GEMINI_TRANSCRIBE_MODEL || ''),
    note: gemini.key
      ? undefined
      : 'ยังไม่ได้ตั้งคีย์ Gemini — พิมพ์โน๊ตเองได้ปกติ ถ้าอยากถอดเสียงให้ใส่คีย์ที่ ตั้งค่า > เชื่อมต่อ AI (เก็บในเครื่องร้าน) หรือรัน npm run cf:secret:gemini',
  });
};
