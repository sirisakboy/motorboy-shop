# MotorBoy - บอย อะไหล่ยนต์ (PRO AI)

ผู้ช่วย AI เฉพาะทางสำหรับช่างซ่อมรถจักรยานยนต์ **และจักรยานไฟฟ้า (E-Bike) รุ่นทั่วไป 350W** วิเคราะห์อาการเสีย ถอดรหัสไฟเครื่องยนต์กระพริบ PGM-FI / Y-MJET, สเปกแรงขันน็อต (Torque), ระยะตั้งวาล์ว, ค่ามาตรฐานระบบไฟ 48V ของรถไฟฟ้า, ฐานข้อมูลลูกค้า, ระบบคลังอะไหล่ และระบบออกบิล/ใบเสร็จ

## Features
- **RCMB AI ผู้ช่วยช่าง**: แชทและวิเคราะห์ภาพ pin ไปที่ Gemini Helium (`gemini-helium`) รุ่นเดียว; ไม่มี auto model selector หรือ Gemini 3.x alternate — เมื่อ Gemini ใช้ไม่ได้จะ fallback เป็น Local-0.1 ทั้ง Cloudflare/Express. ใช้ server-side key และตั้ง thinking level ตามงานโดยไม่ส่ง deprecated sampling parameters. ไม่รับหรือเก็บ Gemini key ใน browser/localStorage. Workers AI ใช้เฉพาะ Whisper speech-to-text route แยก (Notebook/Android) บน Cloudflare; เมื่อไม่มี binding/ถอดเสียงไม่สำเร็จให้พิมพ์แทน. โควต้า Free tier และข้อจำกัดราย project: [docs/AI_MODEL_ALLOCATION.md](docs/AI_MODEL_ALLOCATION.md)
- **สเปก & ถอดรหัส FI โค้ด**: ค้นหารหัสไฟเครื่องยนต์กระพริบ, ตารางแรงขันน็อต (Torque Spec), ระยะตั้งวาล์ว และการอ่านสภาพสีหัวเทียน
- **คู่มือช่าง (Knowledge Base)**: ขั้นตอนการวิเคราะห์ระบบไฟชาร์จ, แก้ปัญหารถสายพาน CVT ออกตัวสั่น, การวัดแรงดันปั๊มติ๊ก, และระบบหม้อน้ำ Overheat
- **ฐานข้อมูลลูกค้า & ประวัติซ่อม**: จัดการรายชื่อลูกค้า ทะเบียนรถ และบันทึกประวัติการซ่อมพร้อมรายการอะไหล่และค่าแรง (Local Room Database)
- **คลังอะไหล่ (Inventory Tracker)**: จัดการสต็อกอะไหล่ แจ้งเตือนสินค้าใกล้หมด ปรับจำนวนสต็อกรวดเร็ว
  + **ภาพอะไหล่**: ถ่าย/เลือกรูปติดรายการได้ในเมนูแก้ไขของแต่ละชิ้น ระบบย่อให้เองก่อนเก็บ (≤640px ≈150KB/รูป)
    การ์ดในหน้าคลังโชว์ภาพพร้อมปุ่ม **ดูภาพ** (ขยายเต็มจอ ปิดได้ 3 ทาง) และ **เพิ่มภาพ** สำหรับรายการที่ยังไม่มี
    ภาพเก็บในเครื่องร้านเท่านั้น (ไม่เข้า snapshot/ไม่ขึ้นคลาวด์) และเกินงบพื้นที่เมื่อไหร่จะเตือนตรง ๆ ไม่บันทึกพลาดเงียบ ๆ
