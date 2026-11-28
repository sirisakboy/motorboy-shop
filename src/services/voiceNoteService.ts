/**
 * MotorBoy Pro - Voice Notebook service (สมุดโน๊ตเสียงช่างมือเลอะ)
 *
 * โฟลว์: กด "จดงาน" (หรือพิมพ์สั่ง) -> อัดเสียงทันทีแบบ toggle (ไม่ต้องกดค้าง)
 *  -> หยุดด้วยปุ่มสต็อป หรือพูดคำหยุด ("หุบปากค่ะ" ฯลฯ)
 *  -> ส่งเสียงไปถอดเป็นข้อความที่เซิร์ฟเวอร์ด้วย Gemini AI
 *  -> ตกกลับเป็น Web Speech ฟรีถ้าเซิร์ฟเวอร์ล้มเหลว
 */

import { speechService } from './speechService';
import { localKeyHeaders } from '../lib/apiKeyStore';

export type NoteCategory = 'general' | 'broken-tool' | 'need-tool' | 'parts';
export type NoteSource = 'voice-server' | 'voice-browser' | 'typed';

export interface VoiceNote {
  id: string;
  text: string;
  category: NoteCategory;
  /** ป้ายเคสที่จด เช่น "Wave110i • คุณสมชาย" (ว่าง = โน้ตลอย) */
  caseLabel?: string;
  createdAt: string;
  source: NoteSource;
  /** เล่นเสียงต้นฉบับได้เฉพาะใน session (ไม่ persist) */
  audioUrl?: string;
}

export const NOTE_CATEGORY_LABEL: Record<NoteCategory, string> = {
  general: '📝 ทั่วไป',
  'broken-tool': '🔧 เครื่องมือพัง',
  'need-tool': '🛒 ต้องซื้อเพิ่ม',
  parts: '⚙️ อะไหล่',
};

/** คำหยุดอัด — สั้น ไม่ล้น UI (หลัก: "หุบปากค่ะ") */
export const STOP_PHRASES = [
  'หุบปากค่ะ',
  'หุบปากครับ',
  'หุบปาก',
  'หยุดจด',
  'หยุดบันทึก',
  'หยุดอัด',
  'เลิกจด',
  'พอแล้ว',
  'พอแค่นี้',
];

export function containsStopPhrase(text: string): boolean {
  const t = (text || '').replace(/\s+/g, '');
  return STOP_PHRASES.some((p) => t.includes(p.replace(/\s+/g, '')));
}

/** ตัดคำหยุด (และข้อความสั้นๆ ต่อท้าย) ออกจากโน้ตก่อนบันทึก */
export function stripStopPhrase(text: string): string {
  let out = text || '';
  for (const p of STOP_PHRASES) {
    const idx = out.lastIndexOf(p);
    if (idx >= 0) {
      out = out.slice(0, idx).trim();
      break;
    }
  }
  return out.replace(/[.,\s]+$/g, '').trim();
}

/** เดาหมวดจากเนื้อความ (ช่างแก้เองได้ทีหลัง) */
export function suggestCategory(text: string): NoteCategory {
  const t = (text || '').toLowerCase();
  if (/(พัง|หัก|แตก|เสียหาย|ใช้ไม่ได้|เจ๊ง)/.test(t) && /(ประแจ|บล็อก|ไขควง|คีม|เครื่องมือ|ปั๊ม|สว่าน|หินเจียร|แท่น|แม่แรง)/.test(t)) {
    return 'broken-tool';
  }
  if (/(ซื้อ|เบิก|สั่ง|เพิ่ม|อยากได้|ต้องมี|ขาด)/.test(t)) return 'need-tool';
  if (/(อะไหล่|เปลี่ยน|โซ่|สเตอร์|ผ้าเบรก|ยาง|หัวเทียน|น้ำมัน|แบต|หลอดไฟ|ลูกสูบ|วาล์ว|สายพาน|เม็ด|คลัตช์|จานเบรก|โช้ค|ปั๊มติ๊ก|กรอง)/.test(t)) {
    return 'parts';
  }
  return 'general';
}

export interface RecordingController {
  stop: () => Promise<{ blob: Blob; mimeType: string }>;
  cancel: () => void;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''];
  for (const t of candidates) {
    try {
      if (!t || MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      // ลองตัวถัดไป
    }
  }
  return '';
}

/**
 * เริ่มอัดเสียงแบบ toggle — ไม่ต้องกดค้าง
 * ระหว่างอัดจะเปิด Web Speech แบบ interim ควบคู่ (ถ้าเบราว์เซอร์รองรับ) เพื่อ
 *  1) โชว์ข้อความสด
 *  2) จับคำหยุด ("หุบปากค่ะ") แล้วหยุดอัตโนมัติ
 */
