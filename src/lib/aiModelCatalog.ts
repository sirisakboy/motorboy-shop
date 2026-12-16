/**
 * Chat/vision use Google Gemini with the server-side GEMINI_API_KEY only; Local-0.1 is the final chat fallback.
 * Whisper speech-to-text remains a separate Cloudflare Workers AI route for Notebook and Android speech input (or manual entry when unavailable).
 */

export type AiTask = 'chat' | 'vision' | 'transcribe';

export const AI_TASK_LABELS: Record<AiTask, string> = {
  chat: 'แชท / วินิจฉัยอาการ / ประเมินราคา',
  vision: 'วิเคราะห์รูปและเฟรมวิดีโอ',
  transcribe: 'ถอดเสียงคำพูด (Notebook/Android)',
};

/** Gemini model IDs; model variation never changes the provider or API key. */
export const GEMINI_MODELS: Record<AiTask, string[]> = {
  chat: ['gemini-2.5-flash'],
  vision: ['gemini-2.5-flash'],
  transcribe: [],
};

/** Chat route only; Whisper speech-to-text is a separate endpoint outside this Gemini cascade. */
export const CHAT_CASCADE_TIER_IDS = ['gemini', 'offline-isan'] as const;
export type ChatCascadeTierId = (typeof CHAT_CASCADE_TIER_IDS)[number];

export interface CascadeTierSpec {
  id: ChatCascadeTierId;
  label: string;
  timeoutMs: number;
  delayBeforeMs: number;
}

export const CASCADE_TIERS: CascadeTierSpec[] = [
  { id: 'gemini', label: 'Google Gemini (GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์)', timeoutMs: 30_000, delayBeforeMs: 0 },
  { id: 'offline-isan', label: 'Local-0.1 (ในเครื่องร้าน)', timeoutMs: 0, delayBeforeMs: 200 },
];

export function cascadeTier(id: ChatCascadeTierId): CascadeTierSpec {
  const tier = CASCADE_TIERS.find((item) => item.id === id);
  if (!tier) throw new Error(`unknown tier: ${id}`);
  return tier;
}

/** Upper bound for online chat attempts before switching to Local-0.1. */
export const AI_TOTAL_BUDGET_MS = 40_000;
export const AI_MIN_ATTEMPT_MS = 2_000;

export function budgetLeft(startedAt: number, now: number = Date.now()): number {
  return Math.max(0, AI_TOTAL_BUDGET_MS - (now - startedAt));
}

export function attemptBudget(startedAt: number, tierTimeoutMs: number, now: number = Date.now()): number {
  const left = budgetLeft(startedAt, now);
  if (left < AI_MIN_ATTEMPT_MS) return 0;
  return tierTimeoutMs > 0 ? Math.max(AI_MIN_ATTEMPT_MS, Math.min(tierTimeoutMs, left)) : 0;
}

export function hasBudget(startedAt: number, now: number = Date.now()): boolean {
  return budgetLeft(startedAt, now) >= AI_MIN_ATTEMPT_MS;
}

export function detectAiTask(input: {
  hasImages?: boolean;
  hasVideos?: boolean;
  isTranscribe?: boolean;
}): AiTask {
  if (input.isTranscribe) return 'transcribe';
  if (input.hasImages || input.hasVideos) return 'vision';
  return 'chat';
}

export interface AiModelSummaryRow {
  task: AiTask;
  label: string;
  provider: 'Google Gemini' | 'Cloudflare Workers AI Whisper';
  model: string;
  fallback: string;
}

/** Model/status summary for Settings and health endpoints; never includes a secret value. */
export function autoModelsSummary(): AiModelSummaryRow[] {
  return (Object.keys(AI_TASK_LABELS) as AiTask[]).map((task) => task === 'transcribe'
    ? {
        task,
        label: AI_TASK_LABELS[task],
        provider: 'Cloudflare Workers AI Whisper',
        model: '@cf/openai/whisper-large-v3-turbo',
        fallback: 'พิมพ์ข้อความแทน',
      }
    : {
        task,
        label: AI_TASK_LABELS[task],
        provider: 'Google Gemini',
        model: GEMINI_MODELS[task][0] || '—',
        fallback: 'Local-0.1',
      });
}
