import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { findModelSpec } from "./src/data/brandDatabase.ts";
import { POPULAR_PARTS_CATALOG } from "./src/services/biggoService.ts";
import { base64ToBytes, biggoConfigured, biggoSearchByImage, BigGoApiError } from "./src/lib/biggoOpenApi";
import {
  PssError,
  pssFailure,
  pssParseArray,
  PSS_TIMEOUT_MS,
  attr as ficheAttr,
  elementById as ficheElementById,
  elementsByClass as ficheElementsByClass,
  findTags as ficheFindTags,
  firstBoldText as ficheFirstBoldText,
  firstImgSrc as ficheFirstImgSrc,
} from "./functions/_fiche.ts";
import { decodeHtmlEntities } from "./src/lib/htmlEntities.ts";
import crypto from "crypto";
import { checkShopInventoryPin, SHOP_INVENTORY_PIN_HEADER } from "./src/lib/shopInventoryPin.ts";
import {
  MAX_CLOUD_INVENTORY_ITEMS,
  MAX_CLOUD_INVENTORY_TOMBSTONES,
  mergeCloudInventory,
  normalizeCloudInventoryItem,
  normalizeInventoryTombstone,
  type CloudInventoryItem,
  type InventoryTombstone,
} from "./src/lib/inventorySync.ts";
import {
  fieldSymptomSyncRecords,
  isFieldSymptomTombstone,
  normalizeFieldSymptomSyncRecords,
  toCloudFieldSymptomRecord,
} from "./src/services/fieldSymptomService.ts";
import { AI_TOTAL_BUDGET_MS, autoModelsSummary, attemptBudget, detectAiTask, GEMINI_MODELS, GEMINI_THINKING_LEVELS } from "./src/lib/aiModelCatalog";
import { generateGeminiContent, type GeminiInlineData } from "./src/lib/geminiApi.ts";
import { diagnoseGeminiFailure } from "./src/lib/geminiDiagnostics.ts";
import { testGeminiConnection } from "./src/lib/geminiProbe.ts";
import { createAiTextRedactor } from "./src/lib/aiPrivacy.ts";
import { buildSystemInstruction } from "./functions/api/chat.ts";
import { parseDataUrl } from "./functions/_shared.ts";
import { WHISPER_MAX_RAW_BYTES } from "./src/lib/voiceEngine.ts";
// Chat fallback: Local-0.1 always remains available when the server-side Gemini key is absent or a request fails.
import { offlineIsanProbe, OFFLINE_AI_ID, OFFLINE_AI_MODEL } from "./src/lib/offlineIsanAi.ts";
import { answerOfflineGarage } from "./src/lib/offlineGarageAi.ts";
import { groundedPartsAnswer } from "./src/lib/partsKnowledge.ts";
import { groundedShopPartsAnswer } from './src/lib/shopKnowledgeBridge.ts';
import {
  appendMotozmoGuideContext,
  formatMotozmoGuideContext,
  getMotozmoGuidesForMessage,
  MOTOZMO_REFERENCE_POLICY,
} from './src/lib/motozmoKnowledge.ts';
// ตารางแบ่งแผนก AI — แหล่งเดียวกับ functions/api/chat.ts และหน้าตั้งค่า (ห้ามแก้ข้างเดียว)
import { routeDepartment, planForDepartment, routeLogLine, departmentSummary, DEPARTMENT_SHORT_NAME } from "./src/lib/aiDepartments.ts";
import {
  getAgentConfigs,
  getAgentStates,
  startAgent,
  stopAgent,
  runAgent,
  startAllAgents,
  stopAllAgents,
  checkStock,
  checkJobs,
  analyzeSymptoms,
  validateInvoice,
  setWatchedInventory,
  setWatchedJobs,
  getWatchedCounts,
} from "./src/services/agentWorkerService.ts";

dotenv.config();

// โปรเจกต์นี้ "ไม่ผูกกับ Google Cloud / Firestore แล้ว" (ข้อมูลร้านอยู่ในเครื่องร้าน + Cloudflare D1 ตอน deploy)
// ตาข่ายนิรภัยระดับกระบวนการ: Promise ที่หลุดโดยไม่มีใคร catch
// ค่าเริ่มต้นของ Node จะทำให้เซิร์ฟเวอร์พังทั้งตัวทันที — เจอจริงตอนยิง cloud-sync พร้อมกันสองคำขอ
// เปลี่ยนเป็น log ดังๆ แล้วเดินต่อ (ร้านต้องไม่ดับเพราะ promise ตัวเดียว)
process.on('unhandledRejection', (reason: any) => {
  const msg = String(reason?.message || reason || 'unknown').slice(0, 300);
  console.error('[unhandledRejection] มี Promise reject โดยไม่มีตัวจัดการ (เซิร์ฟเวอร์ยังทำงานต่อ):', msg);
});

// export ไว้ให้เทสต์เชิงพฤติกรรม (scripts/express-ai-test.ts) นำไปยิงจริงบนพอร์ตสุ่มได้
// โดยไม่ต้อง listen ทับพอร์ตของร้าน (ดู MOTORBOY_NO_LISTEN ท้ายไฟล์)
export const app = express();
const PORT = Number(process.env.PORT) || 3000;

// อยู่หลัง reverse proxy (AI Studio / Cloud Run) — ต้องเชื่อ X-Forwarded-For 1 ชั้น
// ไม่งั้น req.ip เป็น IP ของพร็อกซีทุกคำขอ แล้วทุกเครื่องจะแชร์โควต้า rate limit ก้อนเดียวกัน
app.set('trust proxy', 1);
app.disable('x-powered-by');

// รับ body ใหญ่ (รูป/เสียง base64) เฉพาะเส้นทางที่ต้องใช้ — ที่เหลือจำกัด 2MB กันยิงข้อมูลก้อนโตใส่เซิร์ฟเวอร์
const largeJson = express.json({ limit: "25mb" });
const smallJson = express.json({ limit: "2mb" });
const LARGE_BODY_PATHS = ["/api/chat", "/api/voice-note/transcribe", "/api/cloud-sync/push", "/api/parts/biggo/search"];
app.use((req, res, next) => (LARGE_BODY_PATHS.includes(req.path) ? largeJson : smallJson)(req, res, next));

// --- Rate Limiter (in-memory, per IP) ---
// Rate limit ใช้คุม API ของร้านต่อ IP; transcription ยังอาจติดโควต้าของ runtime/model
const rateLimitStore = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || '30', 10) || 30; // max requests per window per IP

function rateLimiter(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const record = rateLimitStore.get(ip);

  if (!record || now > record.resetTime) {
    rateLimitStore.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }

  record.count++;
  if (record.count > RATE_LIMIT_MAX) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      ok: false,
      code: 'request_rate_limited',
      message: 'คำขอ API ถี่เกินไป — กรุณารอสักครู่ก่อนลองใหม่',
      retryAfterSeconds,
    });
    return;
  }
  next();
}

// Clean up stale entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of rateLimitStore) {
    if (now > record.resetTime) rateLimitStore.delete(ip);
  }
}, 5 * 60_000);

// Apply rate limiter to API routes
app.use('/api', rateLimiter);

// --- Input Sanitization ---
function sanitizeInput(input: string): string {
  if (typeof input !== 'string') return '';
  // Remove potential prompt injection patterns
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
    // ตัดเฉพาะ "<" ที่เปิดแท็ก/คอมเมนต์จริง — กฎเดียวกับ functions/_shared.ts
    // (เดิมสองฝั่งกฎไม่เหมือนกัน: Functions ลบ '<' '>' ทุกตัวทำให้ข้อความช่างอย่าง "ระยะฟรี <25 มม." เพี้ยน)
    .replace(/<(?=[a-zA-Z!/?])/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, 20_000); // เพดานเดียวกับฝั่ง Functions
}

function routeIntent(text: string): "VALIDATE_BILL" | "ADD_LABOR" | "ADD_PART_SELLING_PRICE" | "SEARCH_ONLY" {
  if (/(ตรวจสอบ|เช็ค.*อีกที|ย้อนกลับ|ผิดปกติ|ถูกต้องไหม|สรุป)/.test(text)) {
    return "VALIDATE_BILL"; // ห้าม search
  }
  if (/(ค่าแรง|ค่าใส่|ค่าช่าง)\s*(\d+)/.test(text)) {
    return "ADD_LABOR";
  }
  if (/.*\s+(\d+)\s*(บาท)?/.test(text)) {
    return "ADD_PART_SELLING_PRICE";
  }
  return "SEARCH_ONLY";
}