- **ออกบิล / ใบเสร็จด่วน (Quick Invoice)**: คำนวณค่าอะไหล่และค่าแรง สรุปยอดรวมสุทธิ พร้อมฟังก์ชันคัดลอกและแชร์บิล
- **เครื่องมือสื่อช่าง**: บันทึก/เล่นเสียงเครื่องยนต์ในเครื่องแล้วให้ช่างพิมพ์คำบรรยาย (แชทไม่วิเคราะห์ไฟล์เสียง); Part Visual Inspector ใช้ Gemini Vision ผ่าน server-side chat route เมื่อมี key และ Local-0.1 จะแจ้งตรง ๆ หากไม่ได้วิเคราะห์ภาพ
- **ตัวเลือกอะไหล่ในแชท (BigGo)**: 1 รายการอะไหล่ = ไม่เกิน 4 ร้าน/ตัวเลือก พร้อมรูปจริง เปิดทีละรายการ กดเลือกแล้วเข้าบิลทันที — ดู **[docs/PARTS_PICKER_FICHE.md](docs/PARTS_PICKER_FICHE.md)**
- **ผังอะไหล่แท้ OEM (suparat.net)**: รุ่นรถ → รุ่นย่อย/ปี → หน้าผัง → เปิดผัง 1 หน้า (ภาพ + พิกัดจิ้มเลือกเบอร์) → ค้นราคาแท้
  ถ้าต้นทางพัง แอปและ `npm run cf:fiche:check` จะบอกตรง ๆ ว่าพังขั้นไหน เพราะอะไร และต้องแก้อะไร (ไม่พังเงียบอีกต่อไป)
- **คลังความรู้ชิ้นส่วน (คำไหน = ชิ้นไหน)**: คำปากตลาดของช่าง → ชิ้นที่ใช่ + ระบบ/หน้าที่ + คำค้นที่ได้ผล + เตือนจุดที่คนสับสนบ่อย
  (เช่น โซ่ราวลิ้น ≠ โซ่ขับ) โดย **ไม่แปะพรอมต์สอนโมเดล** — ความรู้มาจากผังอะไหล่แท้ที่ช่างเปิดดู + สิ่งที่โหมดออนไลน์เข้าใจแล้วบันทึกไว้เป็นฐานออฟไลน์
  มี **ผังจริงออฟไลน์แยกชนิดเครื่องยนต์ 2 จังหวะ / 4 จังหวะ / AT** บอกด้วยว่ารถชนิดไหน "ไม่มี" ชิ้นไหน (กันเบิกผิดรุ่น)
  และเป็น **ตัวแปลกลาง** (คำตลาด/คำถิ่น → คำมาตรฐานร้าน → อังกฤษ) ส่งออกเป็น Custom Terminology ของ AWS Translate ได้เมื่อพร้อม
  โหมดออนไลน์ต้องเรียนจากออฟไลน์: ข้อเท็จจริงของร้านถูกแนบเข้าพรอมต์ และผลจากตลาดที่ขัดกับคลังโดนด่านตรวจ (ตัด/เตือน + บันทึกข้อขัดแย้งให้ช่างตัดสิน)
  ดู **[docs/PARTS_KNOWLEDGE.md](docs/PARTS_KNOWLEDGE.md)**
- **งานจักรยานไฟฟ้า / รถไฟฟ้า (E-Bike 350W)**: คู่มือซ่อมในแอป (สเปก 36V/48V/60-72V, ลำดับวินิจฉัย 6 อาการหลัก, แรงขัน, ตารางเช็คระยะ EV, รหัสสีสายไฟ, โค้ดบนจอ) + ข้อห้ามความปลอดภัยงานไฟ/แบตลิเธียม + อะไหล่-ค่าแรงกลุ่ม `ebike` ในบิล — AI ห้ามตอบสเปกวาล์ว/หัวเทียนใส่รถที่ไม่มีเครื่องยนต์ ดูรายละเอียดที่ **[docs/EV_EBIKE_SUPPORT.md](docs/EV_EBIKE_SUPPORT.md)**
- **Night Shift / High Contrast Theme**: ธีมมืดสไตล์การแข่งรถ และโหมดถนอมสายตา

## ลิงก์สำคัญของร้าน (กดจากมือถือได้เลย)

| ของ | ลิงก์ |
| --- | --- |
| เว็บร้าน (production) | https://motorboy-shop.pages.dev/ |
| **โหลดแอปร้าน (APK)** | **https://motorboy-shop.pages.dev/apk.html** — ตรวจให้ก่อนว่ารอบ deploy ล่าสุดแนบไฟล์มาจริง แล้วค่อยโชว์ปุ่มโหลด (ไม่ต้องล็อกอิน GitHub) |
| ตรวจสุขภาพระบบ + ชั้น AI ที่พร้อม | https://motorboy-shop.pages.dev/api/health |
| deploy ใหม่โดยไม่แตะ Git | GitHub → Actions → *Deploy to Cloudflare Pages (push เข้า main)* → **Run workflow** (ตั้ง secret ครั้งเดียวตาม docs/DEPLOY_CLOUDFLARE.md §17.3) |

