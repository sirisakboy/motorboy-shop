// POST /api/voice-note/transcribe — Workers AI Whisper for speech-to-text only; shared by Notebook and Android speech input.
// It is never a chat/vision provider. If the Cloudflare binding is absent or unavailable, offer manual text entry.
import { json, readJson, clientIp, rateLimit, bumpQuota, type Env, type Handler } from '../../_shared';
import {
  WHISPER_MODEL,
  WHISPER_MAX_RAW_BYTES,
  TRANSCRIBE_CACHE_TTL_MS,
  TRANSCRIBE_CACHE_MAX,
  whisperFitsLimit,
} from '../../../src/lib/voiceEngine';

const transcribeCache = new Map<string, { text: string; model: string; at: number }>();

async function audioCacheKey(audioB64: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${WHISPER_MODEL}:${audioB64}`));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function cachePut(key: string, value: { text: string; model: string }): void {
  if (transcribeCache.size >= TRANSCRIBE_CACHE_MAX) {
    const oldest = transcribeCache.keys().next().value;
    if (oldest) transcribeCache.delete(oldest);
  }
  transcribeCache.set(key, { ...value, at: Date.now() });
}

async function transcribeWithWorkersAi(
  env: Env,
  audioB64: string,
  rawBytes: number,
): Promise<{ text: string; model: string; cached?: boolean } | { error: string; status: number; reason: string }> {
  if (!env.AI) {
    return {
      error: 'Cloudflare Workers AI Whisper ยังไม่พร้อมในรันไทม์นี้ — ไม่มีระบบถอดเสียงออฟไลน์; พิมพ์ข้อความแทนได้',
      status: 503,
      reason: 'workers_ai_unavailable',
    };
  }
  if (!whisperFitsLimit(rawBytes)) {
    return {
      error: `ไฟล์เสียงเกินขนาดที่ Whisper รองรับ (${WHISPER_MAX_RAW_BYTES} ไบต์) — อัดเป็นคลิปสั้นลงหรือพิมพ์ข้อความแทน`,
      status: 413,
      reason: 'audio_too_large',
    };
  }

  const key = await audioCacheKey(audioB64);
  const cached = transcribeCache.get(key);
  if (cached && Date.now() - cached.at < TRANSCRIBE_CACHE_TTL_MS) {
    return { text: cached.text, model: cached.model, cached: true };
  }
  if (cached) transcribeCache.delete(key);

  try {
    let output: any;
    try {
      output = await env.AI.run(WHISPER_MODEL, { audio: audioB64 });
    } catch (base64Error: any) {
      try {
        const bytes = Uint8Array.from(atob(audioB64), (character) => character.charCodeAt(0));
        output = await env.AI.run(WHISPER_MODEL, { audio: Array.from(bytes) });
      } catch (bytesError: any) {
        console.warn('[VoiceNote] Workers AI Whisper failed:', bytesError?.message || base64Error?.message || 'unknown error');
        return { error: 'Cloudflare Workers AI Whisper ถอดเสียงไม่สำเร็จ — ตรวจการเชื่อมต่อแล้วลองใหม่ หรือพิมพ์ข้อความแทน', status: 502, reason: 'workers_ai_failed' };
      }
    }

    const text = String(output?.text || '').trim();
    if (!text) {
      return { error: 'Cloudflare Workers AI Whisper ไม่พบคำพูดในคลิป — อัดใหม่ให้ชัดขึ้นหรือพิมพ์ข้อความแทน', status: 422, reason: 'no_speech' };
    }
    cachePut(key, { text, model: WHISPER_MODEL });
    return { text, model: WHISPER_MODEL };
  } catch (error: any) {
    console.warn('[VoiceNote] Workers AI Whisper failed:', error?.message || 'unknown error');
    return { error: 'Cloudflare Workers AI Whisper ถอดเสียงไม่สำเร็จ — ตรวจการเชื่อมต่อแล้วลองใหม่ หรือพิมพ์ข้อความแทน', status: 502, reason: 'workers_ai_failed' };
  }
}

export const onRequestPost: Handler = async ({ request, env, waitUntil }) => {
  if (!(await rateLimit(env, `transcribe:${clientIp(request)}`, 60, 600_000))) {
    return json({ error: 'ถอดเสียงถี่เกินไป รอสักครู่แล้วลองใหม่' }, 429);
  }

  const body = await readJson(request);
  let audioB64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  let mime = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim() : '';
  if (!audioB64 && typeof body.audio === 'string') {
    const match = body.audio.match(/^data:([a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (match) {
      mime = match[1];
      audioB64 = match[2];
    }
  }
  if (!audioB64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioB64)) {
    return json({ error: 'ไม่พบข้อมูลเสียง base64 ที่ถูกต้อง' }, 400);
  }
  if (!/^audio\//i.test(mime)) mime = 'audio/webm';

  const rawBytes = Math.floor((audioB64.length * 3) / 4) - (audioB64.endsWith('==') ? 2 : audioB64.endsWith('=') ? 1 : 0);
  if (rawBytes > WHISPER_MAX_RAW_BYTES) {
    return json({ error: `ไฟล์เสียงเกินขนาดที่ Whisper รองรับ (${WHISPER_MAX_RAW_BYTES} ไบต์) — อัดเป็นคลิปสั้นลงหรือพิมพ์ข้อความแทน`, reason: 'audio_too_large' }, 413);
  }
  if (rawBytes <= 0) return json({ error: 'ไฟล์เสียงว่างเปล่า' }, 400);

  const result = await transcribeWithWorkersAi(env, audioB64, rawBytes);
  if ('text' in result) {
    if (!result.cached) waitUntil(bumpQuota(env, 'transcribe'));
    return json({ text: result.text, provider: 'workers-ai', model: result.model, cached: Boolean(result.cached) });
  }
  return json({ error: result.error, reason: result.reason }, result.status);
};
