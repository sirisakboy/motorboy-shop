/**
 * คลังคีย์ AI ประจำเครื่อง (localStorage) — คีย์ "ไม่ขึ้นคลาวด์ ไม่เข้า git"
 *
 * เหตุผลที่มีไฟล์นี้: คีย์ถูกบันทึกลง `AIConfig.geminiApiKey` ใน localStorage อยู่แล้ว
 * แต่ service ต่างๆ (aiService, voiceNoteService, หน้าตั้งค่า) ไม่ควรถือ App state ของ React —
 * ไฟล์นี้จึงอ่าน/เขียนตรงที่ localStorage เดียวกัน และมีตัวแคชในหน่วยความจำให้เรียกได้เร็ว
 * พร้อม subscribe() ให้ UI อัปเดตตอนคีย์เปลี่ยน
 */
import { inspectApiKey, isValidGeminiKey, keyHeaders, maskApiKey, normalizeApiKey } from './apiKeyUtils';

/** คีย์เดียวกันกับที่ App.tsx ใช้เก็บ AIConfig ผ่าน useLocalStorage */
export const AI_CONFIG_KEY = 'motorboy:ai_config';

let cache: string | null = null;
const listeners = new Set<() => void>();

function readFromStorage(): string {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    const key = typeof parsed?.geminiApiKey === 'string' ? parsed.geminiApiKey : '';
    return normalizeApiKey(key);
  } catch {
    // localStorage พัง/ถูกบล็อก/JSON เพี้ยน — ถือว่ายังไม่มีคีย์ (ระบบยังทำงานต่อด้วยสายสำรอง)
    return '';
  }
}

/** คีย์ Gemini ที่เก็บไว้ในเครื่องนี้ (string ว่าง = ยังไม่ได้ตั้ง) */
export function getLocalGeminiKey(): string {
  if (cache === null) cache = readFromStorage();
  return cache;
}

export function hasLocalGeminiKey(): boolean {
  return isValidGeminiKey(getLocalGeminiKey());
}

/** ข้อความสรุปไว้โชว์ใน UI เช่น "AIzaSy…Xy9z (39 ตัว)" — ไม่เคยโชว์คีย์เต็ม */
export function localKeySummary(): string {
  return maskApiKey(getLocalGeminiKey());
}

/**
 * บันทึกคีย์ลงเครื่อง — คืนค่าว่าสำเร็จไหมพร้อมเหตุผลไทย
 * คีย์ที่รูปแบบไม่ผ่านจะ "ไม่ถูกบันทึก" กันผู้ใช้เก็บของที่ใช้งานไม่ได้ไว้แล้วงุนงงตอน AI เงียบ
 */
export function saveLocalGeminiKey(raw: string): { saved: boolean; message: string; key: string } {
  const key = normalizeApiKey(raw);
  const verdict = inspectApiKey(key);
  if (!verdict.ok) {
    return { saved: false, message: verdict.help, key };
  }
  try {
    const rawStored = localStorage.getItem(AI_CONFIG_KEY);
    let parsed: any = {};
    if (rawStored) {
      try { parsed = JSON.parse(rawStored) || {}; } catch { parsed = {}; }
    }
    parsed.geminiApiKey = key;
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(parsed));
    cache = key;
    emit();
    return { saved: true, message: `บันทึกคีย์ไว้ในเครื่องนี้แล้ว — ${maskApiKey(key)}`, key };
  } catch (err: any) {
    cache = null;
    return { saved: false, message: 'บันทึกไม่สำเร็จ — เครื่องนี้ปิดกั้นการเก็บข้อมูลในเบราว์เซอร์ (localStorage) ลองเช็กโหมดไม่ระบุตัวตน/ตั้งค่าความเป็นส่วนตัว', key };
  }
}

/** ลบคีย์ออกจากเครื่อง (กลับมาใช้คีย์ของเซิร์ฟเวอร์/โหมดสำรอง) */
export function clearLocalGeminiKey(): { saved: boolean; message: string } {
  try {
    const rawStored = localStorage.getItem(AI_CONFIG_KEY);
    if (rawStored) {
      let parsed: any = {};
      try { parsed = JSON.parse(rawStored) || {}; } catch { parsed = {}; }
      delete parsed.geminiApiKey;
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(parsed));
    }
    cache = '';
    emit();
    return { saved: true, message: 'ลบคีย์ออกจากเครื่องนี้แล้ว — ระบบจะใช้คีย์ของเซิร์ฟเวอร์ (ถ้ามี) หรือโหมดสำรองต่อ' };
  } catch {
    cache = null;
    return { saved: false, message: 'ลบไม่สำเร็จ — เข้าถึงที่เก็บข้อมูลของเบราว์เซอร์ไม่ได้' };
  }
}

/** หัวขอสำหรับแนบคีย์ไปกับคำขอของแอป (ว่างเปล่าถ้าไม่มีคีย์ที่ใช้งานได้) */
export function localKeyHeaders(): Record<string, string> {
  return keyHeaders(getLocalGeminiKey());
}

/** ผูกตัวแคชกับค่าที่ React เก็บไว้ (เรียกหลัง setAiConfig) กันสองที่อ่านค่าไม่ตรงกัน */
export function syncLocalGeminiKey(configKey: string | undefined | null): void {
  const next = normalizeApiKey(configKey || '');
  if (next !== cache) {
    cache = next;
    emit();
  }
}

export function subscribeApiKeyStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** อ่านค่าใหม่จากที่เก็บจริง (เช่นหลังเปิดแอป/สลับแท็บกลับมา) */
export function refreshApiKeyStore(): string {
  cache = readFromStorage();
  emit();
  return cache;
}

function emit(): void {
  for (const fn of Array.from(listeners)) {
    try { fn(); } catch { /* ตัวฟังพังห้ามขวางการบันทึกคีย์ */ }
  }
}