## รันในเครื่อง (พัฒนา)

```bash
npm ci
npm run dev          # Express + เว็บ ที่ http://localhost:3000 (PORT=... เปลี่ยนพอร์ตได้)
npm run lint         # ตรวจ type ทั้ง src/, server.ts และ functions/
npm run test:bill    # ชุดทดสอบตรรกะบิล/ค่าแรง (ต้องผ่านครบ)
npm run test:inventory # เทสต์ merge สต็อกข้ามอุปกรณ์และ tombstones
npm run test:cf        # เทสต์ Cloudflare Functions ออฟไลน์ (สาย AI + PIN/D1 sync + ด่าน deploy + Android + เสียง + คลังความรู้)
npm run test:dept    # เทสต์แผนกและ routing ตาม capability จริง (Gemini server key → Local-0.1; Whisper แยกจาก chat)
npm run cf:ai:check  # อ่านสถานะ chat/Whisper binding จาก health endpoints (ไม่ทดสอบโมเดลจริง)
npm run cf:fiche:check  # ตรวจ "ผังอะไหล่แท้ OEM" ทั้งสายกับเซิร์ฟเวอร์จริง (พังขั้นไหน เพราะอะไร แก้ยังไง)
npm run android:check   # ด่าน shell Android แบบไม่ต้องมี JDK (จับบั๊กที่เคยทำ CI บิลด์ APK พังทั้งรอบ)
npm run test:cal     # เทสต์ปฏิทินนัดหมายงานซ่อม (คิวงานในเครื่องร้าน)
npm run test:ev      # เทสต์งานรถไฟฟ้า/จักรยานไฟฟ้า 350W (กันตอบสเปกเครื่องยนต์ใส่รถ EV)
npm run test:ai-config # ตรวจ migration ของค่า config เดิมและ Settings ที่ไม่มีช่อง credential
npm run test:biggo   # เทสต์สาย BigGo Open API 133 ข้อ (ค้นด้วยรูป · โทเคน · แคช · secret ไม่หลุด · ตัวเลือกอะไหล่ทีละรายการในแชท)
npm run test:ux      # เทสต์ต้นแบบ UI/UX มือถือ (ปุ่มอนุมัติกินช่องคำถามด่วน · ปุ่มใหญ่พอสำหรับมือเปียก)
npm run build        # ได้ dist/ สำหรับ deploy
```

## Deploy ขึ้น Cloudflare (โครงสร้างพื้นฐานเริ่มใช้ฟรี · แอปไม่มีบัญชีผู้ใช้)

เว็บ + API + ฐานข้อมูลซิงค์ใช้ Cloudflare **Pages**, **Pages Functions** และ **D1**. Chat/vision เรียก Google Gemini ด้วย server-side API key แยกต่างหาก; โมเดลที่เลือกมี token pricing ฟรีใน Google AI Studio Free tier แต่ rate limits เป็นราย project/model และ project ที่เปิด billing อาจมีค่าใช้จ่าย. Local-0.1 fallback ทำงานในเครื่องโดยไม่ใช้ key. Whisper speech-to-text สำหรับ Notebook และ Android live speech input ใช้ Workers AI binding แยก; Free allocation 10,000 Neurons/วันเป็นก้อนรวม Cloudflare Workers AI ใน account.

### แผนก AI — งานไหนให้ตัวที่เก่งจริงทำ

แชทหลักมี allowlist ตายตัว: **Gemini Helium (`gemini-helium`) → Local-0.1 เมื่อ Helium ใช้ไม่ได้** ทั้ง chat และ vision บน Cloudflare Pages และ Express — ไม่มีการ retry ไป Gemini รุ่นอื่น. แผนกที่กำหนดไว้จะถามข้อมูลจริงในเครื่องก่อนเมื่อ grounded ได้; ไม่รับ provider/model override หรือ API credential จาก client. `/api/public-ai/status` เป็น diagnostics-only; `/api/ai/check` เป็น opt-in probe ที่เรียก Gemini Helium จริงด้วย prompt สั้นและใช้โควต้าเล็กน้อย. รายละเอียด Free tier และข้อจำกัดที่ app วัดไม่ได้: [docs/AI_MODEL_ALLOCATION.md](docs/AI_MODEL_ALLOCATION.md)

