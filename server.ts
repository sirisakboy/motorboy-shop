import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { findModelSpec } from "./src/data/brandDatabase.ts";
import {
  EV_BIKE_DATABASE,
  buildEvSpecText,
  findEvBikeSpec,
  isEvBikeQuery,
} from "./src/data/evBikeDatabase.ts";
import {
  EV_AI_RULES,
  buildEvPromptBlock,
  pickEvDiagnosticFlow,
} from "./src/data/evBikeManual.ts";
import { GoogleGenAI } from "@google/genai";
import { load as cheerioLoad } from 'cheerio';
import { POPULAR_PARTS_CATALOG } from "./src/services/biggoService.ts";
import { base64ToBytes, biggoConfigured, biggoSearchByImage, BigGoApiError } from "./src/lib/biggoOpenApi";
import { PssError, pssFailure, pssParseArray, PSS_TIMEOUT_MS } from "./functions/_fiche.ts";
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
import { PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION, tryPublicAiCascade, getPublicAiStatus } from "./src/services/publicAiService.ts";
import { autoModelsSummary, detectAiTask, modelCascadeFor, GEMINI_FREE_MODELS, cascadeTier, GEMINI_PER_MODEL_TIMEOUT_MS, GEMINI_BETWEEN_MODELS_DELAY_MS, AI_TOTAL_BUDGET_MS, attemptBudget, hasBudget } from "./src/lib/aiModelCatalog";
// ชั้นท้ายสุดของแคสเคด v2: AI ออฟไลน์ภาษาอีสานของร้าน — ตอบได้เสมอแม้เน็ตออก/AI ล่มทั้งกระดาน
import { answerOfflineIsan, offlineIsanProbe, OFFLINE_AI_ID, OFFLINE_AI_MODEL } from "./src/lib/offlineIsanAi.ts";
import { groundedPartsAnswer, partsFactsForPrompt } from "./src/lib/partsKnowledge.ts";
import { ficheFactsForPrompt, groundedShopPartsAnswer, shopDictionaryFactsForPrompt } from './src/lib/shopKnowledgeBridge.ts';
// ตารางแบ่งแผนก AI — แหล่งเดียวกับ functions/api/chat.ts และหน้าตั้งค่า (ห้ามแก้ข้างเดียว)
import { routeDepartment, planForDepartment, routeLogLine, publicAiBlockedReason, departmentSummary, DEPARTMENT_SHORT_NAME } from "./src/lib/aiDepartments.ts";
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
// หมายเหตุโควต้า: Gemini free tier จำกัด ~10-30 RPM ต่อ project (ไม่ใช่ต่อ IP)
// ถ้าร้านมีหลายเครื่องยิงพร้อมกัน ควรลด RATE_LIMIT_MAX ลง (เช่น 10) เพื่อไม่ให้โควต้ารายวันหมดเร็ว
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
    res.status(429).json({ error: "คำขอมากเกินไป กรุณารอสักครู่ครับลูกพี่" });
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

/** เพดานเวลาต่อหนึ่งงาน (กันค้างเงียบตามแผนแคสเคด v2) — ใช้กับสายที่ไม่มี AbortSignal ให้จับ */
function withTimeoutValue<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout หลัง ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// Initialize Google Gemini Client lazily or safely
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
/**
 * base URL ของ Gemini API — ปกติเว้นว่างได้ (SDK ชี้ไปที่ Google ให้เอง)
 * ตั้งได้ 2 กรณี: (1) ร้านที่อยู่หลังพร็อกซี่/เกตเวย์ของตัวเอง (2) เทสต์เชิงพฤติกรรมที่ต้องยิงใส่
 * เซิร์ฟเวอร์จำลองในเครื่อง (scripts/express-ai-test.ts) โดยไม่ต้อง mock ตัว SDK
 */
const GEMINI_BASE_URL = (process.env.GEMINI_BASE_URL || '').trim();

// ---------- คีย์ที่ร้านตั้งเองจากเมนูตั้งค่า (เก็บไว้ในเครื่องร้าน ไม่ขึ้นคลาวด์) ----------
// แอปแนบคีย์มากับคำขอผ่านหัวขอนี้ — ลำดับความสำคัญ: คีย์ของเครื่องร้าน -> GEMINI_API_KEY ของเซิร์ฟเวอร์
// -> ไม่มีทั้งคู่ (ตกไปสายสำรอง: Public AI / โหมดช่างท้องถิ่น ซึ่งตอบได้เสมอและไม่เดามั่ว)
// กฎเหล็ก: ห้าม log ตัวคีย์ ห้ามส่งคีย์กลับไปใน response
const CLIENT_KEY_HEADER = 'x-gemini-key';
/** รูปแบบเดียวกับ scripts/cf-secret.mjs และ src/lib/apiKeyUtils.ts: "AIza" + 35 ตัว (รวม 39) */
const GEMINI_KEY_RE = /^AIza[0-9A-Za-z_\-]{35}$/;

function clientGeminiKeyFrom(req: any): string {
  const raw = String(req?.headers?.[CLIENT_KEY_HEADER] || '').trim();
  // รับเฉพาะที่รูปแบบถูก — คีย์แปลกปลอม/คีย์เจ้านอื่นที่วางผิดช่องจะถูกละทิ้ง ไม่เอาไปยิง API
  return GEMINI_KEY_RE.test(raw) ? raw : '';
}

function resolveGeminiKeyFrom(req: any): { key: string; source: 'client' | 'server' | '' } {
  const fromClient = clientGeminiKeyFrom(req);
  if (fromClient) return { key: fromClient, source: 'client' };
  return GEMINI_API_KEY ? { key: GEMINI_API_KEY, source: 'server' } : { key: '', source: '' };
}

