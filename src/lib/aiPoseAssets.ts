/**
 * URL รูปท่ามาสคอตประจำชั้น AI — รวมไว้ที่เดียว
 *
 * ทำไมแยกไฟล์: เดิมรูปถูก import ไว้ในคอมโพเนนต์ป้ายอย่างเดียว ทำให้ "แคชล่วงหน้า" ไม่ได้
 * ทั้งที่ท่าของชั้นออฟไลน์คือท่าที่ต้องแสดงตอนไม่มีเน็ตพอดี — ถ้าไม่ดึงมาเก็บไว้ตั้งแต่ตอนออนไลน์ครั้งแรก
 * ตอนออฟไลน์จริงจะเห็นแต่ข้อความ (รูปโหลดไม่ขึ้น) ไฟล์นี้จึงเป็นแหล่งเดียวที่ทั้งป้ายและตัวแคชใช้อ้าง
 */
import poseGemini from '../assets/images/ai-poses/pose-gemini.webp';
import poseWorkers from '../assets/images/ai-poses/pose-workers.webp';
import posePublic from '../assets/images/ai-poses/pose-public.webp';
import poseOffline from '../assets/images/ai-poses/pose-offline.webp';
import poseOfflineMedia from '../assets/images/ai-poses/pose-offline-media.webp';
import type { AiPoseKey } from './aiTierPersona';

export const AI_POSE_URLS: Record<AiPoseKey, string> = {
  gemini: poseGemini,
  workers: poseWorkers,
  public: posePublic,
  offline: poseOffline,
  'offline-media': poseOfflineMedia,
};

/** ท่าที่ต้องมีติดเครื่องก่อนเพราะเป็นท่าของ "ตอนไม่มีเน็ต" */
export const OFFLINE_CRITICAL_POSES: Array<{ key: AiPoseKey; url: string }> = [
  { key: 'offline', url: poseOffline },
  { key: 'offline-media', url: poseOfflineMedia },
];

/**
 * ดึงรูปท่าออฟไลน์มาไว้ในแคชของ service worker (sw.js ใช้ cache-first กับ /assets/*)
 * เรียกครั้งเดียวตอนแอปโหลดเสร็จและยังออนไลน์ — ล้มเหลวเงียบๆ ได้ ไม่กระทบการใช้งาน
 */
export async function warmOfflinePoseCache(): Promise<void> {
  if (typeof fetch !== 'function') return;
  await Promise.all(
    OFFLINE_CRITICAL_POSES.map(async (p) => {
      try {
        await fetch(p.url, { cache: 'force-cache' });
      } catch {
        /* ออฟไลน์อยู่/แคชปฏิเสธ — ข้ามได้ ไม่ใช่เรื่องร้าย */
      }
    })
  );
}