| แผนก | งาน | เส้นทางแชท (ทั้ง Cloudflare และ Express) |
|---|---|---|
| 🧾 บัญชี | ออกบิล/ปิดงาน/ตัดสต็อก | ถามข้อมูลจริงในเครื่องก่อนเมื่อ grounding ได้ → Gemini เมื่อมี server key → Local-0.1 |
| 💰 ประเมินราคา | "ซ่อมประมาณเท่าไหร่" | ราคาจากข้อมูลจริงในเครื่องก่อนเมื่อ grounding ได้ → Gemini เมื่อมี server key → Local-0.1 |
| ⚡ รถไฟฟ้า | EV/จักรยานไฟฟ้า 350W | Gemini เมื่อมี server key → Local-0.1 พร้อมคู่มือและกฎความปลอดภัย EV ในเครื่อง |
| 📷 ตาช่าง | ถ่ายรูปอะไหล่/เฟรมคลิป | Gemini Vision เมื่อมี server key; หากใช้ไม่ได้ Local-0.1 จะบอกตรง ๆ ว่ายังวิเคราะห์สื่อไม่ได้ |
| 🎙️ หูช่าง | ถอดเสียง Notebook และ Android live speech input | **route แยก**: Workers AI Whisper บน Cloudflare; Express/เมื่อไม่พร้อมให้พิมพ์แทน |
| 🏪 เรื่องร้าน | คิวงาน/สต็อก/ซิงค์/วันเวลา | ตอบจากข้อมูลจริงในเครื่องก่อนเมื่อ grounding ได้ → Gemini เมื่อมี server key → Local-0.1 |
| 💬 ช่างคุย | อาการเสีย/ศัพท์ช่าง/ทั่วไป | Gemini เมื่อมี server key → Local-0.1 |

ใต้ฟองแชทมีชิปบอกว่า **แผนกไหนตอบ** · ดูตารางและเหตุผลฉบับเต็มที่ [docs/AI_DEPARTMENTS.md](docs/AI_DEPARTMENTS.md)

### Chat cascade — ไม่มีวันเงียบ

Cloudflare และ Express ใช้ Gemini Helium (`gemini-helium`) สำหรับ chat/vision เมื่อ `GEMINI_API_KEY` ตั้งไว้ฝั่งเซิร์ฟเวอร์; เรียก Helium เพียงครั้งเดียวและไปที่ **น้องบอยออฟไลน์ Local-0.1** เมื่อไม่มี key, Helium ใช้ไม่ได้ หรือหมดเวลา. Browser ไม่ส่ง key และ client เลือก provider/model ไม่ได้. Workers AI ไม่อยู่ใน chat/vision cascade; ใช้เฉพาะ Whisper speech-to-text route แยกที่ Notebook และ Android live speech input เรียกใช้.
ทุกคำตอบมี `meta` ระบุผู้ตอบจริงและ model ที่ตอบจริง; Local-0.1 จะแจ้งเมื่อสื่อที่แนบยังไม่ได้วิเคราะห์. ดู readiness ด้วย `npm run cf:ai:check` และ regression tests ด้วย `npm run test:cf`, `npm run test:dept`, `npm run test:express`, `npm run test:gemini-api`

### Whisper speech-to-text และการตั้งค่า AI

ไม่มีช่องใส่ API key ในแอป. สำหรับ Express ในเครื่องให้ตั้ง `GEMINI_API_KEY` ใน environment/`.env` (ห้ามใช้ `VITE_` prefix); สำหรับ Cloudflare ให้ตั้ง Cloudflare Pages Production Secret ใน Dashboard หรือใช้ `npm run cf:secret:gemini`. GitHub deploy workflow ไม่อ่าน/คัดลอก Gemini key; Pages Functions อ่านจาก runtime binding `env.GEMINI_API_KEY`. `/api/health` และ `npm run cf:ai:check` รายงานแค่การมี key ไม่ได้ยืนยันว่า key/โควต้าเรียก API ได้. ห้ามเก็บหรือส่ง Gemini key จาก browser/localStorage.

Notebook และ Android live speech input ส่งคลิปไป Whisper speech-to-text route บน Cloudflare; Express ไม่มี service นี้. `[ai] binding = "AI"` ใน `wrangler.toml` ใช้กับ Whisper transcription เท่านั้น ไม่เกี่ยวกับแชท/vision. Binding status ไม่รับประกันว่าโมเดลจะตอบสำเร็จ; คลิปเกิน 300,000 ไบต์, ไม่มี binding หรือถอดไม่ได้จะแจ้งข้อผิดพลาดและให้พิมพ์แทนได้.

