/**
 * Minimal server-side Gemini REST client shared by Cloudflare Pages and Express.
 * The API key is sent only in a request header and never belongs in browser/localStorage config.
 */

export const GEMINI_API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';
export const GEMINI_MAX_INLINE_BYTES = 18 * 1024 * 1024;

export interface GeminiInlineData {
  mimeType: string;
  data: string;
}

export interface GeminiGenerateOptions {
  apiKey: string;
  model: string;
  systemInstruction?: string;
  userText: string;
  inlineData?: GeminiInlineData[];
  timeoutMs: number;
  maxOutputTokens?: number;
  temperature?: number;
  /** Dependency injection for deterministic tests; production uses the runtime's fetch. */
  fetcher?: typeof fetch;
}

function estimatedBase64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

function validateInlineData(items: GeminiInlineData[] = []): void {
  let totalBytes = 0;
  for (const item of items) {
    if (!item || !/^(?:image|audio)\/[a-z0-9.+-]+$/i.test(item.mimeType)) {
      throw new Error('Gemini inline media must use an image/* or audio/* MIME type');
    }
    if (typeof item.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)) {
      throw new Error('Gemini inline media must be valid base64');
    }
    totalBytes += estimatedBase64Bytes(item.data);
    if (totalBytes > GEMINI_MAX_INLINE_BYTES) {
      throw new Error(`Gemini inline media exceeds ${GEMINI_MAX_INLINE_BYTES} bytes`);
    }
  }
}

function responseText(payload: any): string {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('').trim();
}

/** Generate one response from Gemini; failures are thrown so the caller can use its local fallback. */
export async function generateGeminiContent(options: GeminiGenerateOptions): Promise<{ text: string; model: string }> {
  const apiKey = String(options.apiKey || '').trim();
  const model = String(options.model || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  if (!/^[A-Za-z0-9._-]+$/.test(model)) throw new Error('Invalid Gemini model ID');
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) throw new Error('Invalid Gemini timeout');

  const media = options.inlineData || [];
  validateInlineData(media);
  const parts: Array<Record<string, unknown>> = [];
  const userText = String(options.userText || '').trim();
  if (userText) parts.push({ text: userText });
  for (const item of media) parts.push({ inlineData: { mimeType: item.mimeType, data: item.data } });
  if (!parts.length) throw new Error('Gemini request has no text or media');

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      maxOutputTokens: Math.max(1, Math.min(8192, Math.floor(options.maxOutputTokens || 700))),
      temperature: Math.max(0, Math.min(2, Number.isFinite(options.temperature) ? Number(options.temperature) : 0.4)),
    },
  };
  if (options.systemInstruction?.trim()) {
    body.systemInstruction = { parts: [{ text: options.systemInstruction.trim() }] };
  }

  const controller = new AbortController();
  const fetcher = options.fetcher || fetch;
  const url = `${GEMINI_API_ROOT}/${encodeURIComponent(model)}:generateContent`;
  const request = async () => {
    const response = await fetcher(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await response.text();
    let payload: any = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch { /* report a bounded protocol error below */ }

    if (!response.ok) {
      const detail = typeof payload?.error?.message === 'string'
        ? payload.error.message.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240)
        : `HTTP ${response.status}`;
      throw new Error(`Gemini API ${response.status}: ${detail}`);
    }
    const text = responseText(payload);
    if (!text) {
      const reason = String(payload?.candidates?.[0]?.finishReason || payload?.promptFeedback?.blockReason || 'empty response');
      throw new Error(`Gemini returned no text (${reason.slice(0, 80)})`);
    }
    return { text, model };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Gemini request timed out after ${options.timeoutMs}ms`));
    }, options.timeoutMs);
  });
  try {
    return await Promise.race([request(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
