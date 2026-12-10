# คู่มือ Deploy MotorBoy Shop ขึ้น Cloudflare (แผนฟรีทั้งหมด)

> เป้าหมายของเอกสารนี้: ร้านมีเว็บ + ฐานข้อมูลคลาวด์ + AI ใช้ได้ **โดยไม่เสียเงินสักบาท**
> และไม่ต้องมีบัญชีผู้ใช้ — แต่การอ่าน/เขียนข้อมูลกลางบน Cloud Sync ต้องใช้ PIN เจ้าของร้าน
>
> ใช้เวลาทำครั้งแรกประมาณ 15–20 นาที ทำครั้งเดียวจบ หลังจากนั้นอัปเดตเว็บด้วยคำสั่งเดียว

---

## 1. ได้อะไรบ้างในแผนฟรี

| ส่วน | ใช้ของอะไร (ฟรี) | โควต้าแผนฟรี | ถ้าเกินจะเป็นยังไง |
|---|---|---|---|
| เว็บ (React/Vite) | **Cloudflare Pages** | ไม่จำกัดแบนด์วิดท์, 500 ครั้ง deploy/เดือน | deploy ต่อเดือนหมด → รอเดือนหน้า (เว็บเดิมยังออนไลน์ปกติ) |
| API (`/api/*`) | **Pages Functions** (Workers) | 100,000 คำขอ/วัน | เกิน → Functions ตอบ 503 จนถึงวันถัดไป **แต่เว็บยังเปิดได้** เพราะข้อมูลหลักอยู่ในเครื่องร้าน |
| ฐานข้อมูลคลาวด์ | **D1** (SQLite) | อ่าน 5 ล้านแถว/วัน, เขียน 100,000 ครั้ง/วัน, เก็บ 5 GB | เกิน → คำขอซิงค์พลาดชั่วคราว ข้อมูลในเครื่องไม่หาย |
| AI หลัก | **Gemini API** (ฟรีจาก Google AI Studio) | ~1,500 คำขอ/วัน (flash) | เกิน/ไม่มีคีย์ → ตกลงไป Workers AI อัตโนมัติ |
| AI สำรอง | **Workers AI** | โควต้านิวรอนฟรีรายวัน (Neurons) | หมด → ตกลงไป "คำตอบสำรองภาษาไทยในเครื่อง" |
| ↳ ต้องทำเองหนึ่งครั้ง | ประกาศ `[ai] binding = "AI"` ใน `wrangler.toml` (**Pages ไม่ผูกให้อัตโนมัติ**) | — | ไม่ประกาศ = `env.AI` เป็น `undefined` → แคสเคดข้ามชั้นนี้เงียบ ๆ ดูขั้นที่ 8 ของหัวข้อ 4 |
| AI ชั้นสุดท้าย | โค้ดใน `functions/api/chat.ts` | ไม่จำกัด | ตอบได้เสมอ (วัน/เวลา, ทักทาย, แนะนำเครื่องมือออฟไลน์) |
| ผังอะไหล่แท้ | ยิงตรงไป suparat.net ผ่าน Functions | ไม่จำกัด (มีแคชใน isolate) | เว็บต้นทางล่ม → ตอบ 502 สุภาพ เครื่องมืออื่นยังใช้ได้ |
| ถอดเสียงโน๊ต | Gemini | นับในโควต้า `geminiTranscribe` | ไม่มีคีย์ → พิมพ์เองได้ปกติ ไม่พัง |

**ของที่ไม่ต้องใช้เลย (จะได้ไม่เผลอไปเปิดบิล):** KV, R2, Queues, Hyperdrive, Images, Turnstile, Workers Paid

---

## 2. หลักการออกแบบ (อ่านก่อน จะได้ไม่งงตอนมีปัญหา)

1. **Local-first พร้อมซิงค์คลังอะไหล่** — แอปยังทำงานออฟไลน์จาก IndexedDB/Dexie + localStorage; เมื่อเชื่อมต่อ PIN และสั่งซิงค์ รายการ/จำนวนคงเหลือ/ราคา/ตำแหน่งคลังจะ merge ข้ามอุปกรณ์ผ่าน Cloudflare D1
   แบบ per-item Last-Write-Wins พร้อม tombstone กันรายการที่ลบแล้วคืนกลับมา รูปอะไหล่ยังอยู่เฉพาะเครื่อง
2. **ไม่มีบัญชีผู้ใช้** — API ทั่วไปใช้ rate limit ต่อ IP; `/api/cloud-sync/push` และ `/pull` ต้องผ่าน PIN เจ้าของร้าน `SHOP_INVENTORY_PIN`
   (PIN ผิดได้สูงสุด 10 ครั้ง/นาทีต่อ IP; คำขอที่ PIN ถูกไม่กินโควตานี้) และยังมี rate limit ทั่วไป (`push` 60 ครั้ง/นาที, `pull` 120 ครั้ง/นาที)
   **ข้อมูลลูกค้าและบิลค้างยังไม่ถูกส่งขึ้นคลาวด์**; ข้อมูลคลังที่แชร์ถูก allowlist เฉพาะฟิลด์สต็อกและไม่รวมรูป
3. **ทุก action ของ AI ต้องให้ช่างกดยืนยัน** — Functions ไม่ได้เปลี่ยนกฎนี้ action block ที่ AI แนบมา
   จะถูกการ์ดในแอปจับไปขึ้นให้กดยืนยันเสมอ (ไม่มีการรันอัตโนมัติ)
4. **AI ล่มได้ แต่ร้านต้องไม่ล่ม** — สายคำตอบเป็น `Gemini → Workers AI → ชุดสำรองไม่ใช้คีย์ (Pollinations/DuckDuckGo) → สำรองในเครื่อง` (4 ชั้น)
   ถ้าทั้ง 3 อย่างตายพร้อมกันก็ยังได้ข้อความภาษาไทยที่บอกวิธีแก้ ไม่ใช่หน้าขาว
5. **งานคนละอย่าง ใช้ AI คนละตัว (ระบบ "แผนก")** — ระบบอ่านคำถามก่อนแล้วส่งเข้าแผนก: งานเงิน/ประเมินราคา/รถไฟฟ้า/ดูรูป
   **จะไม่ยกให้แชทสาธารณะเดา** และเรื่องคิวงาน/สต็อก/วันเวลา **ตอบจากเครื่องร้านก่อน** (เร็ว เป็นส่วนตัว ไม่เผาโควต้าฟรี)
   ดูตาราง 7 แผนก + เหตุผลของแต่ละชั้นที่ถูกข้าม: [docs/AI_DEPARTMENTS.md](AI_DEPARTMENTS.md) · การ์ดเดียวกันนี้เห็นได้ในแอปที่
   **ตั้งค่า → เชื่อมต่อ AI → "แผนก AI ของร้าน"** และใต้ฟองแชททุกคำตอบจะมีชิปบอกว่าแผนกไหนตอบ

---

## 3. เตรียมเครื่อง (ครั้งเดียว)

