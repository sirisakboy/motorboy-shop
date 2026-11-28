# ผลตรวจระบบ AI เชิงลึก (Deep Review) — 2026-11-28

> ตรวจทั้งสาย AI ของโปรดัก: 11,641 บรรทัดในไฟล์ที่เกี่ยวข้อง + ยิง handler จริงด้วยของจำลอง (mock env / mock fetch)
> เพื่อยืนยันทุกข้ออ้าง ไม่ใช่การอ่านโค้ดแล้วคาดเดา
>
> **หมายเหตุ:** เจ้าของร้านต้องการให้บันทึกผลรีวิวเป็น GitHub issues แยกข้อ แต่ token ที่ใช้ในสภาพแวดล้อมนี้
> ไม่มีสิทธิ์ `issues: write` (`GraphQL: Resource not accessible by integration`) จึงบันทึกเป็นไฟล์นี้แทน
> ถ้าต้องการ issues จริง ให้เปิดสิทธิ์ Issues ของ GitHub App ใน repo settings แล้วขอให้ออกไฟล์นี้แยกเป็นรายข้อได้

## 0. สรุปผล

| ระดับ | พบ | แก้แล้วในรอบนี้ | คงเหลือ |
|---|---|---|---|
| P0 (กระทบคำตอบจริง / ระบบบอกที่มาผิด) | 3 | 3 | 0 |
| P1 (เสถียรภาพ / เวลารอ / โควต้าฟรี) | 4 | 4 | 0 |
| P2 (การมองเห็น / ข้อมูล / ความปลอดภัย) | 9 | 9 | 0 |
| P3 (โครงสร้างเทสต์) | 1 | 0 | 1 |

เทสต์ล็อกผลแก้ทั้งหมดไว้ที่ `scripts/cf-functions-test.ts` **หัวข้อ 26** (352 ข้อ ผ่านหมด)

## 1. แผนที่ระบบ (ตามที่เป็นอย่างเป็นจริงตอนตรวจ)

```
aiService.sendMessage()          ← ทางเข้า AI ทางเดียวของแอป (ไม่มีสายซ้อน)
  └─ POST /api/chat ─┬─ functions/api/chat.ts   = Cloudflare Pages (production)
                     └─ server.ts (Express)      = npm run dev / ร้านรันเอง
  ชั้น AI: 1 Gemini (คีย์ร้าน → คีย์เซิร์ฟเวอร์, แคสเคดโมเดลฟรี)
           2 Workers AI (โควต้าฟรี Cloudflare — มีเฉพาะบน Pages)
           3 AI สาธารณะไม่ใช้คีย์ (Pollinations → DuckChat → DuckSearch)
           4 Local-0.1 (AI ออฟไลน์ภาษาอีสานของร้าน — ตอบเสมอ)
  + /api/voice-note/transcribe (สายถอดเสียง: Gemini แคสเคด → ไมค์เบราว์เซอร์)
```

**จุดที่แข็งแรงอยู่แล้วตอนตรวจ (ไม่ต้องแก้):**
- ทางเข้า AI ทางเดียว ไม่มีสายซ้อนให้ตามแก้หลายที่
- คีย์เดินทางทางหัวขอ `x-gemini-key` เท่านั้น ตรวจรูปแบบด้วย regex ปิดบังก่อนลง log และไม่ส่งกลับใน response
- ไม่มี `dangerouslySetInnerHTML` / ไลบรารี markdown → ช่อง HTML injection แทบไม่มี (ตัวแสดงผลเขียนเองเป็น React node)
- ชั้น 4 ตอบเสมอ ไม่มี 500 จาก AI ล่ม (มีเทสต์เชิงพฤติกรรมยืนยัน)
- `offlineIsanAi` / `aiTierPersona` / `aiModelCatalog` ไม่มี import ใด ๆ → ใช้ร่วม 3 รันไทม์ได้จริง
- ทุก `garage_action` ต้องให้ช่างกดยืนยันเอง ระบบไม่รันอัตโนมัติ

## 2. P0 — กระทบคำตอบจริงและทำให้ระบบบอกที่มาผิด

### P0-1 สตรีมขาดกลางทาง → คำตอบสองชั้นปนในฟองเดียว (Functions)
`functions/api/chat.ts` — Gemini ส่งข้อความบางส่วนถึงร้านแล้วสตรีมขาด (เน็ตหลุด / watchdog 10 วิ)
โค้ดจะ catch แล้วไปชั้นถัดไป ทำให้ฟองแชทเดียวมีคำตอบ 2 ชั้นต่อกัน ทั้งที่ `meta` ประกาศชั้นเดียว

