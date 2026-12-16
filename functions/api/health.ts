// GET /api/health — report server-side Gemini readiness and independent Whisper speech-transcription capability.
import { json, getQuota, type Handler } from '../_shared';
import { WHISPER_MODEL, WHISPER_MAX_RAW_BYTES } from '../../src/lib/voiceEngine';
import { autoModelsSummary, CASCADE_TIERS, CHAT_CASCADE_TIER_IDS, AI_TOTAL_BUDGET_MS } from '../../src/lib/aiModelCatalog';
import { OFFLINE_AI_ID, OFFLINE_AI_MODEL } from '../../src/lib/offlineIsanAi';
import { departmentSummary } from '../../src/lib/aiDepartments';

export const onRequestGet: Handler = async ({ env }) => {
  const quota = await getQuota(env);
  const geminiReady = Boolean(env.GEMINI_API_KEY?.trim());
  const workersAiReady = Boolean(env.AI);
  const chatCascade = CHAT_CASCADE_TIER_IDS.map((id) => {
    const tier = CASCADE_TIERS.find((item) => item.id === id)!;
    return {
      id,
      label: tier.label,
      timeoutMs: tier.timeoutMs,
      delayBeforeMs: tier.delayBeforeMs,
      ready: id === 'gemini' ? geminiReady : true,
    };
  });
  const voiceTranscription = {
    provider: workersAiReady ? 'workers-ai' : null,
    ready: workersAiReady,
    workersAiReady,
    model: workersAiReady ? WHISPER_MODEL : undefined,
    maxRawBytes: WHISPER_MAX_RAW_BYTES,
    offlineAvailable: false,
    note: workersAiReady
      ? 'Workers AI Whisper พร้อมรับคำขอ; ถ้าไม่สำเร็จให้พิมพ์ข้อความแทน'
      : 'ไม่มี Workers AI Whisper ใน runtime นี้ — พิมพ์ข้อความแทนได้',
  };

  return json({
    status: 'ok',
    app: env.APP_NAME || 'MotorBoy - บอย อะไหล่ยนต์ PRO',
    runtime: 'cloudflare-pages-functions',
    quota: {
      date: quota.date,
      chat: quota.chat,
      voiceTranscriptions: quota.transcribe,
    },
    voiceNote: voiceTranscription,
    ai: {
      chatChain: [...CHAT_CASCADE_TIER_IDS],
      chatCascade,
      chain: CHAT_CASCADE_TIER_IDS.join(' -> '),
      cascade: chatCascade,
      totalBudgetMs: AI_TOTAL_BUDGET_MS,
      geminiReady,
      geminiNote: geminiReady
        ? 'GEMINI_API_KEY ตั้งไว้ฝั่งเซิร์ฟเวอร์แล้ว; health check ไม่ทดสอบการเรียก API จริง'
        : 'ยังไม่ได้ตั้ง GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์ — แชทจะตอบจาก Local-0.1',
      // Workers AI is reserved for the separate Whisper speech-to-text endpoint, never chat/vision.
      workersAiReady,
      offline: { id: OFFLINE_AI_ID, model: OFFLINE_AI_MODEL, ready: true, language: 'th-Isan' },
      voiceTranscription,
      autoModels: autoModelsSummary(),
      departments: departmentSummary({ geminiReady, workersAiReady }),
      voice: {
        stt: [workersAiReady ? `Cloudflare Workers AI ${WHISPER_MODEL}` : 'ไม่พร้อม — พิมพ์ข้อความแทนได้'],
        tts: 'browser-speechsynthesis (ในเครื่อง)',
        commandFastPath: 'voiceEngine.matchVoiceCommand (คำสั่งระบบไม่ผ่าน AI)',
        whisperMaxRawBytes: WHISPER_MAX_RAW_BYTES,
      },
    },
    auth: {
      required: false,
      cloudSyncOwnerPinRequired: true,
      cloudSyncOwnerPinConfigured: Boolean((env.SHOP_INVENTORY_PIN || '').trim()),
      note: 'ไม่มีบัญชีผู้ใช้; /api/cloud-sync/* ต้องใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN และมี rate limit ต่อ IP',
    },
  });
};
