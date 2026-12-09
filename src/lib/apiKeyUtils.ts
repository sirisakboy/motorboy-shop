/**
 * จัดการ "คีย์ AI ที่ลูกพี่ตั้งเองจากเมนูตั้งค่า" — เก็บในเครื่องนี้เท่านั้น
 *
 * หลักการ (ตรงกับนโยบายร้าน):
 *  - คีย์อยู่ใน localStorage ของเครื่องร้าน ไม่ซิงก์ขึ้นคลาวด์ ไม่อยู่ใน payload ของ cloud-sync
 *  - คีย์ถูกส่งไปพร้อมกับคำถามที่เรากดถาม AI เท่านั้น (หัวขอ x-gemini-key ไปยัง /api/chat ของเราเอง)
 *    และไปยัง Google ตอนกด "ทดสอบคีย์" — ไม่ไปที่อื่น ไม่ถูกบันทึกใน log
 *  - ถ้าไม่มีคีย์ ระบบยังทำงานต่อได้: Cloudflare secret → Workers AI → โหมดสำรองในเครื่อง (ไม่เดามั่ว)
 *
 * กฎการตรวจรูปแบบคีย์ "ต้องตรงกับ" scripts/cf-secret.mjs (ฝั่ง deploy) — มีเทสต์เทียบทั้งสองฝั่งใน
 * scripts/ai-key-test.ts จะได้ไม่เพี้ยนกันเวลาแก้ข้างใดข้างหนึ่ง
 */

import { apiUrl } from './apiUrl';

/** คีย์ Gemini จาก https://aistudio.google.com/app/apikey = "AIza" + 35 ตัว (รวม 39 ตัว) */
export const GEMINI_KEY_RE = /^AIza[0-9A-Za-z_\-]{35}$/;

/** หัวขอที่แนบคีย์ไปกับคำขอ — ฝั่งเซิร์ฟเวอร์/Functions อ่านชื่อนี้ */
export const KEY_HEADER = 'x-gemini-key';

/** จุดทดสอบคีย์ตรงจากเครื่อง (ไม่ต้องผ่านเซิร์ฟเวอร์เรา) */
const GEMINI_TEST_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

export type ApiKeyKind =
  | 'gemini'
  | 'gemini-malformed'
  | 'anthropic'
  | 'openai'
  | 'github'
  | 'slack'
  | 'oauth-code'
  | 'google-access-token'
  | 'unknown'
  | 'empty';

export interface ApiKeyVerdict {
  kind: ApiKeyKind;
  /** ชื่อชนิดแบบภาษาไทย/อ่านง่าย ไว้โชว์ในหน้าตั้งค่า */
  label: string;
  /** ใช้ได้จริงไหม (true เฉพาะ kind === 'gemini') */
  ok: boolean;
  /** คำอธิบาย/ทางแก้ เมื่อ ok === false */
  help: string;
}

/**
 * ล้างค่าที่คัดลอกมา: ตัดช่องว่าง/ขึ้นบรรทัดใหม่, ถอดเครื่องหมายคำพูด,
 * และแก้ escape ของ markdown (\_ \- \* \.) ที่ติดมาตอนคัดลอกจากแชทหรือเว็บ
 * (คีย์ที่เพี้ยนจะ "บันทึกได้แต่ใช้ไม่ได้" แล้ว AI ก็เงียบโดยไม่บอกสาเหตุ ไล่ยากมาก)
 */