การตั้งค่า AI รุ่นก่อนที่มี credential/model preference จะถูกล้างโดย migration เมื่อเปิดแอป. ตรวจ routing/config ด้วย `npm run test:ai-config`, `npm run test:gemini-api`, `npm run test:cf`, `npm run test:express` และอ่าน runtime status ด้วย `npm run cf:ai:check`.

> **Workers AI binding ประกาศใน `wrangler.toml` (`[ai]` + `binding = "AI"`) สำหรับ Whisper speech-to-text (Notebook/Android) เท่านั้น** — Cloudflare Pages ไม่ผูกให้อัตโนมัติ และหน้า Bindings ในแดชบอร์ดอาจถูกจัดการผ่านไฟล์นี้
> ตรวจ Gemini server-key readiness กับ Whisper binding แยกกันด้วย `npm run cf:ai:check`; การไม่มี Workers AI ไม่มีผลต่อ chat cascade

> รายละเอียด deployment และข้อจำกัดเสียง: [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md) · [docs/VOICE_AI.md](docs/VOICE_AI.md)

```bash
npx wrangler login
npm run build
# ร้านนี้สร้าง D1 ไว้แล้ว (database_id commit อยู่ใน wrangler.toml) — ร้านที่ fork ไปใช้ค่อยรันสองบรรทัดนี้
# npx wrangler d1 create motorboy-db
# npm run cf:d1:save -- <database_id>   # เซฟลง .cf.local.json ประจำเครื่อง (ชนะค่าใน wrangler.toml)
npm run cf:db:migrate:remote
npm run cf:deploy                      # ตรวจความพร้อม + สร้าง Pages project ให้เอง + retry เมื่อเจอ error 8000007
```

ครั้งถัดไปเหลือคำสั่งเดียว (pull ปลอดภัย → รัน release tests → build → deploy):

```bash
npm run cf:release
```

อยากแยกจังหวะ: `npm run cf:update` แล้วค่อย `npm run cf:deploy`

### Deploy อัตโนมัติเมื่อ push เข้า main (ตั้งครั้งเดียว)

```bash
npm run cf:ci:setup     # ถามโทเคน Cloudflare แบบซ่อน -> ตรวจสิทธิ์ Pages/D1 จริง -> เก็บเป็น GitHub secret
```

หลังตั้งเสร็จ ทุก push เข้า main จะรัน regression gates ใน `deploy-pages.yml` + lint -> build -> มิกเรต D1 -> deploy ขึ้น Pages -> health check
(เวิร์กโฟลว์ `.github/workflows/deploy-pages.yml` — ยังไม่มีโทเคนจะข้ามการ deploy อย่างสุภาพพร้อมบอกวิธีตั้ง)

### สาขาทดลอง AI สำหรับโค้ด

Web CI เป็น manual-only; หากต้องการตรวจให้เลือก Actions → Web CI → Run workflow. `deploy-pages.yml` รับ push เข้า `main` และ manual dispatch เฉพาะ ref `main`; ref อื่นจะถูกข้าม. การเปิด Cloudflare Preview เป็นการตั้งค่าภายนอก repo: ตรวจ Dashboard ก่อน และอย่าเปิด preview ให้ branch ที่ผูก D1 production จนกว่าจะเตรียม D1 ทดสอบแยก
ผู้ช่วย AI ในเว็บปัจจุบันไม่มีสิทธิ์อ่าน/เขียน Git หรือไฟล์ source code โดยตรง; การให้แก้โค้ดอัตโนมัติต้องใช้ code agent แยกใน sandbox และ GitHub App ที่จำกัดเขียนได้เฉพาะ branch พร้อมเก็บ credential เป็น secret — ห้ามฝัง token ใน browser หรือ API สาธารณะ และคงการ merge เข้า `main` ให้คนตรวจเอง

### ติดตั้งเป็นแอปบนมือถือ (PWA — ไม่ต้องออก APK ใหม่)