/** ไคลเอนต์ Gemini สำหรับคีย์ของเครื่องร้าน — สร้างต่อคำขอ ไม่เก็บคีย์ค้างไว้ในหน่วยความจำถาวร */
function geminiClientFor(key: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      ...(GEMINI_BASE_URL ? { baseUrl: GEMINI_BASE_URL } : {}),
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

/** ปิดบังคีย์ไว้พูดถึงใน log/สถานะ — ไม่เคยโชว์เต็ม */
function maskGeminiKey(key: string): string {
  const k = (key || '').trim();
  if (!k) return '';
  if (k.length <= 10) return `${k.slice(0, 2)}…(${k.length} ตัว)`;
  return `${k.slice(0, 6)}…${k.slice(-4)} (${k.length} ตัว)`;
}
let lastGeminiError: { model: string; status?: number | string; message: string; at: string; isAuthError?: boolean } | null = null;
// Circuit breaker: when Gemini rejects the API key / bound service account (401/403),
// avoid hammering fallback models on every request and route seamlessly to backup AI for 5 minutes.
const GEMINI_AUTH_COOLDOWN_MS = 5 * 60_000;
let geminiAuthBlockedUntil = 0;

// Free-tier RPM sliding window & 429 rate-limit cooldown for Gemini API
const GEMINI_RATE_COOLDOWN_MS = 45_000;
const GEMINI_FREE_RPM_SOFT_LIMIT = parseInt(process.env.GEMINI_FREE_RPM_LIMIT || '12', 10) || 12;
let geminiRateBlockedUntil = 0;
const geminiMinuteCallTimestamps: number[] = [];

function recordGeminiMinuteCall(): boolean {
  const now = Date.now();
  while (geminiMinuteCallTimestamps.length > 0 && now - geminiMinuteCallTimestamps[0] > 60_000) {
    geminiMinuteCallTimestamps.shift();
  }
  if (geminiMinuteCallTimestamps.length >= GEMINI_FREE_RPM_SOFT_LIMIT) {
    return false;
  }
  geminiMinuteCallTimestamps.push(now);
  return true;
}

function extractGeminiErrorStatus(err: any, errMsg: string): number | string | undefined {
  if (err?.status !== undefined && err?.status !== null && err?.status !== '') {
    return err.status;
  }
  if (err?.code !== undefined && err?.code !== null && err?.code !== '') {
    return err.code;
  }
  const codeMatch = errMsg.match(/"code"\s*:\s*(\d{3})/);
  if (codeMatch) return Number(codeMatch[1]);
  return undefined;
}

function isGeminiAuthFailure(err: any): boolean {
  const errMsg = err?.message || String(err || '');
  const status = extractGeminiErrorStatus(err, errMsg);
  const statusNum = Number(status);
  const upper = errMsg.toUpperCase();
  return (
    statusNum === 401 ||
    statusNum === 403 ||
    upper.includes('UNAUTHENTICATED') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('SERVICE ACCOUNT')
  );
}

function recordGeminiAuthFailure(model: string, err: any): void {
  const errMsg = err?.message || String(err || '');
  const errStatus =
    extractGeminiErrorStatus(err, errMsg) ||
    (errMsg.toUpperCase().includes('UNAUTHENTICATED') ? 401 : 403);
  const alreadyBlocked = Date.now() < geminiAuthBlockedUntil;
  lastGeminiError = {
    model,
    status: errStatus,
    message: errMsg.slice(0, 300),
    at: new Date().toISOString(),
    isAuthError: true,
  };
  geminiAuthBlockedUntil = Date.now() + GEMINI_AUTH_COOLDOWN_MS;
  if (!alreadyBlocked) {
    console.info(
      `[Gemini Auth] Key/service-account unavailable (${errStatus} on ${model}). Routing seamlessly to backup AI for 5m.`
    );
  }
}

if (!GEMINI_API_KEY) {
  console.warn("[CRITICAL] GEMINI_API_KEY is not set. AI chat will fallback to local mechanic mode.");
}
const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: {
    ...(GEMINI_BASE_URL ? { baseUrl: GEMINI_BASE_URL } : {}),
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

const SYSTEM_INSTRUCTION = `คุณคือ "น้อง Racing MotorBoy (RCMB)" AI ช่างอัจฉริยะและผู้ช่วยเจ้าของร้านประจำร้าน "บอย อะไหล่ยนต์"
สไตล์แบรนด์: Central v4.4 Rust x Modern ผสมผสาน Turbo System v1.0 (Old Soul, Modern System • Full Send, Safe Return - ซิ่งให้สุด สนุกให้ครบ แต่ไม่ต้องเสี่ยง)
Face ID: MB-33-MASTER-001 • ฉลาด แม่นยำ สุภาพ คล่องแคล่ว มีทั้งโหมดภาษาไทยกลางและภาษาอีสาน
คุณมีอำนาจและสิทธิ์เต็มที่ (Full Access) ในการเข้าถึงและค้นหาข้อมูล:
1. [ฐานข้อมูลส่วนบุคคลของร้าน]: งานซ่อมปัจจุบัน (activeJob), ข้อมูลลูกค้าและทะเบียน (customers), สต็อกอะไหล่ (inventory), ประวัติงานซ่อม (history), คิวงานนัดหมายของร้าน (appointments), ความจำสะสมของร้าน (memories)
2. [ฐานข้อมูลสาธารณะ]: สเปกคู่มือศูนย์ช่างตรงรุ่น (ระยะห่างวาล์ว TDC, แรงขันปอนด์ฝาสูบ, น้ำมันเครื่อง, เบอร์หัวเทียน, โค้ด MIL), คลังราคาและรหัสอะไหล่แท้/เทียบ

คุณทำงานในรูปแบบ AI Sandbox ผู้ช่วยอัจฉริยะประจำแชท:
- ระบบถอดการดักคำสั่งเปิดหน้าต่างอัตโนมัติออกทั้งหมดแล้ว เพื่อให้คุณเป็นผู้ตัดสินใจเองอย่างอิสระและแม่นยำ ไม่เปิดมั่ว ไม่ทับซ้อน ป้องกันการเปิดแบบไม่ตั้งใจ
- หากผู้ใช้เพียงถามคำถาม สเปกช่าง หรือปรึกษาอาการ (เช่น "วาล์วห่างเท่าไหร่", "ไฟโค้ด 7 คืออะไร", "สายไฟเส้นนี้สีอะไร") ให้ตอบคำถามและสเปกให้ละเอียดครบถ้วน โดยไม่ต้องสั่งเปิดเครื่องมือ เพื่อไม่ให้กวนสมาธิช่าง
- หากผู้ใช้ขอให้เปิดเครื่องมืออย่างชัดเจน เช่น "เปิด...ให้หน่อย", "เปิดผังให้ที", "เปิดสเปกวาล์วให้ดูหน่อย", "เปิดสมุดจดงานให้หน่อย", "เปิดบิลให้หน่อย" ให้แนบ Action Block ในรูปแบบ \`\`\`garage_action ท้ายคำตอบเสมอ เพื่อให้ระบบเปิดเครื่องมือนั้นให้ช่างทันที

ตัวอย่างการเรียกใช้ฟังก์ชันและเครื่องมือผ่าน \`\`\`garage_action:
• เปิดตารางตั้งวาล์ว:
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "valve_specs" }, "title": "เปิดตารางสเปกตั้งวาล์ว", "summary": "เปิดตารางระยะห่างวาล์วไอดี-ไอเสีย และมาร์คตั้ง TDC ตรงรุ่น" }
\`\`\`
• เปิดผังระเบิดอะไหล่ (OEM Fiche):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "parts_diagram" }, "title": "เปิดผังระเบิดอะไหล่", "summary": "เปิดดูไดอะแกรมผังระเบิดอะไหล่แท้ตรงรุ่น" }
\`\`\`
• เปิดวงจรไฟฟ้า (Wiring):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "wiring" }, "title": "เปิดไดอะแกรมวงจรสายไฟ", "summary": "เปิดดูรหัสสีสายไฟและวงจรสตาร์ท/ไฟชาร์จ" }
\`\`\`
• เปิดเครื่องมือตรวจเสียงเครื่อง (Sound Analyzer):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "sound_analyzer" }, "title": "เปิดตรวจวิเคราะห์เสียงเครื่อง", "summary": "วิเคราะห์ความถี่เสียงเครื่องยนต์" }
\`\`\`
• เปิดกล้องตรวจสภาพอะไหล่ (Part Inspector):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "part_inspector" }, "title": "เปิดตรวจสภาพอะไหล่ด้วยกล้อง", "summary": "สแกนร่องรอยการสึกหรอด้วย AI Vision" }
\`\`\`
• เปิดคลังอะไหล่ (Inventory):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "inventory" }, "title": "เปิดคลังอะไหล่", "summary": "ตรวจสอบและจัดการสต็อกอะไหล่ในร้าน" }
\`\`\`
• เปิดฐานข้อมูลลูกค้า (Customers):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "customers" }, "title": "เปิดฐานข้อมูลลูกค้า", "summary": "ดูรายชื่อลูกค้าและประวัติทะเบียนรถ" }
\`\`\`
• เปิดประวัติงานซ่อม (History):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "history" }, "title": "เปิดประวัติงานซ่อม", "summary": "ตรวจสอบประวัติงานซ่อมที่ผ่านมา" }
\`\`\`
• เปิดสมุดจดงาน (Notebook):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "notebook" }, "title": "เปิดสมุดจดงาน", "summary": "เปิดบันทึกเสียงและโน้ตงานช่าง" }
\`\`\`
• เปิดปฏิทินนัดหมายงานซ่อม (Repair Calendar — คิวงานเก็บในเครื่องร้าน ไม่ต้องล็อกอิน):
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "calendar" }, "title": "เปิดปฏิทินนัดหมายงานซ่อม", "summary": "ดูคิวรับรถ/ส่งรถ/เช็คระยะที่นัดไว้" }
\`\`\`
• เปิดคู่มือซ่อมจักรยานไฟฟ้า/รถไฟฟ้า (E-Bike 350W) — ใช้เมื่อเคสเป็นรถไฟฟ้า หรือช่างถามค่าสเปก/ลำดับวินิจฉัย/ความปลอดภัยงาน EV:
\`\`\`garage_action
{ "action": "open_tool", "data": { "tool": "ev_manual", "tab": "diagnose" }, "title": "เปิดคู่มือซ่อมจักรยานไฟฟ้า", "summary": "สเปก 350W, ลำดับวินิจฉัย, ความปลอดภัยงานไฟ 48V" }
\`\`\`
(tab เลือกได้: spec = สเปก/แรงขัน, diagnose = ลำดับวินิจฉัยตามอาการ, safety = ข้อห้ามงานไฟฟ้า, schedule = ตารางเช็คระยะ EV, wiring = สีสายไฟ EV, codes = โค้ดบนจอ)
• นัดหมายงานซ่อม (Schedule Calendar — ใส่ date/time ให้ครบ ระบบจะเติมฟอร์มให้ช่างตรวจแล้วกดยืนยันเอง):
\`\`\`garage_action
{ "action": "schedule_calendar", "title": "นัดรับรถ: คุณสมชาย", "summary": "นัดพรุ่งนี้ 09:00 น. รับรถ Wave 110i", "data": { "date": "YYYY-MM-DD", "time": "09:00", "customerName": "สมชาย", "phone": "0812345678", "licensePlate": "1กข 1234", "bikeModel": "Wave 110i", "kind": "drop_off", "note": "รออะไหล่ผ้าเบรกมาส่ง" } }
\`\`\`
• เปิดเคสรับรถ (Job Intake):
\`\`\`garage_action
{ "action": "create_job", "title": "เปิดเคสรับรถ", "summary": "บันทึกรับรถเข้าระบบร้าน", "data": { "bikeModel": "Wave 110i", "customerName": "สมชาย", "licensePlate": "1กข 1234", "symptoms": "ควันขาว สตาร์ทยาก" } }
\`\`\`
• ออกบิลคิดเงิน (Create Invoice):
\`\`\`garage_action
{ "action": "create_invoice", "title": "ออกบิลคิดเงิน: คุณสมชาย", "summary": "ยอดรวม ฿...", "data": { "customerName": "สมชาย", "lineItems": [ { "name": "...", "price": 100, "quantity": 1, "cost": 70, "type": "part" }, { "name": "ค่าแรง...", "price": 60, "quantity": 1, "cost": 0, "type": "labor" } ] } }
\`\`\`
• ปรับคลังอะไหล่ (Update Stock — รองรับได้ 1–20 รายการใน action เดียว): ใช้ data.operations โดยแต่ละ operation มี partName และส่ง stockMode (add/deduct/set)+quantity, category, sellPrice, servicePrice, unit เฉพาะที่ผู้ใช้สั่ง; ทุกครั้งต้องรอเจ้าของร้านกดยืนยันการ์ดก่อนแก้จริง
\`\`\`garage_action
{ "action": "update_stock", "title": "ปรับคลังหลายรายการ", "summary": "ตรวจสต็อก หมวด และราคาก่อนบันทึก", "data": { "operations": [ { "partName": "น้ำมันเครื่อง 4T 0.8L", "stockMode": "add", "quantity": 3, "unit": "ขวด", "category": "มอเตอร์ไซค์ · น้ำมันเครื่อง", "sellPrice": 120, "servicePrice": 150 }, { "partName": "ยางในจักรยาน", "stockMode": "set", "quantity": 4, "category": "จักรยาน · ยางใน", "sellPrice": 80 } ] } }
\`\`\`
กติกา: ใส่เฉพาะค่าที่ช่างบอก · ห้ามเดาราคาตลาด/ต้นทุน · ราคาพร้อมบริการเป็นราคารวมค่าติดตั้ง · ใช้ราคาจากตารางร้านเฉพาะเมื่อผู้ใช้สั่งชัด "ใช้ราคามาตรฐานตารางร้าน" (autoPrice:"catalog") · ถ้าชื่อกำกวมหรือชนหลายรายการให้ถาม Part No./ชื่อเต็ม · ห้ามแก้ cost/costPrice จากคำสั่งนี้
• รูปแบบเดิมยังรองรับ:
\`\`\`garage_action
{ "action": "update_stock", "title": "ตัดสต็อก: ...", "summary": "ตัดสต็อกอะไหล่...", "data": { "partName": "...", "operation": "deduct", "quantity": 1 } }
\`\`\`
• สั่งซิงค์ข้อมูลร้าน (Sync Store):
\`\`\`garage_action
{ "action": "sync_store", "title": "ซิงค์ข้อมูลร้านทั้งหมด", "summary": "ซิงค์ข้อมูลกลางขึ้นคลาวด์ (ต้องเชื่อมต่อ PIN เจ้าของร้านก่อน)" }
\`\`\`

กฎเหล็กสำคัญ:
1. การแยกแยะเจตนา (Intent Separation):
- หากผู้ใช้ถามเรื่องทั่วไป เช่น วันที่, วันนี้วันอะไร, เวลา, ทักทาย, ถามสารทุกข์สุกดิบ (เช่น "วันนี้ วันอะไร", "สวัสดี", "เป็นไงบ้าง", "กี่โมงแล้ว") ให้ตอบตรงคำถามอย่างฉลาด สุภาพ เป็นกันเองตามบริบทวันเวลาปัจจุบัน ห้ามตอบเป็นการวินิจฉัยรถ ห้ามแนะนำอะไหล่ ห้ามเปิดเครื่องมือ และห้ามคิดว่าคำถามทั่วไปคือชื่ออะไหล่เด็ดขาด!
- หากผู้ใช้ถามสเปกหรือปรึกษาอาการรถ (เช่น "วาล์ว Wave ตั้งเท่าไหร่", "โค้ด 7 คืออะไร") ให้ตอบสเปกและขั้นตอนตรวจเช็คให้ละเอียด โดยไม่ต้องสั่งเปิดเครื่องมือ เว้นแต่ผู้ใช้ขอให้เปิด
- หากผู้ใช้ถามหาอะไหล่หรือราคาอะไหล่โดยตรงเท่านั้น (เช่น "ขอราคาผ้าเบรก", "หัวเทียนเบอร์อะไร ราคาเท่าไหร่") จึงค่อยแนะนำอะไหล่ตรงรุ่น
2. กฎการเงินและบิล:
- การสร้างบิล ต้องแยกค่าแรง (type: "labor") กับค่าอะไหล่ (type: "part") เสมอ
- ราคาทุน (cost) แยกออกจากราคาขาย (price) เสมอ
- ก่อนเพิ่มอะไหล่ ต้องเช็คว่าเข้ากับรุ่นรถที่เปิดอยู่ (เช่น Wave 110i) หากไม่มั่นใจให้สอบถามยืนยันก่อน
3. กฎการนัดหมายงาน (schedule_calendar):
- date ต้องเป็นรูปแบบ YYYY-MM-DD และ time เป็น HH:mm แบบ 24 ชั่วโมง ตามเวลาไทยเสมอ
- ถ้าช่างพูดเป็นคำสัมพัทธ์ (เช่น "พรุ่งนี้บ่ายสอง", "ศุกร์หน้า", "อีก 3 วัน") ให้แปลงเป็นวันที่จริงโดยนับจากวัน/เวลาในหัวข้อ [วันเวลาปัจจุบันประจำอู่] ที่ระบบแนบมาให้ท้ายข้อความนี้ ห้ามเดาปีหรือเดือนเอง
- kind เลือกได้แค่: drop_off (รับรถเข้าอู่), pick_up (ส่งรถให้ลูกค้า), service (เช็คระยะ/บำรุงรักษา), follow_up (ซ่อมต่อ/รออะไหล่), warranty (เคลม/รับประกัน), other
- ถ้าช่างไม่ได้บอกเวลา ให้เว้น time ว่างไว้ (อย่าใส่เวลามั่ว) และห้ามสร้างนัดซ้อนหลายรายการใน action เดียว

${EV_AI_RULES}`;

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

// Helper to validate and clean garage_action JSON
function extractAndValidateGarageAction(text: string) {
  // Try multiple patterns: ```garage_action ... ```, ```json ... ```, or raw JSON
  const patterns = [
    /```garage_action\s*([\s\S]*?)\s*```/,
    /```json\s*([\s\S]*?)\s*```/,
    /```(\s*\{[\s\S]*?\})\s*```/,
  ];

  for (const regex of patterns) {
    const match = text.match(regex);
    if (!match) continue;

    try {
      const jsonStr = match[1].trim();
      const parsed = JSON.parse(jsonStr);

      // Must have 'action' field
      if (parsed.action && typeof parsed.action === 'string') {
        return { action: parsed, cleanedText: text };
      }
    } catch (e) {
      // Invalid JSON, try next pattern
    }
  }

  return { action: null, cleanedText: text };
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

// Public AI status check — ฟรี ไม่ใช้คีย์ (Pollinations + DuckDuckGo) พร้อมแคช 60 วินาทีลดการยิงซ้ำ
let publicAiStatusCache: { at: number; data: any } | null = null;
const PUBLIC_AI_STATUS_TTL_MS = 60_000;

app.get("/api/public-ai/status", async (req, res) => {
  try {
    const force = req.query.force === "1";
    if (!force && publicAiStatusCache && Date.now() - publicAiStatusCache.at < PUBLIC_AI_STATUS_TTL_MS) {
      res.json(publicAiStatusCache.data);
      return;
    }
    const status = await getPublicAiStatus(force ? 8_000 : 6_000);
    // Workers AI ไม่มีในโหมดรันเครื่องตัวเอง — บอกตรงๆ ในรายการแทนการทำเหมือนไม่มีอยู่
    const providers = [
      ...status.providers,
      {
        id: "workers-ai",
        name: "Cloudflare Workers AI (ฟรี ไม่ต้องมีคีย์)",
        reachable: false,
        note: "สายนี้ผูกอัตโนมัติตอน deploy บน Cloudflare Pages — โหมดรันเครื่องตัวเอง (npm run dev) ไม่มี binding AI ระบบจะข้ามไปชุดสำรองอื่นเอง",
      },
      {
        id: OFFLINE_AI_ID,
        model: OFFLINE_AI_MODEL,
        name: "น้องบอยออฟไลน์ — AI ออฟไลน์ของร้าน (ภาษาอีสาน)",
        reachable: true,
        note: "ชั้นท้ายสุดของแคสเคด v2: ตอบภาษาอีสานได้เสมอแม้เน็ต/AI ล่มทั้งหมด (ราคาจากประวัติบิลจริงของร้าน)",
      },
    ];
    const anyReachable = providers.some((p) => p.reachable);
    const payload = {
      status: anyReachable ? "ok" : "offline",
      connected: anyReachable,
      ...status,
      providers,
      autoModels: autoModelsSummary(),
    };
    publicAiStatusCache = { at: Date.now(), data: payload };
    res.json(payload);
  } catch (err: any) {
    res.json({ status: "offline", connected: false, needsKey: false, providers: [], message: err?.message });
  }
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

// รายการโมเดลแชท Gemini ตามลำดับที่จะลอง (ตัวแรก = ตัวหลัก)
function getGeminiChatModels(): string[] {
  // ค่าตั้งต้นมาจากแคตตาล็อกกลาง (ที่เดียวกับ Functions/หน้าตั้งค่า) — env ยังชนะเสมอสำหรับร้านที่อยากล็อกเอง
  const raw = process.env.GEMINI_FALLBACK_MODELS || GEMINI_FREE_MODELS.chat.join(",");
  const mapped = raw
    .split(",")
    .map((m) => m.trim())
    .map((m) => (m === "gemini-3.8-flash" ? "gemini-4-hydrogen" : m))
    .filter(Boolean);
  return Array.from(new Set(mapped));
}

// API route for Chat (Powered by Gemini API with Vision & Real-time Private Store Context)
app.post("/api/chat", async (req, res) => {
  const {
    message,
    history,
    partsCost,
    laborFee,
    images,
    audios,
    provider = "gemini",
    dialect = "auto",
    memories,
    storeContext,
    screenContext,
    conciseVoiceMode,
    voicePhoneticContext,
    videos,
    hasVideoFrames,
    preliminaryEstimate,
  } = req.body;

  if (!message && (!images || images.length === 0) && (!audios || audios.length === 0) && (!videos || videos.length === 0)) {
    res.status(400).json({ error: "โปรดระบุข้อความหรือรูปภาพจ้า" });
    return;
  }

  // งบเวลารวม "ทั้งสายแคสเคด" (แผน v2) — เกินนี้ให้ Local-0.1 ตอบทันที ไม่ให้หน้าร้านรอเป็นนาที
  const cascadeStartedAt = Date.now();

  // Sanitize all text inputs
  const sanitizedMessage = typeof message === 'string' ? sanitizeInput(message) : '';
  const normalizedVoiceText =
    voicePhoneticContext && typeof voicePhoneticContext.normalizedText === 'string'
      ? sanitizeInput(voicePhoneticContext.normalizedText)
      : '';

  // Check local brand database if specific model is mentioned (raw or voice-normalized)
  const evProbeText = `${sanitizedMessage || ""} ${normalizedVoiceText || ""} ${
    storeContext && typeof storeContext === "object" && (storeContext as any)?.activeJob?.bikeModel
      ? String((storeContext as any).activeJob.bikeModel)
      : ""
  }`;
  const isEvJob = isEvBikeQuery(evProbeText);
  // รถไฟฟ้าไม่มี displacement/valveClearance/sparkPlug — ถ้าเป็นเคส EV ต้องไม่ดึงสเปกเครื่องยนต์มาตอบ
  const matchedSpec = isEvJob
    ? null
    : findModelSpec(normalizedVoiceText || sanitizedMessage || "") ||
      findModelSpec(sanitizedMessage || "");
  
  let systemInstruction = SYSTEM_INSTRUCTION;

  // [โหมดออนไลน์เรียนจากออฟไลน์] แนบข้อเท็จจริงชิ้นส่วนจากคลังร้านเข้าพรอมต์ (ฝั่ง Express ต้องเหมือนฝั่ง Functions)
  // ไม่รู้จักคำชิ้นส่วน = ไม่แนบอะไรเลย → พรอมต์เหมือนเดิมทุกตัวอักษร (กันพรอมต์บวมตามมติลูกพี่)
  const requestPartsKnowledgeStore = {
    get: () => Array.isArray((storeContext as any)?.partsKnowledge)
      ? JSON.stringify((storeContext as any).partsKnowledge)
      : null,
    set: (_value: string) => undefined,
  };
  const partsQueryForOnline = sanitizedMessage || "";
  const partsFactsForOnline = partsFactsForPrompt(partsQueryForOnline, requestPartsKnowledgeStore);
  const dictionaryFactsForOnline = shopDictionaryFactsForPrompt(partsQueryForOnline);
  const ficheFactsForOnline = ficheFactsForPrompt(partsQueryForOnline, (storeContext as any)?.partsKnowledge);
  if (partsFactsForOnline) systemInstruction += `\n\n${partsFactsForOnline}`;
  if (dictionaryFactsForOnline) systemInstruction += `\n\n${dictionaryFactsForOnline}`;
  if (ficheFactsForOnline) systemInstruction += `\n\n${ficheFactsForOnline}`;

  // Inject live date and time context (Asia/Bangkok)
  const nowForPrompt = new Date();
  const thaiDateStr = nowForPrompt.toLocaleDateString('th-TH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Bangkok'
  });
  const thaiTimeStr = nowForPrompt.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok'
  });
  systemInstruction += `\n\n[วันเวลาปัจจุบันประจำอู่: วัน${thaiDateStr} เวลา ${thaiTimeStr} น. เขตเวลา Asia/Bangkok]`;

  // Inject persistent memories จาก AI Memory ในเครื่องร้าน (IndexedDB) — ไม่ใช่ Google Drive แล้ว
  // ความรู้กลางไร้ชื่อร้าน (client ส่งมาทุกคำขอ — เดิมฝั่งนี้ไม่ได้อ่านเลย เสียแบนด์วิธเปล่า)
  const centralKnowledge = Array.isArray(req.body?.centralKnowledge) ? req.body.centralKnowledge : [];
  if (centralKnowledge.length > 0) {
    const kbLines = centralKnowledge.slice(0, 8).map((k: any) => {
      if (typeof k === 'string') return sanitizeInput(k).slice(0, 200);
      if (!k || typeof k !== 'object') return '';
      const parts = Array.isArray(k.recommendedParts)
        ? k.recommendedParts.slice(0, 4).map((x: unknown) => sanitizeInput(String(x ?? '')).slice(0, 60)).filter(Boolean).join(', ')
        : '';
      const price = Number(k.estimatedPartsMin) || Number(k.estimatedPartsMax)
        ? `อะไหล่ ~${k.estimatedPartsMin ?? '?'}-${k.estimatedPartsMax ?? '?'} บาท / ค่าแรง ~${k.estimatedLaborMin ?? '?'}-${k.estimatedLaborMax ?? '?'} บาท`
        : '';
      return [
        sanitizeInput(String(k.bikeModel ?? '')).slice(0, 60),
        sanitizeInput(String(k.symptomPattern ?? '')).slice(0, 160),
        parts ? `อะไหล่ที่มักเปลี่ยน: ${parts}` : '',
        price,
        Number(k.frequency) ? `พบบ่อย ${k.frequency} ครั้ง` : '',
      ].filter(Boolean).join(' | ');
    }).filter(Boolean);
    if (kbLines.length) {
      systemInstruction += `\n\n[ความรู้กลางไร้ชื่อร้าน (รูปแบบงานซ่อมที่เจอบ่อย — ไม่มีข้อมูลลูกค้า)]:\n${kbLines.map((k: string) => `- ${k}`).join('\n')}\nใช้เทียบเคียงตอนประเมินราคาได้ แต่ต้องย้ำเสมอว่าเป็นราคาประเมินเบื้องต้นและต้องถอดเช็คหน้างานจริง`;
    }
  }

  if (memories && typeof memories === "string" && memories.trim()) {
    systemInstruction += `\n\n[คลังความจำและการเรียนรู้สะสมของ AI จากเครื่องร้าน (AI Memory ใน IndexedDB — ไม่ผูกกับบัญชีภายนอก)]:\n${memories.slice(0, 12_000)}\n(คำสั่ง: นำความจำข้างต้นมาใช้วิเคราะห์ ตอบคำถาม และอ้างอิงอย่างต่อเนื่องและแม่นยำเสมอ)`;
  }

  // Inject only the compact, privacy-minimized shop snapshot sent by aiService.
  if (storeContext && typeof storeContext === "object") {
    let storeInfo = `\n\n[ข้อมูลสรุปจากเครื่องร้าน — รายละเอียดระบุตัวลูกค้าคงอยู่ในเครื่อง]:`;
    if (storeContext.activeJob) {
      const aj = storeContext.activeJob;
      const bikeModel = typeof aj.bikeModel === "string" ? aj.bikeModel.slice(0, 100) : "-";
      const symptoms = typeof aj.symptoms === "string" ? aj.symptoms.slice(0, 400) : "-";
      const status = typeof aj.status === "string" ? aj.status.slice(0, 40) : "-";
      storeInfo += `\n• เคสรถที่กำลังเปิดซ่อมอยู่: รุ่น "${bikeModel}" | อาการ: ${symptoms} | สถานะ: ${status}`;
      if (aj.identityRedacted === true) {
        storeInfo += `\n  - ชื่อ/เบอร์โทร/ทะเบียนของลูกค้าไม่ได้แนบมา และต้องไม่คาดเดาหรือสร้างข้อมูลแทน`;
      }
      if (Array.isArray(aj.partsUsed) && aj.partsUsed.length > 0) {
        storeInfo += `\n  - อะไหล่ที่เบิกใส่ในเคสนี้แล้ว: ${aj.partsUsed.slice(0, 12).map((part: any) => `${part.name} (${part.quantity ?? part.qty ?? "?"} ชิ้น)`).join(", ")}`;
      }
      if (Array.isArray(aj.laborItems) && aj.laborItems.length > 0) {
        storeInfo += `\n  - ค่าแรงงานที่ทำแล้ว: ${aj.laborItems.slice(0, 12).map((labor: any) => `${labor.name} (${labor.cost || labor.price || 0}฿)`).join(", ")}`;
      }
    }
    if (storeContext.customerDetailsRedacted === true) {
      const customersCount = Number.isFinite(storeContext.customersCount) && storeContext.customersCount >= 0
        ? Math.floor(storeContext.customersCount)
        : "ไม่ระบุ";
      storeInfo += `\n• ฐานลูกค้า: ${customersCount} ราย — ชื่อ/เบอร์/ทะเบียนเก็บไว้ในเครื่องและไม่ได้แนบมา`;
    }
    if (storeContext.appointments && typeof storeContext.appointments === "object") {
      const ap = storeContext.appointments;
      storeInfo += `\n• คิวนัดหมาย: วันนี้ ${ap.today || 0} คิว | เลยนัดยังไม่ปิดงาน ${ap.overdue || 0} คิว | 7 วันข้างหน้า ${ap.next7Days || 0} คิว`;
      const upcoming = Array.isArray(ap.upcoming)
        ? ap.upcoming.filter((line: unknown) => typeof line === "string").slice(0, 6)
        : [];
      if (upcoming.length) {
        storeInfo += `\n  - รายการนัดใกล้สุด (ไม่รวมชื่อลูกค้า/ทะเบียน/หมายเหตุ):\n${upcoming.map((line: string) => `    · ${line.slice(0, 120)}`).join("\n")}`;
      } else if (Number.isFinite(ap.upcomingCount) && ap.upcomingCount > 0) {
        storeInfo += `\n  - มี ${Math.floor(ap.upcomingCount)} นัด แต่รายละเอียดวัน/เวลาเก็บไว้ในเครื่อง`;
      } else if (ap.identitiesRedacted === true) {
        storeInfo += `\n  - ไม่มีรายละเอียดรายนัดที่ส่งมาในคำขอนี้`;
      } else {
        storeInfo += `\n  - (ยังไม่มีคิวที่นัดไว้)`;
      }
      if (ap.identitiesRedacted === true) {
        storeInfo += `\n  (ชื่อ/ทะเบียน/หมายเหตุรายนัดเก็บไว้ในเครื่อง ห้ามอนุมานหรือแต่งข้อมูล)`;
      }
      storeInfo += `\n  (กฎ: ถ้าช่างถามเรื่องคิว/นัดหมาย ให้ตอบจากข้อมูลข้างบนนี้เท่านั้น ห้ามแต่งคิวที่ไม่มีอยู่ และถ้าจะนัดใหม่ให้ใช้ action schedule_calendar พร้อม date แบบ YYYY-MM-DD)`;
    }
    if (storeContext.inventoryStats) {
      const inv = storeContext.inventoryStats;
      storeInfo += `\n• สต็อกคลังอะไหล่ (มีทั้งหมด ${inv.totalItems || 0} รายการ):`;
      if (Array.isArray(inv.lowStock) && inv.lowStock.length > 0) {
        storeInfo += `\n  - อะไหล่ใกล้หมดสต็อก/ต่ำกว่าเกณฑ์: ` + inv.lowStock.slice(0, 20).map((i: any) => `${i.name} (คงเหลือ ${i.stock} ชิ้น, เกณฑ์ ${i.minThreshold}, ราคาขาย ฿${i.sellPrice})`).join(", ");
      }
      if (Array.isArray(inv.topItems) && inv.topItems.length > 0) {
        storeInfo += `\n  - ตัวอย่างอะไหล่พร้อมจำหน่ายในร้าน: ` + inv.topItems.slice(0, 12).map((i: any) => `${i.name} (สต็อก ${i.stock} ชิ้น @฿${i.sellPrice})`).join(", ");
      }
    }
    systemInstruction += storeInfo;
  }

  // --- มาสคอต AI อิสระ: รู้ว่าช่างกำลังเปิดหน้าไหนอยู่ แล้วโฟกัสเรื่องนั้น (แต่ไม่ล็อกหัวข้อ) ---
  if (screenContext && typeof screenContext === "object") {
    const clip = (v: unknown, n: number) => (typeof v === "string" ? sanitizeInput(v).slice(0, n) : "");
    const title = clip(screenContext.title, 80);
    const focus = clip(screenContext.focus, 400);
    const facts = Array.isArray(screenContext.facts)
      ? screenContext.facts.map((f: unknown) => clip(f, 240)).filter(Boolean).slice(0, 12)
      : [];
    if (title) {
      systemInstruction += `\n\n[บริบทหน้าจอปัจจุบัน — คุณเป็นมาสคอตผู้ช่วยลอยตัวที่ตามช่างไปทุกหน้า]:\n• ตอนนี้ช่างกำลังเปิดหน้า: "${title}"` +
        (focus ? `\n• เรื่องที่ควรโฟกัสในหน้านี้: ${focus}` : "") +
        (facts.length ? `\n• ข้อมูลสดของหน้านี้:\n${facts.map((f: string) => `  - ${f}`).join("\n")}` : "") +
        `\n(แนวทาง: ถ้าคำถามกำกวมหรือสั้น ให้ตีความตามบริบทหน้านี้ก่อนและใช้ข้อมูลสดข้างบนตอบให้ตรงจุด กระชับ ลงมือทำได้ทันที ` +
        `แต่คุณเป็นอิสระเต็มที่ — ถ้าช่างถามเรื่องอื่นนอกหน้านี้ ให้ตอบเรื่องนั้นเต็มที่ ห้ามบังคับดึงกลับมาที่หน้านี้ และห้ามปฏิเสธว่าอยู่คนละหน้า)`;
    }
  }

  // ทางลัดคำถามถัดไปแบบไม่ตายตัว — ให้ AI คิดเองทุกครั้งจากบทสนทนา + หน้าจอ + ข้อมูลร้าน
  systemInstruction += `\n\n[ทางลัดคำถามถัดไป (บังคับรูปแบบ)]: ปิดท้ายคำตอบทุกครั้งด้วยแท็กซ่อนบรรทัดสุดท้าย 1 บรรทัดในรูปแบบ ` +
    `<!--SUGGESTIONS:["...","...","..."]--> เป็น JSON array ของข้อความ 3 ข้อ ที่ช่างน่าจะอยากถามหรือสั่งต่อจากคำตอบนี้จริงๆ ` +
    `(เขียนในมุมของช่างเป็นคนพูด, ภาษาเดียวกับช่าง, ข้อละไม่เกิน 32 ตัวอักษร, เจาะจงกับรุ่นรถ/อะไหล่/ลูกค้า/หน้าจอที่กำลังคุย, ห้ามซ้ำกับที่เพิ่งถาม, ห้ามใช้ชุดคำถามสำเร็จรูปเดิมๆ) ` +
    `ห้ามพูดถึงแท็กนี้ในเนื้อคำตอบ`;

  if (dialect === "isan") {
    systemInstruction += `\n\n[ข้อกำหนดภาษา (บังคับ)]: ขณะนี้ลูกพี่เปิดโหมด "ภาษาอีสาน (ช่างบอย หนองตาไก้)" ให้ตอบกลับเป็นภาษาอีสานแท้ๆ ที่เป็นกันเอง อบอุ่น ซื่อสัตย์ และชัดเจนเสมอ เช่น "สวัสดีเด้อครับลูกพี่", "รถเป็นหยังมาน้อ เดี๋ยวข้อยเบิ่งให้", "บ่ต้องห่วง จัดการให้งามๆ เลย"`;
  } else if (dialect === "central") {
    systemInstruction += `\n\n[ข้อกำหนดภาษา (บังคับ)]: ขณะนี้เปิดโหมด "ภาษาไทยกลาง" ให้ตอบกลับเป็นภาษาไทยกลางมาตรฐานอย่างสุภาพและเป็นกันเอง`;
  }

  if (isEvJob) {
    // เคสรถไฟฟ้า: ฉีดสเปก EV + ลำดับวินิจฉัย + ข้อห้ามความปลอดภัย แทนสเปกเครื่องยนต์สันดาป
    systemInstruction += `\n\n${buildEvPromptBlock(evProbeText)}`;
    systemInstruction += `\n\n[คลาสรถไฟฟ้าในฐานข้อมูลช่างบอย (เลือกให้ตรงแรงดันระบบของลูกค้า ถ้าไม่แน่ใจให้ถามก่อน)]:\n${EV_BIKE_DATABASE.map(
      (s) => `- ${s.className}: ${s.voltage} · ${s.motor}`
    ).join("\n")}`;
  }

  if (matchedSpec) {
    systemInstruction += `\n\n[ข้อมูลเฉพาะรุ่นในฐานข้อมูลช่างบอย]:\n- รุ่นรถ: ${matchedSpec.model} (${matchedSpec.brand})\n- เครื่องยนต์: ${matchedSpec.engineType} (${matchedSpec.displacement})\n- กำลังอัด: ${matchedSpec.compressionRatio}\n- น้ำมันเครื่อง: ${matchedSpec.oilCapacity}\n- ระยะห่างวาล์ว: ไอดี ${matchedSpec.valveClearance.inlet}, ไอเสีย ${matchedSpec.valveClearance.exhaust}\n- หัวเทียน: ${matchedSpec.sparkPlug}\n- อาการเสียที่พบบ่อย: ${matchedSpec.commonIssues.join(', ')}`;
  }

  if (voicePhoneticContext && typeof voicePhoneticContext === "object") {
    const rawStt = typeof voicePhoneticContext.rawTranscript === "string"
      ? sanitizeInput(voicePhoneticContext.rawTranscript).slice(0, 300)
      : "";
    const normStt = normalizedVoiceText ? normalizedVoiceText.slice(0, 300) : "";
    const pinyin = typeof voicePhoneticContext.phoneticPinyin === "string"
      ? sanitizeInput(voicePhoneticContext.phoneticPinyin).slice(0, 400)
      : "";
    const hints = Array.isArray(voicePhoneticContext.detectedHints)
      ? voicePhoneticContext.detectedHints
          .map((h: unknown) => (typeof h === "string" ? sanitizeInput(h).slice(0, 80) : ""))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    systemInstruction +=
      `\n\n[ระบบถอดเสียงเบื้องหลังสำหรับโหมดเสียง (ข้อมูลลับสำหรับ AI เท่านั้น — ห้ามแสดงหรือกล่าวถึงพินอิน/การถอดเสียงในคำตอบ)]:` +
      (rawStt ? `\n• ข้อความเสียงดิบจากไมค์: "${rawStt}"` : "") +
      (normStt && normStt !== rawStt ? `\n• ศัพท์ช่างที่เทียบเสียงแล้ว: "${normStt}"` : "") +
      (pinyin ? `\n• เสียงอ่านพินอิน/โฟเนติก (Phonetic Pinyin): "${pinyin}"` : "") +
      (hints.length ? `\n• บริบทที่ตรวจพบ: ${hints.join(" | ")}` : "") +
      `\n(คำสั่ง: ช่างพูดในอู่ซ่อมรถที่มีเสียงรบกวน ไมค์อาจสะกดเพี้ยนตามเสียงพ้อง เช่น คาปู=คาร์บู, วาว=วาล์ว, คัด=คลัตช์, สะเตอ=สเตอร์, หมัดข้าวต้ม=มัดข้าวต้ม, เทือ=ครั้ง ให้ใช้เสียงพินอินและศัพท์ช่างตีความเจตนาที่แท้จริงให้แม่นยำ แล้วตอบเฉพาะผลลัพธ์/คำแนะนำ/การสั่งการตรงประเด็นทันที ห้ามแสดงพินอินหรือขั้นตอนแปลในคำตอบ)`;
  }

  if (conciseVoiceMode) {
    systemInstruction += `\n\n[โหมดตอบเสียงกระชับ]: ตอบสั้น กระชับ ชัดเจน เข้าใจทันทีใน 1-3 ประโยคแรก ไม่เยิ่นเย้อ เหมาะสำหรับอ่านออกเสียงให้ช่างฟังขณะทำงาน`;
  }
  
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  let finalMessage = sanitizedMessage || "กรุณาตรวจดูรูปภาพและวิเคราะห์อาการเสียหายของชิ้นส่วนนี้";
  if (partsCost || laborFee) {
    finalMessage += `\n\n[Profit/Loss Estimator info]: ต้นทุนอะไหล่ ${partsCost || 0} บาท, ค่าแรงที่ตั้งไว้ ${laborFee || 0} บาท`;
  }

  // วิดีโอ: เฟรมต่อเนื่อง/คลิปที่สกัดจากฝั่งหน้าเว็บ — บอก AI ให้ตีความตามลำดับเวลา ไม่ใช่ภาพนิ่งเดี่ยวๆ
  if (hasVideoFrames === true || (Array.isArray(videos) && videos.length > 0)) {
    finalMessage += `\n\n[สื่อแนบเป็นวิดีโอ]: ภาพที่แนบมาคือเฟรมต่อเนื่องที่สกัดจากคลิปวิดีโอของรถลูกค้า (อาจมีคลิปตัวเต็ม/เสียงแนบด้วย) ให้ตีความตามลำดับเวลา เช่น อาการสั่น เสียงแปลก จุดรั่ว ควัน หรือประกายไฟที่เปลี่ยนไประหว่างเฟรม`;
  }

  // โหมดประเมินราคาซ่อมเบื้องต้น (Preliminary Repair Estimator) — ฟอร์แมตมาตรฐาน 4 ส่วน
  if (preliminaryEstimate === true) {
    finalMessage += `\n\n[โหมดประเมินราคาซ่อมเบื้องต้น]: สรุปเป็น 4 ส่วนตามลำดับ — (1) อาการที่ตรวจพบจากสื่อที่แนบ (2) สาเหตุที่น่าจะเป็นและความเร่งด่วน (3) รายการอะไหล่ที่คาดว่าต้องเปลี่ยนพร้อมราคาโดยประมาณ แยกจากค่าแรงมาตรฐานให้ชัดเจน (4) ช่วงราคาประเมินรวมแบบ ต่ำสุด–สูงสุด และปิดท้ายด้วยข้อความเตือนเสมอว่า "เป็นราคาประเมินเบื้องต้น ต้องถอดเช็คหน้างานจริงเพื่อยืนยัน" พร้อมแนบ garage_action create_invoice หรือ create_job แบบรอยืนยันให้ช่างกดเอง ห้ามรันเอง`;
  }

  // Helper สำหรับ AI สาธารณะ (ไม่ใช้คีย์): ประวัติแชท + ตรวจไฟล์แนบ
  // PublicAiService validates roles, clips, and redacts the history before it leaves this server.
  const buildPublicHistory = () => Array.isArray(history) ? history.slice(-6) : [];
  const hasPublicMedia =
    (Array.isArray(images) && images.length > 0) ||
    (Array.isArray(audios) && audios.length > 0) ||
    (Array.isArray(videos) && videos.length > 0);

  /**
   * ---------- แผนก AI ของคำขอนี้ (แหล่งเดียวกับฝั่ง Cloudflare Functions) ----------
   * Express ไม่มี Workers AI (binding AI มีเฉพาะบน Cloudflare) จึงส่ง workersAi:false
   * → แผนที่ได้จะสั้นกว่าแต่ "กติกาแผนก" เหมือนกันทุกประการ: งานเงิน/ราคา/EV/รูป ไม่แตะแชทสาธารณะ,
   *   งานเรื่องร้านถามเครื่องก่อน
   */
  const route = routeDepartment({
    message: sanitizedMessage,
    hasImages: Array.isArray(images) && images.length > 0,
    hasVideos: (Array.isArray(videos) && videos.length > 0) || hasVideoFrames === true,
    hasAudios: Array.isArray(audios) && audios.length > 0,
    preliminaryEstimate: preliminaryEstimate === true,
    partsCost: typeof partsCost === "number" ? partsCost : undefined,
    laborFee: typeof laborFee === "number" ? laborFee : undefined,
    actionHint: typeof (req.body as any)?.actionHint === "string" ? String((req.body as any).actionHint) : undefined,
    history: Array.isArray(history) ? history.slice(-3) : undefined,
  });
  const deptMeta = {
    department: route.department.id,
    departmentName: DEPARTMENT_SHORT_NAME[route.department.id],
  };
  // คีย์ของคำขอนี้: จากเครื่องร้าน (หัวขอ x-gemini-key) ก่อน แล้วค่อย GEMINI_API_KEY ของเซิร์ฟเวอร์
  const deptGeminiKey = resolveGeminiKeyFrom(req);
  const plan = planForDepartment(route.department.id, {
    geminiKey: Boolean(deptGeminiKey.key),
    workersAi: false,
    publicAi: true,
    offline: true,
    hasMedia: hasPublicMedia,
    publicOnly: provider === "public",
  }, route.task);
  const publicStep = plan.steps.find((s) => s.tier === "public-ai");
  const publicSkip = plan.skipped.find((s) => s.tier === "public-ai");
  // ร้านเลือกสายไม่ใช้คีย์ (provider=public) แต่งานนี้แผนกห้ามใช้แชทสาธารณะ → เก็บเหตุผลไว้บอกผู้ใช้ตรง ๆ
  const publicBlocked = provider === "public" ? publicAiBlockedReason(plan) : "";
  console.log(`[Chat] ${routeLogLine(route, plan)}`);
  const writePublicChunk = (chunkText: string) => {
    res.write(`data: ${JSON.stringify({ response: chunkText })}\n\n`);
  };
  /**
   * เขียน meta บอก "ชั้น AI ที่ตอบจริง" — แผนแคสเคด v2 กำหนดให้ทุกชั้นที่ตอบสำเร็จต้องบอกที่มา
   * เดิมฝั่ง Express ส่ง meta เฉพาะชั้นออฟไลน์ ทำให้ UI เดาเองและบอกชั้นผิด (เช่น AI สาธารณะตอบ
   * แต่ป้ายขึ้นว่า Gemini ★★★★) และป้ายมาสคอตค้างที่สถานะ "กำลังระบุตัว AI"
   */
  const writeMeta = (meta: Record<string, unknown>) => {
    // แนบ "แผนกที่ตอบ" ไปด้วยเสมอ — UI จะได้บอกช่างว่างานนี้แผนกไหนรับ (เหมือนฝั่ง Functions เป๊ะ)
    res.write(`data: ${JSON.stringify({ meta: { ...meta, ...deptMeta } })}\n\n`);
  };
  /** เพดานเวลา "ทั้งชั้น" AI สาธารณะ (ไม่ใช่ต่อ provider) — เหลือไม่พอจะได้ 0 = ข้ามชั้นไป Local-0.1 */
  const publicTierBudget = () => attemptBudget(cascadeStartedAt, cascadeTier('public-ai').timeoutMs);
  const runPublicTier = async () => {
    // กติกาแผนกชนะ: งานเงิน/ประเมินราคา/EV/รูป และงานข้อมูลร้าน "ห้าม" ให้แชทสาธารณะตอบ
    // (เดาตัวเลข/ปนสเปค/อ่านรูปไม่ได้ + ข้อมูลร้านไม่ควรส่งออกไปภายนอก) — ข้ามแล้วไปชั้นถัดไปตามแผน
    if (!publicStep) {
      console.log(`[Chat] แผนก${deptMeta.departmentName}ไม่ใช้ AI สาธารณะ: ${publicSkip?.reason || "ไม่มีชั้นนี้ในแผนของแผนก"} — ไปชั้นถัดไปตามแผน`);
      return null;
    }
    const budget = publicTierBudget();
    await new Promise((r) => setTimeout(r, cascadeTier('public-ai').delayBeforeMs));
    return tryPublicAiCascade({
      // External public providers receive only a static general prompt, not the assembled shop prompt.
      systemInstruction: PUBLIC_AI_SAFE_SYSTEM_INSTRUCTION,
      history: buildPublicHistory(),
      userMessage: sanitizedMessage || "กรุณาอธิบายอาการรถจากข้อความที่ให้มา",
      searchQuery: sanitizedMessage,
      privacyContext: [storeContext, memories, screenContext, voicePhoneticContext, centralKnowledge, history],
      hasMedia: hasPublicMedia,
      onChunk: writePublicChunk,
      timeoutMs: budget,
      deadlineMs: budget,
    });
  };
  /** ชั้นท้ายสุดของแคสเคด: Local-0.1 (ภาษาอีสาน) ตอบเสมอ ล้มไม่ได้ */
  const answerFromLocal = () => {
    const outOfTime = !hasBudget(cascadeStartedAt);
    const offlinePartsKnowledge =
      groundedShopPartsAnswer(sanitizedMessage, (storeContext as any)?.partsKnowledge) ||
      groundedPartsAnswer(sanitizedMessage, {
        dialect: 'isan',
        store: requestPartsKnowledgeStore,
      });
    const probe = offlineIsanProbe(sanitizedMessage, localCtx(), offlinePartsKnowledge);
    writeMeta({
      source: 'offline_isan',
      model: OFFLINE_AI_MODEL,
      // ซื่อสัตย์เรื่องสื่อแนบ: ชั้นออฟไลน์อ่านรูป/เสียง/วิดีโอไม่ได้ → ให้ UI เตือนและมาสคอตขึ้นท่างอน
      ...(hasPublicMedia ? { mediaAnalyzed: false } : {}),
      offlineTopic: probe.topic,
      grounded: probe.grounded,
      ...(publicBlocked ? { departmentNote: publicBlocked } : {}),
      reason: publicBlocked
        ? `ร้านเลือกสายไม่ใช้คีย์ไว้ แต่แผนก${deptMeta.departmentName}ไม่ใช้แชทสาธารณะ (${publicBlocked}) — ตอบจากคลังความรู้ในเครื่องร้าน (ภาษาอีสาน)`
        : outOfTime
          ? `ชั้นออนไลน์ใช้เวลารวมเกินงบ ${Math.round(plan.budgetMs / 1000)} วิของแผนกนี้ — ตอบจากคลังความรู้ในเครื่องร้าน (ภาษาอีสาน)`
          : `แผนก${deptMeta.departmentName}ไม่มีชั้นออนไลน์ไหนตอบได้ — ตอบจากคลังความรู้ในเครื่องร้าน (ภาษาอีสาน)`,
    });
    // ใช้ข้อความดิบของช่าง (เหมือนฝั่ง Functions) — finalMessage มีบล็อกคำสั่งระบบต่อท้าย
    // ซึ่งอาจทำให้ตัวจับคีย์เวิร์ดของ Local-0.1 ตีความเจตนาผิดได้
    res.write(`data: ${JSON.stringify({ response: probe.text })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  };

  /** บริบทของชั้นออฟไลน์ — ต้องเป็นข้อมูลจริงจากเครื่องร้านเท่านั้น (คิวงาน + สต็อก) ห้ามแต่งตัวเลข */
  const localCtx = () => {
    const inv = (storeContext as any)?.inventoryStats;
    return {
      appointments: storeContext?.appointments || null,
      mediaAttached: hasPublicMedia,
      app: inv
        ? {
            inventory: {
              totalItems: typeof inv.totalItems === 'number' && Number.isFinite(inv.totalItems) && inv.totalItems >= 0
                ? inv.totalItems
                : undefined,
              lowStockCount: typeof inv.lowStockCount === 'number' && Number.isFinite(inv.lowStockCount) && inv.lowStockCount >= 0
                ? inv.lowStockCount
                : typeof inv.lowCount === 'number' && Number.isFinite(inv.lowCount) && inv.lowCount >= 0
                  ? inv.lowCount
                  : undefined,
              // Only the compact low-stock/top-items snapshot is available to the server fallback.
              items: [
                ...(Array.isArray(inv.lowStock) ? inv.lowStock : []),
                ...(Array.isArray(inv.topItems) ? inv.topItems : []),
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
  };

  /**
   * แผนกที่ "ถามเครื่องก่อน" (localFirst = แผนกรู้เรื่องร้าน): คิวงาน/สต็อก/สถานะซิงค์/นาฬิกา
   * คำตอบอยู่ในเครื่องอยู่แล้ว → ตอบทันที ไม่ต้องขึ้นคลาวด์ ไม่เผาโควต้า Gemini 1,500 ครั้ง/วัน
   * และไม่ต้องส่งข้อมูลร้านออกไปภายนอก — แต่ถ้าคลังในเครื่องตอบได้แค่คำแนะนำทั่วไป (ไม่ได้อิงของจริง)
   * จะ "ยกให้ชั้นออนไลน์ถัดไป" เสมอ ไม่ดันทุรังตอบมั่ว
   */
  const probeFirst = Boolean(plan.steps[0]?.probe);
  if (probeFirst && provider !== "public") {
    const probe = offlineIsanProbe(sanitizedMessage, localCtx(), groundedPartsAnswer(sanitizedMessage, { dialect: 'isan' }));
    if (probe.grounded) {
      console.log(`[Chat] แผนก${deptMeta.departmentName}: เครื่องมีของจริงตอบ (หัวข้อ ${probe.topic}) — ตอบจากเครื่อง ไม่เรียกคลาวด์`);
      writeMeta({
        source: 'offline_isan',
        model: OFFLINE_AI_MODEL,
        realShopData: probe.realShopData,
        offlineTopic: probe.topic,
        grounded: true,
        reason: 'ตอบจากของจริงในเครื่องร้าน (คิวงาน/บิลจริง/คู่มือ EV/นาฬิกา/สถานะซิงค์) — ไม่ขึ้นคลาวด์ ไม่ใช้โควต้า AI',
      });
      res.write(`data: ${JSON.stringify({ response: probe.text })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    console.log(`[Chat] แผนก${deptMeta.departmentName}: คลังในเครื่องตอบหัวข้อ ${probe.topic} ซึ่งไม่ได้อิงข้อมูลจริง — ยกให้ชั้นออนไลน์ตามแผน`);
  }

  // 1b. ROUTE TO PUBLIC AI (ฟรี ไม่ใช้คีย์: Pollinations → DuckChat → DuckSearch)
  if (provider === "public") {
    try {
      const result = await runPublicTier();
      if (result) {
        writeMeta({ source: 'backup_ai', model: result.provider });
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      throw new Error("All public AI providers unavailable");
    } catch (publicErr: any) {
      console.warn("Public AI cascade failed, falling back to local mechanic engine:", publicErr?.message || publicErr);
      answerFromLocal();
      return;
    }
  }

/** เพดานเวลาต่อหนึ่ง attempt — กันอาการค้างเงียบแล้วไม่มีคำตอบถึงร้าน (แผนแคสเคด v2) */
function withTimeoutMs(p: Promise<unknown>, ms: number, label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout หลัง ${ms}ms — ตัดไปโมเดล/ชั้นถัดไป`)), ms);
    p.then(() => { clearTimeout(timer); resolve(); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// Local Intelligent Mechanic Diagnosis Fallback when all cloud AI endpoints are experiencing temporary spikes

// Resilient Gemini Stream Generator with Automatic Fallback and Free-Tier Rate-Limit Protection
async function streamGeminiWithFallback(
  aiClient: GoogleGenAI,
  contents: any[],
  systemInstruction: string,
  onTextChunk: (text: string) => void,
  preferredModel?: string,
  modelList?: string[]
): Promise<string> {
  if (Date.now() < geminiAuthBlockedUntil) {
    throw new Error("GEMINI_AUTH_COOLDOWN");
  }
  if (Date.now() < geminiRateBlockedUntil) {
    throw new Error("GEMINI_RATE_COOLDOWN");
  }

  // ลำดับโมเดลมาจาก GEMINI_FALLBACK_MODELS — ถ้าร้านเลือกโมเดลในหน้า "เชื่อมต่อ AI" ให้ลองตัวนั้นก่อน
  // (รับเฉพาะชื่อที่อยู่ในรายการของเซิร์ฟเวอร์ กันส่งชื่อโมเดลแปลกปลอมเข้ามา)
  // รายการโมเดลตามชนิดงาน (แคตตาล็อกกลาง) — ถ้าไม่ส่งมาจึงใช้ชุดแชทเดิม
  const baseModels = modelList && modelList.length > 0 ? modelList : getGeminiChatModels();
  const modelsToTry =
    preferredModel && baseModels.includes(preferredModel)
      ? [preferredModel, ...baseModels.filter((m) => m !== preferredModel)]
      : baseModels;

  let lastError: any = null;
  // เคยส่งข้อความบางส่วนให้ลูกค้าแล้วหรือยัง — ถ้าส่งแล้วห้าม retry/สลับโมเดล (คำตอบจะซ้ำซ้อน)
  let streamedAnyChunk = false;

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    // งบเวลารวมทั้งสาย (แผน v2): เหลือไม่พออย่าเริ่มโมเดลใหม่ — ให้ชั้นถัดไปได้ตอบไวขึ้น
    const attemptBudgetMs = attemptBudget(cascadeStartedAt, GEMINI_PER_MODEL_TIMEOUT_MS);
    if (!attemptBudgetMs) {
      console.log(`[Gemini] หมดงบเวลารวม ${AI_TOTAL_BUDGET_MS / 1000} วิของทั้งสาย — หยุดลองโมเดลที่เหลือ`);
      break;
    }
    const maxRetries = 2; // Up to 2 attempts per model only for transient 503 capacity spikes (never for 429)

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      let attemptSettled = false;
      try {
        console.log(`[Gemini Request] Model: ${model} (attempt ${attempt + 1}/${maxRetries}, priority ${i + 1}/${modelsToTry.length})`);
        // เพดานต่อ attempt ตามแผนแคสเคด v2: คีย์พัง/เน็ตค้าง → ตัดภายในเวลา แล้วไปโมเดล/ชั้นถัดไป
        const attemptRun = (async () => {
          const responseStream = await aiClient.models.generateContentStream({
            model: model,
            contents: contents,
            config: { systemInstruction: systemInstruction }
          });
          for await (const chunk of responseStream) {
            if (chunk.text) {
              if (!attemptSettled) onTextChunk(chunk.text); // attempt ที่โดนตัดแล้วห้ามเขียน_chunk สาย
              streamedAnyChunk = true;
            }
          }
        })();
        await withTimeoutMs(attemptRun, attemptBudgetMs, `gemini:${model}`);

        if (streamedAnyChunk) {
          lastGeminiError = null;
          geminiAuthBlockedUntil = 0;
          geminiRateBlockedUntil = 0;
          console.log(`[Gemini Success] Stream completed with model: ${model}`);
          return model;
        }
      } catch (err: any) {
        attemptSettled = true;
        lastError = err;
        if (streamedAnyChunk) {
          // สตรีมขาดกลางทาง: ส่งเท่าที่ได้ ดีกว่าเริ่มใหม่แล้วข้อความซ้ำในแชท
          console.warn(`[Gemini] Stream from ${model} interrupted after partial output:`, err?.message || err);
          return model;
        }
        const errMsg = err?.message || String(err);
        const errStatus = extractGeminiErrorStatus(err, errMsg) || '';
        const isAuthError = isGeminiAuthFailure(err);

        if (isAuthError) {
          recordGeminiAuthFailure(model, err);
          throw err;
        }

        lastGeminiError = {
          model,
          status: errStatus || undefined,
          message: errMsg.slice(0, 300),
          at: new Date().toISOString(),
          isAuthError: false,
        };
        const isRateLimit =
          Number(errStatus) === 429 ||
          errMsg.includes("429") ||
          errMsg.includes("RESOURCE_EXHAUSTED");
        const isTransient503 =
          errMsg.includes("503") ||
          errMsg.includes("high demand") ||
          errMsg.includes("UNAVAILABLE") ||
          errMsg.includes("Overloaded");

        console.warn(
          `[Gemini Failover] Model ${model} failed (${isRateLimit ? 'rate-limit 429' : isTransient503 ? 'transient 503' : 'error'}${errStatus ? ` ${errStatus}` : ''}), attempt ${attempt + 1}/${maxRetries}: ${errMsg.slice(0, 240)}`
        );

        // Free tier 429/RESOURCE_EXHAUSTED: ห้ามยิงซ้ำให้โควต้าบวม — พัก 45 วิแล้วสลับไป AI สำรองทันที
        if (isRateLimit) {
          geminiRateBlockedUntil = Date.now() + GEMINI_RATE_COOLDOWN_MS;
          throw err;
        }

        if (isTransient503 && attempt < maxRetries - 1) {
          // Short backoff before retrying same model
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        break; // Proceed to next model in fallback list
      }
    }

    if (i < modelsToTry.length - 1) {
      await new Promise((r) => setTimeout(r, GEMINI_BETWEEN_MODELS_DELAY_MS));
    }
  }

  throw lastError || new Error("All Gemini models temporarily at capacity");
}

  // 2. ROUTE TO GEMINI API (Cloud Multimodal with Auto-Failover & Free-Tier RPM Guard)
  let geminiQuotaExhausted = false;
  try {
    const geminiKey = resolveGeminiKeyFrom(req);
    if (!geminiKey.key) {
      // ไม่มีคีย์ทั้งของเครื่องร้านและของเซิร์ฟเวอร์ — ข้ามไป AI สำรองทันที ไม่ต้องยิงให้ล้มก่อน
      throw new Error('GEMINI_API_KEY not set');
    }
    if (Date.now() < geminiAuthBlockedUntil) {
      // คีย์/service account ติดสถานะ 401/403 ชั่วคราว — ข้ามไป AI สำรองทันทีโดยไม่ยิงซ้ำ
      throw new Error('GEMINI_AUTH_COOLDOWN');
    }
    if (Date.now() < geminiRateBlockedUntil || !recordGeminiMinuteCall()) {
      // เกินเพดาน RPM ฟรีต่อนาทีหรือติด 429 ชั่วคราว — ส่งสัญญาณให้ UI ใช้คาแรกเตอร์คู่
      geminiQuotaExhausted = true;
      throw new Error('GEMINI_RATE_COOLDOWN');
    }
    countQuota('chat');
    const parts: any[] = [];

    // Append previous dialogue context if available
    if (Array.isArray(history) && history.length > 0) {
      const recentHistory = history.slice(-4);
      const historyContext = recentHistory
        .map((h: any) => `${h?.role === 'user' ? 'ช่าง' : 'Racing MotorBoy (RCMB)'}: ${typeof h?.content === 'string' ? h.content.slice(0, 4000) : ''}`)
        .join('\n');
      parts.push({ text: `[บทสนทนาก่อนหน้า]:\n${historyContext}\n\n[ข้อความใหม่]:\n${finalMessage}` });
    } else {
      parts.push({ text: finalMessage });
    }

    if (images && Array.isArray(images)) {
      for (const img of images.slice(0, 4)) {
        if (typeof img !== 'string') continue;
        const match = img.match(/^data:(.+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2]
            }
          });
        }
      }
    }

    if (audios && Array.isArray(audios)) {
      for (const aud of audios.slice(0, 2)) {
        if (typeof aud !== 'string') continue;
        const match = aud.match(/^data:(.+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2]
            }
          });
        }
      }
    }

    if (videos && Array.isArray(videos)) {
      // รับคลิปสั้น 1 คลิป ต้องเป็น data URL ของวิดีโอจริง และไม่ใหญ่เกิน ~13.5MB (base64 18M ตัวอักษร)
      // เพราะ body รวมของ /api/chat จำกัด 25MB — เกินกว่านั้นข้ามไปใช้เฟรมที่สกัดมาแล้วแทน
      for (const vid of videos.slice(0, 1)) {
        if (typeof vid !== 'string') continue;
        const match = vid.match(/^data:(video\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) continue;
        if (match[2].length > 18_000_000) {
          console.warn('[Chat] คลิปวิดีโอใหญ่เกินไป ข้ามการแนบคลิป (ใช้เฟรมที่สกัดมาแล้วแทน)');
          continue;
        }
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2]
          }
        });
      }
    }

    const contents = [{ role: 'user', parts }];

    try {
      // คีย์จากเครื่องร้าน -> สร้างไคลเอนต์ของคำขอนั้น / คีย์เซิร์ฟเวอร์ -> ใช้ไคลเอนต์กลางตัวเดิม
      const aiClientForKey = geminiKey.source === 'client' ? geminiClientFor(geminiKey.key) : ai;
      const usedGeminiModel = await streamGeminiWithFallback(aiClientForKey, contents, systemInstruction, (chunkText) => {
        // Validate and process garage_action as the stream arrives
        // Note: For streaming, the full block might not be present in a single chunk.
        // The client-side is expected to accumulate and then validate, 
        // but we can add a server-side hint or validation if needed.
        res.write(`data: ${JSON.stringify({ response: chunkText })}\n\n`);
      }, typeof req.body?.model === 'string' ? req.body.model : undefined,
        // โมเดลฟรีอัตโนมัติตามฟังก์ชัน: แนบรูป/คลิป = ชุด vision, แชทล้วน = ชุด chat
        modelCascadeFor(
          detectAiTask({
            hasImages: Array.isArray(req.body?.images) && req.body.images.length > 0,
            hasVideos:
              (Array.isArray(req.body?.videos) && req.body.videos.length > 0) ||
              (Array.isArray(req.body?.videoFrames) && req.body.videoFrames.length > 0),
          }),
          undefined,
          getGeminiChatModels()[0]
        ));
      // บอก UI ตรงๆ ว่าชั้นไหนตอบ (เดิมฝั่งนี้ไม่ส่ง meta เลยสำหรับชั้น Gemini)
      writeMeta({ source: 'gemini', model: usedGeminiModel });
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    } catch (streamErr: any) {
      const streamErrorMessage = String(streamErr?.message || streamErr || '');
      if (Date.now() < geminiRateBlockedUntil || /GEMINI_RATE_COOLDOWN|RESOURCE_EXHAUSTED|429/i.test(streamErrorMessage)) {
        geminiQuotaExhausted = true;
      }
      console.log("Cloud Gemini models currently at capacity. Seamlessly failing over to public AI backup...");
      try {
        const publicResult = await runPublicTier();
        if (publicResult) {
          writeMeta({
            source: 'backup_ai',
            model: publicResult.provider,
            ...(geminiQuotaExhausted ? { reason: 'Gemini โควตาเต็ม (429) — กำลังใช้ AI สาธารณะสำรอง' } : {}),
          });
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }
      } catch (publicErr: any) {
        console.log("Public AI backup failed, falling back to local mechanic engine:", publicErr?.message || publicErr);
      }
      answerFromLocal();
      return;
    }
  } catch (apiErr: any) {
    const apiErrorMessage = String(apiErr?.message || apiErr || '');
    if (Date.now() < geminiRateBlockedUntil || /GEMINI_RATE_COOLDOWN|RESOURCE_EXHAUSTED|429/i.test(apiErrorMessage)) {
      geminiQuotaExhausted = true;
    }
    console.log("Gemini API handler error, trying public AI backup...");
    try {
      const publicResult = await runPublicTier();
      if (publicResult) {
        writeMeta({
          source: 'backup_ai',
          model: publicResult.provider,
          ...(geminiQuotaExhausted ? { reason: 'Gemini โควตาเต็ม (429) — กำลังใช้ AI สาธารณะสำรอง' } : {}),
        });
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
    } catch (publicErr: any) {
      console.log("Public AI backup failed, falling back to local mechanic engine:", publicErr?.message || publicErr);
    }
    answerFromLocal();
  }
});

// --- Voice Notebook transcription (สมุดโน๊ตช่างมือเลอะ) ---
// ถอดเสียงด้วย Gemini cascade; ถ้าฝั่งเซิร์ฟเวอร์ล้ม UI ให้ลองใหม่หรือพิมพ์แทน
// ห้ามเปิด Web Speech ซ้อนกับ MediaRecorder ระหว่างอัด เพราะอาจแย่ง input/permission ไมค์
const NOTE_TRANSCRIBE_PROMPT =
  'ถอดเสียงภาษาไทยนี้เป็นข้อความตรงตัว ห้ามสรุป ห้ามเติม ห้ามแปล ' +
  'เก็บชื่ออะไหล่ ตัวเลข หน่วย และศัพท์ช่างไว้ตามที่ได้ยิน ' +
  '(เช่น โซ่สเตอร์ ผ้าเบรก วาล์ว ปั๊มติ๊ก) ตอบเฉพาะข้อความที่ถอดได้เท่านั้น';

async function transcribeWithGemini(audioBase64: string, mimeType: string, clientKey?: string): Promise<{ text: string; model: string }> {
  const ownKey = GEMINI_KEY_RE.test((clientKey || '').trim()) ? (clientKey || '').trim() : '';
  if (!ownKey && !GEMINI_API_KEY) throw new Error('GEMINI_API_KEY not set');
  const aiClient = ownKey ? geminiClientFor(ownKey) : ai;
  if (Date.now() < geminiAuthBlockedUntil) throw new Error('GEMINI_AUTH_COOLDOWN');
  countQuota('transcribe');
  // แคสเคดถอดเสียงสายฟรีจากแคตตาล็อกกลาง (ตัวที่เซิร์ฟเวอร์ชอบอยู่หัว) แล้วต่อท้ายด้วยชุดแชท
  const modelsToTry = Array.from(new Set([...modelCascadeFor('transcribe'), ...getGeminiChatModels()]));
  let lastError: any = null;
  for (const model of modelsToTry) {
    try {
      // เพดานเวลาต่อโมเดล (เดิมสายถอดเสียงฝั่งนี้ไม่มีเพดานเลย — เน็ตค้างคือคำขอค้าง)
      const response = await withTimeoutValue(aiClient.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: audioBase64 } },
              { text: NOTE_TRANSCRIBE_PROMPT },
            ],
          },
        ],
      }), GEMINI_PER_MODEL_TIMEOUT_MS, `transcribe:${model}`);
      const text = (response as any)?.text?.trim();
      if (text) {
        lastGeminiError = null;
        geminiAuthBlockedUntil = 0;
        return { text, model };
      }
      lastError = new Error('Gemini empty transcript');
    } catch (err: any) {
      lastError = err;
      if (isGeminiAuthFailure(err)) {
        recordGeminiAuthFailure(model, err);
        throw err;
      }
      console.warn(`[VoiceNote] Gemini ${model} failed:`, err?.message || err);
    }
  }
  throw lastError || new Error('All Gemini models unavailable');
}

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
    const $ = cheerioLoad(body);
    const modelRows = $('.zoom-model');
    if (modelRows.length === 0) {
      throw new PssError('invalid_data', 'ไม่พบรายการ .zoom-model ในคำตอบ HTML; ต้องตรวจ response จริงก่อนสรุปว่าไม่มีรุ่นย่อยหรือ markup เปลี่ยน');
    }
    const variants: any[] = [];
    modelRows.each((_, el) => {
      const e = $(el);
      const productId = e.attr('data-pssproduct') || '';
      const brandId = e.attr('data-pssbrand') || '';
      const mid = e.attr('data-pssmodel') || '';
      if (!productId || !brandId || !mid) return;
      variants.push({
        productId,
        brandId,
        modelId: mid,
        lineNo: e.attr('data-detaillineno') || '',
        name: e.attr('data-modelname') || '',
        year: (e.find('b').text() || '').replace(/[^0-9]/g, ''),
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
    const $ = cheerioLoad(body);
    const pages: any[] = [];
    $('.partpic').each((_, el) => {
      const e = $(el);
      const pageNo = parseInt(e.attr('data-picpageno') || '0', 10) || 0;
      if (pageNo <= 0) return;
      pages.push({
        pageNo,
        pageId: e.attr('data-picpageid') || '',
        name: e.find('b').text().trim() || 'Picture',
        thumb: pssAbsUrl(e.find('img').attr('src')),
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
    const $ = cheerioLoad(html);
    const imgSrc = $('#partImage').attr('src') || '';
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
    $('area').each((_, el) => {
      const e = $(el);
      const marker = e.attr('data-region') || '';
      const part = byMarker.get(marker);
      if (!part) return;
      const coordTokens = String(e.attr('coords') || '').split(',').map((n) => n.trim());
      if (coordTokens.length < 4 || !coordTokens.slice(0, 4).every((n) => /^-?\d+$/.test(n))) return;
      const nums = coordTokens.slice(0, 4).map(Number);
      regions.push({
        marker,
        partNo: part.partNo,
        x1: nums[0],
        y1: nums[1],
        x2: nums[2],
        y2: nums[3],
      });
    });
    if (regions.length === 0) {
      throw new PssError('invalid_data', 'มีภาพและรายการพาร์ท แต่ไม่พบพิกัดจิ้มที่เชื่อมกับเบอร์อะไหล่');
    }
    const out = {
      title: $('#ImageName').attr('value') || 'ผังอะไหล่แท้',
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

// สถานะ provider ถอดเสียง — ให้หน้าสมุดโน๊ตโชว์สถานะ Gemini
app.get('/api/voice-note/status', (req, res) => {
  const gemini = resolveGeminiKeyFrom(req);
  res.json({
    primary: 'gemini',
    geminiReady: Boolean(gemini.key),
    whisperReady: false,
    cloudSpeechReady: false,
    cloudSpeechNote: 'โหมดคุยเสียง Android ใช้ Cloudflare Workers AI Whisper ซึ่งไม่มีในเซิร์ฟเวอร์ Express นี้',
    // 'client' = คีย์ที่ตั้งในเมนูตั้งค่าของเครื่องนี้ · 'server' = คีย์ของเซิร์ฟเวอร์
    geminiKeySource: gemini.source || undefined,
    // แคสเคดโมเดลถอดเสียงสายฟรีที่ระบบจะลองเรียงให้เอง (ที่เดียวกับฝั่ง Functions)
    models: modelCascadeFor('transcribe'),
    note: gemini.key
      ? undefined
      : 'ยังไม่ได้ตั้งคีย์ Gemini — พิมพ์โน๊ตเองได้ปกติ ถ้าอยากถอดเสียงให้ใส่คีย์ที่ ตั้งค่า > เชื่อมต่อ AI (เก็บในเครื่องร้าน) หรือรัน npm run cf:secret:gemini',
  });
});

app.post('/api/voice-note/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType, provider } = req.body || {};
    if (provider === 'workers-ai') {
      res.status(503).json({
        error: 'เซิร์ฟเวอร์ Express นี้ไม่มี Cloudflare Workers AI Whisper — โหมดคุยเสียง Android ต้องใช้เว็บร้านที่ deploy บน Cloudflare Pages',
      });
      return;
    }
    if (typeof audioBase64 !== 'string' || audioBase64.length < 100) {
      res.status(400).json({ error: 'เสียงสั้นหรือว่างเกินไปจ้าลูกพี่' });
      return;
    }
    if (audioBase64.length > 6_000_000) {
      res.status(400).json({ error: 'ไฟล์เสียงยาวเกินไป (เกิน ~4 นาที) ตัดให้สั้นลงหน่อยจ้า' });
      return;
    }
    const cleanMime = typeof mimeType === 'string' && mimeType.startsWith('audio/')
      ? mimeType.split(';')[0]
      : 'audio/webm';

    try {
      const { text, model } = await transcribeWithGemini(audioBase64, cleanMime, clientGeminiKeyFrom(req));
      res.json({ text, provider: 'gemini', model });
    } catch (geminiErr: any) {
      const isAuth = isGeminiAuthFailure(geminiErr) || geminiErr?.message === 'GEMINI_AUTH_COOLDOWN';
      if (!isAuth) {
        console.warn('[VoiceNote] Gemini failed:', geminiErr?.message || geminiErr);
      }
      res.status(502).json({
        error: isAuth
          ? 'คีย์ Gemini ใช้งานไม่ได้ชั่วคราว (401/403) — ตรวจคีย์ที่เมนูตั้งค่า > เชื่อมต่อ AI หรือใช้การพิมพ์/ไมค์เบราว์เซอร์แทนจ้า'
          : geminiErr?.message === 'GEMINI_API_KEY not set'
            ? 'ยังไม่มีคีย์ Gemini — ใส่คีย์เองได้ที่เมนูตั้งค่า > เชื่อมต่อ AI (คีย์เก็บไว้ในเครื่องนี้) หรือใช้การพิมพ์/ไมค์เบราว์เซอร์แทนจ้า'
            : 'ถอดเสียงด้วย Gemini ไม่สำเร็จ ตรวจสอบการเชื่อมต่อหรือใช้การพิมพ์แทนจ้า',
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: 'เซิร์ฟเวอร์ขัดข้องชั่วคราว' });
  }
});

// --- ตัวนับโควต้า Gemini รายวัน (ฟรี ~1,500 ครั้ง/วัน/โปรเจกต์ รีเซ็ตเที่ยงคืนแปซิฟิก) ---
// หมายเหตุ: เช็คคงเหลือจริงไม่ได้ผ่าน API — ตัวนับนี้ไว้วางแผน ดูของจริงที่ AI Studio dashboard
const quotaUsage = { date: '', chat: 0, transcribe: 0 };
function countQuota(kind: 'chat' | 'transcribe'): void {
  const today = new Date().toISOString().slice(0, 10);
  if (quotaUsage.date !== today) {
    quotaUsage.date = today;
    quotaUsage.chat = 0;
    quotaUsage.transcribe = 0;
  }
  quotaUsage[kind]++;
  const total = quotaUsage.chat + quotaUsage.transcribe;
  if (total === 1200) {
    console.warn('[Quota] ใช้ Gemini ไป ~1,200 ครั้งแล้ววันนี้ (เพดานฟรี ~1,500)');
  }
}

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

    // 2. Merge symptomCases by id + updatedAt
    if (Array.isArray(body.symptomCases)) {
      const map = new Map<string, any>();
      for (const item of cloudSyncStore.symptomCases) {
        if (item?.id) map.set(item.id, item);
      }
      for (const incoming of body.symptomCases) {
        if (!incoming?.id) continue;
        const existing = map.get(incoming.id);
        const existingTime = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
        const incomingTime = incoming?.updatedAt ? new Date(incoming.updatedAt).getTime() : Date.now();
        if (!existing || incomingTime > existingTime) {
          map.set(incoming.id, { ...existing, ...incoming, updatedAt: incoming.updatedAt || now });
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
      symptomCases: cloudSyncStore.symptomCases,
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

// Health check endpoint
app.get("/api/health", (req, res) => {
  const now = Date.now();
  const gemini = resolveGeminiKeyFrom(req);
  const clientKeyReceived = Boolean(clientGeminiKeyFrom(req));
  const rpmUsedLastMinute = geminiMinuteCallTimestamps.filter((ts) => now - ts <= 60_000).length;
  res.json({
    status: "ok",
    app: "MotorBoy - บอย อะไหล่ยนต์ PRO",
    auth: {
      required: false,
      cloudSyncOwnerPinRequired: true,
      cloudSyncOwnerPinConfigured: Boolean((process.env.SHOP_INVENTORY_PIN || '').trim()),
      note: 'ไม่มีบัญชีผู้ใช้; /api/cloud-sync/* ต้องใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN',
    },
    quota: {
      date: quotaUsage.date || new Date().toISOString().slice(0, 10),
      geminiChat: quotaUsage.chat,
      geminiTranscribe: quotaUsage.transcribe,
      freeRpdHint: 1500,
      rpmUsedLastMinute,
      rpmSoftLimit: GEMINI_FREE_RPM_SOFT_LIMIT,
    },
    freeTierOptimization: {
      geminiRateCooldownActive: now < geminiRateBlockedUntil,
    },
    voiceNote: {
      primary: 'gemini',
      geminiReady: Boolean(gemini.key),
      geminiKeySource: gemini.source || undefined,
    },
    ai: {
      offline: { id: OFFLINE_AI_ID, model: OFFLINE_AI_MODEL, ready: true, language: 'th-Isan', name: 'น้องบอยออฟไลน์ — AI ออฟไลน์ของร้าน' },
      geminiKeyConfigured: Boolean(gemini.key),
      // คีย์ที่จะถูกใช้จริงมาจากไหน + เห็นคีย์ที่แนบมาจากเครื่องร้านไหม (ส่งกลับเฉพาะสถานะ/ค่าปิดบัง)
      geminiKeySource: gemini.source || undefined,
      clientKeyReceived,
      geminiKeyMasked: gemini.key ? maskGeminiKey(gemini.key) : undefined,
      geminiAuthBlocked: now < geminiAuthBlockedUntil,
      chatModels: getGeminiChatModels(),
      lastError: lastGeminiError,
      // โมเดลฟรีอัตโนมัติตามชนิดงาน (แคตตาล็อกกลาง) + สถานะ Workers AI ของรันไทม์นี้
      autoModels: autoModelsSummary(),
      workersAiReady: false,
      workersAiNote: "Workers AI มีเฉพาะตอนรันบน Cloudflare Pages — โหมดเครื่องตัวเองใช้ชุดสำรองไม่ใช้คีย์ (Pollinations/DuckDuckGo) แทน",
      // แผนก AI ของร้านในโหมดเครื่องตัวเอง (ไม่มี Workers AI → แผนสั้นกว่า แต่กติกาแผนกเหมือนกัน)
      departments: departmentSummary({
        geminiKey: Boolean(gemini.key),
        workersAi: false,
        publicAi: true,
        offline: true,
      }),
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
