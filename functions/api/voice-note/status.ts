// GET /api/voice-note/status — สถานะ provider ถอดเสียง (หน้าสมุดโน๊ตโชว์สถานะ Gemini)
// ถอดเสียงต้องเป็น Gemini เท่านั้น (Workers AI แผนฟรีไม่มีโมเดล speech-to-text)
import { json, type Handler } from '../../_shared';

export const onRequestGet: Handler = async ({ env }) => {
  return json({
    primary: 'gemini',
    geminiReady: Boolean(env.GEMINI_API_KEY),
    model: env.GEMINI_TRANSCRIBE_MODEL || 'gemini-2.5-flash',
    note: env.GEMINI_API_KEY
      ? undefined
      : 'ยังไม่ได้ตั้งคีย์ Gemini — พิมพ์โน๊ตเองได้ปกติ ถ้าอยากถอดเสียงให้รัน: npx wrangler pages secret put GEMINI_API_KEY --project-name motorboy-shop',
  });
};