export async function startVoiceNoteRecording(opts: {
  onInterimText?: (text: string, isFinal: boolean) => void;
  onStopPhrase?: (interimText: string) => void;
  onError?: (message: string) => void;
} = {}): Promise<RecordingController> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('อุปกรณ์นี้อัดเสียงไม่ได้ (ต้องเปิดผ่าน HTTPS หรือ localhost)');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  let stopped = false;
  let stopPhraseFired = false;
  let interimText = '';

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const finishRecording = (): Promise<{ blob: Blob; mimeType: string }> =>
    new Promise((resolve) => {
      const done = () => {
        const type = recorder.mimeType || mimeType || 'audio/webm';
        resolve({ blob: new Blob(chunks, { type }), mimeType: type });
      };
      recorder.onstop = done;
      // กันค้าง: ถ้า onstop ไม่มาใน 1.5 วิ ตัดจบเอง
      setTimeout(() => {
        try {
          resolve({ blob: new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }), mimeType: recorder.mimeType || 'audio/webm' });
        } catch {
          // ignore
        }
      }, 1500);
    });

  const cleanup = () => {
    stopped = true;
    try {
      speechService.stopListening();
    } catch {
      // ignore
    }
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
  };

  recorder.start(250);

  // ผู้ช่วยฟังคำหยุดแบบ interim (best-effort — ไม่มีก็อัดต่อจนกดสต็อปเอง)
  try {
    speechService.startListening(
      (text, isFinal) => {
        if (stopped) return;
        if (isFinal) {
          interimText = text;
        } else if (!interimText) {
          // เก็บ interim ไว้โชว์สดเฉพาะตอนยังไม่มี final
          opts.onInterimText?.(text, false);
          interimText = text;
          if (!stopPhraseFired && containsStopPhrase(text)) {
            stopPhraseFired = true;
            opts.onStopPhrase?.(text);
          }
          return;
        }
        opts.onInterimText?.(text, isFinal);
        if (!stopPhraseFired && containsStopPhrase(text)) {
          stopPhraseFired = true;
          opts.onStopPhrase?.(text);
        }
      },
      () => {
        // state change — ไม่ต้องทำอะไร (ปุ่มสต็อปคุมเอง)
      }
    );
  } catch (err) {
    opts.onError?.('เปิดตัวช่วยฟังไม่ได้ — อัดต่อได้ กดสต็อปเองนะจ๊ะ');
  }

  let finishPromise: Promise<{ blob: Blob; mimeType: string }> | null = null;
  return {
    stop: () => {
      if (stopped && finishPromise) return finishPromise;
      cleanup();
      try {
        recorder.stop();
      } catch {
        // ignore
      }
      finishPromise = finishRecording();
      return finishPromise;
    },
    cancel: () => {
      cleanup();
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    },
  };
}

export interface TranscribeResult {
  text: string;
  provider: 'gemini';
}

/** ส่งเสียงไปถอดข้อความที่เซิร์ฟเวอร์ (ล้ม -> โยน error ให้ UI ตกกลับไปใช้ข้อความ interim) */
export async function transcribeVoiceNote(
  blob: Blob,
  mimeType: string,
  provider: 'gemini' = 'gemini'
): Promise<TranscribeResult> {
  const buf = await blob.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buf);
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  const res = await fetch('/api/voice-note/transcribe', {
    method: 'POST',
    // คีย์ที่ตั้งไว้ในเครื่อง (เมนูตั้งค่า > เชื่อมต่อ AI) ใช้กับงานถอดเสียงได้ด้วย
    headers: { 'Content-Type': 'application/json', ...localKeyHeaders() },
    body: JSON.stringify({ audioBase64: btoa(binary), mimeType, provider }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.text) {
    throw new Error(data?.error || 'ถอดเสียงไม่ได้');
  }
  return { text: stripStopPhrase(String(data.text)), provider: 'gemini' };
}

const NOTEBOOK_KEY = 'motorboy:notebook:v1';

export function loadNotes(): VoiceNote[] {
  try {
    const raw = localStorage.getItem(NOTEBOOK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveNotes(notes: VoiceNote[]): void {
  try {
    // audioUrl เป็น blob: เก็บไม่ได้ — ตัดทิ้งก่อน persist
    const slim = notes.map(({ audioUrl: _drop, ...rest }) => rest);
    localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(slim));
  } catch {
    // เต็ม/พังก็เงียบไว้ — โน้ตยังอยู่ใน memory
  }
}
