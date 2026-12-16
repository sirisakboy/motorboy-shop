# รายงานตรวจงานรอบที่ 40 — ฟอนต์ไทย/อังกฤษ + ความครบของแอป Android

รายงานนี้ตอบ 3 คำถามที่เจ้าของร้านสั่งไว้:

1. **ฟอนต์ไทย–อังกฤษ และฟอนต์ในผังอะไหล่แท้/ไดอะแกรม พังเพราะอะไร แก้แล้วหรือยัง**
2. **แอป Android ครบหรือยัง โดยเฉพาะสิทธิ์ (permissions) — เพราะไม่อยากบิลด์แอปใหม่ทุกครั้งที่แก้งาน**
3. **สรุปว่าต้องทำอะไรต่อ** (เรียงลำดับไว้ให้ในหัวข้อ 4–6)

> หลักที่ใช้ตลอดรายงาน: **พูดตรง ๆ** — อะไรแก้แล้วมีหลักฐาน อะไรยังไม่แก้บอกว่ายังไม่แก้
> ไม่มีการเขียนว่า "เรียบร้อยดี" ถ้ายังตรวจไม่ครบ

---

## 1. สรุปสั้น (อ่าน 1 นาที)

| หัวข้อ | สถานะ |
|---|---|
| ฟอนต์พังในผังอะไหล่แท้ | **แก้ที่ต้นเหตุแล้ว** — ฟอนต์ทุกตัวโฮสต์เองมากับเว็บ (ไม่พึ่ง Google Fonts CDN) และใส่ฟอนต์ไทยไว้ใน **ทุก** สแตก รวมทั้งสแตกโมโน |
| ฟอนต์อังกฤษ | ใช้ `Inter Variable` (เนื้อหา) + `Rajdhani`/`Kanit` (หัวข้อ) + `JetBrains Mono Variable` (ตัวเลข/รหัส) |
| แอป Android — สิทธิ์ | **ตรวจแบบ least privilege แล้ว**: กล้อง/ไมค์ขอเฉพาะตอนเริ่มใช้ฟีเจอร์, ไม่เด้งตอนเปิดแอป; ไม่ขอ SMS/รายชื่อ/ปฏิทิน/ตำแหน่ง/โทร/Bluetooth/NFC/แจ้งเตือน; ใช้ `VIBRATE` สำหรับ haptics |
| แอป Android — ความทนทาน | เพิ่ม 7 อย่าง: bridge กันหน้าเว็บอื่นสวมรอย · ลิงก์นอกแอปเปิดด้วยเบราว์เซอร์จริง · WebView crash แล้วฟื้นเอง · ระบบฆ่าแอปเบื้องหลังแล้วข้อมูลไม่หาย · เมนู shell (รีเฟรช/ล้างแคช/แก้ที่อยู่เว็บ/ปิดแอป) · ไม่ backup ข้อมูลลูกค้าขึ้นคลาวด์ · ปลด bridge ตอน WebView ตาย |
| "ต้องบิลด์ APK ใหม่ทุกครั้งไหม" | **ไม่** — APK เป็นแค่เปลือก ไม่มีไฟล์เว็บฝังไว้ข้างใน (ล็อกด้วยเทสต์ว่าโฟลเดอร์ `app/src/main/assets` ต้องไม่มีจริง) แก้เว็บ → deploy → ปิดแอปเปิดใหม่ได้ของใหม่ทันที |
| ตรวจ merge candidate PR #89 (`2cb8429`) | `test:inventory` **19**, `test:cf` **650**, `test:dept` **82**, `test:ux` **225** ผ่าน · lint, full Web CI, Android shell check, Gradle APK build และ Cloudflare Pages PR check ผ่าน; build เว็บมีเพียงคำเตือน chunk size/dynamic import |
| CI ที่บิลด์ APK | `Build Android APK (WebView shell)` รันบน commit `2cb8429` ผ่าน `assembleDebug + upload artifact`; ดู run [48156235907](https://github.com/sirisakboy/motorboy-shop/actions/runs/48156235907) |
| Kotlin คอมไพล์ผ่านไหม | sandbox ไม่มี JDK/Gradle แต่ GitHub Actions คอมไพล์ APK รุ่น 7 (`versionCode 7`) สำเร็จบน commit `2cb8429`; artifact `motorboy-shell-debug-apk` ถูกสร้างแล้ว |
| ยังเหลืออะไร | ดูหัวข้อ 3.4 (ฝั่ง shell 7 ข้อ) · หัวข้อ 4 (ฝั่งเว็บ/เลย์เอาต์ 5 จอ) · หัวข้อ 5 (งานค้างเชิงระบบ 4 ข้อ) |

> Cloudflare Pages status was for the PR preview, not production. No production deployment or D1 migration was run.

---

## 2. ฟอนต์: สาเหตุจริงที่พัง และสิ่งที่แก้

### 2.1 สาเหตุ (เจอ 4 ตัวซ้อนกัน)

| # | ปัญหาที่เจอในโค้ดเดิม | ผลที่ผู้ใช้เห็น |
|---|---|---|
| 1 | CSS ประกาศ `--font-mono: 'Geist Mono', ui-monospace, …` แต่ **`Geist Mono` ไม่เคยถูกโหลดเลยสักครั้ง** (ไม่มี `@font-face` ให้) | ฟอนต์ "ผี" — ทุกที่ใช้ `font-mono` ตกไปฟอนต์โมโนของระบบ ซึ่ง **ไม่มีตัวอักษรไทย** |
| 2 | ฟอนต์ทั้งหมดดึงจาก **Google Fonts CDN** (`fonts.googleapis.com` + `fonts.gstatic.com`) | ถ้าเน็ตช้า/เน็ตในร้านหลุด/เปิดใน WebView ที่ยังไม่ได้สิทธิ์เน็ต → ฟอนต์ไม่มาเลย เหลือฟอนต์ระบบ |
| 3 | ฟอนต์โมโนของระบบ (Roboto Mono / Droid Sans Mono / Consolas) **ไม่มี glyph ภาษาไทย** → เบราว์เซอร์ไปหยิบฟอนต์ไทยคนละตัวมาแทนเฉพาะตัวอักษรไทย | ในผังอะไหล่แท้: ตัวเลข/รหัสอะไหล่เป็นฟอนต์หนึ่ง ข้อความไทยเป็นอีกฟอนต์หนึ่ง **ขนาดและความกว้างไม่เท่ากัน → คอลัมน์เลื่อน ไม่ตรง บรรทัดสูงไม่เท่ากัน** (ตรงกับที่เจ้าของร้านบอกว่า "จะจัดขนาด เลเอ้า คอลัมน์ เป็นไปไม่ได้เลย") |
| 4 | `CustomerInvoiceSlip.tsx` อ้าง `'Prompt','Sarabun'` ซึ่ง **ไม่มีในโปรเจกต์** และ `aiSourceBadge.css` ใช้ `ui-monospace` ล้วน ๆ | สลิปที่ลูกค้าอ่าน และป้าย "ใครกำลังตอบ" (มีคำว่า "Workers AI สำรอง 1") ตกฟอนต์ระบบ |

### 2.2 สิ่งที่แก้

- **โฮสต์ฟอนต์เองทั้งหมด** ผ่าน `@fontsource` (ไฟล์ woff2 มากับเว็บ ไม่ต้องขออนุญาต CDN ใด ๆ):
  `@fontsource-variable/noto-sans-thai`, `/inter`, `/jetbrains-mono`, `/orbitron`, `@fontsource/kanit` (600/700/800), `@fontsource/rajdhani` (600/700)
  → import ใน `src/main.tsx` **ก่อน** โหลด React และลบ `<link>` ไป Google Fonts ออกจาก `index.html`
- **ตั้งชื่อครอบครัวฟอนต์ให้ตรงตามที่แพ็กเกจลงทะเบียนจริง** (จุดนี้เกือบพลาด: แพ็กเกจ `*-variable` ลงทะเบียนชื่อ
  `Inter Variable` / `JetBrains Mono Variable` / `Noto Sans Thai Variable` / `Orbitron Variable` — **มีคำว่า Variable ต่อท้าย**
  ถ้าเขียนแค่ `'Inter'` จะจับคู่ไม่เจอแล้วตกฟอนต์ระบบเงียบ ๆ อีก) ตรวจซ้ำจาก `@font-face` ในไฟล์ CSS ที่ build ออกมาจริง
- **กติกาใหม่: ทุกสแตกฟอนต์ต้องลงท้ายด้วยฟอนต์ที่มี glyph ไทย** — รวมทั้งสแตกโมโน:
  - `--font-sans: 'Inter Variable', 'Noto Sans Thai Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
  - `--font-mono: 'JetBrains Mono Variable', 'Noto Sans Thai Variable', ui-monospace, SFMono-Regular, Menlo, monospace`
  - `--font-display: 'Rajdhani', 'Kanit', 'Noto Sans Thai Variable', sans-serif`
- **แก้ฟอนต์ผีในคอมโพเนนต์**: สลิปลูกค้า → `var(--font-sans, …)`, ป้ายแหล่ง AI → `var(--font-mono, …)`
- **CSP** (`public/_headers`): `font-src 'self' data:` — ตัดโฮสต์ฟอนต์บุคคลที่สามออกทั้งหมด
  (`JetBrains Mono Variable` บาง subset ฝังเป็น data URI จึงต้องยอมให้ใช้ `data:`)
- **service worker**: ยกชื่อแคช `motorboy-pwa-v1` → **`v2`** เพื่อบังคับล้างแคชเก่าที่เก็บ CSS แบบไม่มีฟอนต์ไทยไว้
  (ตัว SW ลบแคชที่ไม่ใช่ชื่อปัจจุบันตอน activate อยู่แล้ว)

### 2.3 หลักฐานหลัง build (`npm run build`)

| ตัวเลข | ค่าจริง |
|---|---|
| `@font-face` ที่ออกมาใน CSS | **35 ใบหน้า** — Kanit 12 · Inter Variable 7 · JetBrains Mono Variable 6 · Rajdhani 6 · Noto Sans Thai Variable 3 · Orbitron Variable 1 |
| ครอบครัวที่มี subset ภาษาไทย (`U+0E01–0E5B`) | `Noto Sans Thai Variable` (ครบทุกน้ำหนักในไฟล์เดียว) + `Kanit` (600/700/800) |
| ไฟล์ฟอนต์ที่มากับเว็บ | **34 ไฟล์ woff2 = 776 KB** |
| ขนาด `dist` ทั้งหมด | 5.9 MB |
| การอ้างถึง `Geist Mono` / `fonts.googleapis.com` / `fonts.gstatic.com` ใน `dist` | **0 จุด** |
| ชื่อฟอนต์ที่ถูกอ้างแต่ไม่ได้โหลด ("ฟอนต์ผี") | **0 จุด** (สแกนจาก CSS ที่ build ออกมาจริง) |
| เวลา build | 6.79 วินาที |
| ตรวจบน dev server (`:3000`) | CSS ฟอนต์ไทยตอบ 200 และไฟล์ `noto-sans-thai-thai-wght-normal.woff2` (26.9 KB) โหลดได้จริง |

### 2.4 กติกาที่ล็อกด้วยเทสต์แล้ว (กันพังซ้ำ)

เพิ่มหมวด **G (16 ข้อ)** และ **H (4 ข้อ)** ใน `scripts/mobile-ux-test.ts` (รวมเป็น 98 รายการ):

- ห้ามมี `<link>` ไป Google Fonts ใน `index.html` · ฟอนต์ต้อง import ผ่าน `@fontsource` ใน `src/main.tsx`
  และต้องมีอยู่ใน `dependencies` จริง · ไฟล์ subset ภาษาไทยต้องมีอยู่จริงในแพ็กเกจ
- CSP ต้องเป็น `font-src 'self' data:` และห้ามมีโฮสต์ฟอนต์บุคคลที่สาม
- service worker ต้องแคช `/assets/` แบบ cache-first (ฟอนต์ใช้ออฟไลน์ได้ และชื่อไฟล์มี hash จึงไม่เก่าค้าง)
- **ห้ามอ้างชื่อฟอนต์ที่ไม่เคยโหลด** (ตัวเทสต์อ่าน `@font-face` จริง แล้วไล่เช็กทุก `font-family:` ใน CSS โปรเจกต์
  พร้อมกระจายค่า `var(--font-x)` ออกเป็นรายชื่อฟอนต์ — เจอฟอนต์ผีคือเทสต์ตกทันที)
- **ทุกสแตกโมโนต้องมีฟอนต์ไทย** · สแตก display (Rajdhani/Orbitron) ต้องมีฟอนต์ไทย
- ประกาศชุดฟอนต์กลางที่เดียวใน `@theme` เพื่อ Tailwind (`font-sans`/`font-mono`/`font-display`) กับ CSS ใช้ตัวเดียวกัน
- สลิปลูกค้าและป้ายแหล่ง AI ต้องใช้ชุดฟอนต์กลาง
- มีตัวช่วยสั่นยืนยัน (`src/lib/haptics.ts`) ที่ไม่ทำให้การกดปุ่มล้มเหลวถ้าเครื่องไม่รองรับ · ยืนยันกับยกเลิกสั่นคนละจังหวะ
  · manifest มี `VIBRATE`

> ผลข้างเคียงที่ดี: **ตอนนี้จัดขนาด/เลเอ้าต์/คอลัมน์ได้แล้ว** เพราะตัวอักษรไทยกับตัวเลข/รหัสอะไหล่มาจากการวัดความกว้าง
> ของฟอนต์ชุดเดียวกันที่โหลดแน่นอน 100% (ไม่ขึ้นกับเน็ต ไม่ขึ้นกับรุ่นมือถือ)

---

## 3. แอป Android: ตรวจทีละหัวข้อ

ตรวจจากโค้ดจริงใน `app/src/main/AndroidManifest.xml`, `app/build.gradle.kts` และ
`app/src/main/java/com/example/motorboy/MainActivity.kt` (ไฟล์นี้โตเป็น ~1,030 บรรทัดหลังเพิ่มของรอบนี้)

### 3.1 สิทธิ์ — ครบหรือยัง

**ที่ขอ (6 สิทธิ์) — ทุกตัวมีฟีเจอร์รองรับจริง และ runtime permissions ขอเมื่อผู้ใช้เริ่มใช้ฟีเจอร์เท่านั้น:**

| สิทธิ์ | ใช้ทำอะไร | พฤติกรรมตอนขอ |
|---|---|---|
| `INTERNET` | โหลดเว็บร้าน + เรียก AI ทุกชั้น + ซิงค์ข้อมูล | สิทธิ์ปกติ ไม่มีกล่องถาม |
| `ACCESS_NETWORK_STATE` | ป้าย Online/Offline · คิวซิงค์ออฟไลน์ | สิทธิ์ปกติ ไม่มีกล่องถาม |
| `RECORD_AUDIO` | สั่งงานด้วยเสียง · คุยเสียงกับน้องบอย · โน้ตเสียง · บันทึก/ฟังเสียงเครื่อง (ไม่วิเคราะห์ไฟล์) | ขอเฉพาะตอนเริ่มฟัง/อัดเสียง |
| `CAMERA` | กล้องสด · ถ่ายรูป/วิดีโอเพื่อวินิจฉัย | ขอเฉพาะเมื่อเริ่มกล้อง/แตะตัวเลือกถ่าย |
| `WRITE_EXTERNAL_STORAGE` (≤ Android 9) | บันทึกไฟล์ลง Downloads บนเครื่องเก่า | ขอเฉพาะตอนกดบันทึก (Android 10+ ใช้ MediaStore) |
| `VIBRATE` | สั่นยืนยันจังหวะกด ยืนยัน/ยกเลิก | สิทธิ์ปกติ ไม่มีกล่องถาม |

ไม่มีป๊อปอัปขอไมค์/กล้องตอนติดตั้งหรือเปิดแอปครั้งแรก; เลือกรูปจาก file picker ไม่ขอสิทธิ์อ่านคลังทั้งหมด

**ที่จงใจไม่ขอ:**

- `ACCESS_FINE/COARSE_LOCATION` — นโยบายร้านปิดตำแหน่งถาวร; WebView ปฏิเสธคำขอและเว็บใช้ `Permissions-Policy: geolocation=()`
- `READ_MEDIA_*` / `READ_EXTERNAL_STORAGE` — system picker ให้สิทธิ์เฉพาะไฟล์ที่ผู้ใช้เลือก
- `READ_SMS` / `SEND_SMS` / `RECEIVE_SMS` — ไม่มีการอ่าน/ส่ง SMS
- `READ_CONTACTS` / `WRITE_CONTACTS` / `READ_CALENDAR` / `WRITE_CALENDAR` — สมุดลูกค้าและคิวนัดเป็นข้อมูลในเว็บ ไม่แตะฐานข้อมูลระบบ
- `CALL_PHONE` / `READ_PHONE_STATE` — ลิงก์ `tel:` เปิด dialer ให้ผู้ใช้ยืนยันเอง
- `BLUETOOTH*` / `NFC` / `POST_NOTIFICATIONS` — ไม่มีฟีเจอร์ที่ใช้
- `MODIFY_AUDIO_SETTINGS` / `WAKE_LOCK` — โค้ดไม่ได้ตั้ง AudioManager; กันจอดับใช้ `FLAG_KEEP_SCREEN_ON` โดยไม่ต้องขอ WAKE_LOCK

**เพิ่มความปลอดภัยของข้อมูลลูกค้า:** `android:allowBackup="false"` —
ข้อมูลลูกค้า/บิล/ความจำ AI ที่เก็บในเครื่องจะไม่ถูกสำรองขึ้น Google Drive หรือดึงออกด้วย `adb backup`

### 3.2 ความทนทานของ shell ที่เพิ่มรอบนี้ (7 อย่าง)

| # | สถานการณ์จริงในร้าน | เดิม | ตอนนี้ |
|---|---|---|---|
| 1 | ช่างกดลิงก์ "ดูที่ร้านต้นทาง" (BigGo) หรือลิงก์ `tel:`/`mailto:`/PDF | `target="_blank"` **เงียบหาย** (เพราะปิด multiple windows ไว้และไม่มี `onCreateWindow`) และ scheme แปลกทำให้ WebView พยายามโหลดเองจนหน้าพัง | เปิดด้วย**เบราว์เซอร์จริง**ผ่าน `openExternal()` + toast บอกว่ากำลังออกนอกแอป — ครอบคลุม 3 กรณี: scheme ที่ไม่ใช่ http(s), `isForMainFrame=false` (iframe/ป๊อปอัพ), โดเมนที่ไม่ใช่เว็บร้าน |
| 2 | เมมเครื่องน้อย → เรนเดอเรอร์ WebView ตาย → หน้าขาวค้าง | แอปค้าง ต้องปิดแอปทิ้งเอง | `onRenderProcessGone`: หยุดโหลด → ปลด bridge → ถอด view เก่าออก (**ห้ามเรียก `destroy()`** ระบบทำไปแล้วจะ crash) → เปิดหน้าร้านใหม่ให้เอง + toast ภาษาไทย แล้ว `return true` |
| 3 | สลับไปถ่ายรูป/เข้าไลน์ แล้วระบบฆ่าแอปเบื้องหลัง | Activity ถูกสร้างใหม่ → ประวัติแชทและฟอร์มที่กรอกค้าง**หายหมด** | `onSaveInstanceState` เก็บ URL + สถานะ WebView แล้ว restore กลับมา |
| 4 | เว็บพัง/ค้าง หรือต้องการล้างแคช หรือที่อยู่เว็บเปลี่ยน | ไม่มีทางออก ต้องไป Settings ของเครื่อง | **เมนู shell**: กดปุ่มเมนู หรือ **กด back ค้าง** → รีเฟรช · ล้างแคชแล้วเปิดใหม่ · เปลี่ยนที่อยู่เว็บ · ปิดแอป + บรรทัดส่วนรุ่น/โฮสต์ |
| 5 | หน้าเว็บอื่นถูกเปิดใน shell แล้วเรียก `window.MotorBoyShell` | JavaScript ใด ๆ ก็สั่งบันทึไฟล์/แชร์/อ่านคลิปบอร์ด/เปิดไมค์ได้ | ทุกเมธอด (7 ตัว) ตรวจ `isTrustedShellPage()` — โฮสต์ต้องตรงกับที่อยู่ร้านที่บันทึกไว้หรือโดเมนย่อยของมัน ถ้าไม่ใช่จะปฏิเสธพร้อม toast; `startSpeech` ส่ง event `not-allowed` กลับให้เว็บรู้ตัว |
| 6 | ชื่อ bridge เขียนซ้ำหลายจุด (เสี่ยงพิมพ์ไม่ตรงกัน) | — | รวมเป็นค่าคงที่ `BRIDGE_NAME = "MotorBoyShell"` ใช้ทั้งตอน add/remove/ตอนเรนเดอเรอร์ตาย |
| 7 | มือเปียก/ใส่ถุงมือ กดปุ่มแล้วยังไม่แน่ใจว่าโดน | — | `src/lib/haptics.ts` — ยืนยันสั่นจังหวะ `[10,40,18]` ms ยกเลิกสั่น `22` ms; ถ้าเครื่องไม่รองรับจะข้ามเงียบ ๆ ไม่ทำให้ปุ่มพัง |

### 3.3 ทำไม "ไม่ต้องบิลด์ APK ใหม่ทุกครั้งที่แก้งาน" — ตอบตรง ๆ

**เพราะ APK ตัวนี้เป็นเปลือก (shell) ล้วน ๆ ไม่มีไฟล์เว็บฝังอยู่ข้างในเลย**
และเรามีเทสต์ล็อกไว้ว่าโฟลเดอร์ `app/src/main/assets` **ต้องไม่มีอยู่จริง** (ถ้าใครเผลอเอาเว็บไปฝัง จะได้ตกเทสต์)
แอปโหลดหน้าเว็บร้านจาก `SHOP_WEB_URL` ทุกครั้งที่เปิด จึงเป็นแบบนี้:

| สิ่งที่แก้ | ต้องบิลด์ APK ใหม่ไหม |
|---|---|
| ฟีเจอร์เว็บ หน้าจอ ปุ่ม AI บิล ผังอะไหล่ ราคา | **ไม่ต้อง** — merge → deploy Pages → ปิดแอปเปิดใหม่ ได้ของใหม่ทันที |
| ฟอนต์ ขนาดตัวอักษร คอลัมน์ เลย์เอาต์ | **ไม่ต้อง** — ฟอนต์โฮสต์เองมากับเว็บ จึงไม่ต้องแตะ shell เลย |
| แก้ที่อยู่เว็บของร้าน | **ไม่ต้องบิลด์** — เมนู shell → "เปลี่ยนที่อยู่เว็บ" |
| เพิ่มเมธอด bridge ใหม่ | **ต้อง** |
| ขอสิทธิ์ใหม่ (แจ้งเตือน/บลูทูธ/NFC) | **ต้อง** |
| เปลี่ยนพฤติกรรม WebView (กล้อง ดาวน์โหลด เสียง ลิงก์ออกนอกแอป) | **ต้อง** |

**และเพราะรอบนี้เราเติมสิทธิ์ + ความทนทานที่คาดว่าจะเป็นต้องใช้ไว้แล้ว** งานส่วนใหญ่ที่จะทำต่อจากนี้
(จัดเลย์เอาต์ คอลัมน์ ขนาดตัวอักษร หน้าจอใหม่ ๆ ฟีเจอร์ใหม่ฝั่งเว็บ) **จะไม่ต้องออก APK อีก**
`versionCode` ปัจจุบัน = **8** (`8.0-microphone-origin-lock`) — ล็อกการ grant media permission ของ WebView ให้ตรง configured origin ทั้ง scheme/host/effective port; เวอร์ชันเว็บปัจจุบันใช้ MediaRecorder + Cloudflare Whisper

### 3.4 สิ่งที่ยัง **ไม่ครบ** ในฝั่ง shell (พูดตรง ๆ — ยังไม่ได้แก้)

| # | ยังขาด | กระทบจริงแค่ไหน | ระดับ |
|---|---|---|---|
| 1 | `onReceivedHttpError` | เว็บตอบ 5xx จะได้หน้า error ภาษาอังกฤษของ WebView แทนป้ายภาษาไทยแบบเดียวกับกรณีเน็ตหลุด (ช่างอ่านไม่ออกว่าเกิดอะไร) | ควรทำ |
| 2 | `CookieManager` (accept/flush/ลบตอนล้างแคช) | ตอนนี้เว็บร้านใช้ localStorage เป็นหลักจึงยังไม่กระทบ แต่เมนู "ล้างแคช" ล้าง cookie ไม่ออก | รอได้ |
| 3 | `onShowCustomView`/`onHideCustomView` | วิดีโอเต็มจอใน WebView ขยายไม่ได้ — จะจำเป็นถ้าใส่คลิปสอนซ่อม | รอได้ |
| 4 | `onExceededDatabaseQuota` | ถ้า localStorage/IndexedDB เต็ม เว็บจะเงียบ ไม่มีป้ายเตือนจาก shell | รอได้ |
| 5 | Predictive back (`OnBackInvokedCallback`, Android 14+) | ตอนนี้ใช้ `onKeyDown/onKeyUp` ทำงานได้ปกติ แค่ไม่มีอนิเมชันพรีวิวของระบบ | รอได้ |
| 6 | Release build ยัง `isMinifyEnabled=false` | APK ใหญ่กว่าที่ควร (แลกกับดีบั๊กง่าย) — ตอนนี้ยังเป็น debug sideload อยู่จึงยังไม่เดือดร้อน | รอจนจะขึ้น store |
| 7 | ยังไม่มี service worker ใน WebView (ต้องเพิ่ม `androidx.webkit`) | แคชออฟไลน์แบบ PWA ใช้ไม่ได้ใน APK — แต่ AI ชั้น Local-0.1 ยังทำงานปกติเพราะอยู่ในโค้ดเว็บ | รอเจ้าของร้านตัดสินใจ (ขัดมติ "ไม่มี dependency ภายนอก") |


### 3.5 CI result for PR #89 (merge candidate `2cb8429`)

`Build Android APK (WebView shell)` (`.github/workflows/build-apk.yml`) is the single active APK workflow; it ran for this PR because the branch changes `app/**`.

- **Build:** JDK 21 + Android SDK 35 + Gradle 8.11.1 → `gradle :app:assembleDebug`; `npm run android:check` ran before Gradle.
- **Result:** `assembleDebug + upload artifact` passed on commit `2cb8429`; [GitHub Actions run 48156235907](https://github.com/sirisakboy/motorboy-shop/actions/runs/48156235907).
- **Artifact:** `motorboy-shell-debug-apk` (debug APK for sideload, retained 7 days; binary is not committed).
- **Version:** `versionCode 7 / 7.0-microphone-permission-gate`.

The sandbox still has no JDK/Gradle, so compilation was not performed locally; the GitHub Actions run is the successful Kotlin/Gradle build evidence.

---

## 4. ต้องทำอะไรต่อ — ฝั่งเว็บ/เลย์เอาต์ (คิวที่เจ้าของร้านเลื่อนไว้)

เมื่อฟอนต์นิ่งแล้ว งานจัดขนาด/เลเอ้าต์/คอลัมน์ทำได้จริงตามคิวนี้ (วิธีทำ: ทีละจอ → ต่อเทสต์ `npm run test:ux`
→ เจ้าของร้านลองบนมือถือจริง → ค่อยไปจอถัดไป):

| ลำดับ | จอ | งานที่ต้องทำ |
|---|---|---|
| 1 | **ผังอะไหล่แท้ / ไดอะแกรม** (`PartsVisualLibrary.tsx`, `DiagramZoomViewer.tsx`) | ตอนนี้ฟอนต์ไทย+ตัวเลขมาจากฟอนต์ชุดเดียวกันแล้ว → จัดคอลัมน์/ความกว้าง/ระยะบรรทัดให้ตรงได้จริง; มี `font-mono` 23 จุดที่ผสมภาษาไทยกับรหัสอะไหล่ ต้องไล่ตรวจทีละจุดว่าความกว้างคอลัมน์นิ่งบนจอ 360dp |
| 2 | `VoiceCallModal` | ปุ่มสาย/ปิด ให้กดโดนด้วยมือเลอะ (คิวเดิมข้อ 1 ในแนวทาง UX) |
| 3 | แท็บใน `PartsVisualLibrary` | แถบแท็บต้องไม่เบียด และแตะโดนง่าย |
| 4 | `GarageLayout` (bottom nav / drawer) | ปุ่มหลักของร้านต้องหาเจอด้วยนิ้วเปียก |
| 5 | `QuickInvoiceModal` / `BigGoPartCard` | การ์ดอะไหล่จากตลาด + ใบเสร็จด่วนบนจอแคบ |

---

## 5. ต้องทำอะไรต่อ — งานค้างเชิงระบบ (ไม่ใช่โค้ด)

| # | งาน | หมายเหตุ |
|---|---|---|
| 1 | **ตั้ง secrets ตอนท้ายสุดของงานพัฒนา** (มติเดิม) | `BIGGO_CLIENT_ID`, `BIGGO_CLIENT_SECRET` → `npm run cf:secret:biggo` (หรือ `npx wrangler pages secret put … --project-name motorboy-shop` — โปรเจกต์นี้เป็น Pages จึงต้องมีคำว่า `pages`) · ตั้งเสร็จต้อง deploy ใหม่หนึ่งรอบ · ค่าจริงไม่อยู่ใน repo · แอปพูดตรง ๆ ว่า "ยังไม่ได้ตั้งค่า" แทนการเดาราคา |
| 2 | Cloudflare Pages: เลิก Git integration ที่ชนกับ pipeline ของเรา | เป็นสาเหตุที่ PR #26 ค้าง (ต้องกด Disconnect ในแดชบอร์ด — ทำจากในโค้ดไม่ได้) |
| 3 | ถ้าจะแจก APK นอกร้าน/ขึ้น store | ต้องเปลี่ยนจาก debug keystore เป็น release keystore ของร้านเอง + เปิด `isMinifyEnabled` |
| 4 | ทดสอบบนมือถือจริง | เช็กลิสต์อยู่ท้าย `docs/ANDROID_SHELL.md` (จอ 360dp) — รอบนี้เพิ่มข้อที่ต้องลอง: กด back ค้างแล้วเมนู shell ขึ้น, ลิงก์ BigGo เปิดเบราว์เซอร์จริง, สั่นตอนกดยืนยัน/ยกเลิก |

---

## 6. ผลการตรวจสอบทั้งหมด (ตัวเลขจริงจากการรันรอบนี้)

| ด่าน | ผล |
|---|---|
| `npm run lint` (`tsc --noEmit`) | ✅ สะอาด |
| `npm run test:ux` (ปุ่มอนุมัติ + ฟอนต์ไทย + สั่นยืนยัน) | ✅ **98 passed, 0 failed** (เดิม 78 → เพิ่มหมวดฟอนต์/haptics 20 ข้อ) |
| `npm run test:cf` (Cloudflare Functions + CSP + shell Android + CI) | ✅ **421 passed, 0 failed** (เดิม 402 → เพิ่มเช็ก shell Android 14 ข้อ · เช็ก CSP/ฟอนต์ที่เขียนใหม่ · เช็กเวิร์กโฟลว์ APK 3 ข้อ) |
| `npm run test:bill` | ✅ 205 passed |
| `npm run test:cal` | ✅ 91 passed |
| `npm run test:ev` | ✅ 197 passed |
| `npm run test:biggo` (ตรวจซ้ำหลังแก้เช็ก CI ในชุดนี้) | ✅ 67 passed |
| **รวม** | **1,295 รายการ · 0 ล้มเหลว** |
| `npm run build` | ✅ 6.79 วิ · `dist` 5.9 MB |
| สแกนอักษรต่างภาษา (จีน/ญี่ปุ่น/เกาหลี/รัสเซีย) ในโค้ด+เอกสาร | ✅ เหลือ 1 จุดที่เป็น **regex ตัดคำแบบจงใจ** (`autoBillService.ts` — ชุดตัวคั่นที่รวมจุลภาคเต็มความกว้างของภาษาจีนไว้ด้วย) ไม่ใช่ข้อความที่ผู้ใช้เห็น |
| `ktcheck.py` (ดุลปีกกา Kotlin — ไม่ใช่ type check) | ✅ ผ่าน |
| `AndroidManifest.xml` parse ด้วย ElementTree | ✅ ผ่าน |

**บั๊กที่เจอระหว่างทำเทสต์แล้วแก้ไปด้วย (บันทึกไว้กันพลาดซ้ำ):**
ตัวเช็กแบบ "ต้องไม่มี" ของไฟล์ Kotlin เดิมตัดคอมเมนต์ด้วย regex ตรง ๆ ซึ่ง **MIME glob `"*/*"` ในโค้ดจริง
หน้าตาเหมือนเปิด block comment** → regex กลืนโค้ดจริงหายไปทั้งยวง → เทสต์รายงานผิดความจริง 2 ข้อ
แก้เป็น `stripKotlinComments()` ที่เข้าใจสตริง (ตาม `"`, `'`, `"""`, escape `\` ก่อน แล้วค่อยตัด `//` กับ `/* */`)

---

## 7. ขั้นตอนถัดไป

1. ✅ ตรวจซ้ำชั้นสิทธิ์เว็บ/PWA/Android และแก้การขอ `RECORD_AUDIO` ซ้อนใน APK ด้วย shared in-flight gate
2. ✅ แก้การเริ่ม SpeechRecognition หลัง TTS/async connect และป้องกัน touch+mouse double-start ของ Walkie-Talkie
3. ✅ `npm run android:check`, `npm run lint`, `npm run test:cf` และ `npm run test:ux` ผ่าน
4. ✅ GitHub Actions คอมไพล์ Android รุ่น 7 และสร้าง APK artifact สำหรับ merge candidate `2cb8429` แล้ว (run 48156235907)
5. ⏳ ทดสอบบนมือถือจริงหลังติดตั้ง APK: สิทธิ์ Chrome site + Android app/Privacy toggle, โหมดมือเลอะ และสายเสียงตามเช็กลิสต์ท้าย `docs/ANDROID_SHELL.md`
6. ⏳ งานเดิมที่ไม่เกี่ยวกับสิทธิ์: คิวเลย์เอาต์ผังอะไหล่จอ 360dp และตั้ง BigGo secrets (`BIGGO_CLIENT_ID`/`BIGGO_CLIENT_SECRET`) เมื่อพร้อม deploy

---

## 8. บันทึกเพิ่มหลังรายงาน (รอบแก้คำสั่งตั้ง secret)

ตอนเจ้าของร้านลงมือตั้งใบรับรอง BigGo จริง เจอคำสั่งในเอกสาร (หัวข้อ 6 ของ `docs/DEPLOY_CLOUDFLARE.md`) ใช้ไม่ได้:

```
✘ [ERROR] Unknown arguments: project-name, projectName
```

**สาเหตุ:** เอกสารเขียนคำสั่งผิดเป็น `npx wrangler secret put BIGGO_CLIENT_ID --project-name motorboy-shop` —
`wrangler secret put` เป็นคำสั่งฝั่ง **Worker** (รับแค่ `--name` ไม่รู้จัก `--project-name`)
ขณะที่โปรเจกต์นี้ deploy แบบ **Cloudflare Pages** จึงต้องเป็น `npx wrangler pages secret put …` เท่านั้น

**สิ่งที่แก้ในรอบนี้:**

| ที่ | แก้เป็น |
|---|---|
| `scripts/cf-secret.mjs` | เพิ่มโฟลว์ `biggo` — ตั้งทั้ง `BIGGO_CLIENT_ID` และ `BIGGO_CLIENT_SECRET` ในรอบเดียว ถามแบบซ่อนตัวอักษร (หรืออ่านจาก env) ตรวจว่าไม่ใช่ค่าว่าง/ตัวตัวอย่าง `<client_id>`/prefix ที่รู้จักของบริการอื่น (OpenAI, Anthropic, GitHub, Slack)/URL/อีเมล เตือนเมื่อกดสองค่าซ้ำช่องกัน แล้วส่งเข้า wrangler ทาง stdin (ไม่โผล่ใน `ps`/shell history) รองรับ `--dry-run` |
| `package.json` | เพิ่ม `npm run cf:secret:biggo` |
| `docs/DEPLOY_CLOUDFLARE.md`, `.env.example`, `functions/_shared.ts`, `docs/REPORT_ANDROID_FONTS.md` | แก้ทุกจุดเป็น `wrangler pages secret put` และยกตัวอย่างคำสั่งที่ผิดไว้ด้วยว่าอาการเป็นยังไง |
| `functions/api/parts/biggo/search.ts` | ข้อความที่ผู้ใช้เห็นตอนยังไม่ตั้งใบรับรอง เปลี่ยนจากคำสั่งผิดเป็น `npm run cf:secret:biggo` + คำสั่ง Pages ที่ถูก + เตือนว่าต้อง deploy ใหม่หนึ่งรอบ |
| `scripts/cf-functions-test.ts` | เพิ่มหมวด 28 (13 ข้อ): ตัวตรวจใบรับรอง BigGo + **กวาดเอกสาร/โค้ดทั้งรีโปว่าไม่มีบรรทัดใดสอนให้รัน `wrangler secret put` แบบ Worker อีก** (ยกเว้นบรรทัดที่ยกตัวอย่างว่า "แบบนี้ผิด") → 421 เป็น **434 ข้อ** |
| `scripts/biggo-api-test.ts` | อัปเดตด่านข้อความ error ให้ต้องชี้ไปคำสั่งที่ถูก (คง 67 ข้อ) |

**วิธีตั้งใบรับรอง BigGo ที่ถูก (รันบนเครื่องลูกพี่ — ห้ามวางค่าจริงในแชท):**

```bash
npm run cf:secret:biggo                 # ถามทีละตัว แบบซ่อนตัวอักษร
npm run cf:secret:biggo -- --dry-run    # ตรวจรูปแบบก่อน ไม่ส่งอะไรขึ้น Cloudflare
npm run cf:secret:list                  # ดูว่าตั้ง secret อะไรไว้แล้วบ้าง (ชื่อเท่านั้น)
npm run cf:deploy                       # deploy ใหม่หนึ่งรอบ secret ถึงจะมีผลกับ Functions
curl "https://motorboy-shop.pages.dev/api/parts/biggo?q=โช๊ค"   # ต้องได้ "configured": true
```

ถ้าอยากสั่ง wrangler ตรง ๆ ก็ต้องเป็นรูปแบบนี้ (มีคำว่า `pages`):

```bash
printf '%s' '<client_id ของร้าน>'     | npx wrangler pages secret put BIGGO_CLIENT_ID     --project-name motorboy-shop
printf '%s' '<client_secret ของร้าน>' | npx wrangler pages secret put BIGGO_CLIENT_SECRET --project-name motorboy-shop
```

**ผลตรวจรอบนี้:** lint สะอาด · เทสต์ 8 ชุด **1,308 รายการ ผ่านหมด 0 ล้มเหลว** (cf 434 · bill 205 · key 194 · ev 197 · ux 98 · cal 91 · biggo 67 · express 22)

---

## 9. บันทึกเพิ่ม: หลังเจ้าของร้านตั้งใบรับรอง BigGo จริง (และเรื่องที่เจอจาก log นั้น)

log ที่ได้: `wrangler pages secret put` ขึ้น **✨ Success ทั้ง 2 ตัว** → `npm run cf:deploy` ผ่านครบ →
`curl ".../api/parts/biggo?q=8000007"` ตอบ `{"configured":true,"query":"8000007","items":[]}`

### 9.1 อ่านผลให้ถูก: อะไรผ่านแล้ว และอะไรยังต้องตรวจ

| สิ่งที่ได้จาก log | แปลว่า |
|---|---|
| `✨ Success! Uploaded secret BIGGO_CLIENT_ID` / `BIGGO_CLIENT_SECRET` | ค่าใบรับรองอยู่ฝั่ง Cloudflare แล้ว (เข้ารหัส อ่านกลับไม่ได้) ✅ |
| `"configured": true` | **Functions เห็นค่า secret ทั้งคู่แล้ว** ✅ |
| `"items": []` | **ปกติ ไม่ใช่ของพัง** — `GET /api/parts/biggo?q=` ค้น**แคตตาล็อกอะไหล่ยอดนิยมในเครื่อง** ไม่ได้ยิงไป BigGo (BigGo Open API ไม่มี endpoint ค้นด้วยข้อความ มีแต่ค้นด้วยรูป) และคำที่ส่งไป (`8000007`) ไม่ใช่ชื่ออะไหล่ในแคตตาล็อก |
| ยังไม่รู้ | **ใบรับรองคู่นี้ขอโทเคนจาก BigGo ผ่านจริงไหม** — ต้องยิงสายค้นด้วยรูป (`POST /api/parts/biggo/search`) ถึงจะรู้ |

### 9.2 ของใหม่ที่เพิ่มในรอบนี้ เพื่อให้ตรวจข้อ "ยังไม่รู้" ได้ในคำสั่งเดียว

`npm run cf:biggo:check` (`scripts/biggo-live-check.mjs`) — ยิงสายจริงครบวงจร
(ขอโทเคน → อัปโหลดรูป → ค้นด้วยรูป) ใส่ production หรือ `--url http://localhost:3000` ก็ได้
ใช้รูปโลโก้ใน repo เป็นรูปทดสอบเริ่มต้นจึงรันได้ทันที หรือส่งรูปอะไหล่จริงของร้านเพื่อได้ผลค้นที่มีความหมาย
แล้วแปลคำตอบเป็นภาษาไทยแยกทุก `reason` (`not_configured` / `auth` / `bad_image` / `too_large` / `upstream` / `network`)
พร้อมบอกทางแก้ · ไม่รับและไม่พิมพ์ค่าใบรับรองเลย · `--json` สำหรับดูคำตอบดิบ · exit code บอกผ่าน/ไม่ผ่าน

### 9.3 เรื่องที่ต้องแก้บนเครื่องเจ้าของร้าน: **production อาจถูกทับด้วย dist เก่า**

ใน log บรรทัดตรวจความพร้อมเขียนว่า `✅ ขนาด dist/ รวม 3.7 MB` แต่ dist ที่ build จากโค้ดชุดปัจจุบัน
(มีฟอนต์ไทยโฮสต์เอง) ขนาด **5.9 MB และมี woff2 34 ไฟล์ + woff สำรอง 18 ไฟล์**

→ แปลว่า `dist/` บนเครื่องนั้น**เก่ากว่าโค้ด** (ไม่ได้ `npm run build` หลัง pull) และการ `cf:deploy` รอบนั้น
**อัปโหลดเว็บเวอร์ชันเก่าขึ้นทับ production ที่ CI เพิ่ง deploy ไปตอน merge** — ฟอนต์ไทยที่ซ่อมไว้อาจหายจากเว็บจริง

**วิธีแก้ (คำสั่งเดียวจบ):**

```bash
npm run cf:release      # pull ปลอดภัย → เทสต์ 8 ชุด → build → deploy
npm run cf:biggo:check  # ตรวจใบรับรอง BigGo กับ production ตัวจริง
```

### 9.4 ด่านที่เพิ่มไว้กันเรื่องนี้ซ้ำ (เพราะเป็นความผิดพลาดที่มองไม่เห็นด้วยตา)

| ด่าน | ที่ | พฤติกรรม |
|---|---|---|
| dist เก่ากว่าโค้ด | `scripts/dist-checks.mjs` → `check-cf-deploy.mjs` | เทียบ mtime ของ `index.html`/`package.json`/`src`/`public`/`functions` กับ `dist/index.html` → **เป็น error หยุด deploy** พร้อมบอกไฟล์ที่ใหม่กว่า และชี้ให้รัน `npm run build` หรือ `cf:release` |
| ฟอนต์หายจาก dist | เหมือนกัน | โค้ดมี `@fontsource` ใน `src/main.tsx` แต่ไม่มี `.woff2` ใน `dist/assets` → **error หยุด deploy** (เพราะ deploy ไปแล้วภาษาไทยจะตกฟอนต์ระบบ = บั๊กเดิมกลับคืน) · ถ้าเจอ woff2 น้อยกว่า 20 ไฟล์จะเตือน |
| ตรวจ production หลัง deploy | `scripts/cf-deploy.mjs` → `verifyProductionFonts()` | เปิดเว็บจริง → หา CSS จากหน้าแรก → นับ `Noto Sans Thai Variable` · ถ้า 0 จะฟ้องดัง ๆ ว่า "เพิ่งอัปโหลด dist เก่าทับของใหม่" · ถ้าเครื่องไม่ออกเน็ตจะบอกว่า "ตรวจไม่ได้" พร้อมคำสั่ง curl ให้ตรวจเอง (ไม่เงียบแล้วทำเป็นผ่าน) |
| รายงานสถานะใบรับรอง BigGo | `postDeployAdvice()` | ดูจาก `wrangler pages secret list` ว่ามีครบ 2 ตัวไหม · ถ้ามีข้างเดียวจะเตือน · ถ้าครบจะชี้ให้รัน `cf:biggo:check` พร้อมบอกว่า `configured:true` ไม่ได้แปลว่าใบรับรองไม่หมดอายุ |
| หา Pages project แม่นขึ้น | `ensureProject()` | ถาม `wrangler pages project list --json` ก่อนอ่านตาราง (wrangler เปลี่ยนรูปแบบตารางแล้วทำให้คิดว่า project ไม่มีอยู่ → ไปสร้างซ้ำ → พ่น `✘ [ERROR] … already exists [code: 8000002]` ใส่จอทั้งที่ไม่ใช่ความผิดพลาด) · ขั้นสร้างรันแบบเก็บข้อความไว้แปลเอง จึงขึ้นแค่ `✅ project มีอยู่แล้วบน Cloudflare (ข้ามขั้นสร้าง)` |

**ผลตรวจตอนเขียนหัวข้อ 9:** lint สะอาด · เทสต์ 8 ชุด **1,334 รายการ ผ่านหมด 0 ล้มเหลว**
(cf **448** · bill 205 · key 194 · ev 197 · ux 98 · cal 91 · biggo **79** · express 22) — ตัวเลขล่าสุดอยู่ท้ายหัวข้อ 10

---

## 10. บันทึกย้อนหลัง: หน้า Bindings ในแดชบอร์ดกดไม่ได้ → เจอบั๊กเงียบที่ฝังมาตลอด (Workers AI binding ไม่พร้อม)

> **ส่วน AI ในรายงานนี้เป็น snapshot ของ architecture รุ่นก่อน ไม่ใช่เส้นทางปัจจุบัน**
> ข้อความเรื่อง public-provider chat cascade และชั้น 2/3/4 ด้านล่างเป็นประวัติ ณ ตอนตรวจเท่านั้น
> ปัจจุบัน Cloudflare/Express chat และ vision ใช้ Gemini เมื่อมี `GEMINI_API_KEY` ฝั่งเซิร์ฟเวอร์ แล้ว fallback เป็น Local-0.1; Workers AI ใช้เฉพาะ Whisper speech-to-text route บน Cloudflare (Notebook และ Android live input), ไม่ใช้กับ chat/vision; Express ให้พิมพ์แทน; public-provider probes เป็น diagnostics-only
> ดูรายละเอียดปัจจุบันที่ [AI_DEPARTMENTS.md](AI_DEPARTMENTS.md), [VOICE_AI.md](VOICE_AI.md) และ [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md)

### 10.1 เจ้าของร้านรายงานว่าอะไร

เปิด Cloudflare Dashboard → Pages project → **Settings → Functions / Bindings** แล้วพบว่าเพิ่ม/แก้ binding ไม่ได้
ทุกช่องถูกล็อก พร้อมข้อความ:

```
Bindings for this project are being managed through wrangler.toml.
```

**นี่ไม่ใช่บั๊กของ Cloudflare** — เป็นพฤติกรรมที่ตั้งใจ: เมื่อโปรเจกต์มี `wrangler.toml` (ซึ่งมี `pages_build_output_dir`)
ไฟล์นั้นกลายเป็น "เจ้าของ" binding ทั้งหมด แดชบอร์ดจึงล็อกไว้กันค่าชนกัน
→ ทางเดียวที่เพิ่ม binding ได้คือแก้ใน repo แล้ว deploy ใหม่หนึ่งรอบ

### 10.2 แต่พอไปตรวจใน repo กลับเจอเรื่องที่ใหญ่กว่า: **binding Workers AI ไม่เคยมีอยู่เลย**

| จุดที่ตรวจ | สิ่งที่เจอ |
|---|---|
| `wrangler.toml` (ก่อนแก้) | มีแค่ `[[d1_databases]] binding = "DB"` + `[vars]` — **ไม่มี `[ai]` เลยสักบรรทัด** |
| `functions/_shared.ts` (ก่อนแก้) | คอมเมนต์ข้าง `Env.AI` เขียนว่า *"Workers AI binding — Cloudflare Pages ผูกให้อัตโนมัติ"* → **ไม่จริง** Pages ไม่ผูก AI ให้อัตโนมัติ ต้องประกาศเอง |
| `functions/api/chat.ts` L532/L547 | ชั้น 2 ของแคสเคด (`workersAi()` / `workersAiVision()`) ถูก gate ด้วย `if (env.AI)` → `env.AI` เป็น `undefined` ⇒ **ชั้นนี้ไม่เคยถูกรันบน production เลย** |
| `functions/api/health.ts` | `workersAiReady: Boolean(env.AI)` ⇒ เป็น `false` มาตลอด (เอกสารเราเคยเขียนว่า "บน Cloudflare จริงจะเป็น true เสมอ" → ผิด) |
| ผลต่อร้าน | ทุกคำถามที่ไม่เคยผ่านชั้นออนไลน์หลักตกไปชั้น 3 (Pollinations/DuckDuckGo — ฟรีแต่คุณภาพน้อยกว่า และมักโดนบล็อก) แล้วจบที่ชั้น 4 (Local-0.1 ภาษาอีสาน) ทั้งที่ชั้น 2 ฟรีเหมือนกันและดีกว่า |

**สรุปเป็นประโยคเดียว:** เอกสารและ UI เราโฆษณาว่าแคสเคดมี 4 ชั้น แต่บน production จริงมีแค่ 3 ชั้น — ชั้นที่ 2 ตายเงียบ ๆ
เพราะ binding ไม่เคยถูกประกาศ และไม่มีด่านไหนตรวจเรื่องนี้เลย (เทสต์ในเครื่อง mock `env.AI` เองจึงผ่านตลอด)

### 10.3 สิ่งที่แก้ในรอบนี้

| อย่าง | ที่ | ผล |
|---|---|---|
| ประกาศ binding ให้มีจริง | `wrangler.toml` += `[ai]` / `binding = "AI"` (พร้อมคอมเมนต์อธิบายว่าแดชบอร์ดล็อกไว้ ต้อง deploy ใหม่ และวิธีตรวจ) | โค้ด `env.AI` จะได้ binding จริง → ชั้น 2 + สาย vision ทำงาน |
| แก้คอมเมนต์ที่โกหก | `functions/_shared.ts` — `Env.AI` ไม่อ้างว่า Pages ผูกให้อัตโนมัติแล้ว ชี้ไปที่ `[ai]` ใน `wrangler.toml` + `/api/health` → `workersAiReady` | คนอ่านโค้ดจะไม่เข้าใจผิดซ้ำ |
| ด่านก่อน deploy | `scripts/check-cf-deploy.mjs` — สแกนไฟล์ใน `functions/` ทั้งหมด (`listFunctionFiles()`) ถ้าพบการใช้ `env.AI` แต่ `wrangler.toml` ไม่มี `[ai]` + `binding = "AI"` ⇒ **error หยุด deploy** พร้อมพิมพ์ 2 บรรทัดที่ต้องเติม / ถ้ามีครบ ⇒ `✅ binding Workers AI (AI) ประกาศไว้ใน wrangler.toml` | ป้องกันบั๊กชนิด "โค้ดเรียก binding ที่ไม่มี" ไม่ให้ขึ้น production อีก (รวมทั้งร้านที่ fork ไปใช้) |
| เครื่องตรวจของจริง | `scripts/live-ai-check.mjs` → **`npm run cf:ai:check`** | อ่าน `/api/health` + `/api/public-ai/status` ของ production (หรือ `--url http://localhost:3000`) แล้วแปลเป็นภาษาไทย: Workers AI/binding ของ transcription พร้อมไหม · แชทใช้ tier ไหน · Local-0.1 อยู่ไหม + วิธีแก้รายข้อ · exit 0/1 |
| เทสต์ล็อกไว้ | `scripts/cf-functions-test.ts` หมวด 30 (11 ข้อ) → รวม **459** | ล็อกว่า `[ai] binding = "AI"` ต้องอยู่ใน `wrangler.toml`, ด่าน `env.AI`↔binding ทำงาน, `_shared.ts` ห้ามอ้าง auto-bind อีก, และ `cf:ai:check` แยก 3 กรณีถูก (พร้อม / ไม่พร้อมบน production / Express ในเครื่องไม่ใช่ความผิดพลาด) |
| เอกสาร | `docs/DEPLOY_CLOUDFLARE.md` — ขั้นที่ 8 ใหม่ + แถวตารางปัญหา 3 แถว + แก้คำอ้างผิดใน 5.2 · `docs/AI_CASCADE_V2.md` · `README.md` | เลิกสัญญาเรื่อง "ชั้นฟรีที่ไม่เคยมีอยู่" และบอกวิธีตรวจด้วยคำสั่งเดียว |

### 10.4 สิ่งที่ลูกพี่ต้องทำ (สั้นมาก — 2 คำสั่ง)

```bash
npm run cf:release      # pull โค้ดชุดนี้ → เทสต์ 8 ชุด → build → deploy (binding [ai] จะขึ้น production ในรอบนี้)
npm run cf:ai:check     # ตรวจว่า Workers AI มีผลจริง — ต้องเห็น ✅ Workers AI พร้อม
```

ถ้ายังไม่ deploy ใหม่ `cf:ai:check` จะยังฟ้อง `❌ Workers AI ไม่พร้อม` — **ถูกต้องตามความจริง** เพราะ binding มีผลตอน deploy เท่านั้น
(แก้ `wrangler.toml` เฉย ๆ ไม่พอ) และตรวจซ้ำด้วยมือได้เสมอ:

```bash
curl -s https://motorboy-shop.pages.dev/api/health | grep workersAiReady    # ต้องได้ "workersAiReady":true
```

> หมายเหตุเรื่องโควต้า: Workers AI แผนฟรีคิดเป็น **Neurons รายวัน** ไม่ต้องมีคีย์/บัตร — จึงเป็นชั้นสำรองที่คุ้มที่สุด
> และถ้า Neurons หมด แคสเคดยังลงชั้น 3 → 4 ต่อได้ ร้านไม่เงียบ

**ผลตรวจรอบนี้:** lint สะอาด · เทสต์ 8 ชุด **1,345 รายการ ผ่านหมด 0 ล้มเหลว**
(cf **459** · bill 205 · key 194 · ev 197 · ux 98 · cal 91 · biggo **79** · express 22)

---

## 11. บันทึกย้อนหลัง: แยก AI เป็น "แผนก" ตามที่เจ้าของร้านสั่ง

> ตาราง/ลำดับ providers ในบันทึกนี้สะท้อนสถานะตอนเขียน ไม่ใช่ runtime ปัจจุบัน; chat allowlist ปัจจุบันอยู่ใน [AI_DEPARTMENTS.md](AI_DEPARTMENTS.md)

เป้าหมายที่บันทึกไว้ในรอบนั้น: *"แยกงาน AI ตามฟีเจอร์ที่เหมาะสมเป็นแผนก เพื่อให้แอปทำงานได้อย่างมีประสิทธิภาพและเฉพาะทาง"*

### 11.1 ปัญหาของสายเดียว (ก่อนแก้)

ทุกคำถามวิ่งผ่าน cascade ออนไลน์ชุดเดียวแล้วค่อย fallback ไป Local-0.1 เหมือนกันหมด ผลจริงที่เจอ:
งานเงิน/ประเมินราคาตกไปถึงแชทสาธารณะที่**เดาตัวเลขเก่งและไม่รู้ราคาร้าน** · งาน EV ตกไปถึงโมเดลที่**ปนสเปคเครื่องยนต์น้ำมัน** ·
งานรูปตกไปถึงชั้นที่**อ่านรูปไม่ได้** · คำถามคิวงาน/สต็อกซึ่ง**คำตอบอยู่ในเครื่อง**ถูกส่งขึ้นคลาวด์ให้เดา + เผาโควต้าฟรี 1,500 ครั้ง/วัน

### 11.2 สิ่งที่เพิ่ม: ตารางแผนกแหล่งเดียว `src/lib/aiDepartments.ts`

7 แผนก (หูช่าง/ตาช่าง/บัญชี/ประเมินราคา/รถไฟฟ้า/เรื่องร้าน/ช่างคุย) แต่ละแผนกมี: ลำดับชั้นของตัวเอง ·
งบเวลาของตัวเอง · ชั้นที่ตั้งใจไม่ใช้พร้อมเหตุผลภาษาไทย · และกติกา "ถามเครื่องก่อน" สำหรับงานที่ข้อมูลอยู่ในร้าน
ทั้ง **3 รันไทม์อ่านตารางเดียวกัน**: `functions/api/chat.ts` (Cloudflare), `server.ts` (Express), `SettingsModal.tsx` (หน้าตั้งค่า)
บวก `/api/health` ทั้งสองฝั่งและ `npm run cf:ai:check` — จึงไม่มีลำดับชั้นไป hard-code ซ้ำที่ไหนอีก (มีเทสต์ล็อก)

กติกาความปลอดภัยที่ล็อกด้วยเทสต์: **แผนกงานเงิน/ราคา/EV/รูป/ข้อมูลร้าน/ถอดเสียง ต้องไม่มีแชทสาธารณะในแผน
แม้ความสามารถจะครบทุกอย่าง** · ทุกแผนกต้องจบที่ Local-0.1 และขั้นสุดท้ายต้องไม่ใช่ขั้น "ถามเครื่องก่อน"
· ขั้นถามเครื่องจะยอมรับคำตอบเฉพาะตอนที่**อิงของจริง** (`grounded`: คิวงานในเครื่อง / ราคาจากบิลจริง / คู่มือ EV /
นาฬิกาเครื่อง / สถานะซิงค์-สต็อก) ถ้าเป็นแค่คำแนะนำทั่วไปจะ**ยกให้คลาวด์ตอบต่อ** ไม่ดันทุรังตอบมั่ว

### 11.3 หลักฐานจากการรันจริง (Express ในเครื่อง ใช้ Local-0.1 และปิด outbound network)

| คำถาม | แผนก | grounded/topic | ผล |
|---|---|---|---|
| "มื้อนี้มีกี่คิว" (คิวจริง 4 คิว) | 🏪 เรื่องร้าน | ✅ `appointments` | ตอบจากเครื่องทันที **"ไม่เรียก AI คลาวด์แม้ครั้งเดียว"** (นับ call แล้ว = 0) |
| "ไฟติดแต่บิดไม่ไป ซ่อมราคาเท่าไหร่" | 💰 ประเมินราคา | ✅ `bill-price` | ได้ช่วงราคาจากบิลจริง (150 บาท) + เตือนต้องถอดดูหน้างาน |
| "จักรยานไฟฟ้าชาร์จไม่เข้า" | ⚡ รถไฟฟ้า | ✅ `ev` | ได้คู่มือ EV จริง (ลำดับวินิจฉัย 6 ขั้น + ค่ามาตรฐาน + ความปลอดภัย) |
| "ออกบิลให้ลูกค้า Wave110i" (ต้นทุน 250/ค่าแรง 150) | 🧾 บัญชี | ❌ `none` | บอกตรง ๆ ว่าคลังออฟไลน์ไม่มีคำตอบแม่น; บน production มี Workers AI รองรับเมื่อ binding พร้อม |
| "โซ่ตึงเท่าไหร่ถึงจะพอดี" | 💬 ช่างคุย | ❌ `hint` | ไม่ถูกจับผิดเป็นงานราคา → ยังได้ชั้นฟรีครบเหมือนเดิม |

### 11.4 สิ่งที่ลูกพี่เห็นในแอป

- **ชิป "แผนก…"** ใต้ฟองแชททุกคำตอบ (ต่อจากดาวบอกชั้น) — รู้ทันทีว่างานนี้ใครรับ
- การ์ด **"แผนก AI ของร้าน — งานไหนใครรับผิดชอบ"** ที่ ตั้งค่า → เชื่อมต่อ AI (พร้อมเหตุผลของชั้นที่ไม่ใช้)
- ถ้าร้านเลือกสาย "ไม่ใช้คีย์" แต่งานเป็นงานเงิน/ราคา/รูป → ระบบจะไม่ให้แชทสาธารณะเดา และ**บอกเหตุผลตรง ๆ**
  ในคำตอบ/`meta.departmentNote` ไม่เงียบและไม่ทำเป็นผ่าน

### 11.5 สิ่งที่ยังไม่พิสูจน์ (พูดตรง ๆ)

ตารางแผนกบน **production** ยังไม่ได้ตรวจจากเว็บจริง (แซนด์บ็อกซ์ยิงเน็ตออกไม่ได้) — ตรวจด้วย
`npm run cf:ai:check` หลัง deploy (จะโชว์ตารางแผนกที่สร้างจากความสามารถจริง + ฟ้องถ้าแชทสาธารณะโผล่ในแผนกที่ต้องห้าม) ·
คุณภาพ JSON action block ของ Workers AI กับงานเงินยังไม่วัด; action ที่เสนอทุกอันต้องให้ช่างตรวจและยืนยันก่อนเสมอ
— หากรูปแบบไม่เหมาะ ให้ถอด `workers-ai` ออกจากแผนกบัญชีใน `aiDepartments.ts` บรรทัดเดียว)

**ผลตรวจรอบนั้น:** lint (`tsc --noEmit`) สะอาด · เทสต์ 9 ชุด 1,436 รายการ ผ่านหมด 0 ล้มเหลว
(cf 469 · bill 205 · key 194 · ev 197 · ux 98 · cal 91 · biggo 79 · express 22 · dept 81) ·
build ผ่าน · เกต `cf:release`/CI/deploy-pages รันเทสต์ 8 ชุด (เพิ่ม `test:dept`)
(ตัวเลขล่าสุดดูที่หมวด 12 ด้านล่าง)

---

## 12. รอบแก้บิลด์ APK ล่ม + ตัวเลือกอะไหล่ทีละรายการในแชท (2026-11-30)

ลูกพี่เปิด workflow บิลด์ APK แล้วมันล่ม และสั่งให้ตรวจฟีเจอร์อื่นไปพร้อมกันรอบเดียว
("จะได้แก้ไปพร้อมๆ กันทีเดียว เดียว git บ่น") — รอบนี้จึงรวม 3 เรื่องไว้ใน branch เดียว

### 12.1 บิลด์ APK ล่ม: สาเหตุจริง 2 จุด (ไม่ใช่ปัญหา SDK/Gradle)

อ่านจาก commit comment ที่ workflow แปะไว้ให้ (run `46349778474` บน main `d10b329`):

| อาการใน log | สาเหตุจริง | ที่แก้ |
|---|---|---|
| `ShellFileProvider.kt:105 Syntax error: Unclosed comment` | เขียน MIME glob (ทับตามด้วยดาว) ไว้ **ใน KDoc** — Kotlin ให้ block comment **ซ้อนกันได้** ลำดับนั้นจึงเปิดคอมเมนต์ซ้อน แล้วตัวปิดท้ายบล็อกไปปิดตัวซ้อน → คอมเมนต์ตัวนอกไม่ถูกปิด | `ShellFileProvider.kt`: เว้นวรรคคั่นในคอมเมนต์ + เขียนคำเตือนไว้ตรงนั้น |
| `Unresolved reference 'ShellFileProvider'` (MainActivity 459/868/907) | ผลลามจากข้อบน — ทั้งคลาสหายไปกับคอมเมนต์ที่ไม่ถูกปิด | หายเองเมื่อคอมเมนต์ปิดครบ |
| `'onRMSChanged' overrides nothing` + `Class '<anonymous>' is not abstract…` | ชื่อจริงใน `RecognitionListener` คือ **`onRmsChanged`** (ms ตัวเล็ก) | `MainActivity.kt`: เปลี่ยนชื่อ override + คอมเมนต์กำกับ |

บทเรียนที่บันทึกไว้ถาวร: **เครื่อง dev ไม่มี JDK/Gradle → kotlinc มีจริงที่เดียวคือ CI** ซึ่งกินเวลารอบละนาที
และ error ที่ได้อ่านยาก จึงต้องมีด่านที่ตรวจได้โดยไม่ต้องคอมไพล์

### 12.2 ด่านใหม่ `npm run android:check` (ไม่ต้องมี JDK · รันไม่ถึงวินาที)

`scripts/check-android-shell.mjs` — node ล้วน ไม่ดึง dependency จับ:

1. block comment ซ้อน/ไม่ปิดในไฟล์ Kotlin ทุกไฟล์ (บั๊กข้อ 12.1 บรรทัดแรก)
2. ชื่อเมธอด `RecognitionListener` ที่พิมพ์ผิด + implement ไม่ครบ 9 เมธอดบังคับ (พร้อมบอกว่าที่ถูกคือชื่ออะไร)
3. authority ของ FileProvider ต้องตรงกันทั้งสองฝั่ง (manifest `${applicationId}.shellfile` ↔ Kotlin)
4. สิทธิ์ที่โค้ดเรียกใช้จริงต้องประกาศใน manifest (WebView `getUserMedia`/MediaRecorder → ต้องมี `RECORD_AUDIO`; native SpeechRecognizer bridge เป็น legacy และไม่ถูกเรียกโดยเว็บปัจจุบัน)
5. แท็ก XML ใน manifest ปิดครบ (เคยพังเพราะคอมเมนต์ XML คั่นกลางรายการ attribute) + ไฟล์ `@xml/...` ที่อ้างต้องมีจริง
6. อ่าน versionCode/versionName ได้ (มือถือติดตั้งทับไม่ได้ถ้า versionCode ไม่เพิ่ม) และไม่มี `app/src/main/assets` มาบังอัปเดต

นโยบายปัจจุบัน: Web CI และ APK builds เป็น manual-only. `build-apk.yml` ยังรัน `android:check` **ก่อน** Gradle เมื่อสั่งจาก Actions; `web-ci.yml` กด Run workflow ได้ตามต้องการ. `deploy-pages.yml` ยังคง auto-deploy บน `main` พร้อม release tests ของตัวเอง. ล็อก trigger ด้วย `npm run test:cf`

### 12.3 ตัวเลือกอะไหล่ในแชท: 1 รายการ = ไม่เกิน 4 ร้าน + เปิดทีละรายการ

ของเดิม: การ์ดอะไหล่ทุกใบที่เจอถูกเทต่อท้ายข้อความแชทเป็นตั้ง ๆ → ประวัติยาว ย้อนดูยาก เลือกเข้าบิลไม่ถูก
ของใหม่ (`src/lib/biggoOfferGroups.ts` + `src/components/chat/PartOfferPicker.tsx`):

- อะไหล่ 1 รายการ แสดง **ไม่เกิน 4 ตัวเลือก/ร้าน** พร้อม **รูปจริง** (lazy + no-referrer + โหลดไม่ได้ก็บอกตรง ๆ)
- เรียงตามของที่ช่างอยากได้จริง: **คลังร้าน → มีของพร้อมส่ง → ถูกสุด** · ตัดตัวซ้ำ (ร้านเดิม+ราคาเดิม) ออก
- อะไหล่หลายรายการ → **เปิดทีละรายการ** รายการถัดไปโผล่เมื่อกด "เลือกเข้าบิล" หรือ "ข้ามรายการนี้" แล้วเท่านั้น
- รายการที่ตัดสินใจแล้ว **ยุบเหลือบรรทัดเดียว** (ชื่อ + ร้าน + ราคาจริง + "เข้าบิลแล้ว") และมีปุ่ม "เลือกใหม่"
- ถ่ายรูปอะไหล่ส่งเข้าแชท → ค้นร้านที่ขายของหน้าตาเดียวกันผ่าน BigGo Open API **ขนานไปกับ AI** (ไม่เพิ่มเวลารอ
  มี timeout 15 วิในตัว และค่อยตามมาแนบทีหลัง — BigGo ล่มก็ไม่ทำให้แชทค้าง)
- ตัวที่ไม่มีราคาในระบบ: ปุ่มเปลี่ยนเป็น **"เลือก (ระบุราคา)"** และสรุปบอกตรง ๆ — กฎร้านคือห้ามเดาราคา
- พิสูจน์ด้วยการเรนเดอร์จริง (SSR smoke test ใน `npm run test:biggo` หมวด 12): เปิดครั้งแรกได้การ์ด 4 ใบ →
  เลือกแล้วเหลือการ์ด 1 ใบของรายการถัดไป → เลือกครบเหลือ 0 ใบ 0 รูป และ HTML สั้นลงกว่าครึ่ง

### 12.4 ผังอะไหล่แท้ OEM: จาก "พังเงียบ" เป็น "บอกได้ว่าพังที่ใคร"

ฟีเจอร์นี้พึ่งเว็บต้นทาง `suparat.net` ที่เราควบคุมไม่ได้ และเดิมทุกความล้มเหลวตอบข้อความเดียว
("ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า") จึงไม่มีทางรู้ว่าเน็ตเซิร์ฟเวอร์ออกไม่ได้ / ต้นทางบล็อกบอต /
เขาย้าย URL / ตอบเป็นหน้า HTML แทน JSON / โครงสร้างหน้าเปลี่ยน

- `functions/_fiche.ts`: เพิ่ม `PssError` + `pssFailure()` + `pssParseJson()` → ทุก error พก
  `reason` (`upstream_http`/`network`/`timeout`/`not_json`/`empty_result`/`bad_html`/`bad_input`) +
  `upstreamStatus` + `hint` (วิธีแก้) และ **ตอบ 200 แต่ข้อมูลว่างก็ถือว่าเป็นความล้มเหลว**
- ทั้ง 6 endpoint (`models`/`variants`/`pages`/`diagram`/`search`/`matches`) แก้ทั้งฝั่ง Pages Functions
  **และ Express ใช้ตัวช่วยชุดเดียวกัน** (import จาก `functions/_fiche.ts` — ไม่เขียนซ้ำจนค่อย ๆ เพี้ยน)
- หน้าคลังภาพช่าง: แสดงเหตุผลจริง + วิธีแก้ + ปุ่ม **"🔄 ลองใหม่อีกครั้ง"** ที่ทำงานเดิมซ้ำ (ไม่ใช่รีเฟรชทั้งหน้า)
- สคริปต์เดินตรวจทั้งสาย: `npm run cf:fiche:check` (ดู `docs/PARTS_PICKER_FICHE.md`)

### 12.5 สิ่งที่ยังไม่พิสูจน์ (พูดตรง ๆ)

| เรื่อง | สถานะ | วิธีพิสูจน์ |
|---|---|---|
| บิลด์ APK ผ่านจริง | **ผ่าน**: GitHub Actions `assembleDebug + upload artifact` สำเร็จบน PR #89 merge candidate `2cb8429`; sandbox ไม่มี JDK/Gradle จึงไม่ได้คอมไพล์ในเครื่อง | [Run 48156235907](https://github.com/sirisakboy/motorboy-shop/actions/runs/48156235907) · artifact `motorboy-shell-debug-apk` |
| ผังอะไหล่แท้ใช้ได้กับต้นทางจริง | แซนด์บ็อกซ์ **ยิงเน็ตออกไม่ได้** (`curl` → `http=000`) — ตรวจได้แค่ว่า endpoint ตอบถูกรูปและบอกเหตุผลตรง | รัน `npm run cf:fiche:check` บนเครื่องร้าน (เน็ตออกได้) แล้วดูว่าพังขั้นไหน reason อะไร |
| ค้นรูปผ่าน BigGo ในแชท | ยังไม่เคยพิสูจน์ end-to-end กับรูปอะไหล่จริง (ใบรับรองอยู่บนเซิร์ฟเวอร์เท่านั้น) | `npm run cf:biggo:check -- <รูปอะไหล่จริง.jpg>` แล้วถ่ายรูปลงแชทดูตัวเลือก 4 ร้าน |

### 12.6 ป้าย "เคสที่กำลังตรวจเช็ค" → แผงควบคุมเคส (ลูกพี่สั่งเพิ่มในรอบเดียวกัน)

> "ปุ่ม เปิดเคสใหม่ ย้ายไปใช้ป้าย เคสที่กำลังซ่อม เพิ่มฟังชั่น บุทตัน เปิดเคสเลือกรุ่นรถ เข้าไป ได้เลย
>  มันแค่ป้าย โชว์สถานะ เฉยๆ อัปเกรดมันให้มีประโยชน์เพิ่มขึ้น"

| เดิม | ใหม่ |
|---|---|
| ป้ายโชว์ข้อความสถานะอย่างเดียว (`ยังไม่เลือกรุ่น` เมื่อไม่มีเคส) | กดได้จริง: **เปิดเคส · เลือกรุ่นรถ** (ปุ่มหลัก 48dp) · กดชื่อรุ่นรถ = **เปิดบิลเคสนั้น** · ไม่มีเคส = ปุ่มเชิญเปิดเคส |
| ปุ่ม "เปิดเคสใหม่" ซ่อนในเมนูแดชบอร์ดที่ต้องกด "เครื่องมือจัดการงานซ่อม" กางก่อน | ย้ายมาอยู่ป้ายนี้ (เห็นทุกจอ ไม่ถูกโมดัลบัง) และ**เอาปุ่มในแดชบอร์ดออก** — ไม่ซ้ำสองที่ให้ช่างงง |
| ไม่รู้ว่าเคสนี้มีงานอะไรติดอยู่บ้าง | แถวสรุป `อะไหล่ N · ค่าแรง M · รวม ฿X` จาก `activeJob` จริง (ไม่มีงาน → ไม่ขึ้นแถว ไม่โชว์ ฿0) กดแล้วเปิดบิลต่อ |
| – | จอแคบ 360dp: ปุ่มหลักยืดเต็มแถว ปุ่มรองย่อเป็นไอคอน 44dp (มี `title`) ชื่อลูกค้า/ทะเบียน truncate ไม่ดันปุ่มตกแถว |

ของเดิมไม่หาย: ป้ายสถานะงาน 4 สถานะ · ชื่อลูกค้า · ทะเบียน · โหมดมือเลอะ · แถบเมนูมือถือ 5 ปุ่ม
ล็อกด้วย `npm run test:ux` หมวด O (17 ข้อ) → ux จาก 98 เป็น **115** ข้อ

### 12.7 รอบจัดปุ่มซ้ำซ้อน (2026-11-30 รอบ 2 — ตามสกรีนช็อตมาร์ค ✓/✗/✗)
ลบแถบมือถือแถวที่ 2 (`MobileBottomNav`) และปุ่มซ้ำการกระทำเดิมทั่วจอ (เปิดเคสซ้อนในป้าย · แท็บเปิดเคส/มือเลอะ ·
ปุ่มเปิดบิล 3 จุด · การ์ดสแกนซ้ำหัวจอ · CTA ออกบิลใบแรก) ตามกติกา**หนึ่งการกระทำ = ปุ่มเดียวต่อจอ**
→ `test:ux` หมวด O เขียนใหม่ 18 ข้อ + หมวด P ใหม่ 3 ข้อ → ux จาก 115 เป็น **119** ข้อ · ดู `docs/MOBILE_UX_GUIDELINE.md` ต้นแบบที่ 3

**ผลตรวจรอบนี้:** lint (`tsc --noEmit`) สะอาด · เทสต์ **9 ชุด 1,561 รายการ ผ่านหมด 0 ล้มเหลว**
(cf **519** · biggo **133** · bill 205 · key 194 · ev 197 · **ux 119** · cal 91 · express 22 · dept 81) ·
build ผ่าน · ด่าน `npm run android:check` ผ่านทั้ง 8 ข้อ · เกต CI/deploy ยังรันเทสต์ **8 ชุด** เท่าเดิม
(การตรวจ shell/Gradle แบบเต็มอยู่ใน manual workflows `web-ci.yml` + `build-apk.yml`; Pages release ยังมีชุด regression tests ของ shell Android)
