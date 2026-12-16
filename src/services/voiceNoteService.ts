/**
 * MotorBoy Pro - Voice Notebook service (สมุดโน้ตเสียงช่างมือเลอะ)
 *
 * Notebook voice notes and Android live speech input share transcribeVoiceNote and
 * `/api/voice-note/transcribe`, which sends captured clips to Cloudflare Workers AI Whisper.
 * Notebook uses MediaRecorder; Android uses its MediaRecorder/VAD speech adapter. If Whisper is
 * unavailable, type instead; Android does not call native SpeechRecognizer.
 */

import { apiUrl } from '../lib/apiUrl';
import { requestDeviceStream, stopDeviceStream } from '../lib/devicePermissions';
import { WHISPER_MAX_RAW_BYTES } from '../lib/voiceEngine';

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

/** วลีหยุดเดิมที่อาจถูกถอดติดท้ายโน้ต; ไม่ได้หยุด MediaRecorder ระหว่างอัด */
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

/** ตัดวลีหยุดเดิม (และข้อความสั้น ๆ ต่อท้าย) หากติดมาในผลถอดเสียง — ไม่ควบคุมการอัด */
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
 * เริ่มอัดเสียงแบบ toggle — ใช้ MediaRecorder เพียงตัวเดียวตลอดการอัด
 * ห้ามเปิด SpeechRecognition ซ้อนกับ getUserMedia เพราะ Android/WebView อาจแย่ง input ไมค์กัน
 * และการเปิด SpeechRecognition ระหว่าง dialog/สตรีมไมค์ยังทำงานเพิ่มโอกาสโดนปฏิเสธสิทธิ์
 */
export async function startVoiceNoteRecording(): Promise<RecordingController> {
  const stream = await requestDeviceStream({ audio: true }, 'microphone');
  const mimeType = pickMimeType();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (err) {
    stopDeviceStream(stream);
    throw err;
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  let finishPromise: Promise<{ blob: Blob; mimeType: string }> | null = null;
  let finishResolved = false;
  const finishRecording = (): Promise<{ blob: Blob; mimeType: string }> => {
    if (finishPromise) return finishPromise;
    finishPromise = new Promise((resolve) => {
      const resolveRecording = () => {
        if (finishResolved) return;
        finishResolved = true;
        const type = recorder.mimeType || mimeType || 'audio/webm';
        resolve({ blob: new Blob(chunks, { type }), mimeType: type });
      };
      // Register before recorder.stop() so even a fast stop event cannot be missed.
      recorder.onstop = resolveRecording;
      // A broken WebView must not leave the notebook spinner waiting forever.
      setTimeout(resolveRecording, 1500);
    });
    return finishPromise;
  };

  try {
    recorder.start(250);
  } catch (err) {
    stopDeviceStream(stream);
    throw err;
  }

  return {
    stop: () => {
      const result = finishRecording();
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // finishRecording() has a timeout fallback.
      } finally {
        stopDeviceStream(stream);
      }
      return result;
    },
    cancel: () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore teardown errors.
      } finally {
        stopDeviceStream(stream);
      }
    },
  };
}

export interface TranscribeResult {
  text: string;
  provider: 'workers-ai';
}

/** Android 8.1 WebView may not implement Blob.arrayBuffer(); FileReader is supported there. */
async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error('อ่านไฟล์เสียงไม่สำเร็จ'));
      reader.onabort = () => reject(new Error('การอ่านไฟล์เสียงถูกยกเลิก'));
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const comma = result.indexOf(',');
        const base64 = comma >= 0 ? result.slice(comma + 1) : '';
        if (!base64) reject(new Error('ไฟล์เสียงว่างเปล่า'));
        else resolve(base64);
      };
      try {
        reader.readAsDataURL(blob);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  // Node/test fallback; older Android WebViews take the FileReader branch above.
  const buf = await blob.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buf);
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** ส่งเสียงไป Cloudflare Workers AI Whisper; หากไม่พร้อม/ล้มเหลวให้พิมพ์ข้อความแทน */
export async function transcribeVoiceNote(
  blob: Blob,
  mimeType: string,
  signal?: AbortSignal,
): Promise<TranscribeResult> {
  if (blob.size <= 0) throw new Error('ไฟล์เสียงว่างเปล่า');
  if (blob.size > WHISPER_MAX_RAW_BYTES) {
    throw new Error(`ไฟล์เสียงเกินขนาดที่ Whisper รองรับ (${WHISPER_MAX_RAW_BYTES} ไบต์) — อัดเป็นคลิปสั้นลงหรือพิมพ์ข้อความแทน`);
  }
  const audioBase64 = await blobToBase64(blob);
  const res = await fetch(apiUrl('/api/voice-note/transcribe'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
    ...(signal ? { signal } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.text) {
    throw new Error(data?.error || 'ถอดเสียงไม่ได้ — พิมพ์ข้อความแทนได้');
  }
  if (data.provider !== 'workers-ai') {
    throw new Error('เซิร์ฟเวอร์ส่งผลจากผู้ให้บริการที่ไม่รู้จัก — ไม่บันทึกผลถอดเสียงนี้');
  }
  return { text: stripStopPhrase(String(data.text)), provider: 'workers-ai' };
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
