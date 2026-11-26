// ตัวจับทุกเส้นทาง /api/* ที่ไม่มี Functions รองรับ
// ถ้าไม่มีไฟล์นี้ _redirects (SPA fallback) จะเสิร์ฟ index.html ให้ fetch ที่เรียก API ผิดเส้นทาง
// ทำให้ client ได้ HTML มาแทน JSON แล้วงง — ตอบ 404 เป็น JSON ตรงๆ ดีกว่า
import { json, type Handler } from '../_shared';

export const onRequest: Handler = async ({ request }) => {
  const path = new URL(request.url).pathname;
  return json(
    {
      error: `ไม่พบ API เส้นทาง ${path} บน Cloudflare Pages`,
      hint: 'ถ้าเรียกจากโค้ดเก่า เช็คว่าสะกดเส้นทางถูกไหม หรือยังไม่ได้ deploy functions/ เวอร์ชันล่าสุด',
      available: [
        'GET /api/health',
        'POST /api/chat',
        'GET /api/public-ai/status',
        'GET /api/voice-note/status',
        'POST /api/voice-note/transcribe',
        'GET /api/cloud-sync/pull',
        'POST /api/cloud-sync/push',
        'GET /api/predict-restock',
        'GET /api/parts/biggo',
        'GET /api/parts/fiche/{models,search,matches,variants,pages,diagram}',
      ],
    },
    404
  );
};
