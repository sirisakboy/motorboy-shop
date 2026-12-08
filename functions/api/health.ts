// GET /api/health — เช็คสถานะระบบ + โควตา AI รายวัน (mirror ฝั่ง Express)
// ถ้าคำขอแนบคีย์ของเครื่องร้านมา (x-gemini-key) จะรายงาน geminiKeySource: 'client' ให้หน้าตั้งค่ารู้ว่า
// เซิร์ฟเวอร์เห็นคีย์ที่ลูกพี่ตั้งไว้จริง — ตอบกลับแค่ "มี/ไม่มี + ปกปิดบางส่วน" ไม่เคยส่งตัวคีย์กลับ
import { json, getQuota, resolveGeminiKey, maskGeminiKey, clientGeminiKey, type Handler } from '../_shared';
import { WHISPER_MODEL, WHISPER_MAX_RAW_BYTES } from '../../src/lib/voiceEngine';
import { autoModelsSummary, CASCADE_TIERS, AI_TOTAL_BUDGET_MS } from '../../src/lib/aiModelCatalog';
import { OFFLINE_AI_ID, OFFLINE_AI_MODEL } from '../../src/lib/offlineIsanAi';
// ตารางแบ่งแผนก AI — รายงานว่างานแต่ละอย่าง "ใครได้ตอบ" ในรันไทม์นี้ (พร้อมเหตุผลของชั้นที่ถูกข้าม)
import { departmentSummary } from '../../src/lib/aiDepartments';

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
      // สถานะสายเสียง (STT/TTS) — บอกตรง ๆ ว่าชั้นไหนพร้อม ตอนไหนต้องพึ่งอะไร (ดู docs/VOICE_AI.md)
      voice: {
        stt: [
          'browser-speechrecognition (ในเครื่อง ฟรี 0 โทเค่น)',
          ...(gemini.key ? ['gemini-transcribe'] : []),
          ...(env.AI ? [`workers-ai ${WHISPER_MODEL}`] : []),
        ],
        tts: 'browser-speechsynthesis (ในเครื่อง ฟรี)',
        commandFastPath: 'voiceEngine.matchVoiceCommand (คำสั่งระบบไม่ผ่าน AI)',
        whisperMaxRawBytes: WHISPER_MAX_RAW_BYTES,
      },
      // สร้างจากตารางแคสเคดแหล่งเดียว (เดิมเขียนตายตัวและตกชั้น AI สาธารณะไปชั้นหนึ่ง
      // ทั้งยังเรียกชั้นสุดท้ายว่า local แทนชื่อจริงคือ offline-isan / Local-0.1)
      chain: [...(gemini.key ? ['gemini'] : []), 'workers-ai', 'public-ai', 'offline-isan'].join(' -> '),
      cascade: CASCADE_TIERS.map((t) => ({
        id: t.id,
        label: t.label,
        timeoutMs: t.timeoutMs,
        delayBeforeMs: t.delayBeforeMs,
        ready: t.id === 'gemini' ? Boolean(gemini.key) : t.id === 'workers-ai' ? Boolean(env.AI) : true,
      })),
      totalBudgetMs: AI_TOTAL_BUDGET_MS,
      keyNote: clientKeyPresent
        ? 'ใช้คีย์จากเครื่องนี้ (ตั้งที่เมนูตั้งค่า > เชื่อมต่อ AI) — คีย์ไม่ถูกเก็บไว้บนเซิร์ฟเวอร์'
        : 'ใช้คีย์ของเซิร์ฟเวอร์ หรือสายสำรอง (Workers AI -> โหมดออฟไลน์) ถ้าไม่มีคีย์',
      // โมเดลฟรีที่ระบบเลือกให้อัตโนมัติตามชนิดงาน — หน้าตั้งค่าโชว์ตารางนี้ให้ลูกพี่เห็นโดยไม่ต้องเลือกเอง
      autoModels: autoModelsSummary(),
      // แผนก AI ของร้าน: งานเงิน/ราคา/EV/รูป/เรื่องร้าน/คุยทั่วไป → ใครได้ตอบก่อน และทำไมชั้นอื่นถูกข้าม
      // (ส่งความสามารถจริงของรันไทม์นี้เข้าไป ตารางที่ได้จึงเป็นภาพที่ร้านจะเจอจริง ไม่ใช่ภาพในอุดมคติ)
      departments: departmentSummary({
        geminiKey: Boolean(gemini.key),
        workersAi: Boolean(env.AI),
        publicAi: true,
        offline: true,
      }),
    },
    auth: {
      required: false,
      cloudSyncOwnerPinRequired: true,
      cloudSyncOwnerPinConfigured: Boolean((env.SHOP_INVENTORY_PIN || '').trim()),
      note: 'ไม่มีบัญชีผู้ใช้; /api/cloud-sync/* ต้องใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN และมี rate limit ต่อ IP',
    },
  });
};
