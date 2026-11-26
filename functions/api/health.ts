// GET /api/health — เช็คสถานะระบบ + โควตา AI รายวัน (mirror ฝั่ง Express)
import { json, getQuota, type Handler } from '../_shared';

export const onRequestGet: Handler = async ({ env }) => {
  const quota = await getQuota(env);
  return json({
    status: 'ok',
    app: env.APP_NAME || 'MotorBoy - บอย อะไหล่ยนต์ PRO',
    runtime: 'cloudflare-pages-functions',
    quota: {
      date: quota.date,
      geminiChat: quota.chat,
      geminiTranscribe: quota.transcribe,
      freeRpdHint: 1500,
    },
    voiceNote: {
      primary: 'gemini',
      geminiReady: Boolean(env.GEMINI_API_KEY),
    },
    ai: {
      geminiKeyConfigured: Boolean(env.GEMINI_API_KEY),
      geminiModel: env.GEMINI_MODEL || 'gemini-2.5-flash',
      workersAiReady: Boolean(env.AI),
      chain: env.GEMINI_API_KEY ? 'gemini -> workers-ai -> local' : 'workers-ai -> local',
    },
    auth: {
      required: false,
      note: 'deploy นี้ไม่มีระบบล็อกอินตามนโยบายร้าน — ปกป้องด้วย rate limit ต่อ IP แทน',
    },
  });
};