export function normalizeApiKey(raw: string): string {
  let text = String(raw ?? '');
  text = text.replace(/\s+/g, '');
  text = text.replace(/^["'`]+|["'`,;]+$/g, '');
  text = text.replace(/\\([_*\-.[\]`~#+!])/g, '$1');
  return text.trim();
}

/** แยกชนิดคีย์ เพื่อจับเคส "วางคีย์ผิดเจ้า" และ "วาง OAuth code / access token แทนคีย์" */
export function inspectApiKey(raw: string): ApiKeyVerdict {
  const key = normalizeApiKey(raw);
  if (!key) {
    return {
      kind: 'empty',
      label: 'ยังไม่ได้ใส่คีย์',
      ok: false,
      help: 'คัดลอกคีย์มาจาก https://aistudio.google.com/app/apikey (ฟรี ไม่ต้องผูกบัตร) แล้ววางในช่องนี้',
    };
  }
  if (GEMINI_KEY_RE.test(key)) {
    return { kind: 'gemini', label: 'คีย์ Gemini พร้อมใช้', ok: true, help: '' };
  }
  if (/^sk-ant-/i.test(key)) {
    return { kind: 'anthropic', label: 'คีย์ของ Anthropic (Claude)', ok: false, help: 'แอปนี้ใช้ Gemini เท่านั้น — คีย์นี้ใช้ไม่ได้ครับ' };
  }
  if (/^sk-[A-Za-z0-9_\-]{16,}/i.test(key)) {
    return { kind: 'openai', label: 'คีย์ของ OpenAI', ok: false, help: 'แอปนี้ไม่เรียก OpenAI — ต้องเป็นคีย์ Gemini (ขึ้นต้น AIza)' };
  }
  if (/^(ghp_|gho_|ghu_|ghs_|github_pat_)/i.test(key)) {
    return { kind: 'github', label: 'โทเคน GitHub', ok: false, help: 'อันนี้เป็นโทเคน GitHub — ห้ามเอามาใส่ และควรไป revoke ทันทีเพราะหลุดออกนอก GitHub แล้ว' };
  }
  if (/^xox[abposr]-/i.test(key)) {
    return { kind: 'slack', label: 'โทเคน Slack', ok: false, help: 'อันนี้เป็นโทเคน Slack ไม่ใช่คีย์ AI' };
  }
  if (/^4\/[0-9A-Za-z_\-]{10,}/.test(key) || /^1\/\//.test(key)) {
    return {
      kind: 'oauth-code',
      label: 'โค้ดล็อกอินชั่วคราวของ Google',
      ok: false,
      help: 'อันนี้เป็น code ชั่วคราวจากการกดอนุญาต ไม่ใช่ API key — ไปสร้างคีย์ใหม่ที่ https://aistudio.google.com/app/apikey',
    };
  }
  if (/^ya29\./i.test(key)) {
    return {
      kind: 'google-access-token',
      label: 'access token ชั่วคราวของ Google',
      ok: false,
      help: 'อันนี้หมดอายุใน 1 ชม. และใช้กับแอปนี้ไม่ได้ — ต้องใช้ API key ที่ขึ้นต้น AIza',
    };
  }
  if (/^AIza/i.test(key)) {
    return {
      kind: 'gemini-malformed',
      label: 'ดูเหมือนคีย์ Gemini แต่ไม่ครบ',
      ok: false,
      help: `คีย์ Gemini ต้องยาว 39 ตัว (AIza + 35 ตัว) — ที่วางมายาว ${key.length} ตัว น่าจะคัดลอกมาไม่ครบหรือมีตัวอักษรเกิน`,
    };
  }
  return {
    kind: 'unknown',
    label: 'รูปแบบไม่รู้จัก',
    ok: false,
    help: `คีย์ Gemini ปกติขึ้นต้นด้วย AIza แล้วตามด้วย 35 ตัว (รวม 39 ตัว) — ค่านี้ยาว ${key.length} ตัว ไม่ใช่รูปแบบนั้น ถ้าแน่ใจว่าคัดลอกมาจาก aistudio.google.com/app/apikey ให้กดบันทึกแล้วลองทดสอบคีย์ดู`,
  };
}

export function isValidGeminiKey(raw: string): boolean {
  return GEMINI_KEY_RE.test(normalizeApiKey(raw));
}

/** แสดงคีย์แบบปิดบัง — โชว์แค่หัว/ท้าย พอให้รู้ว่าเก็บตัวไหนไว้ (ห้ามโชว์เต็มใน log/UI) */
export function maskApiKey(raw: string): string {
  const key = normalizeApiKey(raw);
  if (!key) return '(ยังไม่ได้ตั้ง)';
  if (key.length <= 8) return `${key.slice(0, 2)}… (${key.length} ตัว)`;
  return `${key.slice(0, 6)}…${key.slice(-4)} (${key.length} ตัว)`;
}

/** หัวขอที่จะแนบไปกับคำขอ AI — คืน object ว่างถ้าไม่มีคีย์ที่ใช้งานได้ */
export function keyHeaders(raw: string | undefined | null): Record<string, string> {
  const key = normalizeApiKey(raw || '');
  return GEMINI_KEY_RE.test(key) ? { [KEY_HEADER]: key } : {};
}

export interface KeyTestResult {
  ok: boolean;
  /** ข้อความไทยพร้อมโชว์ — บอกตรงๆ ว่าตรวจสำเร็จ/ไม่สำเร็จเพราะอะไร ไม่แต่งเรื่อง */
  message: string;
  /** 'google' = ยิงตรงไปที่ Google สำเร็จ · 'network' = ยิงไม่ถึง (เน็ต/CORS) · 'server' = ตรวจผ่านเซิร์ฟเวอร์เราแทน */
  via: 'google' | 'network' | 'server';
  status?: number;
}

/**
 * ทดสอบว่าคีย์ใช้ได้จริงไหม — ยิงคำขอจิ๋วตรงไปที่ Google (maxOutputTokens 1 เพื่อไม่เปลืองโควตา)
 * ถ้ายิงไม่ถึง (เน็ต/CORS) จะบอกตรงๆ ว่า "ตรวจจากเครื่องไม่ได้" แล้วให้ตรวจผ่านเซิร์ฟเวอร์แทน
 * ไม่เดาว่าคีย์ใช้ได้ทั้งที่ยังไม่ได้ตรวจจริง
 */
export async function testGeminiKey(raw: string, timeoutMs = 15_000): Promise<KeyTestResult> {
  const key = normalizeApiKey(raw);
  const verdict = inspectApiKey(key);
  if (!verdict.ok) {
    return { ok: false, message: verdict.help, via: 'google' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GEMINI_TEST_URL, {
      method: 'POST',
      // แนบคีย์ทางหัวขอ ไม่ใช่ใน URL — จะได้ไม่ค้างใน log/proxy
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
        generationConfig: { maxOutputTokens: 1 },
      }),
      signal: controller.signal,
    });
    if (res.ok) {
      return { ok: true, message: 'คีย์นี้ใช้งานได้จริง — Gemini ตอบกลับมาแล้ว', via: 'google', status: res.status };
    }
    const body = await res.text().catch(() => '');
    const reason = /API key not valid|API_KEY_INVALID/i.test(body)
      ? 'Google บอกว่าคีย์นี้ไม่ถูกต้อง (API key not valid) — คัดลอกใหม่จาก https://aistudio.google.com/app/apikey'
      : /PERMISSION_DENIED|403/i.test(body)
        ? 'คีย์นี้ถูกปฏิเสธ (403) — อาจถูกปิดใช้งาน จำกัดสิทธิ์ หรือยังไม่ได้เปิดใช้ Generative Language API'
        : /RESOURCE_EXHAUSTED|429/i.test(body)
          ? 'คีย์ถูกต้อง แต่โควตา/อัตราการเรียกหมดชั่วคราว (429) — รอไม่กี่นาทีแล้วลองใหม่'
          : /404|not found/i.test(body)
            ? 'คีย์ผ่าน แต่โมเดล gemini-2.5-flash ไม่พร้อมให้เรียกจากคีย์นี้ — ลองส่งข้อความจริงในแชทดูอีกครั้ง'
            : `Google ตอบกลับด้วยรหัส ${res.status} — คีย์นี้อาจใช้ไม่ได้ (${body.slice(0, 120) || 'ไม่มีรายละเอียด'})`;
    return { ok: false, message: reason, via: 'google', status: res.status };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    const timedOut = /abort/i.test(msg);
    return {
      ok: false,
      via: 'network',
      message: timedOut
        ? 'ทดสอบไม่ทันเวลา (เน็ตช้า) — คีย์อาจใช้ได้ ลองกดทดสอบอีกครั้ง หรือลองส่งข้อความจริงในแชทดู'
        : 'ทดสอบจากเครื่องนี้ไม่ได้ (เน็ต/CORS) — ไม่ได้แปลว่าคีย์เสีย ระบบจะลองตรวจผ่านเซิร์ฟเวอร์ให้อีกทาง',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ทางสำรองเมื่อ testGeminiKey ยิงตรงไม่ถึง: ถามเซิร์ฟเวอร์ของเราว่าเห็นคีย์นี้ไหม
 * (ตรวจได้แค่ว่าเซิร์ฟเวอร์รับคีย์และสาย AI พร้อม — ไม่ได้พิสูจน์ว่าคีย์ถูกต้องกับ Google)
 */
export async function testKeyViaServer(raw: string): Promise<KeyTestResult> {
  const key = normalizeApiKey(raw);
  if (!GEMINI_KEY_RE.test(key)) {
    return { ok: false, message: inspectApiKey(key).help, via: 'server' };
  }
  try {
    const res = await fetch(apiUrl('/api/health'), { headers: keyHeaders(key) });
    if (!res.ok) return { ok: false, message: `เซิร์ฟเวอร์ตอบ ${res.status} — ตรวจจากทางนี้ไม่ได้`, via: 'server', status: res.status };
    const data: any = await res.json().catch(() => ({}));
    const source = data?.ai?.geminiKeySource;
    const ready = Boolean(data?.ai?.geminiKeyConfigured);
    if (source === 'client' && ready) {
      return { ok: true, message: 'เซิร์ฟเวอร์เห็นคีย์จากเครื่องนี้แล้ว และสาย AI พร้อมใช้ (ยังไม่ได้พิสูจน์กับ Google ตรงๆ)', via: 'server' };
    }
    if (ready) {
      return { ok: true, message: 'สาย AI พร้อมใช้ (เซิร์ฟเวอร์มีคีย์ของตัวเองอยู่แล้ว คีย์ในเครื่องจะถูกใช้เป็นตัวเลือกแรก)', via: 'server' };
    }
    return { ok: false, message: 'เซิร์ฟเวอร์ยังไม่พร้อมใช้คีย์นี้ — เช็คว่ารันเซิร์ฟเวอร์/deploy อยู่ หรือลองทดสอบตรงอีกครั้ง', via: 'server' };
  } catch {
    return { ok: false, message: 'ติดต่อเซิร์ฟเวอร์ของแอปไม่ได้ (ออฟไลน์?) — คีย์ถูกบันทึกไว้ในเครื่องแล้ว พอเน็ตมาได้ระบบจะใช้ให้อัตโนมัติ', via: 'server' };
  }
}