ตัว "แอป" ของร้านคือเว็บนี้เอง: เปิด https://motorboy-shop.pages.dev/ ใน Chrome → เมนู (⋮) → **"ติดตั้งแอป"/"เพิ่มลงในหน้าจอหลัก"**
ไอคอนบนหน้าจอ = **โลโก้ AI Chat** ตัวเดียวกัน เปิดแล้วเต็มจอแบบ standalone และ **อัปเดทเองทุกครั้งที่เว็บ deploy** (service worker เป็น network-first)
ฝั่ง iPhone: Safari → แชร์ → เพิ่มไปยังหน้าจอหน้าแรก · คู่มือ: [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md) หัวข้อ 16
เว็บ/PWA ใช้สิทธิ์เว็บไซต์ ส่วน Android ยังต้องเปิดสิทธิ์แอป Chrome/MotorBoy และสวิตช์ความเป็นส่วนตัวไมค์ด้วย; APK ขอ RECORD_AUDIO ผ่าน WebView media capture แบบ on-demand · Android live speech ใช้ MediaRecorder + Cloudflare Workers AI Whisper ไม่ต้องมี Google Play services/Google speech app และต้องมีเน็ต · หน้าเว็บให้ speech capture กับ audio getUserMedia ใช้ไมค์ทีละตัว; สมุดโน้ตใช้ MediaRecorder อย่างเดียวและถอดเสียงหลังหยุดอัด · โหมดมือเลอะ/สายเสียงรอให้แตะไมค์เองก่อน ไม่เปิดหลังเสียงต้อนรับแบบ async · UI เว้น safe-area ไม่ให้แถบนำทาง/gesture bar ทับ

### สร้าง APK แบบ manual (GitHub Actions)

การบิลด์ APK เป็น manual-only: ไปที่ Actions → **Build Android APK (WebView shell)** → Run workflow; ไม่มี trigger อัตโนมัติเมื่อ push/เปิด PR. ส่วนเว็บยัง deploy อัตโนมัติจาก `main` · ดู [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md) หัวข้อ 17

**แอป Android = WebView shell ที่เติมความสามารถซึ่ง WebView ไม่มีให้ครบ** (รายละเอียด + ตารางสิทธิ์ ↔ ฟีเจอร์:
**[docs/ANDROID_SHELL.md](docs/ANDROID_SHELL.md)**)

- ถ่ายรูปจากในแอปได้จริง (`capture="environment"` เปิดกล้องเลย ไม่ต้องออกไปถ่ายนอกแอปแล้วกลับมาเลือกรูป)
- บันทึกรูปบิล/JSON ความจำ AI ลง `Download/MotorBoy` + **แชร์เข้า LINE/Messenger** ได้ (เดิมกดแล้วเงียบหาย)
- คำสั่งเสียง/โหมดมือเลอะบน Android ใช้ MediaRecorder + Cloudflare Workers AI Whisper; ไม่พึ่ง Android SpeechRecognizer, Google app หรือ Google Play services (ต้องมีอินเทอร์เน็ตและ Workers AI binding)
- หมุนจอหรือเปลี่ยนขนาดตัวอักษรแล้ว**แอปไม่รีโหลด** (งานที่พิมพ์ค้างไม่หาย) + เว้นขอบจอตาม gesture bar/รอยบาก
- ขอสิทธิ์เท่าที่ใช้จริง: เน็ต · สถานะเน็ต · ไมค์ · กล้อง (+สิทธิ์เก็บไฟล์เฉพาะ Android 9 ลงไป) และ**ไม่ขอสิทธิ์ตำแหน่งที่ตั้งตามนโยบายร้าน**

### จอมือถือแคบ (ออกแบบจาก 360dp ก่อน)

- **แถบเมนูด้านล่าง 5 ช่อง** (ผู้ช่วย AI · หน้าร้าน · โทร AI · คลังอะไหล่ · เมนู); เปิดเคส/มือเลอะอยู่แผงเคส ส่วนผังอะไหล่และเครื่องมืออื่นอยู่ในเมนู
- **ค้นราคาตลาดด้วยรูปถ่าย (BigGo Open API ใบรับรองทางการของร้าน)**: แท็บแคตตาล็อกราคาตลาด → ถ่ายรูปอะไหล่ใบเดียว
  เจอสินค้าจริงทั้งตลาดในแอป — **รูปจริง ราคาจริง ร้านจริง** เรียงของถูกสุดก่อน โฆษณา/ของหมดอยู่ท้าย · ลิงก์ต้นทางมีให้เป็นตัวเลือก
  ไม่ต้องโยกออกไปเว็บนอกให้เสี่ยง · secret (`BIGGO_CLIENT_ID`/`BIGGO_CLIENT_SECRET`) อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น
  (Cloudflare Secret / `.env`) เบราว์เซอร์ไม่เคยเห็น · แคชผลค้น 10 นาทีต่อรูปเดิม ประหยัดโควตาใบรับรอง ·
  ยังไม่ตั้งใบรับรองก็ใช้แคตตาล็อกในเครื่องได้ปกติ (แอปบอกตรง ๆ ไม่ทำเป็นสำเร็จ) — ล็อกด้วย `npm run test:biggo` (133 ข้อ)