หลักฐานก่อนแก้ (ยิง handler จริงด้วยสตรีมจำลอง):
```
chunk ที่ร้านได้รับ = ["@@GEMINI_PARTIAL@@ ", "@@WORKERS_FULL@@"]
meta ที่ประกาศ      = [{"source":"workers_ai", ...}]
```
หลังแก้:
```
chunk ที่ร้านได้รับ = ["@@GEMINI_PARTIAL@@ "]
meta ที่ประกาศ      = [{"source":"gemini","model":"gemini-2.5-flash"}]
```
> ฝั่ง Express กันเคสนี้ไว้แล้วด้วย `streamedAnyChunk` — ตอนนี้ฝั่ง Functions กันด้วย `producedAny` เหมือนกัน

### P0-2 Express ไม่ส่ง `meta` เลยยกเว้นชั้นออฟไลน์
`server.ts` เขียน `meta` แค่ 3 จุดและทั้งหมดเป็นชั้นออฟไลน์ ทั้งที่เอกสาร (`docs/AI_CASCADE_V2.md` §3)
ระบุว่าทุกชั้นที่ตอบสำเร็จต้องส่ง ผลที่เกิดขึ้นจริง 3 อย่าง:
1. ป้ายมาสคอตค้างที่ "กำลังระบุตัว AI…" ตลอดไปบนคำตอบที่จบแล้ว (เพราะ `AiSourceBadge` มีเงื่อนไข `if (probing || !source)`)
2. ถ้า AI สาธารณะตอบ ป้ายจะโชว์ **Gemini ★★★★** เพราะ client เดาค่าตั้งต้นไว้ = บอกที่มาผิด
3. สถานะมาสคอต (`mascotSourceNotice`) ก็บอกชั้นไม่ได้ด้วย

ทางแก้: `streamGeminiWithFallback` คืนชื่อโมเดลที่ตอบจริง → เขียน `meta {source:'gemini', model}` ·
ชั้น AI สาธารณะเขียน `meta {source:'backup_ai', model: provider}` ทั้ง 3 จุดที่ตอบสำเร็จ ·
ป้ายเพิ่มสถานะ "ไม่ระบุชั้น AI" (สีเทากลาง ไม่มีดาว) แยกจากสถานะ "กำลังสอบถาม"

### P0-3 fallback ฝั่งเบราว์เซอร์ไม่ใช่ Local-0.1 แต่ป้ายบอกว่าเป็น
ตอนเครื่องไม่มีเน็ตจริง (PWA ออฟไลน์ — เคสที่ร้านเจอบ่อยสุด) คำตอบมาจาก fallback เก่าที่เป็นภาษาไทยกลาง
พร้อม `source: 'offline_fallback'`, `model: 'local-manual' | 'media-unavailable'`
แต่ `personaForMeta` แปลเป็นป้าย **"Local-0.1 — ออฟไลน์ร้าน (อีสาน)"** = ป้ายโกหกทั้งชื่อโมเดลและภาษา

ทางแก้: `answerOfflineIsan()` ไม่มี import ใด ๆ จึงเรียกในเบราว์เซอร์ได้ →
ให้ catch block ของ `aiService` เรียกตัวเดียวกับเซิร์ฟเวอร์ ตั้ง `model = OFFLINE_AI_MODEL`
และพอร์ตสาขาการใช้งานแอปเดิม (ตั้งค่าเสียง / โหมดภาษา / สถานะซิงค์ / แนวจัดสต็อก) เข้า `offlineIsanAi.ts` เป็นภาษาอีสาน
(ตอบเฉพาะเมื่อเครื่องส่งตัวเลขจริงมา — ไม่มีข้อมูลก็ข้ามสาขานั้น ห้ามมโนตัวเลข)

## 3. P1 — เสถียรภาพ เวลารอ และโควต้าฟรี

### P1-4 ไม่มีเพดานเวลาระดับชั้นและระดับทั้งสาย
แผน v2 เดิมใส่เพดานต่อ *attempt* เท่านั้น
- `tryPublicAiCascade` ใช้ `timeoutMs` ต่อ provider → เพดานจริงของชั้น 3 = `timeoutMs + min(timeoutMs,30s) + 12s`
- `fetchDuckInstantAnswer(...)` ไม่ได้รับ `timeoutMs` เลย (ใช้ default 12 วิของตัวเอง)
- `server.ts` เรียกชั้น 3 ทั้ง 3 จุดโดยไม่ส่ง `timeoutMs` → ใช้ default 45 วิ = ชั้นเดียวกินได้ถึง 87 วิ
- worst case ทั้งสาย: **CF ≈ 134.9 วิ · Express ≈ 207 วิ** กว่าจะได้คำตอบจาก Local-0.1