// BigGo Thailand Motorcycle Parts Search API Endpoint
app.get("/api/parts/biggo", async (req, res) => {
  const rawQuery = ((req.query.q as string) || "").trim();
  const query = rawQuery.toLowerCase();
  // ตอบ { configured, query, items } เหมือน Cloudflare Functions เป๊ะ — configured = ตั้งใบรับรอง BigGo ไว้แล้ว
  const biggoCreds = {
    clientId: String(process.env.BIGGO_CLIENT_ID || ""),
    clientSecret: String(process.env.BIGGO_CLIENT_SECRET || ""),
    apiDomain: process.env.BIGGO_API_DOMAIN || undefined,
    authDomain: process.env.BIGGO_AUTH_DOMAIN || undefined,
  };
  const configured = biggoConfigured(biggoCreds);
  const reply = (items: any[]) => res.json({ configured, query, items });

  if (!query) {
    reply([]);
    return;
  }

  // Intent Routing: If validate or check summary, do not search
  if (routeIntent(rawQuery) === "VALIDATE_BILL") {
    reply([]);
    return;
  }

  // 1. Strict Intent Filtering: Reject queries that are clearly not looking for a physical part
  const noiseWords = [
    'สวัสดี', 'ครับ', 'ค่ะ', 'ลูกพี่', 'ช่างบอย', 'เป็นหยัง', 'สตาร์ทไม่ติด', 'ช่วยดู', 'ลูกค้า', 'คุณ', 
    'ราคา', 'เท่าไหร่', 'กี่บาท', 'แนะนำ', 'วิธี', 'ทำยังไง', 'ทำไม', 'คืออะไร', 'ขอบคุณ', 'โอเค'
  ];
  
  const hasNoise = noiseWords.some(w => query.includes(w));
  if (hasNoise && query.length > 20) {
    reply([]);
    return;
  }

  if (noiseWords.includes(query)) {
    reply([]);
    return;
  }

  const matched = POPULAR_PARTS_CATALOG.filter(item => {
    const matchName = item.name.toLowerCase().includes(query);
    const matchPartNo = item.partNo?.toLowerCase().includes(query);
    const matchModel = item.compatibleModels.some(m => m.toLowerCase().includes(query) || query.includes(m.toLowerCase()));
    return matchName || matchPartNo || matchModel;
  });

  if (matched.length > 0) {
    reply(matched);
    return;
  }

  // Rule 5: ห้ามสร้างอะไหล่ราคา 0 บาท หรือชื่อขึ้นต้นด้วย "ค้นหาอะไหล่:" เด็ดขาด
  reply([]);
});

// POST /api/parts/biggo/search — ค้นราคาตลาดจากรูปถ่ายอะไหล่ผ่านใบรับรองทางการของร้าน (mirror CF Functions)
// body: { image: base64, mime?, limit? } · secret อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น ไม่เคยออกไปถึงเบราว์เซอร์
const BIGGO_SEARCH_CACHE = new Map<string, { at: number; data: any }>();
const BIGGO_SEARCH_TTL_MS = 10 * 60_000;
const BIGGO_MAX_IMAGE_BYTES = 2_000_000;

app.post("/api/parts/biggo/search", async (req, res) => {
  const creds = {
    clientId: String(process.env.BIGGO_CLIENT_ID || ""),
    clientSecret: String(process.env.BIGGO_CLIENT_SECRET || ""),
    apiDomain: process.env.BIGGO_API_DOMAIN || undefined,
    authDomain: process.env.BIGGO_AUTH_DOMAIN || undefined,
  };
  if (!biggoConfigured(creds)) {
    res.status(503).json({
      ok: false,
      reason: "not_configured",
      message: "ยังไม่ตั้งใบรับรอง BigGo บนเซิร์ฟเวอร์ — ตั้ง BIGGO_CLIENT_ID และ BIGGO_CLIENT_SECRET ใน .env แล้วรีสตาร์ท",
    });
    return;
  }
  const payload: any = req.body || {};
  const base64 = String(payload.image || "").replace(/^data:[^;]+;base64,/, "");
  if (!base64 || base64.length < 64) {
    res.status(400).json({ ok: false, reason: "bad_image", message: "ไม่มีรูปอะไหล่ส่งมาค้น" });
    return;
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    res.status(400).json({ ok: false, reason: "bad_image", message: "รูปที่ส่งมาไม่ใช่ base64 ที่ถอดได้" });
    return;
  }
  if (bytes.length > BIGGO_MAX_IMAGE_BYTES) {
    res.status(413).json({ ok: false, reason: "too_large", message: "รูปใหญ่เกิน 2 MB — ถ่ายใหม่ให้ใกล้ชิ้นงานขึ้นจ้า" });
    return;
  }
  const mime = String(payload.mime || "image/jpeg");
  const limit = Math.min(Math.max(Number(payload.limit) || 24, 1), 40);
  const searchType = process.env.BIGGO_SEARCH_TYPE || undefined;

  // แคชด้วยลายนิ้วมือ SHA-256 ของรูป — ถ่ายซ้ำใบเดิมไม่เผาโควตาใบรับรอง
  const key = `biggo:search:${crypto.createHash("sha256").update(Buffer.from(bytes)).digest("hex")}:${limit}`;
  const cached = BIGGO_SEARCH_CACHE.get(key);
  if (cached && Date.now() - cached.at < BIGGO_SEARCH_TTL_MS) {
    res.json({ ...cached.data, cached: true });
    return;
  }
  try {
    const items = await biggoSearchByImage(creds, bytes, mime, { limit, type: searchType });
    const out = { ok: true, source: "biggo", items, cachedAt: Date.now() };
    BIGGO_SEARCH_CACHE.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err) {
    if (err instanceof BigGoApiError) {
      const status = err.reason === "auth" || err.reason === "bad_response" ? 502 : 503;
      res.status(status).json({ ok: false, reason: err.reason, message: err.message });
      return;
    }
    res.status(503).json({ ok: false, reason: "upstream", message: `ค้น BigGo ไม่ได้: ${String(err)}` });
  }
});

// Explicit low-cost connection test. The fixed probe contains no customer, invoice, inventory, or chat data.
app.post("/api/ai/check", (req, res, next) => {
  const key = `gemini-check:${req.ip || req.socket.remoteAddress || 'unknown'}`;
  const now = Date.now();
  const record = rateLimitStore.get(key);
  if (!record || now > record.resetTime) {
    rateLimitStore.set(key, { count: 1, resetTime: now + 60_000 });
  } else if (record.count >= 3) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      ok: false,
      code: 'rate_limited',
      message: 'ระบบจำกัดการทดสอบชั่วคราว — คำขอนี้ยังไม่ได้เรียก Gemini',
      nextStep: `ลองทดสอบใหม่ได้ใน ${retryAfterSeconds} วินาที`,
      retryAfterSeconds,
      diagnosticOnly: true,
      runtime: 'express',
    });
    return;
  } else {
    record.count += 1;
  }
  next();
}, async (_req, res) => {
  const result = await testGeminiConnection(process.env.GEMINI_API_KEY);
  res.json({ ...result, runtime: 'express' });
});

// Configuration diagnostics only: do not probe a provider or send chat data from this endpoint.
app.get("/api/public-ai/status", (_req, res) => {
  const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());
  res.json({
    status: "ok",
    connected: true,
    purpose: "diagnostics-only",
    runtime: "express",
    chatCascade: ["gemini", "offline-isan"],
    message: "แสดงเฉพาะการตั้งค่า runtime; ไม่ทดสอบ key กับ Gemini และไม่ส่งข้อความผู้ใช้",
    providers: [
      {
        id: "gemini",
        name: "Google Gemini",
        configured: geminiReady,
        model: GEMINI_MODELS.chat[0],
        modelFallbacks: [],
        note: geminiReady
          ? "มี GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์; health check นี้ไม่ยืนยันว่า key/โควต้าเรียก API ได้"
          : "ยังไม่มี GEMINI_API_KEY — แชทจะ fallback เป็น Local-0.1",
      },
      {
        id: OFFLINE_AI_ID,
        model: OFFLINE_AI_MODEL,
        name: "Local-0.1",
        configured: true,
        note: "ชั้น fallback ในเครื่องพร้อมเสมอ",
      },
      {
        id: "workers-ai-whisper",
        name: "Cloudflare Workers AI Whisper (speech-to-text only)",
        configured: false,
        model: undefined,
        maxRawBytes: WHISPER_MAX_RAW_BYTES,
        note: "Express ไม่มี Workers AI binding; speech-to-text ใช้พิมพ์แทนได้",
      },
    ],
  });
});

// ============================================================
// Agent Worker API Endpoints
// ============================================================