- **ตัวเลือกอะไหล่ในแชทแบบทีละรายการ (1 รายการ = ไม่เกิน 4 ร้าน)**: ถามราคาอะไหล่หรือ**ถ่ายรูปลงแชท** → ระบบโชว์
  **รูปจริง + ราคาจริง + ร้านจริง** ให้กดเลือกเข้าบิลครั้งละ 4 ตัวเลือก เรียง **คลังร้าน → มีของพร้อมส่ง → ถูกสุด**
  ถ้ามีอะไหล่หลายรายการจะ**เปิดทีละรายการ** (รายการถัดไปโผล่เมื่อกดเลือกหรือกดข้ามเท่านั้น) และรายการที่ตัดสินใจแล้ว
  **ยุบเหลือบรรทัดเดียว** → ประวัติแชทไม่ยาวจนย้อนดูยาก · ตัวที่ไม่มีราคาในระบบจะขึ้น "เลือก (ระบุราคา)" ไม่มีทางเดาเป็น ฿0 ·
  ดูรายละเอียด + วิธีตรวจผังอะไหล่แท้ที่ **[docs/PARTS_PICKER_FICHE.md](docs/PARTS_PICKER_FICHE.md)
- **ปุ่มอนุมัติบนแถวคำถามด่วน (ต้นแบบ UI/UX มือถือ)**: เวลา AI จะลงมือทำอะไรกับข้อมูลร้าน กล่องแชทมาสคอตจะมีปุ่ม
  **ยืนยัน / ยกเลิก** ขึ้นมาให้กดก่อนเสมอ — ปุ่มจริงจะ**กินช่องคำถามด่วนเท่าจำนวนปุ่มที่มีตอนนั้น** (งานทั่วไป 2 ปุ่ม ·
  งานออกบิล/ปิดงาน 3 ปุ่ม) คำถามด่วนที่เหลือคงไว้เหมือนเดิม และ**พอกดแล้วแถวคืนสถานะเป็นคำถามด่วนชุดเดิม** ·
  ปุ่มสูง ≥48px เว้นระยะชัด มีไอคอน+ข้อความกำกับ ไม่พึ่งสีเดียว — ออกแบบสำหรับ**มือเปียก/เลอะน้ำมันหน้างาน**
  ตรรกะอยู่ที่ `src/lib/approvalQuickRow.ts` ล็อกด้วย `npm run test:ux` (252 ข้อ ณ audit 2026-11-12 — รวมกติกาฟอนต์ไทย แผงเคส และกติกาหนึ่งการกระทำ=ปุ่มเดียวต่อจอ) · ดูแนวทางเต็มใน `docs/MOBILE_UX_GUIDELINE.md`
- **ป้าย "เคสที่กำลังตรวจเช็ค" = แผงควบคุมเคส (ไม่ใช่ป้ายโชว์สถานะเฉย ๆ)**: เห็นอยู่ทุกจอด้านบนสุด —
  ปุ่มเปิดเคส**ปุ่มเดียวต่อสถานะ** (ไม่มีเคส = ปุ่มประเชิญเปิดเคส · มีเคส = **เปิดเคส · เลือกรุ่นรถ**) ·
  ปุ่มเปิดบิล**ปุ่มเดียว** = แถบสรุปงานจริง "อะไหล่ N · ค่าแรง M · รวม ฿X · ดูบิล ›" (บิลว่างก็ยังโชว์ ชวนเพิ่มรายการ) ·
  โหมดมือเลอะอยู่ป้ายนี้ปุ่มเดียว · จอแคบ 360dp ปุ่มหลักยืดเต็มแถว ปุ่มรองย่อเป็นไอคอน 44dp (มี title กำกับ)
