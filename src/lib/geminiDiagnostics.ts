/** Safe, provider-specific diagnostics. Never return raw API errors or secret values to the browser. */
export type GeminiFailureCode =
  | 'not_configured'
  | 'credentials_or_permissions'
  | 'quota_or_rate_limit'
  | 'invalid_request'
  | 'model_unavailable'
  | 'timeout'
  | 'network_error'
  | 'provider_error'
  | 'empty_response'
  | 'unknown';

export interface GeminiFailureDiagnostic {
  code: GeminiFailureCode;
  message: string;
  nextStep: string;
  httpStatus?: number;
}

/** Convert an internal Gemini/network error into a bounded, non-secret Thai diagnosis. */
export function diagnoseGeminiFailure(error: unknown): GeminiFailureDiagnostic {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const statusMatch = raw.match(/(?:Gemini API\s+|HTTP\s+)(\d{3})/i);
  const httpStatus = statusMatch ? Number(statusMatch[1]) : undefined;
  const lower = raw.toLowerCase();

  if (/gemini_api_key is not configured|gemini_api_key.*(?:missing|not set)/i.test(raw)) {
    return {
      code: 'not_configured',
      message: 'runtime นี้ไม่พบ GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์',
      nextStep: 'ตั้ง secret ใน runtime เดียวกับแอป แล้ว deploy/restart ก่อนทดสอบอีกครั้ง',
    };
  }
  if (/timed?\s*out|timeout|abort(?:ed|error)?/i.test(raw)) {
    return {
      code: 'timeout',
      message: 'คำขอ Gemini หมดเวลาก่อนตอบกลับ',
      nextStep: 'ลองใหม่; ถ้าเกิดซ้ำให้ตรวจ latency/Function logs และข้อจำกัดเวลาของ runtime',
      ...(httpStatus ? { httpStatus } : {}),
    };
  }
  const keyOrPermissionFailure = /API_KEY_(?:INVALID|SERVICE_BLOCKED|IP_ADDRESS_BLOCKED|HTTP_REFERRER_BLOCKED|ANDROID_APP_BLOCKED|IOS_APP_BLOCKED)|PERMISSION_DENIED|SERVICE_DISABLED|(?:invalid|not valid|expired|blocked|restricted).{0,80}(?:Gemini\s+)?API\s*key|(?:Gemini\s+)?API\s*key.{0,80}(?:invalid|not valid|expired|blocked|restricted)/i.test(raw);
  if (httpStatus === 401 || httpStatus === 403 || (httpStatus === 400 && keyOrPermissionFailure)) {
    return {
      code: 'credentials_or_permissions',
      message: `Gemini ปฏิเสธ key หรือสิทธิ์เข้าถึง (HTTP ${httpStatus})`,
      nextStep: 'ตรวจว่าเป็น Gemini API key ของ project ที่ถูกต้อง และ key restrictions/API access อนุญาตการเรียก Generative Language API — ไม่ต้องส่ง key มาในแชท',
      httpStatus,
    };
  }
  if (httpStatus === 429) {
    return {
      code: 'quota_or_rate_limit',
      message: 'Gemini จำกัดโควตาหรือความถี่การเรียก (HTTP 429)',
      nextStep: 'ตรวจ active RPM/TPM/RPD ของ project และโมเดลใน Google AI Studio; แอปใช้ Helium รุ่นเดียวและจะตอบต่อด้วย Local-0.1 โดยไม่ลอง Gemini รุ่นอื่น',
      httpStatus,
    };
  }
  if (httpStatus === 400) {
    return {
      code: 'invalid_request',
      message: 'Gemini ปฏิเสธรูปแบบคำขอ (HTTP 400)',
      nextStep: 'ตรวจ model/payload และชนิดหรือขนาดสื่อที่แนบ; ถ้าเป็นการทดสอบสั้น ให้ดูว่ารุ่นที่ deploy ตรงกับ API route',
      httpStatus,
    };
  }
  if (httpStatus === 404) {
    return {
      code: 'model_unavailable',
      message: 'ไม่พบ Gemini model หรือ endpoint ที่เรียก (HTTP 404)',
      nextStep: 'ตรวจว่า runtime ใช้ catalog รุ่นล่าสุดและ project เข้าถึง Gemini Helium ที่รองรับ generateContent; แอปจะใช้ Local-0.1 แทนโดยไม่ลอง Gemini รุ่นอื่น',
      httpStatus,
    };
  }
  if (httpStatus && httpStatus >= 500) {
    return {
      code: 'provider_error',
      message: `บริการ Gemini/Google ตอบผิดพลาดชั่วคราว (HTTP ${httpStatus})`,
      nextStep: 'ลองใหม่ภายหลัง; ถ้าเกิดซ้ำให้ตรวจสถานะบริการและ Function logs',
      httpStatus,
    };
  }
  if (/failed to fetch|fetch failed|networkerror|network request failed|econn|enotfound|eai_again|socket hang up|connection reset/i.test(lower)) {
    return {
      code: 'network_error',
      message: 'runtime ติดต่อ Google Gemini ไม่ได้ (เครือข่าย/DNS/egress)',
      nextStep: 'ตรวจ outbound network ของ runtime และ Function logs; การตั้ง key อย่างเดียวไม่ยืนยันว่าออกไปถึง Google ได้',
      ...(httpStatus ? { httpStatus } : {}),
    };
  }
  if (/no text|empty response|blocked|finishreason|promptfeedback/i.test(lower)) {
    return {
      code: 'empty_response',
      message: 'Gemini ไม่ได้ส่งข้อความคำตอบที่อ่านได้',
      nextStep: 'ตรวจว่า prompt/คำขอไม่ถูกบล็อก และดูรายละเอียดที่ Google ส่งกลับใน logs ฝั่งเซิร์ฟเวอร์',
      ...(httpStatus ? { httpStatus } : {}),
    };
  }
  return {
    code: 'unknown',
    message: httpStatus ? `Gemini เรียกไม่สำเร็จ (HTTP ${httpStatus})` : 'Gemini เรียกไม่สำเร็จโดยไม่ทราบสาเหตุ',
    nextStep: 'เปิด Function/server logs ของคำขอเดียวกัน; ระบบไม่ส่ง raw error หรือ key กลับไปที่หน้าจอ',
    ...(httpStatus ? { httpStatus } : {}),
  };
}

export interface GeminiProbeResult {
  ok: boolean;
  code: 'connected' | GeminiFailureCode;
  /** Pinned model ID used for this probe, including when the request fails. */
  model: string;
  /** Actual provider version when Gemini includes it in a successful response. */
  modelVersion?: string;
  /** Provider-reported token usage for the probe only; not a billing estimate or quota. */
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  };
  message: string;
  nextStep?: string;
  httpStatus?: number;
  diagnosticOnly: true;
}