// Get all agent configs and states
app.get("/api/agents", (_req, res) => {
  try {
    const configs = getAgentConfigs();
    const states = getAgentStates();
    res.json({ status: "ok", configs, states });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Get single agent state
app.get("/api/agents/:id", (req, res) => {
  try {
    const { id } = req.params;
    const configs = getAgentConfigs();
    const states = getAgentStates();
    const config = configs.find(c => c.id === id);
    const state = states.find(s => s.id === id);
    if (!config || !state) {
      return res.status(404).json({ status: "error", message: `Agent ${id} not found` });
    }
    res.json({ status: "ok", config, state });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Sync shop data for interval agents — frontend ส่งสต็อก/คิวงานจาก localStorage มาให้
// stock_monitor / job_monitor จะรันบนข้อมูลนี้ทุก interval + ตรวจทันที 1 รอบตอนซิงก์
app.post("/api/agents/watch", (req, res) => {
  try {
    const { inventory, jobs } = req.body || {};
    if (Array.isArray(inventory)) setWatchedInventory(inventory);
    if (Array.isArray(jobs)) setWatchedJobs(jobs);
    const watched = getWatchedCounts();
    const stock = checkStock(Array.isArray(inventory) ? inventory : []);
    const jobCheck = Array.isArray(jobs) ? checkJobs(jobs) : null;
    res.json({ status: "ok", watched, stock, jobs: jobCheck });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Start an agent
app.post("/api/agents/:id/start", (req, res) => {
  try {
    const { id } = req.params;
    const result = startAgent(id as any);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err?.message });
  }
});

// Stop an agent
app.post("/api/agents/:id/stop", (req, res) => {
  try {
    const { id } = req.params;
    const result = stopAgent(id as any);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err?.message });
  }
});

// Run an agent immediately on demand
app.post("/api/agents/:id/run", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await runAgent(id as any);
    res.json({ ok: true, result });
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err?.message });
  }
});

// Start all agents
app.post("/api/agents/start-all", (_req, res) => {
  try {
    const result = startAllAgents();
    res.json(result);
  } catch (err: any) {
    res.json({ ok: false, message: err?.message, results: [] });
  }
});

// Stop all agents
app.post("/api/agents/stop-all", (_req, res) => {
  try {
    const result = stopAllAgents();
    res.json(result);
  } catch (err: any) {
    res.json({ ok: false, message: err?.message, results: [] });
  }
});

// Check stock (agent analysis)
app.post("/api/agents/stock-check", (req, res) => {
  try {
    const { inventory } = req.body;
    if (!Array.isArray(inventory)) {
      return res.status(400).json({ status: "error", message: "inventory must be an array" });
    }
    const result = checkStock(inventory);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Check jobs (agent analysis)
app.post("/api/agents/job-check", (req, res) => {
  try {
    const { jobs } = req.body;
    if (!Array.isArray(jobs)) {
      return res.status(400).json({ status: "error", message: "jobs must be an array" });
    }
    const result = checkJobs(jobs);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Analyze symptoms (auto repair agent)
app.post("/api/agents/analyze-symptoms", (req, res) => {
  try {
    const { bikeModel, symptoms } = req.body;
    if (!bikeModel || !symptoms) {
      return res.status(400).json({ status: "error", message: "bikeModel and symptoms required" });
    }
    const result = analyzeSymptoms(bikeModel, symptoms);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// Validate invoice (smart invoice agent)
app.post("/api/agents/validate-invoice", (req, res) => {
  try {
    const { bill } = req.body;
    if (!bill) {
      return res.status(400).json({ status: "error", message: "bill required" });
    }
    const result = validateInvoice(bill);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// คาดการณ์ของที่ควรสั่งเพิ่ม — อ่านจากข้อมูลซิงค์จริงในเครื่อง (cloudSyncStore: partEdits + เคสอาการ)
// ไม่ใช่ Firestore แล้ว: โปรเจกต์นี้ไม่ผูกกับ Google Cloud (ตอน deploy ขึ้น Cloudflare จะอ่านจาก D1 — ตรรกะเดียวกัน)
// ไม่มีข้อมูล = ตอบตรงๆ ว่าไม่มี (503) ไม่แต่งตัวเลขตัวอย่างที่อาจถูกเข้าใจผิดว่าเป็นสต็อกจริง
app.get("/api/predict-restock", async (req, res) => {
  try {
    const suggestions: any[] = [];

    // 1) อะไหล่ที่สต็อกเหลือน้อย/หมด จากค่าที่เครื่องร้านซิงค์ขึ้นมา
    for (const [partId, edit] of Object.entries<any>(cloudSyncStore.partEdits || {})) {
      const stock = Number(edit?.stock);
      const min = Number(edit?.minThreshold ?? 5);
      if (!Number.isFinite(stock) || stock > min) continue;
      suggestions.push({
        partNo: partId,
        name: typeof edit?.name === 'string' ? edit.name : partId,
        stock,
        minThreshold: min,
        suggestedQty: Math.max(2, min * 2 - stock),
        reason: stock <= 0 ? 'ของหมดสต็อกแล้ว' : `สต็อกเหลือ ${stock} ต่ำกว่าจุดสั่งซื้อ (${min})`,
        priority: stock <= 0 ? 'high' : 'medium',
      });
    }

    // 2) อะไหล่ที่ใช้บ่อยในเคสซ่อมล่าสุด (นับทั้ง partUsed และรายการ parts)
    const usageCount: Record<string, number> = {};
    for (const c of cloudSyncStore.symptomCases || []) {
      const names: string[] = [];
      if (typeof c?.partUsed === 'string' && c.partUsed.trim()) names.push(c.partUsed.trim());
      if (Array.isArray(c?.parts)) {
        for (const part of c.parts) {
          if (typeof part === 'string' && part.trim()) names.push(part.trim());
          else if (part && typeof part.name === 'string' && part.name.trim()) names.push(part.name.trim());
        }
      }
      for (const n of names) usageCount[n] = (usageCount[n] || 0) + 1;
    }
    for (const [name, count] of Object.entries(usageCount).sort((a, b) => b[1] - a[1]).slice(0, 5)) {
      if (suggestions.some((s) => s.name === name)) continue;
      suggestions.push({
        name,
        usedInRecentCases: count,
        suggestedQty: Math.min(10, Math.max(2, count)),
        reason: `ใช้ไปแล้ว ${count} เคสจากประวัติซ่อมล่าสุด — ควรมีติดร้าน`,
        priority: count >= 3 ? 'medium' : 'low',
      });
    }

    if (suggestions.length === 0) {
      res.status(503).json({
        suggestions: [],
        isFallback: true,
        note: 'ยังไม่มีข้อมูลซิงค์ในเซิร์ฟเวอร์ — ให้เครื่องร้านกดซิงค์ขึ้นมาก่อน หรือเช็คสต็อกจริงหน้าร้าน',
      });
      return;
    }

    suggestions.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1));
    res.json({
      suggestions: suggestions.slice(0, 30),
      isFallback: false,
      source: 'local-cloud-sync-store',
      generatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.warn('[PredictRestock] คำนวณไม่ได้:', error?.message || error);
    res.status(503).json({
      suggestions: [],
      isFallback: true,
      note: 'คำนวณจากข้อมูลที่มีไม่ได้ กรุณาเช็คสต็อกจริงหน้าร้าน',
    });
  }
});

// Chat uses only the server-side Gemini key, then falls back to Local-0.1. Browser-supplied keys/providers are ignored.
app.post("/api/chat", async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const audioPayload = body.audio || body.audioBase64 || (Array.isArray(body.audios) && body.audios.length > 0);
  const rawVideoPayload = body.video || body.videoClip || (Array.isArray(body.videos) && body.videos.length > 0);
  if (audioPayload || rawVideoPayload) {
    res.status(400).json({ error: 'แชทไม่รับไฟล์เสียงหรือวิดีโอต้นฉบับ — เก็บเสียงไว้ฟังในเครื่องแล้วบรรยายอาการเป็นข้อความ; speech-to-text ใช้ Whisper transcription route แยกและไม่วิเคราะห์เสียงเครื่องยนต์' });
    return;
  }
  const message = typeof body.message === 'string' ? sanitizeInput(body.message) : '';
  const images = Array.isArray(body.images) ? body.images : [];
  const hasVideoFrames = body.hasVideoFrames === true && images.length > 0;
  if (!message && images.length === 0) {
    res.status(400).json({ error: "โปรดระบุข้อความหรือรูปภาพจ้า" });
    return;
  }

  const storeContext = body.storeContext && typeof body.storeContext === 'object' ? body.storeContext : {};
  const hasMedia = images.length > 0;
  const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());
  const route = routeDepartment({
    message,
    hasImages: images.length > 0,
    hasVideos: hasVideoFrames,
    preliminaryEstimate: body.preliminaryEstimate === true,
    partsCost: typeof body.partsCost === 'number' ? body.partsCost : undefined,
    laborFee: typeof body.laborFee === 'number' ? body.laborFee : undefined,
    actionHint: typeof body.actionHint === 'string' ? body.actionHint : undefined,
    history: Array.isArray(body.history) ? body.history.slice(-3) : undefined,
  });
  const task = detectAiTask({ hasImages: images.length > 0, hasVideos: hasVideoFrames });
  const plan = planForDepartment(route.department.id, {
    geminiReady,
    hasMedia,
  }, task);
  const deptMeta = {
    department: route.department.id,
    departmentName: DEPARTMENT_SHORT_NAME[route.department.id],
  };
  console.log(`[Chat] ${routeLogLine(route, plan)}`);
  for (const skip of plan.skipped) console.log(`[Chat] แผนก${deptMeta.departmentName} ข้ามชั้น ${skip.tier}: ${skip.reason}`);

  const partsKnowledgeStore = {
    get: () => Array.isArray(storeContext.partsKnowledge) ? JSON.stringify(storeContext.partsKnowledge) : null,
    set: (_value: string) => undefined,
  };
  const partsKnowledge =
    groundedShopPartsAnswer(message, storeContext.partsKnowledge) ||
    groundedPartsAnswer(message, { dialect: 'isan', store: partsKnowledgeStore });
  const inventory = storeContext.inventoryStats;
  const offlineContext = {
    appointments: storeContext.appointments || null,
    mediaAttached: hasMedia,
    app: inventory && typeof inventory === 'object'
      ? {
          inventory: {
            totalItems: typeof inventory.totalItems === 'number' && Number.isFinite(inventory.totalItems) && inventory.totalItems >= 0
              ? inventory.totalItems
              : undefined,
            lowStockCount: typeof inventory.lowStockCount === 'number' && Number.isFinite(inventory.lowStockCount) && inventory.lowStockCount >= 0
              ? inventory.lowStockCount
              : typeof inventory.lowCount === 'number' && Number.isFinite(inventory.lowCount) && inventory.lowCount >= 0
                ? inventory.lowCount
                : undefined,
            items: [
              ...(Array.isArray(inventory.lowStock) ? inventory.lowStock : []),
              ...(Array.isArray(inventory.topItems) ? inventory.topItems : []),
            ].slice(0, 32).filter((item: any) => item && typeof item.name === 'string').map((item: any) => ({
              name: item.name,
              partNo: typeof item.partNo === 'string' ? item.partNo : undefined,
              stock: typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : undefined,
              minThreshold: typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : undefined,
            })),
            itemsComplete: false,
          },
        }
      : null,
  };

  // Ignore all browser provider/key hints. The only online credential is process.env.GEMINI_API_KEY.
  const probe = offlineIsanProbe(message, offlineContext, partsKnowledge);
  const privateText = createAiTextRedactor(
    storeContext,
    body.memories,
    body.centralKnowledge,
    body.screenContext,
    body.voicePhoneticContext,
    body.history,
  );
  let finalMessage = message || 'กรุณาตรวจดูสื่อที่แนบและวิเคราะห์อาการเสียหายของชิ้นส่วนนี้';
  if (body.partsCost || body.laborFee) {
    finalMessage += `\n\nต้นทุนอะไหล่ ${body.partsCost || 0} บาท, ค่าแรงที่ตั้งไว้ ${body.laborFee || 0} บาท`;
  }
  if (hasVideoFrames) {
    finalMessage += '\n\nสื่อแนบเป็นวิดีโอ: ภาพที่แนบเป็นเฟรมต่อเนื่องจากคลิปรถลูกค้า ให้พิจารณาลำดับเวลาและบอกสิ่งที่ยืนยันไม่ได้';
  }
  if (body.preliminaryEstimate === true) {
    finalMessage += '\n\nโหมดประเมินราคาซ่อมเบื้องต้น: แยกอาการ สาเหตุ ความเร่งด่วน รายการอะไหล่/ค่าแรง และช่วงราคารวม พร้อมย้ำว่าต้องถอดเช็คหน้างานก่อนยืนยัน';
  }

  const startedAt = Date.now();
  let responseText = '';
  let responseSource: 'gemini' | 'offline_isan' = 'offline_isan';
  let responseModel = OFFLINE_AI_MODEL;
  let geminiModelVersion: string | undefined;
  let responseReason = !geminiReady
    ? 'ไม่ได้ตั้ง GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์ — ตอบจาก Local-0.1 ในเครื่อง'
    : 'Gemini ไม่พร้อมหรือตอบไม่ทัน — ตอบจาก Local-0.1 ในเครื่อง';
  let mediaAnalyzed = hasMedia ? false : undefined;
  let motozmoReferences: Array<{ title: string; url: string }> = [];
  let answered = false;
  let geminiFailureReason = plan.skipped.find((skip) => skip.tier === 'gemini')?.reason || '';

  for (const step of plan.steps) {
    if (answered) break;
    if (step.tier === 'offline-isan' && step.probe) {
      if (probe.grounded) {
        responseText = probe.text;
        responseReason = 'ตอบจากข้อมูลจริงในเครื่องร้าน — ไม่ส่งข้อมูลร้านขึ้นคลาวด์';
        answered = true;
      }
      continue;
    }

    if (step.tier === 'gemini') {
      const timeoutMs = attemptBudget(startedAt, step.timeoutMs);
      if (timeoutMs <= 0) continue;
      try {
        const inlineData: GeminiInlineData[] = task === 'vision'
          ? images.slice(0, 5).flatMap((image: unknown) => {
              const parsed = parseDataUrl(image);
              return parsed?.mimeType.startsWith('image/') && parsed.data.length <= 5_000_000
                ? [{ mimeType: parsed.mimeType, data: parsed.data }]
                : [];
            })
          : [];
        const mediaReady = task === 'vision' && inlineData.length === images.length && inlineData.length > 0;
        if ((task === 'vision' && !mediaReady) || (task === 'chat' && hasMedia)) {
          geminiFailureReason = 'รูปหรือเฟรมที่แนบไม่ผ่านการตรวจรูปแบบ/ขนาด จึงไม่ได้ส่งให้ Gemini Vision';
          continue;
        }

        const systemInstruction = await buildSystemInstruction(body, finalMessage);
        const motozmoEligible = route.department.id === 'general'
          || route.department.id === 'vision'
          || route.department.id === 'estimate';
        // Local-only EV guard: the retriever never forwards this model/screen context upstream.
        const motozmoVehicleContext = [storeContext?.activeJob?.bikeModel, body?.screenContext?.title]
          .filter((value): value is string => typeof value === 'string')
          .join(' ');
        const motozmoGuides = motozmoEligible
          ? await getMotozmoGuidesForMessage(message, motozmoVehicleContext)
          : [];
        const motozmoContext = formatMotozmoGuideContext(motozmoGuides);
        motozmoReferences = motozmoContext ? motozmoGuides.map(({ title, url }) => ({ title, url })) : [];
        const systemPromptForGemini = motozmoContext
          ? `${MOTOZMO_REFERENCE_POLICY}\n\n${systemInstruction}`
          : systemInstruction;
        const userTextForGemini = motozmoContext
          ? appendMotozmoGuideContext(finalMessage, motozmoContext, 7_500)
          : finalMessage;
        const remainingTimeoutMs = attemptBudget(startedAt, step.timeoutMs);
        if (remainingTimeoutMs <= 0) continue;
        const result = await generateGeminiContent({
          apiKey: process.env.GEMINI_API_KEY || '',
          model: GEMINI_MODELS[task][0],
          systemInstruction: privateText(systemPromptForGemini).slice(0, 9_000 + (motozmoContext ? MOTOZMO_REFERENCE_POLICY.length + 2 : 0)),
          userText: privateText(userTextForGemini).slice(0, motozmoContext ? 7_500 : 6_000),
          ...(mediaReady ? { inlineData } : {}),
          timeoutMs: remainingTimeoutMs,
          maxOutputTokens: 700,
          thinkingLevel: task === 'vision' ? GEMINI_THINKING_LEVELS.vision : GEMINI_THINKING_LEVELS.chat,
        });
        responseText = result.text;
        responseSource = 'gemini';
        responseModel = result.model;
        geminiModelVersion = result.modelVersion;
        responseReason = '';
        mediaAnalyzed = hasMedia ? mediaReady : undefined;
        answered = true;
      } catch (error: any) {
        const message = String(error?.message || 'request failed');
        const safeMessage = process.env.GEMINI_API_KEY
          ? message.split(process.env.GEMINI_API_KEY).join('[redacted]')
          : message;
        const diagnostic = diagnoseGeminiFailure(error);
        geminiFailureReason = `${diagnostic.message} — ${diagnostic.nextStep}`;
        console.warn(`[Chat] Gemini request failed (${diagnostic.code}): ${safeMessage.slice(0, 180)}`);
      }
    }

    if (step.tier === 'offline-isan' && !step.probe) {
      responseText = probe.grounded ? probe.text : answerOfflineGarage(message, offlineContext, partsKnowledge);
      if (probe.grounded) responseReason = 'ตอบจากข้อมูลจริงในเครื่องร้าน — ไม่ส่งข้อมูลร้านขึ้นคลาวด์';
      else if (!geminiReady) responseReason = 'ไม่พบ GEMINI_API_KEY ใน runtime ฝั่งเซิร์ฟเวอร์นี้ — ตอบจาก Local-0.1 ในเครื่อง';
      else if (geminiFailureReason) responseReason = `${geminiFailureReason} — ตอบจาก Local-0.1 ในเครื่อง`;
      answered = true;
    }
  }

  if (!answered) {
    responseText = probe.grounded ? probe.text : answerOfflineGarage(message, offlineContext, partsKnowledge);
    if (probe.grounded) responseReason = 'ตอบจากข้อมูลจริงในเครื่องร้าน — ไม่ส่งข้อมูลร้านขึ้นคลาวด์';
    else if (!geminiReady) responseReason = 'ไม่พบ GEMINI_API_KEY ใน runtime ฝั่งเซิร์ฟเวอร์นี้ — ตอบจาก Local-0.1 ในเครื่อง';
    else if (geminiFailureReason) responseReason = `${geminiFailureReason} — ตอบจาก Local-0.1 ในเครื่อง`;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.write(`data: ${JSON.stringify({ meta: {
    source: responseSource,
    model: responseModel,
    ...(responseSource === 'gemini' && geminiModelVersion ? { modelVersion: geminiModelVersion } : {}),
    ...(hasMedia ? { mediaAnalyzed } : {}),
    ...(responseSource === 'gemini' && motozmoReferences.length ? { motozmoReferences } : {}),
    ...(responseSource === 'offline_isan' ? {
      realShopData: probe.realShopData,
      offlineTopic: probe.topic,
      grounded: probe.grounded,
    } : {}),
    ...(responseReason ? { reason: responseReason } : {}),
    ...deptMeta,
  } })}\n\n`);
  for (let i = 0; i < responseText.length; i += 400) {
    res.write(`data: ${JSON.stringify({ response: responseText.slice(i, i + 400) })}\n\n`);
  }
  res.write('data: [DONE]\n\n');
  res.end();
});

// --- ผังอะไหล่แท้ OEM (proxy suparat.net — ตรรกะเดียวกับแอป Flutter PartsBook) ---
// ยิงตรงจากเบราว์เซอร์ติด CORS จึงผ่านเซิร์ฟเวอร์ มีแคชสั้นๆ กันยิงถี่
const PSS_BASE = 'https://www.suparat.net/pssretail/';
const pssCache = new Map<string, { at: number; data: any }>();

function pssCacheGet(key: string, ttlMs: number): any | null {
  const hit = pssCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;
  if (hit) pssCache.delete(key);
  if (pssCache.size > 200) pssCache.clear();
  return null;
}

async function pssFetchText(path: string, params: Record<string, string>, method: 'GET' | 'POST' = 'GET'): Promise<string> {
  const url = new URL(path, PSS_BASE);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PSS_TIMEOUT_MS);
  const run = async (): Promise<string> => {
    let res: Response;
    try {
      if (method === 'GET') {
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
        res = await fetch(url.toString(), {
          headers: { 'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)' },
          signal: ctrl.signal,
        });
      } else {
        res = await fetch(url.toString(), {
          method: 'POST',
          headers: {
            'User-Agent': 'Mozilla/5.0 (MotorBoy Garage App)',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(params).toString(),
          signal: ctrl.signal,
        });
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (ctrl.signal.aborted || /abort/i.test(msg) || err?.name === 'AbortError') {
        throw new PssError('timeout', `คำขอไปเว็บผังแท้ยังไม่เสร็จภายใน ${PSS_TIMEOUT_MS / 1000} วินาที (${path})`);
      }
      throw new PssError('network', `ต่อเว็บผังแท้ไม่ได้ (${msg || path})`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new PssError('upstream_http', `เว็บผังแท้ตอบ HTTP ${res.status} (${path})`, {
        upstreamStatus: res.status,
        snippet: body.slice(0, 120).replace(/\s+/g, ' '),
      });
    }
    try {
      return await res.text();
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (ctrl.signal.aborted || /abort/i.test(msg) || err?.name === 'AbortError') {
        throw new PssError('timeout', `คำขอไปเว็บผังแท้ยังไม่เสร็จภายใน ${PSS_TIMEOUT_MS / 1000} วินาที (${path})`, { upstreamStatus: res.status });
      }
      throw new PssError('response_read', `อ่าน body ของ HTTP response จากเว็บผังแท้ไม่สำเร็จ (${msg || path})`, { upstreamStatus: res.status });
    }
  };
  try {
    return await run();
  } finally {
    clearTimeout(timer);
  }
}

function pssMoney(obj: any, keys: string[]): number {
  for (const k of keys) {
    const n = typeof obj[k] === 'number' ? obj[k] : parseFloat(obj[k]);
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function pssAbsUrl(src: string | undefined): string {
  if (!src) return '';
  try {
    return new URL(src, PSS_BASE).toString();
  } catch {
    return src;
  }
}

// รุ่นรถทั้งหมด (แคช 1 ชม.)
app.get('/api/parts/fiche/models', async (_req, res) => {
  try {
    const key = 'fiche:models';
    const cached = pssCacheGet(key, 3_600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = await pssFetchText('Cart/GetWebModelList', { BrandId: '00001' });
    const upstreamModels = pssParseArray(raw, 'รายการรุ่นรถ');
    const candidates = upstreamModels.filter((m: any) => m && String(m.Value ?? '') !== '00000');
    const list = candidates
      .filter((m: any) => m.Value != null && String(m.Value).trim() && typeof m.Text === 'string' && m.Text.trim())
      .map((m: any) => ({ id: String(m.Value), name: decodeHtmlEntities(String(m.Text)).trim() }));
    if (candidates.length > 0 && list.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางส่งรายการรุ่นรถมา แต่ไม่มีรหัส/ชื่อรุ่นที่อ่านได้');
    }
    if (list.length === 0) throw new PssError('empty_result', 'ต้นทางยังไม่มีรายการรุ่นรถให้เลือก');
    const out = { models: list };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า'));
  }
});

// ค้นอะไหล่แท้ตามชื่อ/เบอร์พาร์ท (มีราคาแท้) — แคช 10 นาที
app.get('/api/parts/fiche/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (!q) {
      res.status(400).json({
        error: 'ระบุคำค้น (ชื่อหรือเบอร์พาร์ท)',
        reason: 'bad_input',
        hint: 'พิมพ์ชื่ออะไหล่หรือเบอร์พาร์ทในช่องค้น แล้วระบบจะดึงราคาแท้จากผังให้',
      });
      return;
    }
    const key = `fiche:search:${q}`;
    const cached = pssCacheGet(key, 600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = await pssFetchText('Cart/GetPartList', { FilterPart: q });
    const parsed = pssParseArray(raw, 'ผลค้นอะไหล่แท้');
    if (parsed.length === 0) throw new PssError('empty_result', 'ค้นคำนี้แล้วต้นทางไม่มีรายการให้');
    const partRows = parsed.filter((m) => m && typeof m === 'object' && String(m.PART_NO ?? '').trim());
    if (partRows.length === 0) throw new PssError('invalid_data', 'ต้นทางส่งผลค้นมาแต่ไม่มีเบอร์พาร์ทที่อ่านได้');
    const items = partRows
      .slice(0, 30)
      .map((m: any) => ({
        productId: String(m.PRODUCT_ID || ''),
        brandId: String(m.BRAND_ID || ''),
        partNo: String(m.PART_NO ?? '').trim(),
        name: decodeHtmlEntities(String(m.PART_NAME || '')),
        qty: Number.isFinite(Number(m.QTY_USE)) && Number(m.QTY_USE) > 0 ? Number(m.QTY_USE) : 1,
        price: pssMoney(m, ['PRO_PRICE', 'PRICE', 'PRICEX', 'PRICE5']),
        retailPrice: pssMoney(m, ['PRICE5', 'PRICE', 'PRO_PRICE']),
        status: String(m.PRO_STATUS || m.DISC_STATUS || ''),
      }));
    const out = { items };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'ค้นผังแท้ไม่ได้ ลองใหม่จ้า'));
  }
});

// ผังของพาร์ทนี้อยู่รุ่น/หน้าไหนบ้าง (เปิดดูผังต่อ)
app.get('/api/parts/fiche/matches', async (req, res) => {
  try {
    const { productID = '', brandID = '', partNo = '' } = req.query as Record<string, string>;
    if (!partNo) {
      res.status(400).json({
        error: 'ระบุเบอร์พาร์ท',
        reason: 'bad_input',
        hint: 'ส่งเบอร์พาร์ท (partNo) มากับคำขอ เพื่อดูว่าเบอร์นี้อยู่ในผังรุ่นไหนบ้าง',
      });
      return;
    }
    const key = `fiche:matches:${productID}:${brandID}:${partNo}`;
    const cached = pssCacheGet(key, 600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = await pssFetchText('PartInfo/GetImageListFromPartNo', {
      productID: String(productID),
      brandID: String(brandID),
      modelID: '',
      partNo: String(partNo),
    });
    const matches = pssParseArray(raw, 'ผังของเบอร์พาร์ท')
      .filter((m: any) =>
        m && String(m.ImageType ?? '').trim() !== '' && Number(m.ImageType) === 0
        && Number.isFinite(Number(m.PAGE_NO)) && Number(m.PAGE_NO) > 0 && String(m.MODEL_ID ?? '').trim()
      )
      .map((m: any) => ({
        productId: String(m.PRODUCT_ID || ''),
        brandId: String(m.BRAND_ID || ''),
        modelId: String(m.MODEL_ID || ''),
        lineNo: String(m.MODEL_LINE_NO || ''),
        modelName: decodeHtmlEntities(String(m.MODEL_MARKET_NAME || '')),
        year: String(m.MODEL_YEAR || ''),
        pageId: String(m.PAGE_ID || ''),
        pageNo: Number(m.PAGE_NO) || 0,
        pageName: decodeHtmlEntities([m.DESC1, m.DESC2].filter((d: any) => typeof d === 'string' && d).join(' / ')),
      }));
    const out = { matches };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'หาผังของพาร์ทนี้ไม่ได้'));
  }
});

// รุ่นย่อย/ปี ของโมเดล (เช่น Wave110i แยกปี)
app.get('/api/parts/fiche/variants', async (req, res) => {
  try {
    const modelId = String(req.query.modelId || '');
    if (!modelId) {
      res.status(400).json({
        error: 'ระบุรุ่นรถ',
        reason: 'bad_input',
        hint: 'ส่ง modelID มาเพื่อดึงรุ่นย่อย/หน้าผังของรุ่นนั้น',
      });
      return;
    }
    const key = `fiche:variants:${modelId}`;
    const cached = pssCacheGet(key, 3_600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const body = await pssFetchText('Cart/ChangeModel', { BrandId: '00001', ModelId: modelId });
    const modelRows = ficheElementsByClass(body, 'zoom-model');
    if (modelRows.length === 0) {
      throw new PssError('invalid_data', 'ไม่พบรายการ .zoom-model ในคำตอบ HTML; ต้องตรวจ response จริงก่อนสรุปว่าไม่มีรุ่นย่อยหรือ markup เปลี่ยน');
    }
    const variants: any[] = [];
    modelRows.forEach((row) => {
      const productId = ficheAttr(row.open, 'data-pssproduct') || '';
      const brandId = ficheAttr(row.open, 'data-pssbrand') || '';
      const mid = ficheAttr(row.open, 'data-pssmodel') || '';
      if (!productId || !brandId || !mid) return;
      variants.push({
        productId,
        brandId,
        modelId: mid,
        lineNo: ficheAttr(row.open, 'data-detaillineno') || '',
        name: ficheAttr(row.open, 'data-modelname') || '',
        year: ficheFirstBoldText(row.inner).replace(/[^0-9]/g, ''),
      });
    });
    if (variants.length === 0) {
      throw new PssError('invalid_data', 'พบรายการรุ่นย่อย แต่ไม่มี productID/brandID/modelID ที่อ่านได้');
    }
    const out = { variants };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'ดึงรุ่นย่อยไม่ได้'));
  }
});

// หน้าผังทั้งหมดของรุ่น (ภาพย่อ + ชื่อหน้า)
app.get('/api/parts/fiche/pages', async (req, res) => {
  try {
    const q = req.query as Record<string, string>;
    const productID = q.productID || q.productId || '';
    const brandID = q.brandID || q.brandId || '';
    const modelID = q.modelID || q.modelId || '';
    const lineNo = q.lineNo || q.ModelLineNo || '';
    if (!modelID) {
      res.status(400).json({
        error: 'ระบุรุ่นรถ',
        reason: 'bad_input',
        hint: 'ส่ง modelID มาเพื่อดึงรุ่นย่อย/หน้าผังของรุ่นนั้น',
      });
      return;
    }
    const key = `fiche:pages:${productID}:${brandID}:${modelID}:${lineNo}`;
    const cached = pssCacheGet(key, 600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const body = await pssFetchText(
      'Cart/GetPartPicturesForModel',
      { productID, brandID, modelID, ModelLineNo: lineNo },
      'POST'
    );
    const pageRows = ficheElementsByClass(body, 'partpic');
    const pages: any[] = [];
    pageRows.forEach((row) => {
      const pageNo = parseInt(ficheAttr(row.open, 'data-picpageno') || '0', 10) || 0;
      if (pageNo <= 0) return;
      pages.push({
        pageNo,
        pageId: ficheAttr(row.open, 'data-picpageid') || '',
        name: ficheFirstBoldText(row.inner).trim() || 'Picture',
        thumb: pssAbsUrl(ficheFirstImgSrc(row.inner)),
      });
    });
    if (pages.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางไม่ส่งรายการหน้าผังที่อ่านได้ (ไม่พบ div.partpic; ต้องตรวจคำตอบจริงก่อนสรุปสาเหตุ)');
    }
    const out = { pages };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'ดึงหน้าผังไม่ได้'));
  }
});

// ผังระเบิด 1 หน้า: ภาพ base64 + รายการพาร์ท + พิกัดจิ้ม (pixel ของภาพต้นฉบับ)
app.get('/api/parts/fiche/diagram', async (req, res) => {
  try {
    const q = req.query as Record<string, string>;
    const productID = q.productID || q.productId || '';
    const brandID = q.brandID || q.brandId || '';
    const modelID = q.modelID || q.modelId || '';
    const pageNo = q.pageNo || q.PageNo || '';
    if (!modelID || !pageNo) {
      res.status(400).json({
        error: 'ระบุรุ่นรถและเลขหน้า',
        reason: 'bad_input',
        hint: 'ต้องส่ง modelID + pageNo (ดูเลขหน้าได้จาก /api/parts/fiche/pages)',
      });
      return;
    }
    const key = `fiche:diagram:${productID}:${brandID}:${modelID}:${pageNo}`;
    const cached = pssCacheGet(key, 600_000);
    if (cached) {
      res.json(cached);
      return;
    }
    const [html, listRaw] = await Promise.all([
      pssFetchText('Cart/FilePartPic', { productID, brandID, modelID, PageNo: pageNo }, 'POST'),
      pssFetchText('Cart/GetPartPicList', { productID, brandID, modelID, pageNo }, 'GET'),
    ]);
    const imageTag = ficheElementById(html, 'partImage');
    const imgSrc = ficheAttr(imageTag, 'src') || '';
    // ภาพผังต้องเป็น data:image URL ที่ browser แสดงได้; ตรวจแยกการไม่มี element จาก src ที่รูปแบบผิด
    if (!imgSrc) throw new PssError('bad_html', 'ไม่พบภาพผังในหน้าที่ได้รับ');
    if (!/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(imgSrc)) {
      throw new PssError('invalid_data', 'พบ src ภาพผัง แต่ไม่ใช่ data:image URL ที่ระบบแสดงได้');
    }
    const partsList = pssParseArray(listRaw, 'รายการพาร์ทในผัง');
    if (partsList.length === 0) throw new PssError('empty_result', 'ต้นทางไม่มีรายการชิ้นส่วนสำหรับหน้าผังนี้');
    const partRows = partsList.filter((m) =>
      m && typeof m === 'object' && String(m.PART_NO ?? '').trim() && String(m.PICTURE_ID ?? '').trim()
    );
    if (partRows.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางส่งรายการพาร์ทมาแต่ไม่มีเบอร์และหมายเลขจุดเลือกที่อ่านได้');
    }
    const parts = partRows
      .map((m: any) => {
        const qty = Number(m.QTY_USE);
        return {
          marker: String(m.PICTURE_ID ?? '').trim(),
          partNo: String(m.PART_NO ?? '').trim(),
          name: decodeHtmlEntities(String(m.PART_NAME || '')),
          qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
        };
      });
    const byMarker = new Map(parts.map((p: any) => [p.marker, p]));
    const regions: any[] = [];
    for (const area of ficheFindTags(html, 'area')) {
      const marker = ficheAttr(area, 'data-region') || '';
      const part = byMarker.get(marker);
      if (!part) continue;
      const coordTokens = String(ficheAttr(area, 'coords') || '').split(',').map((n) => n.trim());
      if (coordTokens.length < 4 || !coordTokens.slice(0, 4).every((n) => /^-?\d+$/.test(n))) continue;
      const nums = coordTokens.slice(0, 4).map(Number);
      regions.push({
        marker,
        partNo: part.partNo,
        x1: nums[0],
        y1: nums[1],
        x2: nums[2],
        y2: nums[3],
      });
    }
    if (regions.length === 0) {
      throw new PssError('invalid_data', 'มีภาพและรายการพาร์ท แต่ไม่พบพิกัดจิ้มที่เชื่อมกับเบอร์อะไหล่');
    }
    const out = {
      title: ficheAttr(ficheElementById(html, 'ImageName'), 'value') || 'ผังอะไหล่แท้',
      imageDataUrl: imgSrc,
      parts,
      regions,
    };
    pssCache.set(key, { at: Date.now(), data: out });
    res.json(out);
  } catch (err: any) {
    res.status(502).json(pssFailure(err, 'เปิดผังหน้านี้ไม่ได้'));
  }
});

// Express has no Cloudflare Workers AI binding; transcription is unavailable in this runtime.
app.get('/api/voice-note/status', (_req, res) => {
  res.json({
    provider: null,
    workersAiReady: false,
    maxRawBytes: WHISPER_MAX_RAW_BYTES,
    offlineTranscriptionAvailable: false,
    note: 'เซิร์ฟเวอร์ Express ไม่มี Cloudflare Workers AI Whisper และไม่มีระบบถอดเสียงออฟไลน์ — พิมพ์ข้อความแทนได้',
  });
});

app.post('/api/voice-note/transcribe', (req, res) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const rawBytes = Math.floor((audioBase64.length * 3) / 4)
    - (audioBase64.endsWith('==') ? 2 : audioBase64.endsWith('=') ? 1 : 0);
  if (rawBytes > WHISPER_MAX_RAW_BYTES) {
    res.status(413).json({
      reason: 'audio_too_large',
      error: `ไฟล์เสียงเกินขนาดที่ Whisper รองรับ (${WHISPER_MAX_RAW_BYTES} ไบต์) — อัดเป็นคลิปสั้นลงหรือพิมพ์ข้อความแทน`,
    });
    return;
  }
  res.status(503).json({
    reason: 'workers_ai_unavailable',
    error: 'เซิร์ฟเวอร์ Express ไม่มี Cloudflare Workers AI Whisper และไม่มีบริการถอดเสียงภายนอก — พิมพ์ข้อความแทนได้',
  });
});

// --- ระบบซิงค์ Push & Pull ไร้ลูป (Monotonic Revision + Timestamp LWW) ---
interface CloudSyncStore {
  revision: number;
  syncHash: string;
  updatedAt: string;
  partEdits: Record<string, any>;
  symptomCases: any[];
  bikeModels: any[];
  inventoryItems: CloudInventoryItem[];
  inventoryTombstones: InventoryTombstone[];
}

const cloudSyncStore: CloudSyncStore = {
  revision: 1,
  syncHash: '',
  updatedAt: new Date(0).toISOString(),
  partEdits: {},
  symptomCases: [],
  bikeModels: [],
  inventoryItems: [],
  inventoryTombstones: [],
};

const shopInventoryPinAttempts = new Map<string, { count: number; resetAt: number }>();
const SHOP_INVENTORY_PIN_ATTEMPT_LIMIT = 10;
const SHOP_INVENTORY_PIN_WINDOW_MS = 60_000;

function allowShopInventoryPinAttempt(ip: string): boolean {
  const now = Date.now();
  const current = shopInventoryPinAttempts.get(ip);
  if (current && current.resetAt > now) {
    if (current.count >= SHOP_INVENTORY_PIN_ATTEMPT_LIMIT) return false;
    current.count += 1;
    return true;
  }

  shopInventoryPinAttempts.set(ip, { count: 1, resetAt: now + SHOP_INVENTORY_PIN_WINDOW_MS });
  if (shopInventoryPinAttempts.size > 10_000) {
    for (const [key, value] of shopInventoryPinAttempts) {
      if (value.resetAt <= now) shopInventoryPinAttempts.delete(key);
    }
  }
  return true;
}

async function authorizeShopInventoryPin(req: express.Request, res: express.Response): Promise<boolean> {
  const expectedPin = (process.env.SHOP_INVENTORY_PIN || '').trim();
  if (!expectedPin) {
    res.status(503).json({ ok: false, error: 'SHOP_INVENTORY_PIN is not configured on the server.' });
    return false;
  }

  const suppliedPin = req.get(SHOP_INVENTORY_PIN_HEADER) || '';
  if ((await checkShopInventoryPin(expectedPin, suppliedPin)) === 'valid') return true;

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!allowShopInventoryPinAttempt(ip)) {
    res.status(429).json({ ok: false, error: 'PIN ตรวจสอบถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' });
    return false;
  }

  res.status(401).json({ ok: false, error: 'PIN เจ้าของร้านไม่ถูกต้องหรือไม่ได้ระบุ' });
  return false;
}

// --- บันทึกลงดิสก์เสมอ — เซิร์ฟเวอร์รีสตาร์ตแล้วเคสอาการที่ซิงก์ไว้ต้องไม่หาย ---
const CLOUD_SYNC_DATA_FILE = process.env.CLOUD_SYNC_DATA_FILE || path.join(process.cwd(), 'data', 'cloud-sync.json');

let cloudSyncSaveChain: Promise<void> = Promise.resolve();
let cloudSyncSaveSeq = 0;
function saveCloudSyncStore(): Promise<void> {
  // ต่อคิวเขียนทีละรายการ + ชื่อไฟล์ tmp ไม่ซ้ำกัน —
  // กัน push หลายตัวพร้อมกันเหยียบไฟล์ tmp เดียวกันจนข้อมูลในดิสก์พัง
  cloudSyncSaveChain = cloudSyncSaveChain.then(async () => {
    try {
      const dir = path.dirname(CLOUD_SYNC_DATA_FILE);
      await fs.promises.mkdir(dir, { recursive: true });
      const tmp = `${CLOUD_SYNC_DATA_FILE}.${process.pid}.${++cloudSyncSaveSeq}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(cloudSyncStore), 'utf-8');
      await fs.promises.rename(tmp, CLOUD_SYNC_DATA_FILE); // เขียนทับแบบอะตอมมิก ไฟล์ไม่มีทางขาดครึ่ง
    } catch (err: any) {
      console.warn('[CloudSync] บันทึกข้อมูลลงดิสก์ไม่ได้ (ข้อมูลในหน่วยความจำยังถูกต้อง):', err?.message || err);
    }
  });
  return cloudSyncSaveChain;
}

function loadCloudSyncStore(): void {
  try {
    const raw = fs.readFileSync(CLOUD_SYNC_DATA_FILE, 'utf-8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object') {
      if (Number.isFinite(Number(data.revision))) cloudSyncStore.revision = Number(data.revision);
      if (typeof data.syncHash === 'string') cloudSyncStore.syncHash = data.syncHash;
      if (typeof data.updatedAt === 'string') cloudSyncStore.updatedAt = data.updatedAt;
      if (data.partEdits && typeof data.partEdits === 'object' && !Array.isArray(data.partEdits)) {
        cloudSyncStore.partEdits = data.partEdits;
      }
      if (Array.isArray(data.symptomCases)) cloudSyncStore.symptomCases = data.symptomCases.slice(0, 300);
      if (Array.isArray(data.bikeModels)) cloudSyncStore.bikeModels = data.bikeModels.slice(0, 2000);
      if (Array.isArray(data.inventoryItems)) {
        cloudSyncStore.inventoryItems = data.inventoryItems
          .map((item: unknown) => normalizeCloudInventoryItem(item))
          .filter((item: CloudInventoryItem | null): item is CloudInventoryItem => Boolean(item))
          .slice(0, MAX_CLOUD_INVENTORY_ITEMS);
      }
      if (Array.isArray(data.inventoryTombstones)) {
        cloudSyncStore.inventoryTombstones = data.inventoryTombstones
          .map((item: unknown) => normalizeInventoryTombstone(item))
          .filter((item: InventoryTombstone | null): item is InventoryTombstone => Boolean(item))
          .slice(-MAX_CLOUD_INVENTORY_TOMBSTONES);
      }
      console.log(
        `[CloudSync] โหลดข้อมูลซิงค์จากดิสก์แล้ว: เคสอาการ ${cloudSyncStore.symptomCases.length} รายการ, สต็อก ${cloudSyncStore.inventoryItems.length} รายการ, แก้ไขอะไหล่ ${Object.keys(cloudSyncStore.partEdits).length} รายการ (rev ${cloudSyncStore.revision})`
      );
    }
  } catch (err: any) {
    if (err?.code !== 'ENOENT') console.warn('[CloudSync] อ่านไฟล์ข้อมูลซิงค์ไม่ได้ เริ่มจากค่าว่าง:', err?.message || err);
  }
}
loadCloudSyncStore();

app.post("/api/cloud-sync/push", async (req, res) => {
  try {
    if (!(await authorizeShopInventoryPin(req, res))) return;
    const body = req.body || {};
    const now = new Date().toISOString();
    const incomingHash = typeof body.syncHash === "string" ? body.syncHash : "";
    if (body.inventoryItems !== undefined && !Array.isArray(body.inventoryItems)) {
      res.status(400).json({ ok: false, error: 'inventoryItems must be an array.' });
      return;
    }
    if (body.inventoryTombstones !== undefined && !Array.isArray(body.inventoryTombstones)) {
      res.status(400).json({ ok: false, error: 'inventoryTombstones must be an array.' });
      return;
    }
    if ((body.inventoryItems?.length || 0) > MAX_CLOUD_INVENTORY_ITEMS) {
      res.status(413).json({ ok: false, error: `คลังอะไหล่เกินขีดจำกัด ${MAX_CLOUD_INVENTORY_ITEMS} รายการ` });
      return;
    }
    if ((body.inventoryTombstones?.length || 0) > MAX_CLOUD_INVENTORY_TOMBSTONES) {
      res.status(413).json({ ok: false, error: 'รายการลบในคลังอะไหล่มากเกินไป กรุณาซิงค์อุปกรณ์ที่ใช้งานเป็นประจำ' });
      return;
    }

    // Fast no-op guard: ถ้า syncHash ตรงกับรอบล่าสุดและไม่มีข้อมูลใหม่ ให้ตอบ ok ทันทีโดยไม่เขียนดิสก์ซ้ำ
    if (
      incomingHash &&
      incomingHash === cloudSyncStore.syncHash &&
      !body.force &&
      !body.partEdits &&
      !Array.isArray(body.symptomCases) &&
      !Array.isArray(body.bikeModels) &&
      !Array.isArray(body.inventoryItems) &&
      !Array.isArray(body.inventoryTombstones)
    ) {
      res.json({
        ok: true,
        unchanged: true,
        revision: cloudSyncStore.revision,
        syncHash: cloudSyncStore.syncHash,
        updatedAt: cloudSyncStore.updatedAt,
      });
      return;
    }

    let diskDirty = false;

    // 1. Merge partEdits by updatedAt so newer edits never revert to old values
    if (body.partEdits && typeof body.partEdits === "object") {
      for (const [partId, incomingEdit] of Object.entries<any>(body.partEdits)) {
        if (!incomingEdit) continue;
        const existing = cloudSyncStore.partEdits[partId];
        const existingTime = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
        const incomingTime = incomingEdit?.updatedAt ? new Date(incomingEdit.updatedAt).getTime() : Date.now();
        if (!existing || incomingTime > existingTime) {
          cloudSyncStore.partEdits[partId] = {
            ...existing,
            ...incomingEdit,
            updatedAt: incomingEdit.updatedAt || now,
          };
          diskDirty = true;
        }
      }
    }

    // 2. Shared symptom library only: strip customer identity and convert exact starter examples to tombstones.
    if (Array.isArray(body.symptomCases)) {
      const incomingCases = fieldSymptomSyncRecords(
        normalizeFieldSymptomSyncRecords(body.symptomCases)
      ).map(toCloudFieldSymptomRecord);
      const map = new Map<string, any>();
      for (const item of cloudSyncStore.symptomCases) {
        if (item?.id) map.set(item.id, item);
      }
      for (const incoming of incomingCases) {
        if (!incoming?.id) continue;
        const existing = map.get(incoming.id);
        const existingTime = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
        const incomingTime = incoming?.updatedAt ? new Date(incoming.updatedAt).getTime() : Date.now();
        const incomingTombstone = isFieldSymptomTombstone(incoming) ? incoming : null;
        const incomingDeleted = Boolean(incomingTombstone);
        const existingDeleted = isFieldSymptomTombstone(existing);
        if (
          !existing ||
          incomingTime > existingTime ||
          (incomingTime === existingTime && incomingDeleted && !existingDeleted)
        ) {
          map.set(incoming.id, incomingTombstone
            ? { id: incomingTombstone.id, deletedAt: incomingTombstone.deletedAt, updatedAt: incomingTombstone.updatedAt || now }
            : { ...existing, ...incoming, updatedAt: incoming.updatedAt || now });
          diskDirty = true;
        }
      }
      // กันหน่วยความจำบวม (เคสมีรูป base64) — เก็บ 300 เคสล่าสุด
      cloudSyncStore.symptomCases = Array.from(map.values())
        .sort((x: any, y: any) => String(y?.updatedAt || '').localeCompare(String(x?.updatedAt || '')))
        .slice(0, 300);
    }

    // 3. Merge auto-discovered bikeModels
    if (Array.isArray(body.bikeModels)) {
      const map = new Map<string, any>();
      for (const m of cloudSyncStore.bikeModels) {
        if (m?.name) map.set(String(m.name).toLowerCase(), m);
      }
      for (const incoming of body.bikeModels) {
        if (!incoming?.name) continue;
        const key = String(incoming.name).toLowerCase();
        if (!map.has(key)) {
          map.set(key, { ...incoming, updatedAt: incoming.updatedAt || now });
          diskDirty = true;
        }
      }
      cloudSyncStore.bikeModels = Array.from(map.values()).slice(0, 2000);
    }

    // 4. Inventory — merge ต่อรายการด้วย updatedAt และเก็บ tombstones กันอุปกรณ์ออฟไลน์กู้รายการที่ลบกลับมา
    if (Array.isArray(body.inventoryItems) || Array.isArray(body.inventoryTombstones)) {
      const mergedInventory = mergeCloudInventory(
        cloudSyncStore.inventoryItems,
        cloudSyncStore.inventoryTombstones,
        Array.isArray(body.inventoryItems) ? body.inventoryItems : [],
        Array.isArray(body.inventoryTombstones) ? body.inventoryTombstones : [],
        now,
      );
      if (mergedInventory.items.length > MAX_CLOUD_INVENTORY_ITEMS) {
        res.status(413).json({ ok: false, error: `คลังอะไหล่รวมเกินขีดจำกัด ${MAX_CLOUD_INVENTORY_ITEMS} รายการ` });
        return;
      }
      if (mergedInventory.tombstones.length > MAX_CLOUD_INVENTORY_TOMBSTONES) {
        res.status(413).json({ ok: false, error: 'รายการลบในคลังอะไหล่มากเกินไป กรุณาซิงค์อุปกรณ์ที่ใช้งานเป็นประจำ' });
        return;
      }
      if (mergedInventory.changed) {
        cloudSyncStore.inventoryItems = mergedInventory.items
          .map((item) => normalizeCloudInventoryItem(item, now))
          .filter((item): item is CloudInventoryItem => Boolean(item))
          .slice(0, MAX_CLOUD_INVENTORY_ITEMS);
        cloudSyncStore.inventoryTombstones = mergedInventory.tombstones
          .map((item) => normalizeInventoryTombstone(item, now))
          .filter((item): item is InventoryTombstone => Boolean(item))
          .slice(-MAX_CLOUD_INVENTORY_TOMBSTONES);
        diskDirty = true;
      }
    }

    // 5. Customer records and pending bills deliberately remain local-only.

    const hashChanged = Boolean(incomingHash && incomingHash !== cloudSyncStore.syncHash);
    if (diskDirty || hashChanged) {
      cloudSyncStore.revision = Math.max(cloudSyncStore.revision + 1, Number(body.revision) || 1);
      cloudSyncStore.syncHash = incomingHash || cloudSyncStore.syncHash;
      cloudSyncStore.updatedAt = now;
      await saveCloudSyncStore();
    }

    res.json({
      ok: true,
      unchanged: !diskDirty && !hashChanged,
      revision: cloudSyncStore.revision,
      syncHash: cloudSyncStore.syncHash,
      updatedAt: cloudSyncStore.updatedAt,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Push failed' });
  }
});

app.get("/api/cloud-sync/pull", async (req, res) => {
  try {
    if (!(await authorizeShopInventoryPin(req, res))) return;
    const sinceRev = Number(req.query.sinceRev || 0);
    const force = req.query.force === "1";
    const includeInventory = req.query.inventory === "1";

    // Full inventory sync asks for rows even when shared-data revision is already current.
    if (!force && !includeInventory && sinceRev > 0 && sinceRev >= cloudSyncStore.revision) {
      res.json({
        ok: true,
        unchanged: true,
        revision: cloudSyncStore.revision,
        syncHash: cloudSyncStore.syncHash,
        updatedAt: cloudSyncStore.updatedAt,
      });
      return;
    }

    res.json({
      ok: true,
      unchanged: false,
      revision: cloudSyncStore.revision,
      syncHash: cloudSyncStore.syncHash,
      updatedAt: cloudSyncStore.updatedAt,
      partEdits: cloudSyncStore.partEdits,
      symptomCases: cloudSyncStore.symptomCases
        .flatMap((item) => fieldSymptomSyncRecords(normalizeFieldSymptomSyncRecords([item])).map(toCloudFieldSymptomRecord)),
      bikeModels: cloudSyncStore.bikeModels,
      inventoryItems: cloudSyncStore.inventoryItems,
      inventoryTombstones: cloudSyncStore.inventoryTombstones,
      // คงคีย์ไว้ให้ client รุ่นเก่าไม่พัง; ลูกค้าและบิลยังเป็น local-only
      pendingItems: [],
      customers: [],
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Pull failed' });
  }
});

// Health check endpoint — report key configuration only; never return the key itself.
app.get('/api/health', (_req, res) => {
  const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());
  const chatCascade = [
    { id: 'gemini', label: 'Google Gemini (server-only key)', ready: geminiReady },
    { id: 'offline-isan', label: 'Local-0.1 (fallback)', ready: true },
  ];
  const voiceTranscription = {
    provider: null,
    ready: false,
    workersAiReady: false,
    maxRawBytes: WHISPER_MAX_RAW_BYTES,
    offlineAvailable: false,
    note: 'Express ไม่มี Cloudflare Workers AI Whisper และไม่มีระบบถอดเสียงออฟไลน์ — พิมพ์ข้อความแทนได้',
  };
  res.json({
    status: 'ok',
    runtime: 'express',
    app: 'MotorBoy - บอย อะไหล่ยนต์ PRO',
    purpose: 'chat-routing-and-transcription-status',
    auth: {
      required: false,
      cloudSyncOwnerPinRequired: true,
      cloudSyncOwnerPinConfigured: Boolean((process.env.SHOP_INVENTORY_PIN || '').trim()),
      note: 'ไม่มีบัญชีผู้ใช้; /api/cloud-sync/* ต้องใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN',
    },
    voiceNote: voiceTranscription,
    ai: {
      offline: { id: OFFLINE_AI_ID, model: OFFLINE_AI_MODEL, ready: true, language: 'th-Isan', name: 'น้องบอยออฟไลน์ — AI ออฟไลน์ของร้าน' },
      geminiReady,
      geminiNote: geminiReady
        ? 'GEMINI_API_KEY ตั้งไว้ฝั่งเซิร์ฟเวอร์แล้ว; health check ไม่ทดสอบการเรียก API จริง'
        : 'ยังไม่ได้ตั้ง GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์ — แชทจะตอบจาก Local-0.1',
      workersAiReady: false,
      chatChain: ['gemini', 'offline-isan'],
      chatCascade,
      chain: 'gemini -> offline-isan',
      cascade: chatCascade,
      totalBudgetMs: AI_TOTAL_BUDGET_MS,
      voiceTranscription,
      voice: {
        stt: ['ไม่พร้อมใน Express — พิมพ์ข้อความแทนได้'],
        tts: 'browser-speechsynthesis (ในเครื่อง)',
        commandFastPath: 'voiceEngine.matchVoiceCommand (คำสั่งระบบไม่ผ่าน AI)',
        whisperMaxRawBytes: WHISPER_MAX_RAW_BYTES,
      },
      autoModels: autoModelsSummary(),
      departments: departmentSummary({ geminiReady, workersAiReady: false }),
      keyNote: 'Chat ใช้ Gemini ด้วย key ฝั่งเซิร์ฟเวอร์เมื่อมี key แล้ว fallback เป็น Local-0.1; Whisper speech-to-text เป็น route แยก',
    },
  });
});

async function startServer() {
  const distPath = path.join(process.cwd(), "dist");
  const isRunningViaTsx = process.execArgv.some((arg) => arg.includes("tsx"));
  const isProduction =
    process.env.NODE_ENV === "production" ||
    (!isRunningViaTsx && fs.existsSync(path.join(distPath, "index.html")));

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        // ปิด WebSocket ของ Vite (ไม่ใช้ HMR) — ไม่งั้นจะเปิดพอร์ต 24678 แยก ทำให้พรีวิวชี้ผิดพอร์ต
        ws: false,
        // dev/preview เท่านั้น: อนุญาตโฮสต์พร็อกซี (AI Studio / sandbox preview) ไม่งั้น Vite ตอบ 403
        allowedHosts: true,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MotorBoy Server running on http://localhost:${PORT}`);
  });
}

// ตอนรันเทสต์เชิงพฤติกรรม จะ import app ไป listen บนพอร์ตสุ่มเอง — ห้าม listen ทับพอร์ตจริง
if (process.env.MOTORBOY_NO_LISTEN !== '1') {
  startServer();
}
