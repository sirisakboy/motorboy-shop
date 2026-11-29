// GET /api/public-ai/status — สถานะ "ทุกสาย AI" บน Cloudflare แผนฟรี
//
// ต่างจากเดิมตรงที่ endpoint นี้Probe ชุดสำรองฟรีไม่ใช้คีย์ (Pollinations / DuckDuckGo) จริงๆ
// แล้วรายงานตรงๆ — เดิมรายการ providers ไม่มีสองตัวนี้ หน้าตั้งค่าจึงขึ้น "ติดต่อไม่ได้" ค้างทั้งที่
// ยังไม่เคยลองติดต่อเลย ตอนนี้ร้านเห็นสถานะจริงของทุกสายก่อนตัดสินใจ
//
// สายที่รายงาน: Gemini (คีย์เครื่องร้าน/secret) → Workers AI (ผูกอัตโนมัติ ฟรี) →
//               ชุดสำรองไม่ใช้คีย์ (Pollinations → DuckDuckGo → Duck Search) → สำรองในเครื่อง
// พร้อม "โมเดลอัตโนมัติตามฟังก์ชัน" จากแคตตาล็อกกลาง (ที่เดียวกับ server.ts และหน้าตั้งค่า)
//
// กันยิง probe ทุกครั้งที่เปิดหน้าตั้งค่า: แคชผลไว้ 60 วิใน isolate (กด ?force=1 เพื่อบังคับเช็คใหม่)
import { json, getQuota, type Handler } from '../../_shared';
import { getPublicAiStatus } from '../../../src/services/publicAiService';
import { OFFLINE_AI_ID, OFFLINE_AI_LABEL, OFFLINE_AI_MODEL } from '../../../src/lib/offlineIsanAi';
import { autoModelsSummary, WORKERS_AI_MODELS } from '../../../src/lib/aiModelCatalog';

const CACHE_TTL_MS = 60_000;
let probeCache: { at: number; providers: any[] } | null = null;

export const onRequestGet: Handler = async ({ request, env }) => {
  const quota = await getQuota(env);
  const workersAiReady = Boolean(env.AI);
  const geminiReachable = Boolean(env.GEMINI_API_KEY);

  let force = false;
  try {
    force = new URL(request.url).searchParams.get('force') === '1';
  } catch {
    /* URL เพี้ยนถือว่าไม่ force */
  }

  let publicProviders: any[] | null = !force && probeCache && Date.now() - probeCache.at < CACHE_TTL_MS ? probeCache.providers : null;
  if (!publicProviders) {
    try {
      // เพดาน 6 วิต่อ probe — หน้าตั้งค่าต้องไม่ค้างนาน สายนี้คือ "สำรอง" ไม่ใช่สายหลัก
      const st = await getPublicAiStatus(6_000);
      publicProviders = st.providers;
      probeCache = { at: Date.now(), providers: publicProviders };
    } catch {
      publicProviders = [];
    }
  }

  const providers = [
    {
      id: 'gemini',
      name: 'Google Gemini (ใส่คีย์ในแอปได้ ไม่ต้องพึ่ง secret)',
      reachable: geminiReachable,
      note: geminiReachable
        ? `พร้อมใช้ (${env.GEMINI_MODEL || 'gemini-4-hydrogen'}) วันนี้ใช้ไป ${quota.chat} ครั้ง — คีย์อาจมาจากเครื่องร้านหรือจาก secret ของ deploy`
        : 'ยังไม่มีคีย์ — ใส่ได้ที่ ตั้งค่า > เชื่อมต่อ AI (เก็บในเครื่องร้าน) หรือรัน npm run cf:secret:gemini',
    },
    {
      id: 'workers-ai',
      name: 'Cloudflare Workers AI (ฟรี ไม่ต้องมีคีย์)',
      reachable: workersAiReady,
      note: workersAiReady
        ? `ผูกอัตโนมัติกับ Pages — แชท: ${WORKERS_AI_MODELS.chat[0]}, วิเคราะห์รูป: ${WORKERS_AI_MODELS.vision[0]} (ใช้เมื่อ Gemini เกินโควต้า)`
        : 'ไม่พบ binding AI (ปกติ Pages ผูกให้อัตโนมัติ ลอง deploy ใหม่)',
    },
    ...(publicProviders || []),
    {
      id: OFFLINE_AI_ID,
      model: OFFLINE_AI_MODEL,
      name: OFFLINE_AI_LABEL,
      reachable: true,
      note: 'ชั้นท้ายสุดของแคสเคด v2: ตอบภาษาอีสานได้เสมอแม้เน็ต/AI ล่มทั้งหมด (วัน-เวลา, คิวงาน, แนวราคาจากบิลร้าน, คู่มือ EV)',
    },
  ];

  const anyReachable = providers.some((p) => p.reachable); // สำรองในเครื่องตอบได้เสมอ = ร้านไม่ตาย

  return json({
    status: anyReachable ? 'ok' : 'degraded',
    connected: anyReachable,
    needsKey: false,
    runtime: 'cloudflare-pages-functions',
    message: anyReachable
      ? 'พร้อมตอบ — Gemini/Workers AI/ชุดสำรองไม่ใช้คีย์ อย่างน้อยหนึ่งสายพร้อม และมีคำตอบสำรองในเครื่องเสมอ'
      : 'ยังไม่มี AI คลาวด์พร้อม — ระบบจะตอบด้วยข้อความสำรองภาษาไทย ใส่คีย์ Gemini ในหน้าตั้งค่าแล้วจะแม่นขึ้นทันที',
    providers,
    autoModels: autoModelsSummary(),
    quota: { date: quota.date, geminiChat: quota.chat, geminiTranscribe: quota.transcribe },
  });
};