ต้องมี:
- [Node.js 18 ขึ้นไป](https://nodejs.org) (แนะนำ 20 LTS)
- บัญชี Cloudflare (สมัครฟรี ไม่ต้องใส่บัตรเครดิต) → https://dash.cloudflare.com/sign-up

```bash
git clone https://github.com/sirisakboy/motorboy-shop.git
cd motorboy-shop
npm ci
```

`wrangler` (เครื่องมือของ Cloudflare) อยู่ใน devDependencies แล้ว ไม่ต้องติดตั้งแยกทั่วโลก

---

## 4. ขั้นตอน Deploy (ทำตามลำดับ)

### ขั้นที่ 1 — ล็อกอิน Cloudflare ในเครื่อง

```bash
npx wrangler login
```

เบราว์เซอร์จะเด้งให้กด **Allow** → กลับมาที่เทอร์มินัลจะเห็น `Successfully logged in.`

> ถ้าเครื่องไม่มีเบราว์เซอร์ (เช่น SSH เข้าเซิร์ฟเวอร์) ใช้ `npx wrangler login` แล้วคัดลอก URL ไปเปิดในมือถือ/เครื่องอื่นแทน

### ขั้นที่ 2 — Build เว็บ

```bash
npm run build
```

ได้โฟลเดอร์ `dist/` (ปกติประมาณ 4–5 MB)

### ขั้นที่ 3 — สร้างฐานข้อมูล D1

> ✅ **ร้านนี้ทำขั้นนี้เสร็จแล้ว** — `motorboy-db` มีอยู่จริง (id `bb9c94c0-9113-4717-90b5-75b4044ad795`)
> migrate ตารางครบแล้ว และ id ถูก commit ไว้ใน `wrangler.toml` เพื่อให้ Cloudflare build ฝั่งคลาวด์ได้ด้วย
> **ข้ามขั้นนี้ได้เลย** (ข้างล่างนี้สำหรับคนที่ fork ไปเปิดร้านใหม่/สร้างฐานข้อมูลใหม่เท่านั้น)

```bash
npx wrangler d1 create motorboy-db
```

จะได้ข้อความแบบนี้:

```toml
[[d1_databases]]
binding = "DB"
database_name = "motorboy-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

**คัดลอกเฉพาะ `database_id`** (ชุดตัวเลข-ตัวอักษร 36 ตัว) แล้วเซฟลงเครื่องด้วยคำสั่งนี้:

```bash
npm run cf:d1:save -- xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

ค่าจะถูกเก็บในไฟล์ `.cf.local.json` (อยู่ใน `.gitignore` — ไม่มีวันหลุดขึ้น repo)
และสคริปต์จะเขียนลง `wrangler.toml` ให้เองทุกครั้งที่ deploy / migrate

ไม่อยากใช้ไฟล์ (เช่นรันใน CI หรืออยากสลับไปฐานทดสอบชั่วคราว) ตั้ง env แทนก็ได้ — **env ชนะไฟล์เสมอ**:

```bash
D1_DATABASE_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx npm run cf:deploy
```

```bash
npm run cf:d1:show      # ดูว่าเครื่องนี้มี id อะไร บันทึกไว้ที่ไหน
npm run cf:d1:apply     # เขียน id ที่บันทึกไว้ลง wrangler.toml อีกครั้ง (cf:deploy เรียกให้อัตโนมัติ)
```

> ⚠️ **อย่าพิมพ์ id ลง `wrangler.toml` ด้วยมือ** — ไฟล์นั้น git ติดตามอยู่
> พอ repo แก้ `wrangler.toml` ครั้งถัดไป (เช่นขยับ `compatibility_date`) เครื่องที่พิมพ์เองจะ `git pull` ไม่ผ่าน:
> ```
> error: Your local changes to the following files would be overwritten by merge: wrangler.toml
> Please commit your changes or stash them before you merge.  Aborting
> ```
> แล้วเครื่องจะ**ค้างอยู่บนโค้ดเก่าโดยไม่รู้ตัว** (เคยเจอจริง: `cf:deploy` ไปวิ่งสคริปต์รุ่นเก่า)
> เก็บใน `.cf.local.json` ผ่าน `cf:d1:save` จะไม่ชนอีกเลย

### ขั้นที่ 4 — สร้างตารางใน D1

```bash
npm run cf:db:migrate:remote
```

ถามยืนยันให้กด **y** — เห็น migration ตั้งแต่ `0001_init.sql` ถึง `0013_cloud_inventory_sync.sql ✅` คือผ่าน
(ตารางที่ได้รวมถึง `cloud_inventory_items` สำหรับ Cloud Sync; migrations `0003` และ `0007`–`0012` เป็น no-op สำหรับฐานใหม่เพื่อรักษาชื่อ migration เดิม โดยระบบ authoritative inventory/outbox ของ main ไม่ได้เป็นเส้นทางใช้งานแล้ว)

### ขั้นที่ 5 — Pages project (ปกติข้ามได้เลย — `cf:deploy` สร้างให้เอง)

`npm run cf:deploy` เช็คให้เองว่า project `motorboy-shop` มีหรือยัง ถ้าไม่มีจะสร้างให้
แล้ว **รอ 30 วินาที** ให้ฝั่ง Cloudflare sync ก่อนอัปโหลด จึงไม่ต้องทำขั้นนี้เอง

ถ้าอยากแยกทำเอง (เช่น จะตั้งคีย์ Gemini ก่อน deploy) หรือไว้เช็คว่า project ขึ้นจริง:

```bash
npm run cf:project:create      # = wrangler pages project create motorboy-shop --production-branch main
npm run cf:project:list        # เช็คว่าขึ้นรายการแล้วจริง
```

**เบื้องหลัง (เคยพังจริงบนเครื่อง):** คำสั่ง `wrangler pages secret put` และ `pages deploy`
ต้องการให้ project มีอยู่ก่อน ถ้ายังไม่มีจะได้ `Project "motorboy-shop" does not exist.`
และถ้าปล่อยให้ `pages deploy` สร้าง project ให้เองแบบ interactive (มันจะถาม
*"Would you like to create it?"*) การสร้างกับอัปโหลดจะชนกัน ทำให้จบด้วย

```
✨ Successfully created the 'motorboy-shop' project.
✘ [ERROR] A request to the Cloudflare API (.../pages/projects/motorboy-shop) failed.
  Project not found. The specified project name does not match any of your existing projects. [code: 8000007]
```

นี่เป็น eventual consistency ของฝั่ง Cloudflare ไม่ใช่ repo พัง —
`cf:deploy` รุ่นปัจจุบันรู้จักรอและ retry ให้อัตโนมัติ แต่ถ้ารัน `wrangler` ด้วยมือแล้วเจอ
**ให้รอ 30–60 วินาทีแล้วรันใหม่ (ห้ามสร้าง project ซ้ำ)**

### ขั้นที่ 6 — ตั้งคีย์ Gemini (แนะนำ แต่ถ้ายังไม่มีก็ข้ามได้)

มี **2 ทาง** เลือกทางใดทางหนึ่งก็ได้ หรือจะใช้ทั้งคู่พร้อมกันก็ได้ — ระบบเลือก**คีย์ที่ใส่ไว้ในเครื่องร้านก่อนเสมอ**

#### ทางที่ 1 (ง่ายสุด ไม่ต้องแตะคอมมานด์ไลน์): ใส่คีย์ในแอป

เปิดเว็บ/แอปของร้าน → **ตั้งค่า → แท็บ "เชื่อมต่อ AI" → การ์ด Gemini → แก้ไข** →
วางคีย์ในช่อง **API Key** → (กด **ทดสอบคีย์นี้** ได้เลย) → กด **บันทึกและใช้งาน**

| เรื่อง | รายละเอียด |
|---|---|
| คีย์ถูกเก็บที่ไหน | `localStorage` ของเบราว์เซอร์**ในเครื่องนั้น** (ก้อนเดียวกับ `motorboy:ai_config` ฟิลด์ `geminiApiKey`) — ไม่ขึ้นคลาวด์ ไม่เข้า git ไม่ถูกซิงก์ไปกับข้อมูลร้าน |
| คีย์ถูกส่งไปไหน | แนบไปกับคำขอของแอปเองผ่านหัวขอ `x-gemini-key` ไปยัง `/api/chat`, `/api/voice-note/transcribe`, `/api/health` เท่านั้น — และตอนกด "ทดสอบคีย์นี้" แอปจะยิงตรงไป Google (`generativelanguage.googleapis.com`, ขอคำตอบ 1 โทเคน) เพื่อยืนยันว่าคีย์ใช้ได้จริง |
| ลำดับการใช้คีย์ | คีย์ในเครื่องร้าน → คีย์ของเซิร์ฟเวอร์ (Cloudflare secret / `.env`) → ไม่มีทั้งคู่ = Workers AI (ฟรี) → โหมดสำรองภาษาไทยในเครื่อง (ตอบได้เสมอ ไม่เดามั่ว) |
| ฝั่งเซิร์ฟเวอร์เห็นคีย์ไหม | `curl -H "x-gemini-key: <คีย์>" https://motorboy-shop.pages.dev/api/health` → `"geminiKeySource":"client"` — ตัวคีย์**ไม่เคยถูกส่งกลับ** มีแค่ค่าปิดบัง (`AIzaSy…abcd (39 ตัว)`) |
| แนบคีย์ยังไงให้ไม่รั่ว | คีย์อยู่ใน**หัวขอ**เท่านั้น ไม่ต่อท้าย URL (กันค้างใน log ของพร็อกซี่) และ Google รับคีย์ทางหัวขอ `x-goog-api-key` อยู่แล้ว |
| ล้างคีย์ออก | ปุ่ม **ล้างคีย์ออกจากเครื่อง** ในฟอร์มเดิม — ลบแล้วระบบกลับไปใช้คีย์ของเซิร์ฟเวอร์/สายสำรอง |

> **พูดตรงๆ เรื่องความเสี่ยง:** คีย์ที่อยู่ใน `localStorage` ของเบราว์เซอร์ ใครที่เปิดเครื่อง/เบราว์เซอร์นั้นเป็นก็ดูได้ (ผ่าน DevTools)
> จึงเหมาะกับ**เครื่องร้านที่ลูกพี่ดูแลเอง** ถ้าเครื่องนั้นมีคนอื่นใช้ด้วย หรืออยากให้ผู้ช่วยทุกคนใช้โควตาก้อนเดียวกันโดยไม่ต้องใส่คีย์ทีละเครื่อง → ใช้ทางที่ 2 ปลอดภัยกว่า
>
> สิ่งที่ล็อกไว้ด้วยเทสต์ (`npm run test:key`): คีย์ไม่ถูกเขียนใน log ของเซิร์ฟเวอร์ · ไม่ถูกส่งกลับใน response · ไม่โผล่ใน URL ·
> ไม่ถูกแนบไปกับ `/api/cloud-sync/*` (ข้อมูลร้าน) · คีย์ผิดเจ้า/ความยาวไม่ครบจะถูกปฏิเสธตั้งแต่ก่อนบันทึก

#### ทางที่ 2: ตั้งเป็น secret ฝั่งเซิร์ฟเวอร์ (ทุกเครื่องในร้านใช้ร่วมกัน)

```bash
npm run cf:secret:gemini          # ถามคีย์แบบซ่อนตัวอักษร (ไม่ echo ลงจอ)
npm run cf:secret:gemini -- --dry-run   # ตรวจรูปแบบคีย์อย่างเดียว ไม่ส่งขึ้น Cloudflare
npm run cf:secret:list            # ดูว่าตั้ง secret อะไรไว้บ้าง (ชื่อเท่านั้น ไม่โชว์ค่า)
```

คีย์ได้จาก https://aistudio.google.com/app/apikey (ฟรี) — ต้องขึ้นต้น **`AIza`** แล้วตามด้วย 35 ตัว (รวม 39 ตัว)

สคริปต์ทำให้ก่อนส่งขึ้น Cloudflare เสมอ:

| ทำอะไร | เพราะอะไร |
|---|---|
| ล้าง escape ที่ติดมาจากแชท/เว็บ (`\_` → `_`, `\-` → `-`) + บีบช่องว่าง/ขึ้นบรรทัดใหม่กลางค่า + ถอด `"..."`/`,` | คีย์เพี้ยนจะ**ตั้งสำเร็จแต่ใช้ไม่ได้** แล้ว AI ก็เงียบโดยไม่บอกสาเหตุ — ไล่ยากมาก |
| ตรวจว่าเป็นคีย์ Gemini จริง | จับเคสวางคีย์ผิดเจ้า (OpenAI `sk-…`, Anthropic `sk-ant-…`, GitHub `ghp_…`, Slack `xox…`) และวาง OAuth code (`4/…`) หรือ access token (`ya29.…`) แทนคีย์ |
| ถามยืนยันก่อนถ้ารูปแบบไม่รู้จัก | ไม่เดามั่ว แต่ก็ไม่กันคนที่ได้คีย์รูปแบบใหม่จริง |
| ส่งคีย์เข้า wrangler ทาง **stdin** ไม่ใส่ใน argument | คีย์จะได้ไม่โผล่ใน `ps` และ shell history ของเครื่อง |
| ไม่เขียนคีย์ลงไฟล์ใดๆ ในโปรเจกต์ | กันหลุดขึ้น git |

> **ไม่มีคีย์ก็ไม่เป็นไร** — ระบบจะใช้ Workers AI (ฟรี ไม่ต้องมีคีย์) เป็นตัวหลักแทน
> แค่จะตอบเรื่องช่างได้แม่นน้อยกว่า Gemini เท่านั้น

#### กฎเรื่องคีย์ที่ห้ามพลาด

1. **ห้าม** เอาคีย์ไปเขียนใน `wrangler.toml`, `.cf.local.json`, `.dev.vars` หรือไฟล์ใดๆ ใน repo —
   สคริปต์ `npm run cf:check` สแกนคีย์รั่ว (Gemini/OpenAI/Anthropic) ก่อน deploy ทุกครั้ง และ `cf:secret:gemini` จะเตือนถ้าเจอ
2. **ห้ามวางคีย์ในแชท** (ไลน์/เฟซ/แชทบอท/อีเมล) และห้ามส่งให้ใครดู — คีย์ที่หลุดออกจากเครื่องถือว่ารั่วแล้ว
3. ถ้าเผลอรั่ว (commit ขึ้น git, วางในแชท, ถ่ายรูปจอ) → **ไป revoke ที่ https://aistudio.google.com/app/apikey ทันที** แล้วสร้างคีย์ใหม่
   การลบ commit ออกไม่ได้ช่วยให้ปลอดภัย เพราะคีย์ยังอยู่ในประวัติของ GitHub และแคชต่างๆ
4. ตั้งคีย์แล้ว **ต้อง deploy ใหม่หนึ่งรอบ** คีย์ถึงจะมีผล: `npm run cf:deploy`
5. ตรวจผลหลัง deploy: `curl https://motorboy-shop.pages.dev/api/public-ai/status` (Gemini ต้องเขียว)
6. ถ้าใส่คีย์ผ่านแอป (ทางที่ 1) บนเครื่องที่**ไม่ใช่เครื่องส่วนตัว** → กด **ล้างคีย์ออกจากเครื่อง** ก่อนส่งเครื่องให้คนอื่นใช้
   และจำไว้ว่าคีย์ในเครื่องนั้นจะ**ชนะ**คีย์ของเซิร์ฟเวอร์ (ถ้าโควตาของคีย์ในเครื่องหมด คำตอบจะตกไปสายสำรองทั้งที่เซิร์ฟเวอร์ยังมีคีย์ดีอยู่)

#### PIN เจ้าของร้านสำหรับเชื่อมต่อข้อมูลกลาง (Cloud Sync)

- Backend อ่านค่าจาก environment/secret ชื่อ **`SHOP_INVENTORY_PIN`** เท่านั้น; ไม่มีค่าเริ่มต้น และ fail-closed หากยังไม่ได้ตั้ง (ตอบ HTTP 503)
- ตั้งบน Cloudflare Pages production ด้วย Wrangler (กรอกค่าที่ prompt; ห้ามใส่ค่า PIN ต่อท้ายคำสั่ง):

  ```bash
  npx wrangler pages secret put SHOP_INVENTORY_PIN --project-name motorboy-shop
  ```

- ตั้งหรือเปลี่ยน secret บน Cloudflare แล้วต้อง deploy ใหม่ให้ Functions รับค่า: `npm run cf:deploy`
- Express ในเครื่องอ่านจาก `.env` (คัดลอกจาก `.env.example`); `wrangler pages dev` อ่านจาก `.dev.vars` (คัดลอกจาก `.dev.vars.example`). ทั้งสองไฟล์ถูก ignore และห้าม commit ค่าจริง
- ใช้ PIN/รหัสแบบสุ่มและคาดเดายาก (แนะนำอย่างน้อย 8 ตัวอักษร ไม่ใช้เลขเรียงง่าย; ระบบรับได้ไม่เกิน 256 ตัว); เมื่อเปลี่ยนให้กรอกใหม่ในแอป (Express ต้อง restart)
- ตรวจว่าตัวแปรมีใน runtime โดยดู `/api/health` → `auth.cloudSyncOwnerPinConfigured: true` (รายงานแค่สถานะ ไม่เปิดเผยค่า PIN)
- ในแอปเปิด **เมนู → ซิงค์ออฟไลน์ → สถานะระบบ** แล้วกรอก PIN ในการ์ด **PIN เจ้าของร้าน · Cloud Sync**; หลังเชื่อมต่อ แอปจะซิงค์ทันที
- PIN ส่งเฉพาะใน header `x-shop-inventory-pin` ไปยัง `/api/cloud-sync/*`; ไม่อยู่ใน URL/body, ไม่ถูกส่งไป AI, และเก็บใน `sessionStorage` ของแท็บปัจจุบันเท่านั้น (ตัดการเชื่อมต่อได้จากการ์ดเดียวกัน)
- PIN ป้องกันทั้งข้อมูลกลางและคลังอะไหล่ที่แชร์ (รายการ/สต็อก/ราคา/ตำแหน่ง); รูปอะไหล่ยัง local-only ส่วนลูกค้าและบิลค้างไม่ซิงค์
- หน้า **คลังอะไหล่** มีปุ่ม **ซิงค์คลังตอนนี้** และแสดงเวลาซิงค์ล่าสุด; การแก้สต็อกในเครื่องจะขึ้น D1 เมื่อสั่งซิงค์ โดยทุกอุปกรณ์ pull/merge ตอนซิงค์
- หากยังไม่ได้ตั้ง secret จะซิงค์ในเครื่องต่อได้ แต่ Cloud Sync จะไม่อ่าน/เขียนข้อมูล จนกว่าจะตั้ง `SHOP_INVENTORY_PIN` ฝั่งเซิร์ฟเวอร์และใส่ PIN ในแอป

#### ใบรับรอง BigGo Open API (ค้นราคาตลาดด้วยรูปถ่าย — ทางเลือก เพิ่มทีหลังได้)

แท็บ "แคตตาล็อกราคาตลาด BigGo" ในคลังภาพช่าง มีปุ่ม **📷 ถ่ายรูปอะไหล่ → ดูราคาจริงทั้งตลาด**
ซึ่งเรียก BigGo Open API ตัวจริงผ่านใบรับรองของร้าน (ออกฟรีที่ https://account.biggo.com → *ใบรับรองความปลอดภัย* → สร้างใบรับรอง
ได้ `client_id` + `client_secret`) — ผลค้นคือ**สินค้าจริง: รูปจริง ราคาจริง ร้านจริง แสดงในแอปเลย**
(ปลอดภัยกว่าโยกไปลิงก์ข้างนอก · ลิงก์ต้นทางมีให้เป็นตัวเลือกเท่านั้น)

**วิธีที่แนะนำ — ใช้สคริปต์ของrepo (ถามทีละตัวแบบซ่อนตัวอักษร ตรวจว่าวางผิดเจ้า/วางตัวตัวอย่าง แล้วส่งทาง stdin):**

```bash
npm run cf:secret:biggo                  # ตั้งทั้ง BIGGO_CLIENT_ID และ BIGGO_CLIENT_SECRET
npm run cf:secret:biggo -- --dry-run     # ตรวจรูปแบบอย่างเดียว ไม่ส่งขึ้น Cloudflare
npm run cf:secret:list                   # ดูว่าตั้ง secret อะไรไว้บ้าง (ชื่อเท่านั้น ไม่โชว์ค่า)
```

**หรือสั่ง wrangler ตรง ๆ** — ระวัง: โปรเจกต์นี้เป็น **Cloudflare Pages** จึงต้องมีคำว่า `pages` เสมอ

```bash
# ตั้งเป็น Secret ฝั่งเซิร์ฟเวอร์เท่านั้น — ห้าม commit ห้ามวางแชท (กฎเดียวกับคีย์ Gemini)
printf '%s' '<client_id ของร้าน>'     | npx wrangler pages secret put BIGGO_CLIENT_ID     --project-name motorboy-shop
printf '%s' '<client_secret ของร้าน>' | npx wrangler pages secret put BIGGO_CLIENT_SECRET --project-name motorboy-shop

# ❌ แบบนี้ผิด (เป็นคำสั่งฝั่ง Worker ไม่รู้จัก --project-name):
#    npx wrangler secret put BIGGO_CLIENT_ID --project-name motorboy-shop
#    → ✘ [ERROR] Unknown arguments: project-name, projectName
```

ตั้งเสร็จ **ต้อง deploy ใหม่หนึ่งรอบ** secret ถึงจะมีผลกับ Functions: `npm run cf:deploy`

```bash
npm run cf:biggo:check                    # ตรวจว่าใบรับรอง "ใช้ได้จริง" ไหม (ยิงสายจริง: โทเคน → อัปโหลดรูป → ค้นด้วยรูป)
npm run cf:biggo:check -- รูปอะไหล่.jpg    # ใช้รูปอะไหล่จริงของร้าน จะได้ผลค้นที่มีความหมาย
npm run cf:biggo:check -- --url http://localhost:3000   # ยิงใส่เครื่องตัวเอง (รัน npm run dev ไว้)
```

**อย่าเข้าใจผิดตรงนี้:** `curl "https://motorboy-shop.pages.dev/api/parts/biggo?q=โช๊ค"` → `"configured": true`
แปลแค่ **"มีค่า secret อยู่ฝั่งเซิร์ฟเวอร์"** — ยัง**ไม่**แปลว่า `client_id`/`client_secret` คู่นั้นขอโทเคนจาก BigGo ผ่าน
(ถ้าใบรับรองผิดหรือหมดอายุก็ยังได้ `configured: true` เหมือนกัน แต่พอค้นด้วยรูปจริงจะตอบ `reason: "auth"`)
ตัวที่ตอบคำถามว่า "ใช้ได้จริงไหม" คือ `npm run cf:biggo:check`

> อีกข้อที่เข้าใจง่ายผิด: `GET /api/parts/biggo?q=…` ค้น**แคตตาล็อกอะไหล่ยอดนิยมในเครื่อง** ไม่ได้ยิงไป BigGo
> เพราะ BigGo Open API **ไม่มี endpoint ค้นด้วยข้อความ** (มีแต่ค้นด้วยรูป) — ทางค้นด้วยรูปคือ
> `POST /api/parts/biggo/search` ซึ่งในแอปคือปุ่ม **📷 ถ่ายรูปอะไหล่ → ดูราคาจริงทั้งตลาด**
> ดังนั้น `items: []` จากการยิง `?q=` ด้วยคำที่ไม่มีในแคตตาล็อกเป็นเรื่องปกติ **ไม่ใช่ใบรับรองพัง**

| คำตอบจาก `cf:biggo:check` | แปลว่า | ทำอะไรต่อ |
|---|---|---|
| `✅ ใบรับรองใช้ได้จริง — BigGo ตอบสินค้ากลับมา N รายการ` | ทำงานครบวงจร | ใช้ในแอปได้เลย |
| `🟡 ใบรับรองผ่าน แต่ BigGo ไม่เจอของที่ตรงกับรูปนี้` | โทเคน + อัปโหลดผ่าน รูปอาจไม่ใช่อะไหล่ | ลองรูปอะไหล่จริง เต็มเฟรม พื้นหลังเรียบ |
| `❌ Functions ยังไม่เห็นใบรับรอง` | ตั้ง secret แล้วแต่ยังไม่ได้ deploy ใหม่ | `npm run cf:deploy` |
| `❌ ใบรับรองไม่ผ่าน (auth)` | id/secret ผิด วางสลับช่อง หรือหมดอายุ | สร้างใบรับรองใหม่ → `npm run cf:secret:biggo` → `npm run cf:deploy` |
| `❌ รูปใหญ่เกินเพดาน 2 MB` | ส่งรูปใหญ่ไป | ย่อรูป หรือใช้ปุ่มในแอป (ย่อให้อัตโนมัติ 1024px · JPEG q0.82) |
| `❌ BigGo ตอบแบบที่ไม่รู้จัก (upstream)` | ฝั่ง BigGo เปลี่ยนสเปก/โควตา | รอสักครู่ลองใหม่ แล้วส่งผล `--json` มาทางแชต |

(ฝั่งแอปแคชสถานะใบรับรองไว้ 5 นาที — ถ้าตั้ง secret แล้วแอปยังขึ้น "ยังไม่ตั้งใบรับรอง" ให้รอครู่หรือปิด/เปิดแอป)

| เรื่อง | รายละเอียด |
|---|---|
| ค่าที่ต้องตั้ง | `BIGGO_CLIENT_ID` + `BIGGO_CLIENT_SECRET` (ตัวเลือก: `BIGGO_API_DOMAIN`/`BIGGO_AUTH_DOMAIN` ค่าเริ่มต้น `https://api.biggo.com`, `BIGGO_SEARCH_TYPE` ค่าเริ่มต้น `all`) |
| โฟลว์ | เซิร์ฟเวอร์ขอโทเคน `POST /auth/v1/token` (Basic base64 ของ id:secret + `grant_type=client_credentials`) → อัปโหลดรูป `POST /api/v1/spa/imagesearch/image` → ค้น `POST /api/v1/search/similar_image` (v4) |
| ฝั่งรันเครื่องเอง (Express) | ใส่ 2 ค่าเดียวกันใน `.env` แล้ว `npm run dev` — route `/api/parts/biggo/search` ใช้โค้ดชุดเดียวกับ Cloudflare (`src/lib/biggoOpenApi.ts`) |
| โควตา/แคช | รูปเดิม (ลายนิ้วมือ SHA-256 ตรงกัน) ตอบจากแคช 10 นาที ไม่ยิง BigGo ซ้ำ · โทเคนแคชตาม `expires_in` |
| ยังไม่ตั้งใบรับรอง | แอปบอกตรง ๆ ว่า "ยังไม่ตั้งใบรับรอง BigGo บนเซิร์ฟเวอร์" แล้วใช้แคตตาล็อกในเครื่องต่อได้ปกติ (ไม่เดา ไม่ทำเป็นสำเร็จ) |
| ตั้งใบรับรอง | `npm run cf:secret:biggo` (ซ่อนตัวอักษร + ตรวจค่าผิดเจ้า + ไม่โผล่ใน `ps`/history) หรือ `npx wrangler pages secret put …` |
| ล็อกด้วยเทสต์ | `npm run test:biggo` (133 ข้อ) — รวมด่าน "secret ห้ามหลุดในคำตอบ/ล็อก", สเปกโทเคน/endpoint ตรงไคลเอนต์ทางการ, ตัวเลือกอะไหล่ทีละรายการในแชท (จัดกลุ่ม+เรนเดอร์จริง) |

### ขั้นที่ 7 — Deploy (คำสั่งเดียวจบ)

> **ด่านใหม่ (เพิ่มหลังเจอจริงบนเครื่องเจ้าของร้าน):** `cf:deploy` จะ**ปฏิเสธไม่ deploy** ถ้า `dist/` เก่ากว่าโค้ด
> (เคสจริง: `git pull` โค้ดใหม่แล้วแต่ไม่ได้ `npm run build` → จะอัปโหลดเว็บเวอร์ชันเก่าขึ้นทับ production ที่ CI เพิ่ง deploy)
> และปฏิเสธถ้าโค้ดสั่งโฮสต์ฟอนต์เองแต่ไม่พบไฟล์ `.woff2` ใน `dist/assets` (deploy ไปแล้วภาษาไทยจะตกฟอนต์ระบบ)
> หลังอัปโหลดเสร็จ สคริปต์จะ**เปิดเว็บ production ตัวจริงตรวจซ้ำ**ว่ามีฟอนต์ไทย (`Noto Sans Thai Variable`) อยู่ใน CSS ที่ขึ้นไปจริงไหม
> ถ้าเครื่องไม่ออกเน็ตจะบอกตรง ๆ ว่า "ตรวจไม่ได้" พร้อมคำสั่ง `curl` ให้ตรวจเอง — ไม่ทำเป็นผ่านเงียบ ๆ

```bash
npm run cf:deploy
```

สคริปต์ `scripts/cf-deploy.mjs` ทำให้ 4 ขั้น และ **retry เองเมื่อเจอ error ที่รอแล้วหาย**:

```
🔎 ขั้นที่ 1/4 — ตรวจความพร้อมในเครื่อง     (scripts/check-cf-deploy.mjs)
📦 ขั้นที่ 2/4 — เช็ค Pages project          (ไม่มี → สร้างให้ → รอ 30 วินาทีให้ sync)
🚀 ขั้นที่ 3/4 — อัปโหลด dist/               (เจอ code 8000007 / fetch failed → รอ 20/45/90 วินาทีแล้วลองใหม่ สูงสุด 4 ครั้ง)
🩺 ขั้นที่ 4/4 — ตรวจหลัง deploy             (บอกว่าตั้ง GEMINI_API_KEY หรือยัง + คำสั่งทดสอบ production)
```

- **หยุดทันทีไม่ retry** ถ้าเป็นเรื่องล็อกอิน (`Authentication error`, โทเคนหมดอายุ) — จะบอกให้รัน `npx wrangler login`
- **retry ให้เอง** ถ้าเป็น `Project not found [code: 8000007]`, `fetch failed`, `socket hang up`, `ECONNRESET`, `503` จากฝั่ง Cloudflare
- แนบ `--commit-dirty=true` ไว้แล้ว จึงไม่ติดคำเตือน *"your working directory is a git repo and has uncommitted changes"*
  (ปกติเกิดจาก `npm install` ไปแก้ `package-lock.json` ในเครื่อง — ไม่เกี่ยวกับการ deploy)

ขั้นตรวจความพร้อม (`scripts/check-cf-deploy.mjs`) จะดูให้ก่อนเสมอว่า มี `dist/` หรือยัง, `dist/` ใหม่กว่าโค้ดไหม,
ฟอนต์ไทยถูกโฮสต์เองครบไหม, ใส่ `database_id` หรือยัง, **binding `DB` และ `AI` ประกาศไว้ใน `wrangler.toml` ครบไหม**,
มีคีย์รั่วในโค้ดไหม, เส้นทาง API ใน `functions/` ครบหรือเปล่า — ผ่านแล้วถึงจะอัปโหลด

เสร็จแล้วจะได้ลิงก์แบบนี้:

```
✨ Deployment complete! Take a peek over at https://motorboy-shop.pages.dev
```

**เปิดลิงก์นั้นในมือถือ/คอมพิวเตอร์ที่ร้านได้เลย — ใช้ได้ทันที ไม่ต้องล็อกอิน**

---

### ขั้นที่ 8 — ตรวจว่า Workers AI ผูกไว้จริงบน production (`npm run cf:ai:check`)

> **ทำไมต้องมีขั้นนี้:** แดชบอร์ด Cloudflare หน้า *Pages → Settings → Functions / Bindings* ของโปรเจกต์นี้
> **กดเพิ่มอะไรไม่ได้เลย** เพราะขึ้นข้อความ
>
> ```
> Bindings for this project are being managed through wrangler.toml.
> ```
>
> แปลว่า binding ทั้งหมด (D1 `DB`, Workers AI `AI`) ถูกจัดการจากไฟล์ `wrangler.toml` ใน repo เท่านั้น —
> แก้ในไฟล์แล้ว deploy ใหม่หนึ่งรอบจึงจะมีผล และ**ดูจากแดชบอร์ดไม่ได้ว่าผูกสำเร็จไหม** ต้องถามจากเว็บจริง

```bash
npm run cf:ai:check                                   # ตรวจ https://motorboy-shop.pages.dev
npm run cf:ai:check -- --url http://localhost:3000    # ตรวจในเครื่อง (ต้องรัน npm run dev ไว้)
npm run cf:ai:check -- --json                         # ดูคำตอบดิบของ /api/health
```

### ขั้นที่ 8b — ตรวจ "ผังอะไหล่แท้ OEM" ทั้งสาย (`npm run cf:fiche:check`)

ฟีเจอร์ผังอะไหล่แท้พึ่งเว็บต้นทาง `suparat.net` ที่เราคุมไม่ได้ จึงต้องตรวจทั้งสายโดยแยก HTTP/network/data-shape/runtime error
(ตัวอย่างเช่น upstream 401/403/404, response ไม่ใช่ JSON หรือ markup ที่ระบบอ่านไม่ครบ); reason เป็นเพียงสิ่งที่สังเกตได้และยังไม่ยืนยัน root cause
สคริปต์นี้เดินตามทางที่ช่างใช้จริง 6 ขั้น แล้วรายงานขั้นที่ล้มเหลวกับหลักฐานที่ต้องตรวจต่อ:

```bash
npm run cf:fiche:check                                  # ตรวจ production
npm run cf:fiche:check -- --url http://localhost:3000    # ตรวจโหมด Express ในเครื่อง
npm run cf:fiche:check -- --q "ผ้าเบรก" --json           # เปลี่ยนคำค้น + ดูคำตอบดิบ
```

ถ้าสคริปต์ได้ **HTTP 0** แปลว่าเครื่องตรวจยังไม่ได้รับคำตอบจากเซิร์ฟเวอร์เป้าหมาย — ยังใช้ตัดสินไม่ได้ว่า endpoint หรือ `suparat.net` เสีย
ต้องรันจากเครื่อง/runner ที่เข้าถึงเว็บร้านได้ก่อน; เมื่อได้ HTTP 502 พร้อม `reason: network` จึงค่อยวินิจฉัยว่า process ของ API ต่อ PSS ไม่ได้

ตัวอย่างรูปแบบ output เมื่อ API ได้รับ HTTP 403 (ประกอบคำอธิบายเท่านั้น ไม่ใช่ผลตรวจ production ล่าสุด; ผลล่าสุดจาก sandbox คือ HTTP 0):

```
🧩 ตรวจผังอะไหล่แท้ OEM ทั้งสาย → https://motorboy-shop.pages.dev

  ✅ 1) รายชื่อรุ่นรถทั้งหมด — รุ่นรถ N รุ่น · (เวลา)
  …
  ❌ 5) ค้นอะไหล่แท้ตามชื่อ/เบอร์: เว็บต้นทางตอบ HTTP 403 — คำขอนี้ไม่ได้รับอนุญาต; ยังต้องตรวจ response/session/policy ก่อนสรุปสาเหตุ
        💡 ตรวจ status/body/headers และเงื่อนไข auth/session จากคำตอบจริง
```

ทุก error จาก `/api/parts/fiche/*` (ทั้ง Pages Functions และ Express ใช้ตัวช่วยชุดเดียวกันจาก `functions/_fiche.ts`)
พก `reason` + `upstreamStatus` + `hint` มาด้วย และหน้าเว็บแสดงเหตุผลจริงพร้อมปุ่ม "ลองใหม่อีกครั้ง" —
ตารางแปล `reason` → ทางแก้ อยู่ที่ **[docs/PARTS_PICKER_FICHE.md](PARTS_PICKER_FICHE.md)**

สคริปต์อ่าน `/api/health` + `/api/public-ai/status` แล้วแปลเป็นภาษาไทยให้ (ไม่ต้องมีคีย์ ไม่ส่งคีย์ใด ๆ):

```
🩺 ตรวจสาย AI ของ https://motorboy-shop.pages.dev
   GET /api/health → HTTP 200

   ✅ สาย AI พร้อมครบทุกชั้น
   ℹ️  รันไทม์: cloudflare-pages-functions
   ✅ Workers AI พร้อม (binding AI ผูกไว้จริงตอนรัน) — แคสเคดชั้นที่ 2 ใช้ได้จริง ไม่ต้องมีคีย์
   ✅ Gemini จะใช้คีย์ของเซิร์ฟเวอร์ (Cloudflare secret) · AIza12…abcd
   ℹ️  ชั้นที่พร้อม: gemini, workers-ai, public-ai, offline-isan
   ℹ️  ลำดับการใช้จริง: gemini -> workers-ai -> public-ai -> offline-isan · เพดานเวลารวม 40000 ms
   ✅ ชั้นสุดท้ายพร้อมเสมอ: offline-isan / Local-0.1 (th-Isan) — เน็ตหลุดหรือโควต้าหมดก็ยังตอบได้ ไม่เดามั่ว
   ℹ️  ชุดสำรองไม่ใช้คีย์: พร้อม pollinations, duckchat (จาก 5 ตัว)
```

**อ่านผลยังไง**

| บรรทัดที่ได้ | แปลว่า | ทำอะไรต่อ |
|---|---|---|
| `✅ Workers AI พร้อม (binding AI ผูกไว้จริงตอนรัน)` | `[ai] binding = "AI"` ขึ้นไปมีผลบน production แล้ว แคสเคดชั้นที่ 2 (ฟรี ไม่ต้องมีคีย์) ใช้ได้จริง | ไม่ต้องทำอะไร |
| `❌ Workers AI ไม่พร้อม — env.AI เป็น undefined ตอนรันจริง` | **binding `AI` ยังไม่มีผลบน production** — เกือบเสมอเพราะเพิ่งแก้ `wrangler.toml` แล้วยังไม่ deploy ใหม่ | `npm run cf:deploy` (หรือ `npm run cf:release`) แล้วรัน `npm run cf:ai:check` ซ้ำ |
| `ℹ️ Workers AI ไม่มีในโหมดนี้` | กำลังตรวจ URL ของ Express ในเครื่องตัวเอง (`npm run dev`) ซึ่งไม่มี Workers AI โดยธรรมชาติ — **ไม่ใช่บั๊ก** | ตรวจของจริงด้วย `npm run cf:ai:check` (ไม่ใส่ `--url`) |
| `⚠️ ไม่มีคีย์ Gemini ทั้งของเครื่องและของเซิร์ฟเวอร์` | ร้านยังใช้ชั้นฟรีล้วน (Workers AI → ชุดสำรองไม่ใช้คีย์ → Local-0.1) ตอบได้ แต่แม่นน้อยกว่า Gemini | อยากแม่นขึ้น: `npm run cf:secret:gemini` → `npm run cf:deploy` |
| `✅ ชั้นสุดท้ายพร้อมเสมอ: offline-isan / Local-0.1` | ต่อให้เน็ตหลุด/โควต้าหมดทุกชั้น ร้านยังได้คำตอบภาษาไทย (ไม่เดาราคา/ไม่แต่งตัวเลข) | ไม่ต้องทำอะไร |

> exit code = `0` เมื่อไม่พบ ❌ และ `1` เมื่อพบ — จึงเอาไปต่อท้าย `npm run cf:release` หรือ CI ได้

**ถ้าอยากตรวจด้วยมือ (ไม่ใช้สคริปต์):**

```bash
curl -s https://motorboy-shop.pages.dev/api/health | grep workersAiReady
```

ต้องเห็น `"workersAiReady":true` — ถ้าเห็น `false` แปลว่า binding ยังไม่ขึ้น (deploy ใหม่)

---

## 5. ทดสอบว่าผ่านจริง

### 5.1 เทสต์อัตโนมัติในเครื่อง (ไม่ต้องมีเน็ต ไม่ต้องมีคีย์ ไม่ต้องมี D1 จริง)

```bash
npm run test:cf      # Cloudflare Functions, PIN-protected Cloud Sync, rate limit, deploy config, AI และข้อมูลที่แชร์
npm run test:bill    # ชุดทดสอบบิล/ค่าแรง (229 ข้อ)
npm run test:inventory # merge สต็อกข้ามเครื่อง, LWW, tombstone, รูปเฉพาะเครื่อง
npm run test:inventory-planning # วิเคราะห์ยอดตัดบิลแบบออฟไลน์, สูตรจำนวนเติม, รอบบอทและคำสั่งรอยืนยัน
npm run test:offline # routing Local-0.1, การ์ดยืนยัน และยืนยันว่าประวัติบิลไม่ถูกแนบไปกับ API ออนไลน์
npm run test:cal     # ปฏิทินนัดหมายงานซ่อม: เวลาไทย, เส้นทางสำรองออฟไลน์, กฎ pending_confirmation (91 ข้อ)
npm run test:ev      # งานรถไฟฟ้า/จักรยานไฟฟ้า 350W: กันสเปคเครื่องยนต์ปนเข้าไปในเคส EV (197 ข้อ)
npm run test:key     # คีย์ AI ที่ใส่เองในเมนูตั้งค่า: ลำดับคีย์เครื่อง→เซิร์ฟเวอร์, คีย์ไม่รั่วเข้า log/response/URL/cloud-sync, สายสำรองฟรีไม่ใช้คีย์ + โมเดลอัตโนมัติตามฟังก์ชัน (194 ข้อ)
npm run test:express # ยิง HTTP จริงเข้า Express (server.ts): AI cascade, PIN-protected inventory push/pull, LWW, tombstones
                     # ตรวจว่าทุกชั้นส่ง meta บอกที่มา, สตรีมขาดกลางทางไม่ทำคำตอบซ้ำ, เคารพ provider ที่ร้านเลือก,
                     # ทุกชั้นล่มได้ Local-0.1 ภาษาอีสาน + mediaAnalyzed=false ตอนแนบสื่อ
npm run test:ux      # 237 ข้อ ณ audit 2026-11-12: ต้นแบบ UI/UX มือถือ + กติกาฟอนต์ไทย + แผงเคสด้านบน — ปุ่ม ยืนยัน/ยกเลิก กินช่องคำถามด่วนเท่าจำนวนปุ่มจริง,
                     # คำถามด่วนที่เหลือคงเดิม, กดแล้วคืนแถวเหมือนก่อนกด, กันกดซ้ำ/กด id มั่ว,
                     # ปุ่มอนุมัติสูง ≥48px + gap-2 + ไอคอน/ข้อความกำกับ (มือเปียก เลอะน้ำมัน ก็กดไม่พลาด),
                     # สั่นยืนยันจังหวะกด (ยืนยัน/ยกเลิกคนละจังหวะ) และ **กติกาฟอนต์ไทย 16 ข้อ** — ต้องโฮสต์เอง
                     # (ห้าม Google Fonts CDN), ห้ามอ้างชื่อฟอนต์ที่ไม่ได้โหลด, ทุกสแตก mono/display ต้องมีฟอนต์ไทย
npm run test:dept    # 88 ข้อ ณ audit 2026-11-12: "แผนก AI ของร้าน" — แยกงานให้ AI ตัวที่เก่งจริงทำ: ตาราง 7 แผนกไม่ขัดแย้งกันเอง,
                     # แยกแผนกจากคำถามช่างจริง (รวมเคสหลอก "โซ่ตึงเท่าไหร่" ที่ต้องไม่กลายเป็นงานราคา),
                     # แผนกงานเงิน/ราคา/EV/รูป/ข้อมูลร้าน ต้องไม่มีแชทสาธารณะในแผนแม้ความสามารถครบ,
                     # "ถามเครื่องก่อน" ยอมรับเฉพาะคำตอบที่อิงของจริง (grounded) ไม่งั้นยกให้คลาวด์,
                     # และยิง handler จริงพิสูจน์ว่าคำถามคิวงานตอบจากเครื่องโดยไม่เรียก AI คลาวด์เลย
npm run test:biggo   # 133 ข้อ: สาย BigGo Open API ใบรับรองทางการ — โทเคน client_credentials, ค้นด้วยรูป (v4),
                     # กฎห้ามการ์ดไร้รูป/ราคา 0, โฆษณา/ของหมดเรียงท้าย, แคช 10 นาทีต่อลายนิ้วมือรูป,
                     # secret ห้ามหลุดในคำตอบ/ล็อก, เลเยอร์โมดัลทับมาสคอต; APK build เป็น manual-only
npm run lint         # ตรวจ type รวม functions/ และ scripts/
```

ทั้ง `.github/workflows/web-ci.yml` และ `.github/workflows/deploy-pages.yml` มีเกต `test:inventory-planning` และ `test:offline`; `cf:release` รันชุดตรวจที่ระบุใน `scripts/cf-update.mjs`
พร้อม compile Functions bundle ตรวจว่า deploy ขึ้น Cloudflare ได้จริง

### 5.2 เทสต์บน production จริง (ทำครั้งแรกและทุกครั้งที่ deploy ใหม่)

```bash
curl https://motorboy-shop.pages.dev/api/health
```

ต้องได้ JSON ที่มี `"status":"ok"` และดูช่องเหล่านี้ (ทั้งหมดอยู่ใต้คีย์ `ai`):

```json
"ai": { "geminiKeyConfigured": true, "workersAiReady": true, "chain": "gemini -> workers-ai -> public-ai -> offline-isan" },
"runtime": "cloudflare-pages-functions"
```

- `workersAiReady: true` = Workers AI ผูกไว้จริงตอนรัน (ต้องมี `[ai] binding = "AI"` ใน `wrangler.toml` + deploy แล้ว)
  **อย่าเชื่อว่า "บน Cloudflare จริงจะเป็น true เสมอ"** — ค่านี้คือ `Boolean(env.AI)` ล้วน ๆ ถ้าไม่ประกาศ binding ก็เป็น `false`
  (เคยเป็นแบบนั้นจริงมาตลอดก่อนแก้: แคสเคดข้ามชั้น 2 เงียบ ๆ ดูขั้นที่ 8 ของหัวข้อ 4)
- `chain` บอกว่าจะใช้ AI ตัวไหนก่อน · `cascade` เป็นตารางรายชั้นว่าชั้นไหน `ready` บ้าง
- ขี้เกียจอ่าน JSON: `npm run cf:ai:check` แปลเป็นภาษาไทย + บอกวิธีแก้ให้ (หัวข้อขั้นที่ 8)

ทดสอบแชท (SSE):

```bash
curl -N -X POST https://motorboy-shop.pages.dev/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"วันนี้วันอะไร","dialect":"auto"}'
```

ต้องได้ `data: {...}` ตามด้วย `data: [DONE]`

ทดสอบซิงค์: แนะนำให้เชื่อมต่อผ่านการ์ด PIN ในแอปก่อน (ไม่ต้องใส่ PIN ลง shell history)
หากทดสอบด้วย `curl` ให้แนบ `x-shop-inventory-pin` ทั้ง push และ pull และอย่าใส่ค่า PIN จริงในคำสั่งที่บันทึกประวัติ:

```bash
curl -X POST https://motorboy-shop.pages.dev/api/cloud-sync/push \
  -H 'Content-Type: application/json' \
  -H 'x-shop-inventory-pin: <PIN>' \
  -d '{"revision":1,"syncHash":"test","partEdits":{}}'
curl -H 'x-shop-inventory-pin: <PIN>' https://motorboy-shop.pages.dev/api/cloud-sync/pull
```

---

## 6. ทดสอบในเครื่องก่อนขึ้นจริง (ไม่เสียโควต้า production)

```bash
npm run build
npx wrangler pages dev dist --local --persist-to=.wrangler/state
npm run cf:db:migrate:local     # สร้างตารางใน D1 จำลอง (คนละก้อนกับของจริง)
```

เปิด http://localhost:8788 → เว็บ + API ทำงานครบเหมือนของจริง

ถ้าอยากทดสอบแบบมีคีย์ Gemini ในเครื่อง: คัดลอก `.dev.vars.example` เป็น `.dev.vars` แล้วเติมคีย์
(`.dev.vars` ถูก gitignore ไว้แล้ว **ห้าม commit**)

> หมายเหตุ: ตอนเทสต์ในเครื่อง `workersAiReady` จะเป็น `false` เพราะ Workers AI มีเฉพาะบน Cloudflare จริง
> จึงตอบด้วย "สำรองในเครื่อง" — เป็นพฤติกรรมที่ตั้งใจ ไม่ใช่บั๊ก (`npm run cf:ai:check -- --url http://localhost:3000`
> จะขึ้นเป็น `ℹ️ Workers AI ไม่มีในโหมดนี้` ไม่ใช่ ❌ ให้ตกใจเล่น)

---

## 7. อัปเดตเว็บครั้งถัดไป (สั้นมาก)

```bash
npm run cf:release     # คำสั่งเดียวจบ: pull ปลอดภัย → รันเทสต์ 12 ชุดรวม inventory sync, demand planning และ Local-0.1 privacy/routing → build → deploy
```

จบ. URL เดิมอัปเดตทันที (ประมาณ 30 วินาที) — เทสต์ตกแม้แต่ข้อเดียวจะ**หยุด ไม่ปล่อยขึ้น production**

ถ้าอยากแยกเป็นสองจังหวะ (เช่น อยากอ่านผลเทสต์ก่อนค่อยกด deploy):

```bash
npm run cf:update      # เก็บ database_id → คืน wrangler.toml → git pull → npm ci (ถ้าจำเป็น) → build → ใส่ id กลับ
npm run cf:deploy
```

flag ที่ใช้กับ `cf:update` ได้: `--test` (รันเทสต์ก่อน) · `--deploy` (deploy ต่อท้าย) — `cf:release` คือ `--test --deploy`

`cf:update` มีไว้กันเคสที่เคยเจอจริง: เครื่องที่แก้ `wrangler.toml` เองจะ `git pull` ไม่ผ่าน
สคริปต์จะเซฟ `database_id` ลง `.cf.local.json` ก่อนเสมอ **จึงไม่มีทางเสียค่าเดิม** แล้วค่อยทิ้งการแก้
`wrangler.toml` / `package-lock.json` (สองไฟล์ที่ repo เป็นเจ้าของ) ก่อน pull

ถ้าอยากทำมือก็ได้ แต่ต้องคืนไฟล์ก่อนเสมอ:

```bash
git checkout -- wrangler.toml package-lock.json
git pull
npm ci          # เฉพาะเมื่อ package-lock.json เปลี่ยน
npm run build
npm run cf:d1:apply
npm run cf:deploy
```

### 7.1 Cloudflare Pages Git integration (ทางเลือก/legacy — ตรวจ Dashboard ก่อนใช้)

สถานะ Git integration เป็นค่าภายนอก repo จึงยืนยันจากไฟล์ใน branch นี้ไม่ได้. เส้นทาง production ที่เอกสารนี้แนะนำคือ GitHub Actions `deploy-pages.yml` ใน §7.2 ซึ่งใช้ direct upload; ส่วนนี้เป็นคู่มือ legacy สำหรับกรณีที่เจ้าของตั้งใจเปิด Git integration หลังตรวจ Dashboard แล้วเท่านั้น. ถ้าเปิดพร้อม Actions อาจมีสองทางปล่อย production แข่งกัน และ Git integration ไม่รัน gates/migration/แนบ APK ของ workflow ใน repo; ก่อนเปลี่ยนค่าให้ยืนยันการตั้งค่าจริงและเลือกเส้นทางเดียว

**เฉพาะเมื่อจงใจใช้ Git integration:** ตั้งใน Cloudflare dashboard (Pages → motorboy-shop → Settings → Builds & deployments):

| ช่อง | ค่าที่ต้องใส่ |
|---|---|
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | อ่านจาก `.nvmrc` ใน repo (ล็อกไว้ที่ 22) หรือตั้ง env `NODE_VERSION=22` |

> ถ้า Build command ว่างไว้ Cloudflare จะไม่ build → ไม่มี `dist/` → build failed

**เงื่อนไขสำคัญที่ทำให้ build ฝั่งคลาวด์พัง (เคยเจอจริง):** Cloudflare อ่าน `wrangler.toml`
**จากใน repo** ไม่ใช่จากเครื่องร้าน ดังนั้น

- `database_id` ต้องเป็นค่าจริงที่ commit ไว้ — ถ้าค้าง `PUT_YOUR_D1_ID_HERE` จะได้
  check "Cloudflare Pages" = failure ทันที ทั้งที่ `npm run cf:deploy` ในเครื่องผ่านฉลุย
  (เพราะในเครื่องมี id จริง) → ตอนนี้ repo commit ค่าจริงไว้แล้ว และมีเทสต์กันถอยหลังใน `test:cf`
- `database_id` **ไม่ใช่ความลับ** (เป็นแค่หมายเลขฐานข้อมูล ต้องล็อกอินบัญชี Cloudflare ถึงจะเข้าถึงได้)
  ของที่ห้ามหลุดคือ `GEMINI_API_KEY` เท่านั้น ซึ่งตั้งผ่าน `npm run cf:secret:gemini` ไม่เคยอยู่ใน repo

**อย่าให้หลายโหมดปล่อย production แข่งกัน; เลือกเส้นทางเดียวและยืนยันการตั้งค่าจริงใน Dashboard:**

| โหมด | ใคร build/deploy | ใช้เมื่อไหร่ |
|---|---|---|
| GitHub Actions (`deploy-pages.yml`) | GitHub Actions runner + Wrangler direct upload | เส้นทาง production แนะนำ: push `main` หรือสั่ง manual บน `main`; รัน regression gates, migration และ health check |
| Git integration (ทางเลือก) | Cloudflare Dashboard | เฉพาะเมื่อเจ้าของตั้งใจเปิดและตรวจแล้วว่าไม่ชนกับ Actions |
| Direct Upload (`npm run cf:deploy`) | เครื่องร้าน | งานที่ยังไม่ push/ต้องคุมจังหวะเอง; อ่านหมายเหตุเรื่อง preflight ใน §17.2 |

Production URL ที่คาดหวังคือ `https://motorboy-shop.pages.dev`; production branch, Git integration และ preview exclusions เป็นการตั้งค่าภายนอก repo จึงต้องตรวจใน Cloudflare Dashboard ก่อนใช้งาน. อย่าเปิด Preview ให้ branch ทดสอบที่ใช้ D1 ID เดียวกับ production จนกว่าจะเตรียม D1 แยกและผูก environment ให้ถูกต้อง

**เฉพาะกรณีเลือก Git integration แล้ว build ใน Cloudflare ล้มเหลว:** ตรวจ log ของ Pages build ใน Dashboard แล้วไล่ตามนี้ (ไม่ใช่ log ของ GitHub Actions `deploy-pages.yml`)

1. `database_id` ใน `wrangler.toml` เป็น placeholder อยู่หรือเปล่า → ใส่ค่าจริงแล้ว commit
2. Build command / Build output directory ตั้งถูกไหม (`npm run build` / `dist`)
3. Node version — repo ล็อก `.nvmrc` = 22 ไว้แล้ว ถ้า dashboard ตั้ง env `NODE_VERSION` เป็นรุ่นเก่ากว่าให้แก้เป็น 22
4. `npm ci` พังเพราะ lock ไม่ซิงก์ → รัน `npm install` ในเครื่องแล้ว commit `package-lock.json` ที่ซิงก์แล้ว

---

### 7.2 Deploy อัตโนมัติเมื่อ push เข้า main (GitHub Actions — แนะนำ)

เส้นทาง production ที่กำหนดใน repo คือ GitHub Actions ซึ่งใช้ Wrangler direct upload; trigger จริงใน `.github/workflows/deploy-pages.yml` คือ `push` เข้า `main` และ `workflow_dispatch` (job ยอมทำงานเฉพาะ `refs/heads/main`). เมื่อมี `CLOUDFLARE_API_TOKEN` workflow จะรัน regression tests + lint → build → migration D1 → แนบ artifact APK ล่าสุดที่ผ่านเมื่อหาได้ → deploy → health check. Workflow นี้ไม่ทำงานอัตโนมัติบน PR; สถานะ Git integration บน Cloudflare เป็นการตั้งค่าภายนอกและต้องตรวจใน Dashboard

ตั้งครั้งเดียวจบ (รันในเครื่องที่มีสิทธิ์ Cloudflare + ลงชื่อ `gh` ไว้แล้ว เช่นเครื่อง Kali):

```bash
npm run cf:ci:setup            # ถามโทเคนแบบซ่อน → ตรวจสิทธิ์ Pages/D1 กับ Cloudflare จริง → เก็บเป็น GitHub secret
npm run cf:ci:setup -- --dry-run   # ตรวจโทเคนอย่างเดียว ไม่แตะ secret
```

โทเคนที่ใช้ต้องติ๊กสิทธิ์: **Account → Cloudflare Pages → Edit** และ **Account → D1 → Edit**
(สคริปต์บอกตรงๆ ถ้าขาดสกอปไหน) — โทเคน/คีย์ทั้งหมดส่งทาง stdin ไม่เข้า argv, ไม่เข้า log, ไม่เข้าแชท

หลังตั้งเสร็จ: ยังไม่ได้ตั้ง token เวิร์กโฟลว์จะ "ข้ามการ deploy อย่างสุภาพ" พร้อมบอกวิธีตั้ง (ไม่แดงมั่ว)
ตั้งแล้วทุก push เข้า main ขึ้น production เอง — ดูสดๆ ที่ GitHub → Actions

> GitHub Actions เป็น production path ที่เอกสารนี้แนะนำ. การมี/ไม่มี check ชื่อ "Cloudflare Pages" ขึ้นกับ Git integration ภายนอก repo; ตรวจสถานะใน Dashboard ก่อนเปลี่ยนการตั้งค่า และอย่าถือว่า workflow ใน repo ยืนยันสถานะนั้น

## 8. ผูกโดเมนของตัวเอง (ถ้ามี)

Cloudflare Dashboard → **Workers & Pages** → `motorboy-shop` → แท็บ **Custom domains** → **Set up a custom domain**
→ ใส่โดเมน (เช่น `shop.motorboy.dev`) → ถ้าโดเมนอยู่ Cloudflare แล้ว DNS จะตั้งให้อัตโนมัติ

การ deploy ปกติใช้ GitHub Actions ตาม §7.2 และไม่ต้องตั้ง Git build integration. หากตั้งใจใช้ Git integration แทน ให้กำหนด Build command `npm ci && npm run build`, output `dist` และ Node 22 ในแท็บ **Build & deployments**; runtime secret ไม่ใช่ build input. สำหรับเส้นทาง Actions ให้เก็บ `GEMINI_API_KEY` เป็น GitHub Actions secret (ถ้าต้องการ) เพื่อให้ workflow ตั้งเป็น Pages secret ตอน deploy

---

## 9. ปัญหาที่เจอบ่อย + วิธีแก้

| อาการ | สาเหตุ | วิธีแก้ |
|---|---|---|
| `npm run cf:deploy` บอก "ยังไม่ได้ใส่ database_id" | ยังไม่ได้ทำขั้นที่ 3–4 | รัน `npx wrangler d1 create motorboy-db` แล้ว `npm run cf:d1:save -- <id>` |
| `git pull` ค้าง: `Your local changes ... would be overwritten by merge: wrangler.toml` | พิมพ์ `database_id` ลง `wrangler.toml` ด้วยมือ (ไฟล์นี้ repo เป็นเจ้าของ) | รัน `npm run cf:update` — จะเซฟ id ลง `.cf.local.json` ก่อน แล้วคืนไฟล์ + pull + build + ใส่ id กลับให้ (หรือแก้เฉพาะหน้า: `git checkout -- wrangler.toml && git pull && npm run cf:d1:apply`) |
| pull ผ่านแล้วแต่ `cf:deploy` ยังวิ่งแบบเก่า | ยังอยู่บน commit เก่า | `git log --oneline -1` เทียบกับ GitHub — ถ้าไม่ตรงให้รัน `npm run cf:update` ใหม่ |
| เปิดเว็บแล้วขาว/เข้าหน้าลึกแล้ว 404 | `dist/_redirects` หาย | รัน `npm run build` ใหม่ (ไฟล์ต้นทางคือ `public/_redirects`) |
| แชทตอบเป็น "AI คลาวด์ยังไม่พร้อมตอบ" | ไม่มีคีย์ Gemini **และ** Workers AI ไม่ตอบ | `npm run cf:secret:gemini` แล้วดู `/api/public-ai/status` ว่าตัวไหนแดง |
| หน้า Bindings ในแดชบอร์ดกดอะไรไม่ได้ ขึ้น *"Bindings for this project are being managed through wrangler.toml."* | โปรเจกต์นี้มี `wrangler.toml` → Cloudflare ให้ไฟล์ใน repo เป็นเจ้าของ binding ทั้งหมด (D1 `DB`, Workers AI `AI`) แดชบอร์ดจึงถูกล็อกไว้ | แก้ใน `wrangler.toml` → `npm run cf:deploy` หนึ่งรอบ (ขั้นที่ 8 ของหัวข้อ 4) — **ไม่ใช่บั๊ก และอย่าพยายามลบ `wrangler.toml` เพื่อให้แดชบอร์ดปลดล็อก** เพราะจะเสีย binding D1 ด้วย |
| `/api/health` ตอบ `"workersAiReady":false` บน production | `wrangler.toml` ไม่มี `[ai] binding = "AI"` (Pages **ไม่ผูกให้อัตโนมัติ**) หรือเพิ่งเพิ่มแล้วยังไม่ deploy ใหม่ → `env.AI` เป็น `undefined` แคสเคดจึงข้ามชั้น 2 (ฟรี ไม่ต้องมีคีย์) ไปชั้น 3 เสมอ | ตรวจว่าใน `wrangler.toml` มี `[ai]` + `binding = "AI"` → `npm run cf:deploy` → `npm run cf:ai:check` ต้องขึ้น `✅ Workers AI พร้อม` |
| AI ตอบช้า/ตอบเบสิกทั้งที่ตั้งคีย์ Gemini แล้ว | คีย์ถูกปฏิเสธ (`geminiAuthBlocked`) หรือโควต้าหมด → ตกไปชั้นสำรอง | `npm run cf:ai:check` (บอกตรง ๆ ว่าคีย์มาจากเครื่อง/เซิร์ฟเวอร์/ไม่มีเลย) → `npm run cf:secret:list` → ตั้งใหม่ด้วย `cf:secret:gemini` |
| `429 คำขอมากเกินไป` | ยิงเกิน rate limit | รอ 1–10 นาทีตามหน้าต่างของ endpoint นั้น (กันโควต้า AI ฟรีหมดเร็ว) |
| `503` ทั้งเว็บตอนคนใช้เยอะ | เกิน 100,000 คำขอ/วัน ของ Functions | วันถัดไปหายเอง — ถ้าชนบ่อยให้ดูหัวข้อ 10 |
| ถอดเสียงไม่ทำงาน | ไม่มีคีย์ Gemini (Workers AI ฟรีไม่มี speech-to-text) | `npm run cf:secret:gemini` หรือพิมพ์โน๊ตเอง |
| ตั้งคีย์แล้ว แต่ `/api/public-ai/status` ยังบอกว่า Gemini แดง | คีย์เพี้ยน (คัดลอกติด escape/ไม่ครบตัว) หรือตั้งคีย์แล้วยังไม่ได้ deploy ใหม่ | รัน `npm run cf:secret:gemini -- --dry-run` ตรวจรูปแบบคีย์ก่อน → ตั้งใหม่ → `npm run cf:deploy` |
| `cf:secret:gemini` บอกว่าเป็นคีย์ของเจ้าอื่น (OpenAI/Anthropic/GitHub) | วางคีย์ผิดตัว | ไปสร้างคีย์ Gemini ที่ https://aistudio.google.com/app/apikey (ต้องขึ้นต้น `AIza`) |
| สงสัยว่าคีย์รั่ว (เคยวางในแชท / เคย commit ขึ้น repo) | คีย์ที่หลุดออกจากเครื่องถือว่ารั่วแล้ว | ไป revoke ที่ https://aistudio.google.com/app/apikey → สร้างคีย์ใหม่ → `npm run cf:secret:gemini` → `npm run cf:deploy` |
| ผังอะไหล่แท้ขึ้น "เปิดผังหน้านี้ไม่ได้" | เว็บ suparat.net ล่ม/บล็อค | ไม่ใช่ปัญหาของเรา — ลองใหม่ทีหลัง ใช้ตารางวาล์ว/สต็อกในเครื่องแทนได้ |
| `Project "motorboy-shop" does not exist.` (ตอน `cf:secret:gemini`) | ยังไม่ได้สร้าง Pages project — ตั้งคีย์ก่อน deploy | รัน `npm run cf:deploy` ก่อนหนึ่งรอบ (สคริปต์สร้าง project ให้) แล้วค่อย `npm run cf:secret:gemini` แล้ว deploy อีกรอบ |
| `Project not found ... [code: 8000007]` ทั้งที่เพิ่งขึ้น `✨ Successfully created` | Cloudflare สร้าง project กับรับไฟล์อัปโหลดชนกัน (eventual consistency) | `npm run cf:deploy` รุ่นปัจจุบันรอและ retry ให้อัตโนมัติ (20/45/90 วินาที) — ถ้ารัน `wrangler` ด้วยมือให้รอ 30–60 วินาทีแล้วรันใหม่ **ห้ามสร้าง project ซ้ำ** |
| `▲ [WARNING] A fetch request failed` แล้ว `✘ [ERROR] fetch failed` | เน็ต/พร็อกซี/VPN ขัดจังหวะตอนอัปโหลด | รัน `npm run cf:deploy` ใหม่ได้เลย (deploy ซ้ำไม่เสียโควต้าอะไร) ถ้าเป็นซ้ำให้ปิด VPN หรือลองเน็ตอีกเส้น |
| `npm warn install-scripts ... esbuild/workerd postinstall blocked` | npm ในเครื่องตั้ง `allowScripts` บล็อกสคริปต์ติดตั้ง | `vite build` ยังทำงานได้ปกติ แต่ถ้า `npm run cf:dev` (workerd) พัง ให้อนุญาตด้วย `npm install-scripts approve workerd` แล้ว `npm rebuild` |
| `npm audit` รายงาน 7 vulnerabilities | ช่องโหว่ใน dependency ทางอ้อมของ express/vite (ไม่กระทบ Pages เพราะฝั่งนั้นรัน Workers) | **ห้ามรัน `npm audit fix --force`** (จะดึง major version มาพัง build) — ดูรายละเอียดด้วย `npm audit` แล้วอัปเดตทีละตัวเมื่อมีเวลา |
| `wrangler` บอก `Authentication error` หรือ `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN` | ยังไม่ล็อกอิน/โทเคนหมดอายุ (สคริปต์จะหยุดทันที ไม่ retry เปลืองเวลา) | `npx wrangler login` ใหม่ แล้ว `npm run cf:deploy` |
| ซิงค์ไม่ขึ้น แต่เน็ตปกติ | ยังไม่ได้ migrate ฐานข้อมูล | `npm run cf:db:migrate:remote` |
| ขั้น "Deploy ขึ้น Cloudflare Pages" ใน GitHub Actions แดง **และ** check "Cloudflare Pages" แดงพร้อมกัน ทั้งที่ lint/เทสต์/build/migrate ผ่านหมด และในเครื่องไม่เคยเจอ | มี `[build]` ใน `wrangler.toml` → **Pages project ไม่รับคีย์นี้** wrangler ปฏิเสธ config ทั้งไฟล์ก่อนอัปโหลด (`Configuration file for Pages projects does not support "build"`) | ถอด `[build]` ออก (Build command ไปตั้งในแดชบอร์ดแทน ดู §17.4) → `npm run cf:check` ต้องเขียว → push เข้า `main` ให้ CI deploy ใหม่ · ด่านนี้ถูกเพิ่มใน `check-cf-deploy.mjs` และเทสต์ cf หมวด 34b แล้ว · หลักฐาน: commit `1040e47` ทั้งสองทางแดง (`46362700835`) พอถอดออกใน `f94a089` เขียวทั้งคู่ (`46363802188`) |
| เปิด `/apk.html` แล้วค้างที่ "กำลังตรวจว่ารอบ deploy ล่าสุดแนบ APK มาด้วยไหม…" ไม่โชว์ปุ่มโหลด | สคริปต์ในหน้านั้นเป็น inline script → CSP ของร้าน (`script-src 'self'`) บล็อกเงียบ ๆ | ย้ายสคริปต์ไปไฟล์นอก `/apk-check.js` (ทำไว้แล้ว) — ถ้าแก้หน้านี้ ให้คงเป็นไฟล์นอกเสมอ เทสต์หมวด 34b ล็อกไว้ |
| check "Cloudflare Pages" บน GitHub ขึ้น failure ทั้งที่ `cf:deploy` ในเครื่องผ่าน | Cloudflare build จาก `wrangler.toml` **ใน repo** — มักเป็นเพราะ `database_id` ยังเป็น placeholder หรือ Build command/output ใน dashboard ไม่ตรง | ดูหัวข้อ 7.1: ใส่ `database_id` จริงใน repo, ตั้ง Build command `npm run build` + output `dist`, Node 22 |
| ตั้งคีย์ Gemini แล้วแต่ Cloudflare build ฝั่ง git ไม่รู้จักคีย์ | Git integration ใช้ secret ของ project นั้นอยู่แล้ว ไม่ต้องทำอะไรเพิ่ม | ถ้ายังแดงให้ `npm run cf:secret:list` เช็คชื่อ secret ว่าคือ `GEMINI_API_KEY` เป๊ะๆ |

---

## 10. อยู่ในระยะยาวให้ไม่ชนโควต้าฟรี

- **ร้านเดียว เครื่อง 1–3 เครื่อง** → โควต้าฟรีเหลือเฟือ ไม่ต้องทำอะไรเลย
- **หลายสาขา/หลายเครื่อง** → ลดจำนวนครั้งซิงค์อัตโนมัติในแอป (ตั้งค่า → ซิงค์) หรือขยับเป็น Workers Paid ($5/เดือน) เมื่อจำเป็น
- **อยากดูว่าวันนี้ใช้ AI ไปกี่ครั้ง** → เปิด `/api/health` ดู `quota.geminiChat` กับ `quota.geminiTranscribe`
  (นับตามวันแบบเวลาไทย รีเซ็ตเที่ยงคืน — ตัวเลขจริงดูที่ AI Studio dashboard)
- **สำรองข้อมูล** → ตัวข้อมูลหลักอยู่ในเครื่องร้านอยู่แล้ว ให้กด "สร้างสแนปช็อต/สำรองข้อมูล" ในแอปเป็นประจำ
  ส่วน D1 สำรองได้ด้วย `npx wrangler d1 export motorboy-db --remote --output=backup.sql`

---

## 11. ไฟล์ที่เกี่ยวข้องทั้งหมดในโปรเจกต์

| ไฟล์ | ทำอะไร |
|---|---|
| `wrangler.toml` | ตั้งชื่อ project, `dist/`, binding D1 (`DB`) + **Workers AI (`AI`)**, ตัวแปร `APP_NAME` / `GEMINI_MODEL` — ไฟล์นี้เป็นเจ้าของ binding ทั้งหมด (แดชบอร์ดถูกล็อก) |
| `migrations/*.sql` | `0001_init.sql` core tables, `0002` catalog, `0004`–`0006` pricing, `0013_cloud_inventory_sync.sql` active Cloud Sync inventory; retired authoritative-inventory migration slots remain no-op for fresh D1 databases and preserve applied migration history |
| `functions/_shared.ts` | ตัวช่วยกลาง: ตอบ JSON, อ่าน body, IP, ทำความสะอาดข้อความ, rate limit, โควต้ารายวัน |
| `functions/_fiche.ts` | ตัวช่วยเรียกผังอะไหล่แท้ (suparat.net) + แกะ HTML แบบเบา (แทน cheerio เพื่อไม่ให้ bundle บวม) |
| `functions/api/chat.ts` | แชท SSE — พอร์ต `SYSTEM_INSTRUCTION` + กฎ action block + รองรับรูป/เสียง/วิดีโอ/โหมดประเมินราคา |
| `functions/api/voice-note/{status,transcribe}.ts` | สถานะ + ถอดเสียงด้วย Gemini |
| `functions/api/cloud-sync/{push,pull}.ts` | ซิงค์ข้อมูลกลาง + คลังอะไหล่ขึ้น/ลง D1 หลังยืนยัน PIN `SHOP_INVENTORY_PIN` (inventory per-item LWW + deletion tombstones, เคสสูงสุด 300, รุ่นรถสูงสุด 2000; ไม่ซิงค์รูป/ลูกค้า/บิล) |
| `functions/api/parts/biggo.ts` | ค้นแคตตาล็อกอะไหล่ยอดนิยม (กฎกรองคำรบกวนเหมือนฝั่ง Express) |
| `functions/api/parts/fiche/*.ts` | 6 endpoint ผังอะไหล่แท้: models / search / matches / variants / pages / diagram |
| `functions/api/predict-restock.ts` | คาดการณ์ของที่ควรสั่งเพิ่มจากข้อมูลจริงใน D1 (ไม่มีข้อมูล → 503 บอกตรงๆ ไม่แต่งตัวเลข) |
| `functions/api/public-ai/status.ts` | สถานะสาย AI ให้หน้าตั้งค่าแสดง |
| `functions/api/health.ts` | เช็คระบบ + โควต้ารายวัน |
| `public/_redirects` | SPA fallback (ทุกเส้นทางที่ไม่ใช่ไฟล์/API → `index.html`) |
| `public/_headers` | แคชถาวรให้ asset ที่มี hash + หัวความปลอดภัยพื้นฐาน |
| `scripts/cf-deploy.mjs` | ตัวรัน `npm run cf:deploy` — ตรวจความพร้อม → สร้าง Pages project ถ้ายังไม่มี → รอ sync → อัปโหลด → retry (20/45/90 วิ) เฉพาะ error ที่รอแล้วหาย |
| `scripts/cf-local-id.mjs` | เก็บ/ฉีด `database_id` ประจำเครื่อง (`.cf.local.json` ↔ `wrangler.toml`) — ตัวกัน `git pull` ค้าง |
| `scripts/cf-secret.mjs` | ตัวรัน `npm run cf:secret:gemini` / `cf:secret:list` — ล้าง escape, ตรวจชนิดคีย์, ส่งทาง stdin, ไม่เขียนคีย์ลงไฟล์ |
| `scripts/cf-update.mjs` | ตัวรัน `npm run cf:update` (อัปเดตปลอดภัย 8 ขั้น) และ `npm run cf:release` (เพิ่มรันเทสต์ 12 ชุด + deploy ต่อท้าย = คำสั่งเดียวจบ) |
| `scripts/check-cf-deploy.mjs` | ตรวจความพร้อมก่อน deploy (รันอัตโนมัติใน `npm run cf:deploy`) — รวมถึงด่าน `dist/` เก่า, ฟอนต์ไทย, และ **โค้ดใช้ `env.AI` แต่ไม่ประกาศ binding `AI` = error** |
| `scripts/live-ai-check.mjs` | ตัวรัน `npm run cf:ai:check` — ถาม `/api/health` + `/api/public-ai/status` ของเว็บจริงแล้วแปลสถานะสาย AI เป็นภาษาไทย (แทนการเปิดแดชบอร์ดที่ล็อกอยู่) |
| `.cf.local.json` | **มีเฉพาะในเครื่อง ไม่ขึ้น repo** — เก็บ `database_id` ของ D1 ประจำเครื่องนี้ (ใช้ override ค่าที่ commit ไว้ใน `wrangler.toml` ตอน fork ไปใช้ฐานอื่น) |
| `.nvmrc` | ล็อก Node 22 ให้ Cloudflare Pages build ฝั่งคลาวด์ตรงกับ CI (กันพังแบบไม่ซ้ำรอย) |
| `src/lib/aiDepartments.ts` | **ตารางแบ่งแผนก AI ของร้าน (แหล่งเดียว)** — งานเงิน/ราคา/EV/รูป/เรื่องร้าน/ถอดเสียง/คุยทั่วไป ใช้ลำดับชั้นคนละชุดกัน พร้อมเหตุผลภาษาไทยของชั้นที่ถูกข้าม · pure module ใช้ร่วมกันทั้ง Functions/Express/เบราว์เซอร์ |
| `scripts/ai-departments-test.ts` | ชุดเทสต์แผนก AI 88 ข้อ ณ audit 2026-11-12 รันออฟไลน์ (`npm run test:dept`) — รวมการยิง handler จริงเพื่อพิสูจน์ว่าคำถามคิวงานตอบจากเครื่องโดยไม่เรียกคลาวด์ |
| `scripts/cf-functions-test.ts` | ชุดเทสต์ Functions + สคริปต์ deploy 663 ข้อ ณ audit 2026-11-12 รันออฟไลน์ (สาย AI 4 ชั้น, กฎซิงค์, rate limit, ความเป็นส่วนตัว, ตรรกะ retry, การจำแนก error, ลำดับความปลอดภัยของ cf:update, สิทธิ์และความสามารถของแอป Android + เลย์เอาต์จอ 360dp, ตัวตรวจใบรับรอง BigGo, คำสั่งตั้ง secret ต้องเป็นแบบ Pages, ด่านกัน deploy dist เก่าทับของใหม่, ตรวจฟอนต์ไทยบน production หลัง deploy ล็อกว่า binding Workers AI ต้องประกาศไว้ใน `wrangler.toml`, ทั้ง 2 รันไทม์ต้องใช้ตารางแผนก AI ชุดเดียวกัน, ด่าน shell Android แบบไม่ต้องมี JDK และรูป error ของผังอะไหล่แท้ที่ต้องเหมือนกันทั้งสองรันไทม์ + แยก HTTP 0 ของเครื่องตรวจจาก network 502 ของ API, การแนบ APK ตัวล่าสุดไปกับเว็บ + MIME และคำสั่งห้ามแคชของไฟล์นั้น + หน้ากลาง /apk.html ที่ตรวจชนิดไฟล์ก่อนเสนอปุ่มโหลด พร้อมเทสต์พฤติกรรม 6 เคสของหน้านั้น, หมวด 35 สายเสียง: การเลือกเสียงไทย/การหั่นท่อนอ่าน/ทางด่วนคำสั่งเสียง/เพดาน whisper 300KB + แคชผลถอดเสียง, หมวด 36 คลังความรู้ชิ้นส่วน: คำปากตลาด→ชิ้นที่ใช่/การบันทึกผังแท้กับความเข้าใจออนไลน์เป็นฐานออฟไลน์/กันคำกำกวมและคำสั่งโดนแย่งตอบ, หมวด 37 ผังชิ้นส่วนแยกชนิดเครื่องยนต์ 2 จังหวะ/4 จังหวะ/AT (รวมชิ้นที่รถชนิดนั้นไม่มี) + ข้อเท็จจริงที่แนบเข้าพรอมต์ออนไลน์ + ด่านตรวจผลจากตลาด + ลำดับแหล่งความจริง + ตัวแปลกลาง/Custom Terminology) |
| `scripts/mobile-ux-test.ts` | ชุดเทสต์ต้นแบบ UI/UX มือถือ 237 ข้อ ณ audit 2026-11-12 รันออฟไลน์ (กฎแถวคำถามด่วน + ปุ่มอนุมัติ ยืนยัน/ยกเลิก, จำนวนปุ่มตามชนิดงานจริง, กดแล้วคืนแถวเดิม, กันกดซ้ำ, เกณฑ์ปุ่ม ≥48px สำหรับมือเปียก, สั่นยืนยัน haptics, **กติกาฟอนต์ไทย/อังกฤษ 20 ข้อ** — โฮสต์เอง/ไม่มีฟอนต์ผี/ทุกสแตก mono+display มีฟอนต์ไทย/CSP `font-src 'self' data:`, หมวด Q ภาพอะไหล่ในคลัง: ย่อรูปก่อนเก็บ/เพดานต่อรูป/งบพื้นที่+ป้ายเตือน/การ์ดภาพ+ปุ่มดูภาพ≥48px/กล่องขยายปิดได้ 3 ทาง/ภาพไม่ขึ้นคลาวด์และไม่หายตอน merge, หมวด R การ์ดจอแคบจากรีวิวจอจริง: pill หัวโมดัลหักทั้งเม็ด/ปุ่มคุมเหลือไอคอน+aria-label/แถวแท็บสูงเท่ากัน/chip สรุปงาน clamp 60 ตัว/คำวินิจฉัยห้ามซ้ำหัวเรื่อง/มาสคอตซ่อนตอนโมดัลเต็มจอเปิด, หมวด S ช่องทางรับเงิน TrueMoney: QR ออฟไลน์บนสลิป+quiet zone/ปุ่มพับได้ในโมดัลบิล/ลิงก์แก้ได้ที่ตั้งค่า/เซฟในเครื่องไม่ขึ้นคลาวด์/เหตุผลไทยเมื่อเซฟพลาด, หมวด T Thai QR พร้อมเพย์ฝังยอด: แปลงเบอร์/เช็คซัม 13 หลัก/TLV+CRC16 ตามมาตรฐานไทย/fallback ทรูมันนี่/ไม่ฝังเลขใครเป็นค่าเริ่มต้น, หมวด U ดัชนีค่าแรงอิงรายได้: ตารางเงินเดือนราชการ append-only/ดัชนีคูณเฉพาะราคาแนะนำใหม่/บิลเก่าไม่ย้อนแก้/ปัด 5 บาท/ไม่อิงรายจ่าย, หมวด V ลำดับแชทกลับด้าน: ค่าเริ่มต้นท้ายขึ้นบน/auto-scroll ตามลำดับ/ปุ่มสลับ ≥48px/ห้าม mutate state, หมวด W พจนานุกรมร้าน ช่าง = AI: รหัสไบนารี 12 บิต append-only/ไทย-อังกฤษตรงคำ/กฎทอง 4 ข้อ/แตะไม่ต้องพิมพ์) |
| `src/lib/approvalQuickRow.ts` | ตรรกะแถวคำถามด่วน + ปุ่มอนุมัติ (pure function ใช้ร่วมกันทั้งกล่องข้อความมาสคอตและแชทเต็ม) |
| `docs/MOBILE_UX_GUIDELINE.md` | แนวทาง UI/UX มือถือของร้าน + **กติกาฟอนต์ 5 ข้อ** + คิวหน้าจอที่จะไล่ปรับตามแนวทางเดียวกัน |
| `docs/REPORT_ANDROID_FONTS.md` | รายงานตรวจฟอนต์ + สิทธิ์ Android และ shell ปัจจุบัน (versionCode 8): หลักฐาน build, สิทธิ์ที่ขอ/ไม่ขอ และคิวงานต่อ |
| `.github/workflows/build-apk.yml` | บิลด์ APK (Gradle + JDK21) แบบ manual ผ่าน workflow_dispatch; ไม่มี trigger push/PR อัตโนมัติ |
| `scripts/calendar-logic-test.ts` | ชุดเทสต์ปฏิทินนัดหมายงานซ่อม 91 ข้อ รันออฟไลน์ (เวลาไทย, ที่สำรอง localStorage, กฎ pending_confirmation, PII ไม่หลุด) |
| `src/services/appointmentService.ts` | คิวนัดหมายงานซ่อมในเครื่องร้าน (Dexie → localStorage สำรอง) — ทำขึ้นแทน Google Calendar |
| `functions/api/[[path]].ts` | จับ `/api/*` ที่ไม่มีอยู่จริง → ตอบ JSON 404 (กัน SPA fallback ส่ง HTML ให้ fetch) |
| `.dev.vars.example` | ตัวอย่างตัวแปรสำหรับเทสต์ในเครื่อง (คัดลอกเป็น `.dev.vars`) |
| `server.ts` | **ยังคงอยู่** สำหรับพัฒนาในเครื่องด้วย `npm run dev` (Express + Gemini + สาย AI สำรอง + ซิงค์ลงดิสก์ `data/cloud-sync.json`) |

---

## 12. คำสั่งทั้งหมด (ชีทสั้น)

```bash
# ครั้งแรก (ทำตามลำดับนี้ — สร้าง project ก่อนตั้งคีย์เสมอ)
npx wrangler login
npm ci                                       # หรือ npm install
npm run build
npx wrangler d1 create motorboy-db          # ร้านนี้ทำแล้ว (id commit ไว้ใน wrangler.toml) — ข้ามได้
npm run cf:d1:save -- <database_id>         # เฉพาะร้านที่ fork ไปใช้ฐานตัวเอง (เซฟลง .cf.local.json)
npm run cf:db:migrate:remote
npm run cf:deploy                            # สร้าง Pages project ให้เอง + รอ sync + retry เมื่อเจอ 8000007
npm run cf:secret:gemini                     # ถ้ามีคีย์ (ไม่มีก็ข้าม) — ถามแบบซ่อนตัวอักษร + ล้าง escape + ตรวจว่าเป็นคีย์ Gemini จริง
npm run cf:secret:gemini -- --dry-run        # ตรวจรูปแบบคีย์อย่างเดียว ไม่ส่งขึ้นคลาวด์
npm run cf:secret:list                       # ดูว่าตั้ง secret อะไรไว้บ้าง (ชื่อเท่านั้น)
npm run cf:deploy                            # อีกรอบเพื่อให้คีย์มีผล

# ครั้งถัดไป (อัปเดตโค้ดจาก repo แล้วปล่อยขึ้น production — คำสั่งเดียวจบ)
npm run cf:release                           # = cf:update --test --deploy: pull ปลอดภัย → เทสต์ 12 ชุด → build → deploy

# ครั้งถัดไป (อยากแยกจังหวะ / ไม่อยากรันเทสต์)
npm run cf:update                            # pull ปลอดภัย: เก็บ id → คืนไฟล์ → pull → npm ci ถ้าจำเป็น → build → ใส่ id กลับ
npm run cf:deploy

# ครั้งถัดไป (โค้ดเดิม แค่แก้ในเครื่องตัวเอง)
npm run build && npm run cf:deploy

# เรื่อง database_id ประจำเครื่อง
npm run cf:d1:save -- <database_id>          # บันทึกครั้งแรก
npm run cf:d1:show                           # ดูว่าเครื่องนี้มีอะไร
npm run cf:d1:apply                          # เขียนลง wrangler.toml ใหม่ (หลัง git checkout -- wrangler.toml)
D1_DATABASE_ID=<id> npm run cf:deploy        # ทางเลือก: ตั้งผ่าน env (ชนะ .cf.local.json) ใช้ใน CI ได้

# ตรวจสอบ
npm run cf:check                             # ตรวจความพร้อมอย่างเดียว ไม่ deploy
npm run test:bill                            # เทสต์ตรรกะบิล/ค่าแรง 229 ข้อ (ออฟไลน์)
npm run test:inventory                       # เทสต์ inventory sync/LWW/tombstone 21 ข้อ (ออฟไลน์)
npm run test:cf                              # เทสต์ Functions + PIN-protected Cloud Sync + scripts/deploy + AI/voice + knowledge base (ออฟไลน์)
npm run test:dept                            # เทสต์แผนก AI ของร้าน 88 ข้อ ณ audit 2026-11-12 (ออฟไลน์) — งานไหนให้ AI ตัวไหนตอบ
npm run test:cal                             # เทสต์ปฏิทินนัดหมายงานซ่อม 91 ข้อ (ออฟไลน์)
npm run test:ev                              # เทสต์งานรถไฟฟ้า/จักรยานไฟฟ้า 350W 197 ข้อ (ออฟไลน์)
npm run cf:ai:check                            # ตรวจสาย AI บน production จริง (Workers AI / คีย์ Gemini / แคสเคด) — ไทยล้วน
npm run cf:biggo:check                         # ตรวจใบรับรอง BigGo ว่าใช้ได้จริง (token → upload → ค้นด้วยรูป)
curl https://motorboy-shop.pages.dev/api/health

# เทสต์ในเครื่อง
npm run cf:dev                               # = wrangler pages dev dist --local
npm run cf:db:migrate:local

# สำรอง D1
npx wrangler d1 export motorboy-db --remote --output=backup.sql
```

---

## 13. โปรเจกต์นี้ "ไม่ผูกกับ Google Cloud แล้ว" (ทำความสะอาดเมื่อ 2026-11)

เดิม repo นี้ถูกสร้างจาก AI Studio จึงผูกกับโครงการ Google Cloud อัตโนมัติ (`celestial-cirrus-bdpgw`)
ผ่านไฟล์ `firebase-applet-config.json` — ซึ่งโครงการนั้นถูกลบ/หมดอายุไปแล้ว
ทำให้โค้ดฝั่ง Firebase/Firestore ทั้งหมดกลายเป็นของตาย (เรียกแล้วพังเงียบๆ กินเวลา boot และทำให้ `npm audit` เจอช่องโหว่จาก `@grpc/grpc-js`)

**ลบออกแล้วทั้งก้อน:**

| สิ่งที่ลบ | ทำไม |
|---|---|
| `firebase-applet-config.json` | ผูกกับโครงการ GCP ที่ถูกลบ — เป็นต้นตอของทุกอย่าง |
| `firebase-blueprint.json`, `firestore.rules` | schema/กฎของ Firestore ที่ไม่มีโครงการให้ใช้แล้ว |
| `src/lib/firebaseClient.ts`, `src/lib/firestoreSync.ts` | ไคลเอนต์ Firebase Auth + Firestore |
| `src/services/authService.ts`, `src/services/googleAuthService.ts` | ล็อกอิน Google + OAuth token (ตายตามโครงการ) |
| `src/components/auth/GoogleLoginAccessModal.tsx` | หน้าล็อกอิน/สิทธิ์เข้าถึง (นโยบายร้าน: ไม่ต้องล็อกอินอยู่แล้ว) |
| `src/components/{CalendarModal,GoogleContactsModal,GoogleDriveModal}.tsx` + `googleContactsService.ts` | ต้องใช้ token จาก Firebase Auth เท่านั้น |
| `firebase`, `firebase-admin` ใน `package.json` | ลดไปได้ **153 แพ็กเกจ** และช่องโหว่ high 2 ตัว (`@grpc/grpc-js`, `@fastify/busboy`) หายไป |
| โค้ด Firestore ใน `server.ts` | ตัว init, circuit breaker/cooldown 15 นาที, การเขียน-อ่าน `shop_sync_state`, ฟิลด์ใน `/api/health` |

**อะไรเปลี่ยนไปบ้างในแอป (ตรงๆ ไม่ซ่อน):**

- ไม่มีปุ่ม "เข้าสู่ระบบ Google" / แคปซูลบัญชีผู้ใช้ → เปลี่ยนเป็นป้าย "ช่างประจำเครื่อง" (กดแล้วเปิดหน้าต่างสำรองข้อมูล)
- เมนู "Google Contacts", "สิทธิ์เข้าถึง (Access)", "สำรองข้อมูล Drive" ออกจากแถบข้าง
  → เพิ่ม **"สำรองข้อมูลร้าน"** ซึ่งเปิดหน้าต่างสำรองข้อมูลในเครื่อง (สแนปช็อต/ย้อนคืน — ของจริงใช้งานได้)
- AI สั่ง `open_tool: backup/drive` → เปิดหน้าต่างสำรองข้อมูลในเครื่อง (ไม่ใช่ Drive)
- AI สั่ง `schedule_calendar` → เปิด **"ปฏิทินนัดหมายงานซ่อม"** ของร้านเอง (คิวงานเก็บในเครื่องร้าน — ดูหัวข้อ 14)
  AI เติมฟอร์มให้เท่านั้น ช่างตรวจข้อมูลแล้วกด "บันทึกคิว" เองเสมอ (ทุก action ยังเป็น pending_confirmation)
- หน้าต่างซิงค์: ปุ่มเดิมเขียนว่า "ล็อกอิน Google เพื่อซิงค์ข้ามเครื่อง" → เป็น **"ซิงค์ข้อมูลร้านเดี๋ยวนี้"**
  และเลิกแสดงอีเมลเจ้าของร้านที่ hardcode ไว้ (`sirisakkhacha@gmail.com`)
- AI Memory: adapter "Google Drive" แสดงสถานะ *ยังไม่พร้อมใช้ในเวอร์ชันนี้* — ยังบันทึกก้อนสำรองไว้ในเครื่องเสมอ
  และใช้ **Cloud Webhook (NAS/Server ร้าน)** แทนได้ทันที
- ถอดเสียงโน๊ต (`/api/voice-note/transcribe`) ยังใช้ Gemini ผ่าน `GEMINI_API_KEY`
  ซึ่งเป็นคนละอย่างกับโครงการ Firebase ที่ลบไป — **ไม่กระทบ**

**สิ่งที่เหมือนเดิมทุกอย่าง:** บิล/ค่าแรง, คลังอะไหล่, ฐานข้อมูลลูกค้า, ประวัติซ่อม, ผังอะไหล่แท้,
ตารางวาล์ว, วงจรสายไฟ, วิเคราะห์เสียง, มาสคอต, โทรคุยกับ AI, โหมดมือเลอะ, สแนปช็อต/ย้อนคืน,
องค์ความรู้กลาง (weekly hygiene) และการซิงค์ข้ามเครื่องผ่าน backend ของร้านเอง

## 14. ปฏิทินนัดหมายงานซ่อม (คิวงานในเครื่องร้าน — ทำขึ้นแทน Google Calendar)

พอถอน Firebase/Google ออก `CalendarModal` เดิมก็หายไปทั้งก้อน จึงทำเครื่องมือใหม่ที่ใช้ได้จริงโดยไม่ต้องมีบัญชีใดๆ:

| ไฟล์ | หน้าที่ |
|---|---|
| `src/lib/db.ts` (version 6) | ตาราง Dexie `repairAppointments` — index `id, date, time, customerName, status, kind, createdAt` |
| `src/services/appointmentService.ts` | CRUD + สถิติคิว + บริบทสำหรับ AI + ตัวแปลงวันที่ (`26/11/2569`, `26-11-2026` → `2026-11-26`) |
| `src/components/RepairCalendarModal.tsx` | หน้าต่างจด/แก้/ปิดคิว + ตัวกรอง (วันนี้ / คิวข้างหน้า / ทั้งหมด / ปิดแล้ว) |
| `scripts/calendar-logic-test.ts` | เทสต์ออฟไลน์ 91 ข้อ — `npm run test:cal` (อยู่ใน CI แล้ว) |

**ชนิดคิว:** รับรถเข้าอู่ (`drop_off`) · ส่งรถให้ลูกค้า (`pick_up`) · เช็คระยะ/บำรุงรักษา (`service`) ·
ซ่อมต่อ/รออะไหล่ (`follow_up`) · เคลมอะไหล่/รับประกัน (`warranty`) · นัดอื่น ๆ (`other`)

**สถานะ:** `scheduled` → `done` / `cancelled` — คิวที่เลยกำหนดแล้วยังไม่ปิดงานถูกนับเป็น "เลยนัด" ให้ช่างเห็นก่อนเสมอ
(มีปุ่มเลื่อนนัด +1/+7 วัน, ปิดงาน, ยกเลิก, เปิดคิวกลับมา, แก้ไข, ลบ และปุ่มโทรหาลูกค้า)

**หลักการที่ยึดไว้:**

- ทุกวัน/เวลาใช้ **Asia/Bangkok** (`Intl` + `timeZone`) — เครื่องตั้ง timezone อื่นก็ไม่เพี้ยน
- เก็บใน **IndexedDB ของเครื่องร้าน** (Dexie) และถ้าเปิดไม่ได้จะถอยไป `localStorage['motorboy:repair_appointments_v1']` อัตโนมัติ
  → ใช้ออฟไลน์ได้ ไม่มีโควต้า ไม่ต้องล็อกอิน (จำกัด 500 รายการล่าสุดในที่สำรอง)
- ชื่อ/เบอร์ลูกค้าในคิว **ไม่ถูกซิงค์ขึ้นคลาวด์** (server รับเฉพาะองค์ความรู้กลาง เคสอาการ และการแก้ไขอะไหล่)
- บริบทคิวที่ส่งให้ AI (`buildAppointmentContext`) **ตัดเบอร์โทรออก** โดยจงใจ
- AI เสนอนัดได้ผ่าน `schedule_calendar` และเปิดปฏิทินได้ผ่าน `open_tool: calendar|appointment|schedule`
  แต่ทุก action ยังเป็น `pending_confirmation` — ช่างต้องกดบันทึกคิวเอง

**AI ใช้คิวงานเป็น:** client แนบ `storeContext.appointments = { today, overdue, next7Days, upcoming[] }` ไปกับทุกข้อความ
ทั้งฝั่ง Express (`server.ts`) และ Pages Functions (`functions/api/chat.ts`) → ถาม "พรุ่งนี้มีคิวกี่คัน" ได้คำตอบจากข้อมูลจริง
และถ้า AI คลาวด์ล่มทั้งคู่ โหมดสำรองในเครื่องก็ยังเล่าคิวจากบริบทเดียวกันได้ (ไม่มีข้อมูล = บอกว่าไม่มี ไม่แต่งตัวเลข)

## 15. ถ้าอยากเสียบ Google Calendar/Contacts/Drive กลับคืน

> ถ้าอยากได้ Google Calendar/Contacts/Drive กลับมาจริงๆ ให้สร้างโครงการ Google Cloud ใหม่
> (OAuth consent screen + เปิด API ที่ต้องการ) แล้วค่อยเขียน adapter กลับเข้ามา —
> โครง `MemoryStorageAdapter` ใน `src/services/memoryAdapters.ts` ยังรองรับการเสียบ provider ใหม่ไว้เหมือนเดิม

## 16. เว็บแอป (PWA) — ติดตั้งเว็บเป็นแอป ไม่ต้องออก APK ใหม่

หลักการ: "แอป" ของร้านคือเว็บที่ https://motorboy-shop.pages.dev/ เอง — แก้โค้ดฝั่งเว็บแล้ว deploy จบ
ทุกคนได้เวอร์ชันใหม่ทันที **ไม่ต้องอัปเดทแอป** และไอคอนแอป = **โลโก้ AI Chat** ตัวเดียวกันทั้งเว็บและหน้าจอหลัก

**ติดตั้งบน Android (Chrome):** เปิดเว็บ → เมนู (⋮) → "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"
→ ไอคอนโลโก้ขึ้นหน้าจอ เปิดแล้วเป็นโหมด standalone (ไม่มีแถบที่อยู่ เหมือนแอปแท้)
**ติดตั้งบน iPhone (Safari):** ปุ่มแชร์ → "เพิ่มไปยังหน้าจอหน้าแรก" (apple-touch-icon เตรียมไว้ที่ `/icons/apple-touch-icon.png`)

**ทำไมได้เวอร์ชันใหม่เสมอ:**

- `public/sw.js` (service worker) ใช้ **network-first** กับหน้าเว็บ → deploy ใหม่เสร็จ ครั้งถัดไปที่เปิดแอปได้โค้ดใหม่ทันที
- แคชถาวรเฉพาะไฟล์ชื่อ hash (`/assets/*`) + ไอคอน — ชื่อไฟล์เปลี่ยนทุก build จึงไม่มีวันเก่าค้าง
- `/api/*` **ไม่เข้าแคชเด็ดขาด** — ข้อมูลสด rate limit และความเป็นส่วนตัวเหมือนเดิมทุกประการ
- ออฟไลน์: เปิดเปลือกแอปที่แคชไว้ได้ โหมดสำรองในเครื่องของแอปทำงานต่อตามปกติ
- `sw.js` ถูกกันไม่ให้ค้างแคชเบราว์เซอร์ (`public/_headers` บังคับ must-revalidate) ดังนั้นกลไกอัปเดทอัตโนมัติไม่ติดล็อกแคชเก่า

**ไฟล์ที่เกี่ยวข้อง:** `public/manifest.webmanifest` (ชื่อ/standalone/ไอคอน 192+512+maskable), `public/sw.js`,
`public/icons/*` (เจนจาก `public/logo.webp`), ลงทะเบียนใน `src/main.tsx` เฉพาะ build จริง, เกณฑ์ทั้งหมดล็อกด้วยเทสต์หัวข้อ 21

**Android WebView shell (`app/`)** เป็นทางเลือกเสริม; กล้อง/ไมค์ขอสิทธิ์ระดับ Android เฉพาะตอนผู้ใช้เริ่มฟีเจอร์นั้น —
ทางหลักคือ PWA · shell โหลดเว็บจาก URL อยู่แล้ว (`SHOP_WEB_URL` หรือพิมพ์ครั้งแรกรับค่า) จึงไม่ต้องออก APK ใหม่เมื่อเว็บเปลี่ยนเหมือนกัน

### สิทธิ์ไมค์/กล้อง/เสียงพูดในโหมดเว็บแอป (และแถบนำทางไม่ทับ UI)

- **ครั้งแรกที่ผู้ใช้เริ่มฟีเจอร์ไมค์/กล้อง** Chrome จะเด้งขอสิทธิ์เว็บไซต์เอง — APK จะขอ Android runtime permission แยกเป็นไมค์หรือกล้องตามฟีเจอร์ที่แตะ; ไม่มีป๊อปอัปตอนติดตั้ง/เปิดแอป และไม่ขอสิทธิ์อ่านคลังเมื่อเลือกไฟล์
  ถ้าเคยปฏิเสธ ให้เปิดใหม่ตามโหมด: เว็บแอปที่ติดตั้งไว้ → แตะค้างไอคอน → *ข้อมูลแอป → สิทธิ์* · แท็บ Chrome → ไอคอนล็อกซ้ายช่องที่อยู่ → *การตั้งค่าเว็บไซต์* ·
  APK → *ตั้งค่า Android → แอป → MotorBoy → สิทธิ์*
- ข้อความปฏิเสธสิทธิ์ทุกจุด (อัดเสียงวิเคราะห์เครื่องยนต์, กล้องวินิจฉัยภาคสนาม, โน๊ตเสียง, วอล์คกี้-talkie)
  เป็น**ภาษาไทยบอกทางเปิดสิทธิ์ครบทุกโหมด** ผ่านตัวกลาง `src/lib/devicePermissions.ts` (ล็อกด้วยเทสต์หัวข้อ 22)
- **แถบนำทาง/gesture bar/รอยบากไม่ทับ UI:** `index.html` ตั้ง `viewport-fit=cover` และ `#root` เว้น padding ตาม
  `env(safe-area-inset-*)` ทั้งสี่ด้าน — โหมด standalone และ WebView edge-to-edge จึงไม่มีปุ่มแชท/แถบล่างจมใต้แถบนำทาง
  (เบราว์เซอร์ปกติค่า inset = 0 ไม่เห็นความต่าง)
- สิทธิ์อื่น: ตำแหน่งที่ตั้ง `geolocation=()` ปิดถาวรตามนโยบายความเป็นส่วนตัว · คลิปบอร์ด/อัปโหลดไฟล์ใช้ได้ปกติใน PWA

## 17. สร้าง APK ด้วย workflow แบบ manual (GitHub Actions)

shell Android (`app/` = WebView เปิดเว็บร้าน) มี workflow สำหรับบิลด์ APK เมื่อผู้ใช้สั่ง; ไม่แก้ trigger policy ในรอบเอกสารนี้:

- **ทริกเกอร์:** `.github/workflows/build-apk.yml` เป็น `workflow_dispatch` เท่านั้น — ไม่มี auto-build เมื่อ push เข้า `main` หรือเปิด/อัปเดต PR. ไปที่ Actions → *Build Android APK* → Run workflow เมื่อต้องการ artifact
  workflow นี้ manual-only ไม่มี paths filter หรือ auto-build เมื่อแก้โค้ด Android; shell โหลดเว็บจาก URL จึงไม่ต้องออก APK ใหม่เมื่อแก้เว็บ
  ลบ `android-ci.yml` ซึ่งเป็นเวิร์กโฟลว์ Android ซ้ำซ้อน (พังทุกครั้งที่ step ติดตั้ง SDK · รันทุก PR โดยไม่กรอง path · ไม่อัปโหลด artifact) ทิ้งแล้ว และล็อกด้วยเทสต์ว่าห้ามกลับมาซ้ำอีก
- **สิ่งที่รัน:** JDK 21 → Android SDK ที่ติดมากับ runner ubuntu-latest (license รับไว้แล้ว) → Gradle 8.11.1 → `gradle :app:assembleDebug`
  โดยฝัง `SHOP_WEB_URL=https://motorboy-shop.pages.dev/` ลง buildConfig → เปิดแอปแล้วเข้าร้านทันที
- **ผลลัพธ์:** artifact **motorboy-shell-debug-apk** (`app-debug.apk`) เก็บ 7 วัน — โหลดจากแท็บ Artifacts ของ run
  แล้ว sideload ได้เลย (debug build เซ็นอัตโนมัติ) · ขึ้นข้อความสรุปวิธีติดตั้งไว้ใน job summary
- **เวอร์ชัน:** `versionCode 8 / 8.0-microphone-origin-lock` — bump ทุกครั้งที่แตะโค้ด Android เพื่อให้เครื่องร้านรู้ว่าต้องอัปเดท

### 17.1 โหลด APK จากมือถือโดยไม่ต้องแตะ GitHub (ลิงก์เดียวจบ)

> **repo นี้เป็น private** — ลิงก์ artifact และ Release ของ GitHub จึง **ต้องล็อกอิน GitHub ก่อนกดโหลดเสมอ**
> ซึ่งไม่สะดวกตอนอยู่หน้างานลูกค้า จึงให้ CI **แนบ APK ตัวล่าสุดไปกับตัวเว็บที่ deploy** ด้วย:

**ลิงก์หลัก (ส่งให้ช่างได้เลย): https://motorboy-shop.pages.dev/apk.html**
→ ไฟล์นี้อยู่ใน repo จึงมีบน production **เสมอ** กดเข้าไปจะตรวจให้ก่อนว่ารอบ deploy ล่าสุดแนบ APK มาจริงไหม
แล้วค่อยโชว์ปุ่ม "⬇️ ดาวน์โหลด APK" (พร้อมขนาดไฟล์และเวลาที่บิลด์) — ถ้ายังไม่มีจะบอกเหตุผล + ทางออกให้ตรง ๆ
ไม่ใช่ให้ช่างโหลดไฟล์ HTML ชื่อ `.apk` ไปติดตั้งแล้วพังแบบงง ๆ (กฎใน `_redirects` ส่ง `/index.html` กลับมาแทนเมื่อไม่เจอไฟล์จริง)

ลิงก์ตรงตัวไฟล์ (ข้ามหน้ากลาง): **https://motorboy-shop.pages.dev/motorboy.apk**

- เปิดในมือถือ → ดาวน์โหลด → แตะไฟล์เพื่อติดตั้ง (ทับของเดิมได้เลยเพราะเซ็นด้วยคีย์ debug ตัวเดิม)
- `public/sw.js` (v3) กันไม่ให้ service worker แคชไฟล์ `.apk` — ไม่งั้นช่างจะได้ตัวเก่าค้างไปติดตั้ง
- งาน `deploy-pages.yml` ไม่ได้สั่ง build APK เอง: จะใช้ artifact จาก manual build ของ commit ที่กำลัง deploy ถ้ามีและผ่าน; ถ้าไม่มี/ไม่ผ่าน จะถอยไป artifact ล่าสุดที่ผ่านบน `main` และหากยังไม่มีจึงใช้รอบล่าสุดที่ผ่านจาก branch อื่น พร้อมบอก branch/commit ใน job summary. หากต้องการให้ APK ตรงกับ commit ที่ deploy ให้สั่ง `Build Android APK` ด้วยมือบน commit นั้นก่อน → workflow คัดลอกเข้า `dist/motorboy.apk` → **ไฟล์ไบนารีไม่ถูกคอมมิตเข้า repo** (เทสต์หมวด 34 ล็อกไว้)
- ขั้นแนบ APK **ห้ามทำให้ deploy พังเด็ดขาด**: หา APK ไม่เจอก็ deploy เว็บต่อตามปกติ และขั้นนี้จบด้วย `exit 0` เสมอ
- หัวไฟล์ (`public/_headers`) ตั้ง **เฉพาะ `Cache-Control: max-age=0, must-revalidate`** ให้ `/apk.html`, `/apk-check.js`
  และ `/motorboy.apk` — ช่างจึงไม่โหลดตัวเก่าค้างไปติดตั้ง
  ส่วน `Content-Type` ไม่ต้องตั้งเอง: wrangler ใส่ชนิดไฟล์จากนามสกุลให้ตอนอัปโหลด
  (ตาราง MIME ของ wrangler มี `"application/vnd.android.package-archive": ["apk"]`) มือถือจึงเห็นเป็นไฟล์ติดตั้งของ Android อยู่แล้ว
  และชื่อไฟล์ตอนเซฟตั้งผ่าน `download="motorboy-shop.apk"` ในหน้า `/apk.html` ได้
  **ไม่ตั้งหัวแปลก ๆ เพิ่มใน `_headers`** เพราะ Cloudflare ตรวจหัวฝั่งเซิร์ฟเวอร์ตอน deploy และตรวจเองในเครื่องก่อนไม่ได้ — ถ้าไม่รองรับคือ deploy พังทั้งรอบ
- สคริปต์ของหน้า `/apk.html` ต้องเป็นไฟล์นอก (`/apk-check.js`) เสมอ — CSP ของร้านตั้ง `script-src 'self'`
  (inline script โดนบล็อกเงียบ ๆ → หน้าจะค้างที่ "กำลังตรวจ…" และไม่โชว์ปุ่มโหลด) เทสต์หมวด 34b ล็อกไว้แล้ว
- **วิธีที่หน้า `/apk.html` ตัดสินว่าไฟล์ที่มีเป็น APK จริง** — ไม่เชื่อ `content-type` ตัวเดียว เพราะเซิร์ฟเวอร์บางตัวส่งค่าว่างมา
  (เจอจริงตอน dev: Vite ตอบ `Content-Type:` ว่างเปล่าให้ `.apk` → ถ้าเชื่อแบบตรงตัวจะฟ้อง "ยังไม่มีไฟล์" ทั้งที่โหลดได้ = เตือนมั่วขวางทางช่าง):
  1. `content-type` เป็น `text/html` → ไม่ใช่แน่นอน (โดน SPA fallback ส่ง `index.html` มา) → แจ้งยังไม่มี + ทางออก
  2. `content-length` ≥ 200 KB และไม่ใช่ HTML → APK จริง (หน้าเว็บ/JSON error เล็กกว่านี้มาก) → โชว์ปุ่มโหลดพร้อมขนาดและเวลาไฟล์
  3. ยังไม่ชัด → `GET` 4 ไบต์แรกแบบ `Range` แล้วดู magic ของ ZIP (`PK`) เพราะ APK คือไฟล์ ZIP ชนิดหนึ่ง
  ทั้ง 3 ชั้น + เคส 404 มีเทสต์พฤติกรรมรองรับ (รันสคริปต์จริงใน `node:vm` กับ `document`/`fetch` ปลอม — หมวด 34b)
- ลิงก์จะมีไฟล์จริง **หลัง deploy รอบแรกที่มี `CLOUDFLARE_API_TOKEN` แล้ว** (ขั้นนี้ทำงานต่อจากขั้น build)

### 17.2 อยาก redeploy ด้วยมือ (ไม่ต้องแก้โค้ด ไม่ต้อง push)

| ทาง | ทำอย่างไร |
| --- | --- |
| **ผ่าน GitHub (ไม่ต้องมีเครื่อง)** | แท็บ **Actions** → เวิร์กโฟลว์ *"Deploy to Cloudflare Pages (push เข้า main)"* → **Run workflow** → branch `main` → Run (เปิด `workflow_dispatch` ไว้แล้ว) |
| **ผ่านเครื่องร้าน** | `npm run cf:release` (release tests 12 ชุด → build → preflight/direct upload) หรือ `npm run build` แล้ว `npm run cf:deploy` สำหรับ direct upload หลังผ่าน preflight |
| **อัตโนมัติ** | push เข้า `main` → `deploy-pages.yml` ทำงานเมื่อมี `CLOUDFLARE_API_TOKEN`; manual dispatch ก็ต้องเลือก `main` |

เส้นทางเหล่านี้ไม่เหมือนกัน: GitHub Actions รัน regression suite, lint, build, migration D1, deploy และ health check; `cf:release` รัน release tests 12 ชุดและ build ก่อน deploy แต่ไม่ใช่ workflow/migration เดียวกัน; `cf:deploy` ตรวจ deploy-readiness แล้วอัปโหลด `dist/` โดยตรง แต่ไม่รัน release test suite หรือ migration D1 เอง

> ยังไม่มี `CLOUDFLARE_API_TOKEN` ใน GitHub secrets = เวิร์กโฟลว์จะ **ข้ามอย่างสุภาพ** (job เขียว แต่ไม่ deploy)
> และพิมพ์บอกไว้ใน log ว่าต้องทำอะไร — ไม่แดงมั่วให้ตกใจ

### 17.3 ตั้ง secret ครั้งเดียวจบ (ทำจากมือถือก็ได้ ไม่ต้องมีเครื่อง dev)

สองค่านี้ทำให้ **push เข้า `main` = เว็บขึ้นเองอัตโนมัติ** และทำให้ปุ่ม *Run workflow* deploy ได้จริง:

1. สร้างโทเคนฝั่ง Cloudflare: `dash.cloudflare.com` → ไอคอนโปรไฟล์มุมขวาบน → **API Tokens** → **Create Token**
   → เลือก **Custom token** แล้วตั้งสิทธิ์ 3 บรรทัด (Account ทั้งหมด = บัญชีของร้าน):
   - Account · **Pages** · Edit
   - Account · **D1** · Edit  ← จำเป็น เพราะเวิร์กโฟลว์รัน migration ให้เองก่อน deploy
   - Account · **Account Settings** · Read
   → **Continue to summary** → **Create Token** → คัดลอกโทเคน (โชว์ครั้งเดียว)
2. ฝั่ง GitHub: `github.com/sirisakboy/motorboy-shop` → **Settings** → **Secrets and variables** → **Actions**
   → **New repository secret** → เพิ่ม 2 ตัว:

   | ชื่อ secret (พิมพ์ให้ตรง) | ค่า |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | โทเคนจากข้อ 1 |
   | `CLOUDFLARE_ACCOUNT_ID` | `866cd87cf2afc77d8789e9be1f58030e` (id บัญชีร้าน — ไม่ใช่ความลับ เห็นได้จาก URL แดชบอร์ด) |

   (ทางเลือกถ้าอยู่หน้าเครื่องร้าน: `npm run cf:ci:setup` ถามสองค่านี้แล้วตั้งให้เอง)
3. กลับแท็บ **Actions** → *Deploy to Cloudflare Pages (push เข้า main)* → **Run workflow** → `main` → Run
   → รอ job เขียว แล้วเปิด https://motorboy-shop.pages.dev/api/health กับ **/apk.html** ตรวจ

> โทเคนนี้แก้ได้/ถอนได้ตลอดเวลาในหน้า API Tokens — ถ้าหลุด ให้ **Roll** (หมุน) ทิ้งแล้วใส่ค่าใหม่ใน GitHub secret

### 17.4 ถ้าอยาก redeploy "จากฝั่ง Cloudflare ล้วน ๆ" (ไม่แตะ GitHub เลย)

- **ห้ามใส่ `[build] command` ใน `wrangler.toml` เด็ดขาด** — Pages project ไม่รับคีย์นี้ wrangler ปฏิเสธ config ทั้งไฟล์ทันที:
  ```
  ✘ [ERROR] Running configuration file validation for Pages:
      - Configuration file for Pages projects does not support "build"
  ```
  เคยใส่จริง (หวังให้ทางแดชบอร์ด build เองได้) → **ขั้น deploy พังทั้งรอบ** ทั้งที่ checkout/npm ci/lint/เทสต์/build/migrate D1
  ผ่านหมด (deploy run `46362700835` บน `main@1040e47` — production ยังเป็นตัวเก่าเพราะรอบนั้นไม่ได้อัปโหลดอะไรเลย)
  ตอนนี้มีด่าน 2 ชั้นกันพลาดซ้ำ: `npm run cf:check` (รวมอยู่ใน `cf:deploy`/`cf:release`) + เทสต์ cf หมวด 34b
  และขั้น deploy ใน CI จะแปล error ของ wrangler เป็นคำบอกภาษาไทยใน annotation ให้อ่านได้จากหน้า run
- อยากให้ทาง **Git integration ในแดชบอร์ด** build เอง → ต้องไปตั้งในแดชบอร์ดเท่านั้น (ค่าพวกนี้ไม่ได้อยู่ใน repo):
  `Workers & Pages` → `motorboy-shop` → **Settings** → **Builds & deployments**
  · Build command = `npm run build` · Build output directory = `dist` · Node version = `22` (ตรงกับ `.nvmrc`)
  (ทางนี้เคยขึ้น 🚫 *Build failed* ทุก push — check "Cloudflare Pages" แดงคา PR ทุกใบ)
- ย้อนกลับไป deploy เก่าที่รู้ว่าดี: แดชบอร์ด → **Deployments** → เลือก deployment → เมนู **⋯** → *Rollback / Promote to production*
  → production กลับเป็นของรอบนั้นทันที ไม่ต้อง build ไม่ต้อง push
- **บันทึกสถานะที่ระบุวันที่ 2026-11-30 (ยังไม่ยืนยัน ณ audit 2026-11-12):** เนื้อหาเดิมกล่าวถึง check "Cloudflare Pages" และการตั้ง Git integration แต่ลงวันที่หลังวัน audit จึงไม่ใช่หลักฐานว่า Dashboard ปัจจุบันเปิด Git integration หรือมีสองทาง deploy. ให้ตรวจสถานะใน Cloudflare Dashboard ก่อนดำเนินการ; ข้อเท็จจริงที่ตรวจได้จาก repo คือ `deploy-pages.yml` ใช้ GitHub Actions + Wrangler direct upload
- **ข้อควรระวังหากตั้งใจใช้ Git integration:** การ build/deploy จาก Dashboard ไม่ได้แนบ APK และไม่ได้รัน gates/migration ของ `deploy-pages.yml`; หากใช้พร้อม Actions การ deploy ทีหลังอาจเขียนทับ `/motorboy.apk`. GitHub Actions เป็นเส้นทางแนะนำ แต่ตรวจ Dashboard ก่อนเปลี่ยน/ปิด Git integration และให้เหลือ production deploy path เพียงทางเดียว
- Gradle root ครบชุดใน repo: `settings.gradle.kts`, `build.gradle.kts`, `gradle/libs.versions.toml`
  (คู่เวอร์ชันล็อกที่เดียวในแคตตาล็อก: AGP 8.8.2 + Kotlin 2.1.10 จับคู่ Gradle 8.11.1 ในเวิร์กโฟลว์) · สัญญาทั้งหมดล็อกด้วยเทสต์หัวข้อ 23

> หลักการใช้จริง: PWA คือทางหลัก (อัปเดทเองทุก deploy) — APK มีไว้สำหรับเครื่องที่ต้องการ
> runtime permission ระดับแอปหรือทางลัดบนหน้าจอ; ไมค์/กล้องจะถามเฉพาะตอนใช้ฟีเจอร์นั้น. APK build เป็น manual-only; workflow deploy เว็บแนบ artifact ล่าสุดที่ผ่านเมื่อหาได้
