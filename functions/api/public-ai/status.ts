// GET /api/public-ai/status — server configuration diagnostics only; never sends user data or probes a provider.
import { json, type Handler } from '../../_shared';
import { GEMINI_MODELS } from '../../../src/lib/aiModelCatalog';
import { OFFLINE_AI_ID, OFFLINE_AI_MODEL } from '../../../src/lib/offlineIsanAi';
import { WHISPER_MODEL, WHISPER_MAX_RAW_BYTES } from '../../../src/lib/voiceEngine';

export const onRequestGet: Handler = async ({ env }) => {
  const geminiReady = Boolean(env.GEMINI_API_KEY?.trim());
  const workersAiReady = Boolean(env.AI);
  return json({
    status: 'ok',
    connected: true,
    purpose: 'diagnostics-only',
    runtime: 'cloudflare-pages-functions',
    chatCascade: ['gemini', 'offline-isan'],
    message: 'แสดงเฉพาะการตั้งค่า runtime; ไม่ทดสอบ key กับ Gemini และไม่ส่งข้อความผู้ใช้',
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini',
        configured: geminiReady,
        model: GEMINI_MODELS.chat[0],
        modelFallbacks: [],
        note: geminiReady
          ? 'มี GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์; health check นี้ไม่ยืนยันว่า key/โควต้าเรียก API ได้'
          : 'ยังไม่มี GEMINI_API_KEY — แชทจะ fallback เป็น Local-0.1',
      },
      {
        id: OFFLINE_AI_ID,
        model: OFFLINE_AI_MODEL,
        name: 'Local-0.1',
        configured: true,
        note: 'ชั้น fallback ในเครื่องพร้อมเสมอ',
      },
      {
        id: 'workers-ai-whisper',
        name: 'Cloudflare Workers AI Whisper (speech-to-text only)',
        configured: workersAiReady,
        model: workersAiReady ? WHISPER_MODEL : undefined,
        maxRawBytes: WHISPER_MAX_RAW_BYTES,
        note: workersAiReady
          ? 'Workers AI ใช้เฉพาะ Whisper speech-to-text route (Notebook/Android) แยกจาก chat'
          : 'ไม่มี binding; ให้พิมพ์แทนการถอดเสียงได้',
      },
    ],
  });
};