- **กติกา "หนึ่งการกระทำ = ปุ่มเดียวต่อจอ" (ในข้อความระบุ 2026-11-30 รอบ 2 — หลังวัน audit 2026-11-12; ยังไม่ยืนยันวันที่/หลักฐาน):** แถบล่างมือถือเหลือ**แถวเดียว 5 ช่อง**
  (ผู้ช่วย AI · หน้าร้าน · โทร AI · คลังอะไหล่ · เมนู — ลบแถบซ้อนแถวที่ 2 และแท็บเปิดเคส/มือเลอะที่ซ้ำกับป้าย) ·
  สแกน = หัวจอที่เดียว · อย่างอื่นรวมใน "เมนู" · ล็อกด้วย `test:ux` หมวด O/P + จดกติกาใน `docs/MOBILE_UX_GUIDELINE.md` ต้นแบบที่ 3
  · ลองกดเองได้ที่ `/?mascot-demo` (preset `approval`)
- **ผังอะไหล่แท้ใช้ได้จริงบนมือถือแล้ว**: จีบซูม/ลาก/แตะสองครั้ง/**เต็มจอ** · จุดหมายเลขขนาดคงที่พร้อมเบอร์ในจุด ·
  แตะรายการอะไหล่แล้วผังแพนไปที่ชิ้นนั้น · ดู [docs/ANDROID_SHELL.md หัวข้อ 6](docs/ANDROID_SHELL.md)
- ปุ่ม/รายการสูงพอสำหรับนิ้ว (≥44dp) · การ์ดสถิติที่เคยเป็น 3 คอลัมน์ตายตัวแตกเป็นคอลัมน์เดียวบนจอแคบ

คู่มือฉบับเต็ม (โควต้า, การทดสอบ, โดเมน, ตารางแก้ปัญหา): **[docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md)**

> deploy แบบนี้ **ไม่มีบัญชีผู้ใช้** — `/api/cloud-sync/*` ใช้ PIN เจ้าของร้านจาก secret `SHOP_INVENTORY_PIN` (กรอกในเมนูซิงค์; เก็บเฉพาะ session ของแท็บ)
> คลังอะไหล่ซิงค์ข้ามอุปกรณ์เมื่อเชื่อมต่อ PIN และกดซิงค์ (D1 เก็บข้อมูลรายการ/สต็อก พร้อมกันแก้ชนด้วยเวลา); รูปอะไหล่ ลูกค้า และบิลค้างยังอยู่เฉพาะเครื่อง

### โปรเจกต์นี้ไม่ผูกกับ Google Cloud แล้ว

เดิม repo ผูกกับโครงการ Google Cloud ที่ AI Studio สร้างให้อัตโนมัติ (`firebase-applet-config.json`) ซึ่งถูกลบ/หมดอายุไปแล้ว
จึงถอดออกทั้งก้อน: Firebase Auth + Firestore (`firebase`, `firebase-admin` — ลดไป 153 แพ็กเกจ),
หน้าล็อกอิน Google, Google Calendar / Contacts / Drive ที่ต้องพึ่ง token ของโครงการนั้น
รายละเอียดสิ่งที่เปลี่ยนและวิธีเสียบกลับ: [docs/DEPLOY_CLOUDFLARE.md หัวข้อ 13](docs/DEPLOY_CLOUDFLARE.md)

**สิ่งที่ทำขึ้นแทน Google Calendar:** `ปฏิทินนัดหมายงานซ่อม` — จดคิวรับรถ/ส่งรถ/เช็คระยะ/รออะไหล่/เคลม
เก็บใน IndexedDB ของเครื่องร้าน (ออฟไลน์ได้ ไม่มีโควต้า ไม่ต้องล็อกอิน ชื่อ-เบอร์ลูกค้าไม่ถูกซิงค์ขึ้นคลาวด์)
AI เสนอนัดได้แต่ช่างต้องกดยืนยันเองเสมอ ดูรายละเอียด: [หัวข้อ 14](docs/DEPLOY_CLOUDFLARE.md)

การซิงค์ข้ามเครื่องยังทำได้เหมือนเดิมผ่าน backend ของร้านเอง (Express ในเครื่อง หรือ Cloudflare D1 ตอน deploy)