ทางแก้: `AI_TOTAL_BUDGET_MS = 40_000` + `attemptBudget()` / `budgetLeft()` / `hasBudget()` ใน `aiModelCatalog`
(ตารางเดียวทั้งสองรันไทม์) และเพิ่ม `deadlineMs` เป็นเพดานระดับชั้นให้ AI สาธารณะ — รายละเอียดใน `docs/AI_CASCADE_V2.md` §2.1

### P1-5 Functions ไม่มี cooldown ตอนโควต้าฟรีหมด (429)
ก่อนแก้: ยิง Gemini **4 ครั้งต่อ 1 ข้อความ** และข้อความถัดไปก็ยิงอีก 4 ครั้ง (ไม่มีพัก) — เผาโควต้าฟรีทิ้งและได้คำตอบช้าลง
หลังแก้: ยิง 1 ครั้งแล้วตัดทั้งชั้น + พัก 45 วิ (ข้อความถัดไประหว่างพักยิง 0 ครั้ง) — ตรงกับ `geminiRateBlockedUntil` ของ Express
คีย์ถูกปฏิเสธ (400/401/403) พัก 60 วิ

### P1-6 สายถอดเสียงไม่ได้อัปเกรดตามแผน v2
`functions/api/voice-note/transcribe.ts` ไม่มี `AbortController`/เพดานเวลา และเจอ 400/401/403/429 ก็ยัง `continue` ครบทุกโมเดล
ทางแก้: เพดานเวลาต่อโมเดลจากงบทั้งสาย + ตัดทั้งแคสเคดเมื่อคีย์/โควต้าถูกปฏิเสธ ·
ฝั่ง Express (`transcribeWithGemini`) เพิ่ม `withTimeoutValue(...)` ต่อโมเดลเหมือนกัน

### P1-7 Functions เพิกเฉยต่อ `provider` ที่ร้านเลือกในหน้าตั้งค่า
```
ก่อนแก้: body.provider = 'public' → gemini ถูกเรียก? true | source ที่ได้: gemini
หลังแก้: body.provider = 'public' → gemini ถูกเรียก? false
```
ความหมายที่ตกลงกัน: `'public'` = "กลุ่มไม่ใช้คีย์" → ข้ามชั้น Gemini (ที่ต้องใช้คีย์ร้าน)
แต่ Workers AI ยังตอบก่อน AI สาธารณะ เพราะไม่ต้องใช้คีย์เหมือนกันและคุณภาพดีกว่า

## 4. P2 — การมองเห็น ข้อมูล และความปลอดภัย

