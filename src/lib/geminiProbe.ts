import { GEMINI_MODELS } from './aiModelCatalog';
import { diagnoseGeminiFailure, type GeminiProbeResult } from './geminiDiagnostics';
import { generateGeminiContent } from './geminiApi';

const PROBE_TIMEOUT_MS = 12_000;

/**
 * Make one explicit, low-token Gemini request with a fixed generic prompt.
 * No customer, invoice, inventory, conversation, image, or browser-supplied key is included.
 */
export async function testGeminiConnection(
  rawApiKey: string | undefined,
  fetcher?: typeof fetch,
): Promise<GeminiProbeResult> {
  const model = GEMINI_MODELS.chat[0] || '—';
  const apiKey = String(rawApiKey || '').trim();
  if (!apiKey) {
    const diagnostic = diagnoseGeminiFailure(new Error('GEMINI_API_KEY is not configured'));
    return {
      ok: false,
      code: diagnostic.code,
      model,
      message: diagnostic.message,
      nextStep: diagnostic.nextStep,
      diagnosticOnly: true,
    };
  }

  try {
    const result = await generateGeminiContent({
      apiKey,
      model,
      systemInstruction: 'This is a connectivity test. Do not use or request private data. Reply with exactly one short word.',
      userText: 'Reply with exactly: OK',
      timeoutMs: PROBE_TIMEOUT_MS,
      maxOutputTokens: 8,
      thinkingLevel: 'MINIMAL',
      ...(fetcher ? { fetcher } : {}),
    });
    return {
      ok: true,
      code: 'connected',
      model: result.model,
      ...(result.modelVersion ? { modelVersion: result.modelVersion } : {}),
      ...(result.usageMetadata ? { usageMetadata: result.usageMetadata } : {}),
      message: 'ทดสอบสำเร็จ — runtime นี้เรียก Gemini Helium ได้แล้ว (ส่งเฉพาะคำทดสอบทั่วไป ไม่มีข้อมูลร้าน)',
      diagnosticOnly: true,
    };
  } catch (error) {
    const diagnostic = diagnoseGeminiFailure(error);
    return {
      ok: false,
      code: diagnostic.code,
      model,
      message: diagnostic.message,
      nextStep: diagnostic.nextStep,
      ...(diagnostic.httpStatus ? { httpStatus: diagnostic.httpStatus } : {}),
      diagnosticOnly: true,
    };
  }
}
