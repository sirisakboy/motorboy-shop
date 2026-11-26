// GET /api/public-ai/status — สถานะสาย AI บน Cloudflare แผนฟรี
// deploy นี้ไม่ใช้ Pollinations/DuckDuckGo (ฟรีแต่ไม่เสถียร + ยิงออกนอกบ่อยกิน CPU) — สายจริงคือ
// Gemini (ถ้าตั้ง secret) → Workers AI (โควต้าฟรีรายวัน ไม่ต้องมีคีย์) → สำรองในเครื่อง
// ตอบรูปเดียวกับที่ SettingsModal/aiService คาดหวัง: { status, connected, providers[] }
import { json, getQuota, type Handler } from '../../_shared';

export const onRequestGet: Handler = async ({ env }) => {
  const quota = await getQuota(env);
  const workersAiReachable = Boolean(env.AI);
  const geminiReachable = Boolean(env.GEMINI_API_KEY);
  const anyReachable = geminiReachable || workersAiReachable; // สำรองในเครื่องตอบได้เสมอ = ไม่ตาย

  return json({
    status: anyReachable ? 'ok' : 'degraded',
    connected: anyReachable,
    needsKey: false,
    runtime: 'cloudflare-pages-functions',
    message: anyReachable
      ? 'พร้อมตอบ (Gemini/Workers AI อย่างน้อยหนึ่งตัวพร้อม) — และมีคำตอบสำรองในเครื่องเสมอ'
      : 'ยังไม่มี AI คลาวด์พร้อม — ระบบจะตอบด้วยข้อความสำรองภาษาไทย ตั้ง GEMINI_API_KEY แล้วจะแม่นขึ้นทันที',
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini (ต้องมีคีย์)',
        reachable: geminiReachable,
        note: geminiReachable
          ? `พร้อมใช้ (${env.GEMINI_MODEL || 'gemini-2.5-flash'}) วันนี้ใช้ไป ${quota.chat} ครั้ง`
          : 'ยังไม่ตั้งคีย์ — รัน: npx wrangler pages secret put GEMINI_API_KEY --project-name motorboy-shop',
      },
      {
        id: 'workers-ai',
        name: 'Cloudflare Workers AI (ฟรี ไม่ต้องมีคีย์)',
        reachable: workersAiReachable,
        note: workersAiReachable
          ? 'ผูกอัตโนมัติกับ Pages — โควต้าฟรีรายวัน ใช้เป็นสำรองเมื่อ Gemini ไม่ตอบ'
          : 'ไม่พบ binding AI (ปกติ Pages ผูกให้อัตโนมัติ ลอง deploy ใหม่)',
      },
      {
        id: 'local-fallback',
        name: 'คำตอบสำรองในเครื่อง',
        reachable: true,
        note: 'ตอบภาษาไทยได้เสมอแม้เน็ต/AI ล่มทั้งหมด (วัน-เวลา, ทักทาย, แนะนำเครื่องมือออฟไลน์)',
      },
    ],
    quota: { date: quota.date, geminiChat: quota.chat, geminiTranscribe: quota.transcribe },
  });
};
