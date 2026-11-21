/**
 * MotorBoy Pro - Client Media Extractor (Image, Audio, Video Key-Frames)
 * เตรียมไฟล์ภาพ เสียง และวิดีโอ (ดึงเฟรมสำคัญ + แปลงฐาน 64) ให้ AI วิเคราะห์อาการและประเมินราคาได้แม่นยำ
 */

export interface ExtractedVideoResult {
  fileName: string;
  durationSec: number;
  frames: string[];
  thumbnail: string;
  inlineClip?: string;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('ไม่สามารถอ่านไฟล์ได้'));
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}

/**
 * ย่อขนาดรูปภาพให้เหมาะกับการส่ง API (สูงสุด 1280px, JPEG 0.84)
 */
export async function compressImageFile(file: File, maxDim = 1280, quality = 0.84): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined') return dataUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      if (scale >= 1 && dataUrl.length < 1_500_000) {
        resolve(dataUrl);
        return;
      }
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * อ่านไฟล์เสียง (รองรับ mp3, wav, webm, m4a, ogg) จำกัดขนาดไม่เกิน 10MB เพื่อส่งวิเคราะห์เสียงเครื่อง/อาการ
 */
export async function prepareAudioFile(file: File): Promise<{ dataUrl: string; fileName: string; sizeMb: number }> {
  const sizeMb = +(file.size / (1024 * 1024)).toFixed(2);
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('ไฟล์เสียงใหญ่เกิน 10MB กรุณาตัดให้สั้นลง (แนะนำ 5-30 วินาที)');
  }
  const dataUrl = await readFileAsDataUrl(file);
  return { dataUrl, fileName: file.name, sizeMb };
}

/**
 * ดึงเฟรมสำคัญจากวิดีโอ (4 เฟรมตลอดช่วงคลิป) เพื่อส่งให้ AI วิเคราะห์ภาพเคลื่อนไหว
 * และแนบไฟล์วิดีโอจริงเพิ่มถ้าขนาด <= 6MB เพื่อให้วิเคราะห์ได้ทั้งภาพและเสียงในคลิปเดียว
 */
export async function extractVideoKeyFrames(
  file: File,
  frameCount = 4
): Promise<ExtractedVideoResult> {
  if (typeof document === 'undefined') {
    throw new Error('Browser environment required for video extraction');
  }

  if (file.size > 60 * 1024 * 1024) {
    throw new Error('ไฟล์วิดีโอใหญ่เกิน 60MB กรุณาใช้คลิปสั้นลง (แนะนำ 5-20 วินาที)');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('โหลดวิดีโอช้าเกินกำหนด')), 15_000);
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('ไม่สามารถเปิดไฟล์วิดีโอนี้ได้'));
      };
      video.src = objectUrl;
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const scale = Math.min(1, 960 / Math.max(width, height));
    const targetW = Math.max(160, Math.round(width * scale));
    const targetH = Math.max(90, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('สร้าง canvas ดึงภาพไม่สำเร็จ');

    const frames: string[] = [];
    const safeCount = Math.max(1, Math.min(6, frameCount));
    for (let i = 0; i < safeCount; i++) {
      const ratio = safeCount === 1 ? 0.2 : (i + 0.5) / safeCount;
      const seekTime = Math.min(Math.max(0.05, duration * ratio), Math.max(0.05, duration - 0.05));
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => resolve(), 2000);
        video.onseeked = () => {
          clearTimeout(timer);
          resolve();
        };
        video.currentTime = seekTime;
      });
      ctx.drawImage(video, 0, 0, targetW, targetH);
      frames.push(canvas.toDataURL('image/jpeg', 0.8));
    }

    let inlineClip: string | undefined;
    if (file.size <= 6 * 1024 * 1024) {
      try {
        inlineClip = await readFileAsDataUrl(file);
      } catch {
        inlineClip = undefined;
      }
    }

    return {
      fileName: file.name,
      durationSec: Math.round(duration),
      frames,
      thumbnail: frames[0] || '',
      inlineClip,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