| # | ข้อที่พบ | ทางแก้ |
|---|---|---|
| 1 | หน้าตั้งค่าไม่เห็น Local-0.1 — `/api/public-ai/status` รายงานชั้นออฟไลน์มาใน `providers` แต่ UI อ่านแค่ `pollinations`/`duckchat` | เพิ่มการ์ดใบที่ 5 (`id: 'offline'`, สถานะ "พร้อมเสมอในเครื่อง") + อ่าน `find('offline-isan')` |
| 2 | `mascotSourceNotice` ไม่รู้จัก `offline_isan` (รู้จักแค่ `backup_ai`/`offline_fallback`) | เพิ่มสาขา `offline_isan` และ `workers_ai` ให้มาสคอตบอกชั้นครบ |
| 3 | Functions จำกัด `maxOutputTokens: 2048` แต่ Express ไม่ตั้ง → โหมดประเมินราคา 4 ส่วน + บล็อก `garage_action` ถูกตัดกลาง JSON ได้ (การ์ดคำสั่งไม่ขึ้น) | ยกเป็น 4096 บน Functions |
| 4 | client ส่ง `centralKnowledge` + `syncContext` ทุกคำขอ แต่ไม่มีเซิร์ฟเวอร์ฝั่งไหนอ่าน (เสียแบนด์วิธเปล่า และความรู้กลางไม่ถูกใช้จริง) | `centralKnowledge` ถูกฉีดเข้า system prompt ทั้งสองฝั่ง (รูปแบบอาการ/อะไหล่/ช่วงราคา/ความบ่อย) · `syncContext` หยุดส่งขึ้นเซิร์ฟเวอร์ ใช้เฉพาะตอนตอบออฟไลน์ในเครื่อง |
| 5 | `voicePhoneticContext` ใช้เฉพาะ Express (10 จุด) Functions = 0 → คำสั่งเสียงบน production ตีความเพี้ยนกว่า dev | พอร์ตบล็อกบริบทถอดเสียง (STT/พินอิน/คำพ้อง) เข้า Functions |
| 6 | `/api/health` ประกาศ `chain` ตายตัว ตกชั้น AI สาธารณะ และเรียกชั้นสุดท้ายว่า `local` | สร้างจาก `CASCADE_TIERS` แหล่งเดียว + เพิ่ม `cascade[]` (เพดาน/จังหวะ/ความพร้อมแต่ละชั้น) และ `totalBudgetMs` |
| 7 | รูปท่ามาสคอตไม่อยู่ในแคชล่วงหน้า → เปิดแอปครั้งแรกแบบออฟไลน์ (จังหวะที่ต้องใช้ท่าออฟไลน์พอดี) รูปโหลดไม่ขึ้น | รวม URL ไว้ที่ `src/lib/aiPoseAssets.ts` + `warmOfflinePoseCache()` ดึง 2 ท่าออฟไลน์เข้าแคชของ service worker หลังลงทะเบียน |
| 8 | `sanitizeInput` ฝั่ง Functions ลบ `<`/`>` ทุกตัว ทำให้ข้อความช่างเพี้ยน (เช่น "ระยะฟรีต้อง <25 มม." เหลือ "ต้อง 25 มม.") และสองรันไทม์ใช้กฎไม่กันเลย | ตัดเฉพาะ `<` ที่เปิดแท็กจริง (`<(?=[a-zA-Z!/?])`) + ล้างอักขระควบคุม + เพดาน 20,000 ตัว เท่ากันทั้งสองฝั่ง |
| 9 | ไม่มี Content-Security-Policy และ `index.html` มี inline script ซ้ำกับ `main.tsx` | ลบ inline script ที่ซ้ำออก แล้วใส่ CSP เต็มรูปใน `public/_headers` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors`) — ดูข้อควรระวังด้านล่าง |

**ข้อควรระวังของ CSP ที่จงใจเลือกแบบนี้:**
- `style-src` ยังต้องมี `'unsafe-inline'` เพราะ React/Tailwind แทรก style attribute ตอนรัน
- `connect-src` เปิด `https:`/`wss:` กว้าง เพราะร้านตั้ง URL ซิงค์ความจำเองได้ (Apps Script / NAS) —
  ถ้าล็อก URL ตายตัวแล้วค่อยบีบเป็นรายโดเมนได้
- อนุญาต `http://*.local` ไว้สำหรับ NAS ในร้าน และ**จงใจไม่ใส่** directive ยกเกรด http เป็น https ทั้งไซต์ (ไม่งั้น NAS พัง)
- `frame-ancestors` เผื่อโดเมนพรีวิว `*.e2b.app` ไว้ด้วย
- ตรวจแล้วว่า `dist/index.html` หลัง build ไม่มี inline script เหลือ (0 แท็ก) `script-src 'self'` จึงไม่พังแอป

**อื่น ๆ ที่ปรับ:** rate limit ของ `/api/chat` ฝั่ง Functions 20 → 30 ครั้ง/10 นาที
(ในร้านมีหลายเครื่องออกเน็ตด้วย IP เดียวกัน — ยังกันการยิงรัวจากภายนอกได้ และเขียน D1 แค่ 1 ครั้งต่อคำขอที่อนุญาต)

## 5. P3 — คงเหลือเป็นงานถัดไป

**เทสต์ฝั่ง Express เป็น string-matching ล้วน** — `scripts/ai-key-test.ts` §5 ตรวจ `server.ts` ด้วย `src.includes(...)`
ไม่มีเทสต์ที่ยิง handler จริง (ต่างจาก `cf-functions-test.ts` ที่มี mock env + อ่าน SSE จริง)
นี่คือสาเหตุเชิงโครงสร้างที่ทำให้ P0-2, P1-4, P1-7 หลุดผ่านเกตมาได้

รอบนี้เพิ่มเช็กเชิงพฤติกรรม/โครงสร้างของ Express ไว้ในหัวข้อ 26 แล้วบางส่วน แต่ยังไม่ใช่เทสต์ที่ยิง Express handler จริง
งานถัดไป: mock `@google/genai` + `fetch` แล้วยิง `/api/chat` ของ Express ตรวจ `meta` ทุกชั้น / เพดานเวลา / ลำดับชั้น

## 6. วิธีตรวจซ้ำด้วยตัวเอง

```bash
npm run test:cf    # 352 ข้อ — หัวข้อ 24 (แคสเคด v2) · 25 (ป้ายมาสคอต) · 26 (ผลรีวิวนี้)
npm run test:key   # 194 ข้อ · npm run test:bill 205 · test:cal 91 · test:ev 197
npm run lint && npm run build && npx wrangler pages functions build functions --outdir=/tmp/x
```
