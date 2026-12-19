/**
 * Chat/vision use only Gemini Helium with the server-side GEMINI_API_KEY; any Gemini failure falls through to Local-0.1.
 * Whisper speech-to-text remains a separate Cloudflare Workers AI route for Notebook and Android speech input (or manual entry when unavailable).
 * Model choices prioritize Free-tier eligibility and workload fit; providers still enforce project-specific limits.
 */

export type AiTask = 'chat' | 'vision' | 'transcribe';

export const AI_TASK_LABELS: Record<AiTask, string> = {
  chat: 'แชท / วินิจฉัยอาการ / ประเมินราคา',
  vision: 'วิเคราะห์รูปและเฟรมวิดีโอ',
  transcribe: 'ถอดเสียงคำพูด (Notebook/Android)',
};

/**
 * The stable Gemini Helium model is the only Gemini model used for chat and vision.
 * Provider errors, including 404/429, fall through to Local-0.1 without retrying a different Gemini model.
 * Speech-to-text is deliberately not sent to Gemini; it uses the separate Whisper route below.
 */
export const GEMINI_MODELS: Record<AiTask, string[]> = {
  chat: ['gemini-helium'],
  vision: ['gemini-helium'],
  transcribe: [],
};

export type GeminiThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';
export type GeminiTask = Exclude<AiTask, 'transcribe'>;
/** Use low thinking for short chat answers and medium for image reasoning; both models support these levels. */
export const GEMINI_THINKING_LEVELS: Record<GeminiTask, GeminiThinkingLevel> = {
  chat: 'LOW',
  vision: 'MEDIUM',
};

export const GEMINI_FREE_TIER_NOTE = 'Gemini Helium token pricing is free when the Google AI Studio project is actually on Free tier; billing-enabled projects may incur charges. RPM/TPM/RPD are project/model-specific — check AI Studio. App-side limits are not a spend cap.';
export const WORKERS_AI_FREE_TIER_NOTE = 'Cloudflare Workers AI includes 10,000 free Neurons/day shared across AI workloads; resets at 00:00 UTC. Workers Paid can charge above this allowance — check actual usage in the Cloudflare dashboard.';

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
  /** Primary model selected for this task. */
  model: string;
  /** Empty for Gemini because this application pins one model and falls back to Local-0.1. */
  modelFallbacks: string[];
  /** Final non-model fallback (Local-0.1 or manual text entry). */
  fallback: string;
  /** Provider quota guidance; not a live remaining-quota reading. */
  quotaNote: string;
}

/** Model/status summary for Settings and health endpoints; never includes a secret or a live quota claim. */
export function autoModelsSummary(): AiModelSummaryRow[] {
  return (Object.keys(AI_TASK_LABELS) as AiTask[]).map((task) => task === 'transcribe'
    ? {
        task,
        label: AI_TASK_LABELS[task],
        provider: 'Cloudflare Workers AI Whisper',
        model: '@cf/openai/whisper-large-v3-turbo',
        modelFallbacks: [],
        fallback: 'พิมพ์ข้อความแทน',
        quotaNote: WORKERS_AI_FREE_TIER_NOTE,
      }
    : {
        task,
        label: AI_TASK_LABELS[task],
        provider: 'Google Gemini',
        model: GEMINI_MODELS[task][0] || '—',
        modelFallbacks: [],
        fallback: 'Local-0.1',
        quotaNote: GEMINI_FREE_TIER_NOTE,
      });
}
