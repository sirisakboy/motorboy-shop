/**
 * Legacy public-provider reachability diagnostics only.
 *
 * The live chat path never calls Pollinations/DuckDuckGo: Cloudflare and Express chat use
 * server-side Gemini when `GEMINI_API_KEY` is configured, then fall back to Local-0.1. This module
 * is retained for optional `/api/public-ai/status` diagnostics used by `npm run cf:ai:check`;
 * it does not contain or expose chat-generation calls.
 */

export type PublicAiProvider = 'pollinations' | 'duckchat' | 'ducksearch';

export interface PublicAiStatus {
  needsKey: false;
  providers: Array<{
    id: PublicAiProvider;
    name: string;
    reachable: boolean;
    note: string;
  }>;
}

const POLLINATIONS_BASE = 'https://text.pollinations.ai';
const DUCKCHAT_STATUS_URL = 'https://duckduckgo.com/duckchat/v1/status';
const DUCK_ANSWER_URL = 'https://api.duckduckgo.com/';
const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, done: () => clearTimeout(timer) };
}

function cleanAiText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Offline compatibility validator retained for the existing data-quality regression tests.
 * It is not connected to any chat route or provider request.
 */
export function validateThaiPublicAiResponse(text: string, userMessage: string): { valid: boolean; reason?: string } {
  const cleaned = cleanAiText(text);
  if (!cleaned || cleaned.length < 10) {
    return { valid: false, reason: 'too_short' };
  }
  if (/<(!doctype|html|head|body|script)\b/i.test(cleaned) || /cloudflare|502 bad gateway|429 too many requests|access denied|attention required/i.test(cleaned)) {
    return { valid: false, reason: 'error_page' };
  }
  if (cleaned.includes('\uFFFD') || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(cleaned)) {
    return { valid: false, reason: 'garbled_encoding' };
  }

  const userHasThai = /[\u0E00-\u0E7F]/.test(userMessage);
  if (userHasThai) {
    const thaiCount = (cleaned.match(/[\u0E00-\u0E7F]/g) || []).length;
    const cjkOrForeignCount = (cleaned.match(/[\u4E00-\u9FFF\u3040-\u30FF\u0400-\u04FF\u0600-\u06FF]/g) || []).length;
    if (cjkOrForeignCount > 12 && cjkOrForeignCount > thaiCount * 0.4) {
      return { valid: false, reason: 'mixed_foreign_script' };
    }
    if (thaiCount < 6 && cleaned.length > 40) {
      return { valid: false, reason: 'missing_thai_response' };
    }
  }
  if (/(.{8,})\1{4,}/.test(cleaned)) {
    return { valid: false, reason: 'repetitive_loop' };
  }
  if (/(สต็อก|คลัง|เปิดใหม่|อะไหล่|หมวดไหน)/.test(userMessage) && /(เสื้อผ้าแฟชั่น|เครื่องสำอาง|อาหารเสริม|ขนมขบเคี้ยว|ครีมบำรุง)/.test(cleaned)) {
    return { valid: false, reason: 'off_domain_hallucination' };
  }
  return { valid: true };
}

async function probe(url: string, timeoutMs: number, headers: Record<string, string> = {}): Promise<boolean> {
  const { signal, done } = withTimeout(timeoutMs);
  try {
    const response = await fetch(url, { signal, headers: { 'User-Agent': DEFAULT_UA, ...headers } });
    return response.ok || response.status === 202;
  } catch {
    return false;
  } finally {
    done();
  }
}

/**
 * Lightweight provider reachability probes for diagnostics only.
 * These checks do not generate responses and their results are never used by chat routing.
 */
export async function getPublicAiStatus(timeoutMs = 10_000): Promise<PublicAiStatus> {
  const [pollinationsOk, duckChatOk, duckSearchOk] = await Promise.all([
    probe(POLLINATIONS_BASE, timeoutMs),
    probe(DUCKCHAT_STATUS_URL, timeoutMs, { 'x-vqd-accept': '1' }),
    probe(`${DUCK_ANSWER_URL}?q=test&format=json&no_html=1`, timeoutMs),
  ]);

  return {
    needsKey: false,
    providers: [
      {
        id: 'pollinations',
        name: 'Pollinations endpoint (diagnostics only; not used by chat)',
        reachable: pollinationsOk,
        note: pollinationsOk ? 'ปลายทางตอบสนอง (ไม่ได้ทดสอบการสร้างคำตอบ)' : 'ติดต่อไม่ได้ชั่วคราว',
      },
      {
        id: 'duckchat',
        name: 'DuckDuckGo endpoint (diagnostics only; not used by chat)',
        reachable: duckChatOk,
        note: duckChatOk ? 'ปลายทางตอบสนอง (ไม่ได้ทดสอบการสร้างคำตอบ)' : 'ติดต่อไม่ได้ชั่วคราว',
      },
      {
        id: 'ducksearch',
        name: 'DuckDuckGo Search endpoint (diagnostics only; not used by chat)',
        reachable: duckSearchOk,
        note: duckSearchOk ? 'ปลายทางตอบสนอง (ไม่ได้ทดสอบการค้นคำตอบ)' : 'ติดต่อไม่ได้ชั่วคราว',
      },
    ],
  };
}
