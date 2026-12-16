// GET /api/voice-note/status — report runtime binding availability, not a model-call guarantee.
import { json, type Handler } from '../../_shared';
import { WHISPER_MODEL, WHISPER_MAX_RAW_BYTES } from '../../../src/lib/voiceEngine';

export const onRequestGet: Handler = async ({ env }) => {
  const workersAiReady = Boolean(env.AI);
  return json({
    provider: workersAiReady ? 'workers-ai' : null,
    workersAiReady,
    model: workersAiReady ? WHISPER_MODEL : undefined,
    maxRawBytes: WHISPER_MAX_RAW_BYTES,
    offlineTranscriptionAvailable: false,
    note: workersAiReady
      ? 'Workers AI binding พร้อมรับคำขอ; การตอบสำเร็จขึ้นกับความพร้อมของโมเดลตอนส่งคลิป'
      : 'Cloudflare Workers AI Whisper ไม่มีในรันไทม์นี้; ไม่มีระบบถอดเสียงออฟไลน์ จึงพิมพ์ข้อความแทนได้',
  });
};
