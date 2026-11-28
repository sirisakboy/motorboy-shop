// GET /api/health — เช็คสถานะระบบ + โควตา AI รายวัน (mirror ฝั่ง Express)
// ถ้าคำขอแนบคีย์ของเครื่องร้านมา (x-gemini-key) จะรายงาน geminiKeySource: 'client' ให้หน้าตั้งค่ารู้ว่า
// เซิร์ฟเวอร์เห็นคีย์ที่ลูกพี่ตั้งไว้จริง — ตอบกลับแค่ "มี/ไม่มี + ปกปิดบางส่วน" ไม่เคยส่งตัวคีย์กลับ
import { json, getQuota, resolveGeminiKey, maskGeminiKey, clientGeminiKey, type Handler } from '../_shared';
import { autoModelsSummary } from '../../src/lib/aiModelCatalog';
import { OFFLINE_AI_ID, OFFLINE_AI_MODEL } from '../../src/lib/offlineIsanAi';

export const onRequestGet: Handler = async ({ env, request }) => {
  const quota = await getQuota(env);
  const gemini = resolveGeminiKey(env, request);
  const clientKeyPresent = Boolean(clientGeminiKey(request));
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
      geminiReady: Boolean(gemini.key),
    },
    ai: {
      geminiKeyConfigured: Boolean(gemini.key),
      /** คีย์ที่จะถูกใช้จริงมาจากไหน: 'client' = ที่ตั้งไว้ในเมนูตั้งค่าของเครื่องนี้, 'server' = ของ deploy */
      geminiKeySource: gemini.source || undefined,
      /** คีย์ที่แนบมากับคำขอนี้ถูกอ่านเจอและรูปแบบถูกต้องไหม (บอกแค่สถานะ ไม่ส่งตัวคีย์กลับ) */
      clientKeyReceived: clientKeyPresent,
      geminiKeyMasked: gemini.key ? maskGeminiKey(gemini.key) : undefined,
      geminiModel: env.GEMINI_MODEL || 'gemini-2.5-flash',
      offline: { id: OFFLINE_AI_ID, model: OFFLINE_AI_MODEL, ready: true, language: 'th-Isan' },
      workersAiReady: Boolean(env.AI),
      chain: gemini.key ? 'gemini -> workers-ai -> local' : 'workers-ai -> local',
      keyNote: clientKeyPresent
        ? 'ใช้คีย์จากเครื่องนี้ (ตั้งที่เมนูตั้งค่า > เชื่อมต่อ AI) — คีย์ไม่ถูกเก็บไว้บนเซิร์ฟเวอร์'
        : 'ใช้คีย์ของเซิร์ฟเวอร์ หรือสายสำรอง (Workers AI -> โหมดออฟไลน์) ถ้าไม่มีคีย์',
      // โมเดลฟรีที่ระบบเลือกให้อัตโนมัติตามชนิดงาน — หน้าตั้งค่าโชว์ตารางนี้ให้ลูกพี่เห็นโดยไม่ต้องเลือกเอง
      autoModels: autoModelsSummary(),
    },
    auth: {
      required: false,
      note: 'deploy นี้ไม่มีระบบล็อกอินตามนโยบายร้าน — ปกป้องด้วย rate limit ต่อ IP แทน',
    },
  });
};
