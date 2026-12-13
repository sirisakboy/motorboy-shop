# พรอมต์สร้าง AI Mascot UI — ฉบับ Racing MotorBoy (RCMB)

ฉบับปรับจากพรอมต์ต้นแบบให้ตรงกับงานของร้านซ่อมมอเตอร์ไซค์ และตรงกับของจริงในโปรเจกต์นี้
(`src/components/mascot/`) — เฉพาะ **UI + การแสดงผล** ไม่มี logic ธุรกิจ

รายละเอียด 7 ลุคสุ่มวันปกติ + 3 ลุคปฏิทิน (ชุดไทย/เทศกาล/ไว้อาลัย) และกติกาไม่ซ้ำวันก่อนอยู่ใน [`RCMB_MASCOT_KIT_SPEC.md`](RCMB_MASCOT_KIT_SPEC.md)

> **สถานะ audit 2026-11-12:** ข้อกำหนดด้าน hit area ด้านล่างเป็นเป้าหมาย ไม่ใช่การรับรอง source ปัจจุบันผ่านแล้ว; `MascotBubble` ยังมีปุ่มหลัก `h-8`, input/send `h-9`. สถานะ critical ใช้ cue คงที่; processing มี motion เบามากและปิดได้ด้วย reduced-motion. รายละเอียด source/reduced-motion อยู่ใน [`FULL_SYSTEM_AUDIT_PLAN.md`](FULL_SYSTEM_AUDIT_PLAN.md)

ดูทุกสถานะได้ที่ `/?mascot-demo` (ไม่ต้องต่อ backend)

## สิ่งที่ปรับจากต้นแบบ และเหตุผล

| หัวข้อ | ต้นแบบ | ฉบับของเรา | เหตุผล |
| --- | --- | --- | --- |
| ตัวละคร | หนุ่มแจ็คเก็ตหนังโลโก้ M | ช่าง RCMB เสื้อทีมดำ-แดง ชูนิ้วโป้ง | ตรงแบรนด์ร้าน |
| สีแบรนด์ AI | ม่วง `#7C6CFF` | อำพัน `#F5B544` | สีผู้ช่วยที่ใช้ทั้งแอป |
| สีเตือน | `#FFB86B` | ส้ม `#FF8A4C` | ต้องแยกจากอำพันให้ออก |
| z-index | 40 | overlay 95 · แชทเต็ม 90 | อยู่เหนือเฉพาะ workspace ที่อนุญาต (เช่น OEM z-90); ซ่อนเมื่อ modal/lightbox เต็มจอเปิดเพื่อไม่ทับฟอร์มหรือปุ่มสำคัญ |
| ความสูงตัวละคร | 190 / 220 / 88 | จอใหญ่เท่าเดิม · มือถือ 140 / 160 / 76 | จอมือถือหน้างานเล็ก ไม่บังรายการ |
| ตำแหน่งเริ่มต้น | ขวาล่าง 12px | ขวาล่าง 12px · มือถือยกขึ้น 68px | เว้นแถบเมนูล่าง |
| กล่องข้อความ | 232 / 264px | 264 / 300px | ข้อความไทย + ทางลัดคำถาม |
| ตัวอักษร | ข้อความ 11px ปุ่ม 10px | body เป้าหมาย 16px · ปุ่ม/ข้อความสำคัญ ≥14px · metadata ที่ไม่สำคัญ ≥12px | อ่านได้บนมือถือโดยไม่แลกกับ hit area เล็ก |
| สลับฝั่งกล่อง | ซ้าย ↔ ขวา | ซ้าย → ขวา → เหนือ/ใต้ ตามที่ว่าง | จอมือถือกว้างไม่พอวางข้างเมื่อลากไปกลางจอ |
| ปุ่ม "ซ่อน" | หายไปเลย | เหลือชิป "AI · เงียบ" | ช่างต้องเรียกกลับได้เสมอ |
| เพิ่ม | — | ทางลัดคำถามของหน้านั้น (สูงสุด 3) + ป้ายวัน/วันที่/วันสำคัญแบบอ่านผ่านตา | ช่วยจำวัน โดยไม่เพิ่มปุ่มหรือ workflow ใหม่ |
| เพิ่ม | — | ชุดเปลี่ยนวันละครั้งจาก `outfitId` ที่ adapter ส่งมา; วันสำคัญใช้ event look | ชุดเป็นสัญญาณว่าวันนี้ไม่ใช่วันเดิม ไม่ใช่ปุ่มสุ่มหรือข้อมูลธุรกิจ |
| เพิ่ม | — | ป้าย "โฟกัส: <ชื่อหน้า>" 4 วิ เมื่อเปลี่ยนหน้า | ให้รู้ว่า AI ตามมาหน้าไหน โดยไม่เด้งกล่อง |
| เพิ่ม | — | ปุ่มหลัก = "เปิดแชทเต็ม" | คำตอบยาว / การ์ดอะไหล่ / ส่งรูป-เสียง อยู่ในแชทเต็ม |

## PROMPT A — สร้างคอมโพเนนต์มาสคอต (UI only)

```text
สร้าง UI คอมโพเนนต์ "AI Mascot Overlay" สำหรับเว็บแอป Racing MotorBoy (ผู้ช่วยร้านซ่อมมอเตอร์ไซค์)
เป็น React + TypeScript + Tailwind  ชื่อตัวละคร: RCMB

สำคัญ: ทำ "เฉพาะ UI/การแสดงผล"
- ห้ามเขียน logic วิเคราะห์ ตัดสินใจ business rule หรือเรียก API
- รับทุกอย่างทาง props (state, message, accent, isBusy, stats, suggestions, `outfitId`, `weekdayLabel`, `dateLabel`, `occasionLabel`) แล้วเรนเดอร์ตามนั้น
- ป้ายวัน/วันที่และชื่อวันสำคัญคำนวณจาก adapter/calendar provider; component แสดงค่าที่ได้รับเท่านั้น ไม่เดาปฏิทินเอง
- ชุดเปลี่ยนเมื่อ adapter ส่ง `outfitId` ใหม่ตามวัน/วันสำคัญเท่านั้น; ห้ามสุ่มใน render, ห้ามมีปุ่มเปลี่ยนชุดกลางวัน
- ห้ามแต่งตัวเลข/ข้อความเทียม แสดงเฉพาะค่าที่ได้รับ
- มีหน้า demo ป้อน state ปลอมดูได้ทุกสถานะ

ไฟล์:
1. MascotOverlay.tsx — ตัวละครลอย + จัดตำแหน่งกล่อง
2. MascotBubble.tsx — กล่องข้อความ
3. mascot.types.ts — type ของ state/props
4. mascot.demo.tsx — หน้ารวมทุกสถานะ
5. mascot.css — token สี + อนิเมชัน
6. useMascotUi.ts — สถานะเปิดกล่อง/ย่อ/เงียบ (จำค่าใน localStorage)

=== ตำแหน่งและขนาด ===
- position: fixed, z-index 95; wrapper pointer-events: none · แชทเต็มใช้ z-index 90
- เมื่อ full-screen modal/lightbox หรือ camera/voice critical control เปิด ให้ซ่อน overlay ทั้งตัว; อนุญาตให้อยู่เหนือ workspace เฉพาะเมื่อ surface ระบุชัด (เช่น `data-mascot-may-show="true"`); ห้ามใช้ z-index เพื่อทับฟอร์มหรือ modal
- เริ่มต้นมุมขวาล่าง 12px + safe-area · จอ < 1024px ยกขึ้น 68px เว้นแถบเมนูล่าง
- ตัวละครสูง: จอ ≥ 640px = 190 / 220 (กำลังคุย) / 88 (ย่อ) · มือถือ = 140 / 160 / 76
- ตัวละครเป็นภาพพื้นโปร่งใส ไม่มีกรอบ drop-shadow 0 10px 22px rgba(0,0,0,.55)
- กล่องข้อความกว้าง 264px (≥ 640px: 300px) ไม่เกิน 100vw-24px, radius 20px, padding 12px,
  พื้นโปร่งแสง + backdrop-blur, เงา 0 10px 30px rgba(0,0,0,.45), หางชี้ 10px หมุน 45°
- วางกล่องด้านซ้ายของตัวละครก่อน ถ้าไม่พอให้ไปขวา ถ้าไม่พอทั้งสองฝั่งให้ซ้อนเหนือ/ใต้ (ไม่มีหาง)
  กล่องต้องไม่ล้นจอทุกกรณี และเลื่อนในกล่องได้เมื่อสูงเกิน

=== สถานะ (แสดงผลอย่างเดียว) ===
- `MascotActivity` แยกจากภาพท่า (`MascotPose`): idle=พร้อมใช้งาน, welcome=ทักทาย, explain=อธิบาย, think=กำลังคิด, working=กำลังประมวลผล, scanning=กำลังตรวจสอบ, connecting=กำลังเชื่อมต่อ, waiting=รอการตอบสนอง, success=สำเร็จ, alert=แจ้งเตือน, error=เกิดข้อผิดพลาด, tired=พักผ่อน, happy=ดีใจ
- ปัจจุบัน map activity ไปยังภาพท่าหลัก 6 ภาพที่มีอยู่โดยใช้ fallback เดิม; สถานะที่ไม่มี art ใหม่ห้ามทำตัวละคร/ชุดคนละเวอร์ชันขึ้นมาเอง
- connecting ใช้เมื่อเริ่มคำขอออนไลน์จริง, scanning เมื่อมี media แนบ, working/think เมื่อมี metadata จากระบบ, waiting เมื่อไม่มี token/activity 6.5 วินาที, explain เมื่อเริ่มแสดงข้อความ, success ชั่วคราว 1.8 วินาที, error เมื่อ request ล้มเหลว, tired เมื่อ offline, happy เมื่อมีคำตอบใหม่
- สถานะ processing/waiting แสดง label และ indeterminate activity bar ขนาดเล็ก (ไม่มีเปอร์เซ็นต์ progress ปลอม); busy state ยังอ่านได้เมื่อปิด motion
- talking: เปิดกล่อง ตัวละครขยาย
- minimized: ย่อ กล่องพับ
- quiet: ชิปเล็ก "AI · เงียบ" (ถ้ามีคำตอบใหม่ต่อท้าย "· มีคำตอบใหม่") กดเพื่อเรียกกลับ
- hidden: return null (ใช้ตอนโหมดโทร/มือเลอะ และตอนเปิดแชทเต็ม)
- accent warning / critical: ขอบกล่องเปลี่ยนสี + ป้ายไอคอนและข้อความ; critical ใช้สัญญาณคงที่ที่มองเห็นชัด ห้ามกระพริบ/pulse

=== ลุคประจำวัน (เป็น prop ไม่ใช่ AI state) ===
- ใช้ `outfitId` จาก adapter; เปลี่ยนเฉพาะเครื่องแต่งกายตามวัน/occasion ที่ adapter ยืนยัน ไม่สุ่มใน render และไม่เปลี่ยนหน้า/ท่าทาง/ความหมาย AI

=== ป้ายวัน/วันที่ (เห็นได้เมื่อ mascot แสดงอยู่) ===
- ชิปบรรทัดเดียวใกล้ตัวละคร: `วันนี้ · <วันในสัปดาห์> <วันที่> <เดือน> พ.ศ.<ปี> · <วันสำคัญถ้ามี>`
- ตอนย่อ/เงียบให้คงชิปแบบสั้น เช่น `<วันย่อ> <วันที่> <เดือน>`; ซ่อนพร้อม mascot เฉพาะเมื่อ state เป็น `hidden`
- แสดงวัน/วันที่ก่อนชื่อวันสำคัญ; ถ้าไม่มีวันสำคัญให้ตัดส่วนท้ายออก ไม่สร้างข้อความแทนเอง; แสดง occasion หลักเพียงรายการเดียว
- วันสำคัญอาจเป็นวันหยุดไทย/วันพระ/เทศกาล หรือวันที่ผู้ใช้กำหนด เช่น ร้านหยุด/อบรมช่าง; แสดงเฉพาะค่าที่ calendar provider ส่งมา
- รับ `weekdayLabel`, `dateLabel`, `occasionLabel` จาก props; ใช้ locale/timezone ที่ adapter ตั้งไว้ (MotorBoy: `th-TH`, `Asia/Bangkok`)
- ใช้ตัวอักษรอ่านชัด (เป้าหมาย 14px), contrast สูงทั้งพื้นสว่าง/มืด; ไม่ใช้สี/animation ที่ทำให้ตกใจ และไม่ยัดปฏิทินหรือราคาไว้ในกล่อง

=== ในกล่องข้อความ (บน → ล่าง) ===
1. หัว: RCMB 12px ตัวหนา + ไอคอน + "· <ชื่อหน้าที่โฟกัส>" + ปุ่มย่อ (chevron) ที่มี hit area ตามเกณฑ์มือถือ
2. ป้ายระดับเตือน (เฉพาะ warning/critical): ไอคอน + ข้อความอย่างน้อย 14px; ห้ามพึ่งสีหรือการกระพริบอย่างเดียว
3. ข้อความ body เป้าหมาย 16px, line-height relaxed, role="status" aria-live="polite", สูงสุด ~176px แล้วเลื่อน
4. การ์ดตัวเลขของหน้า (สูงสุด 3 ช่อง): metadata 12px, ค่าตัวเลขสำคัญ 14px ขึ้นไป
5. ทางลัดคำถามสูงสุด 3 ข้อ (ข้อความอย่างน้อย 14px, ตัดคำด้วย …; target ตามเกณฑ์ด้านล่าง) — ซ่อนตอน busy; ป้ายวันอยู่ใกล้ตัวละคร ไม่ใส่ปุ่มสุ่มชุดใหม่
6. ปุ่มหลัก 1 ปุ่มเต็มความกว้าง มี hit area อย่างน้อย 48×48 CSS px และข้อความอย่างน้อย 14px ตัวหนา
7. ช่องพิมพ์ + ปุ่มส่ง (disabled เมื่อว่าง/กำลังคิด) — input 16px และ hit area ของช่อง/ปุ่มส่งอย่างน้อย 48px สูง
8. แถวล่าง: "ให้ AI พูด" · "เสียงเปิด/เงียบอยู่" · "ซ่อน" — ข้อความอย่างน้อย 14px และแต่ละปุ่มมี hit area ตามเกณฑ์ด้านล่าง

=== เกณฑ์ hit area / การอ่านบนมือถือ ===
- ทุก control ที่แตะได้อย่างน้อย 44×44 CSS px บนเว็บ และ 48×48 CSS px ใน Android WebView; primary action อย่างน้อย 48×48 CSS px
- ใช้กับปุ่มตัวละคร/ชิปเงียบ/ย่อ/เมนูหน้า/รีเฟรช/ทางลัด/อนุมัติ/ปุ่มหลัก/input-send/เสียง/ปิดเสียง/ซ่อนทั้งหมด; ขนาดไอคอนหรือกรอบภาพที่เห็นเล็กได้เฉพาะเมื่อ hit area จริงยังผ่าน
- เว้นปุ่มที่อยู่ติดกันอย่างน้อย 8px; ข้อความ body เป้าหมาย 16px, label/control สำคัญ ≥14px, metadata รอง ≥12px และ input ≥16px

=== ปฏิสัมพันธ์ ===
- ลากด้วย pointer events (touch-action: none), cursor grab/grabbing, clamp ในจอ เว้นขอบ 8px
- จำตำแหน่งใน localStorage
- กดตัวละคร = เปิด/ปิดกล่อง · Esc ปิดกล่อง
- คีย์บอร์ด: Tab โฟกัส (ring 2px offset 2px), Enter/Space เปิดกล่อง, ลูกศร 16px (Shift 48px)
- aria-label: "RCMB — <สถานะ>. ลากเพื่อย้าย กดเพื่อเปิดกล่องข้อความ"
- เปลี่ยนหน้าที่โฟกัส → ป้าย "โฟกัส: <ชื่อหน้า>" เหนือหัว 4 วินาที (ไม่เด้งกล่องเอง)

=== อนิเมชัน ===
- idle ลอย translateY 0 → -3px ใน 8s; processing ขยับขึ้นไม่เกิน 1.5px/scale 0.4% ใน 6s; waiting ขึ้นไม่เกิน 1px ใน 9s
- activity bar เคลื่อนช้า 3.4s เพื่อบอกว่ากำลังรอ โดยไม่แสดงตัวเลขหรือเปอร์เซ็นต์ที่ระบบไม่ได้รายงาน; success ไม่เด้งและไม่ฉลองเกินเรื่อง
- เปิดกล่อง 300ms · เปลี่ยนสี/ขนาด 400ms
- หยุด animation และ transition ทุกชนิดเมื่อ `prefers-reduced-motion: reduce` ทั้ง overlay และ full chat panel; สถานะ busy ยังมีข้อความคงที่ให้อ่าน
- ห้าม bounce, shake, กะพริบเตือน หรือหมุนวนต่อเนื่อง; ไม่ใช้ fast spinner เป็นสัญญาณหลักของงานค้าง

=== สี ===
การ์ด #1C1F2E · พื้นยุบ #141725 · เส้น rgba(255,255,255,.09)
ข้อความ #ECEAF4 · รอง #A7A4B8 · จาง #8B88A0
ปกติ (อำพัน) #F5B544 · เตือน #FF8A4C · ผิดพลาด #F4A6A6 (ไม่ใช้แดงล้วน)
มุมโค้ง: กล่อง 20 · ปุ่ม 14 · ทางลัด 10 · input 12 · ชิป 999

=== กติกา ===
- มาสคอตตัวเดียวบนจอ (พบตัวที่สอง console.warn)
- ไม่บังงาน: ลากหนีได้ ย่อได้ ซ่อนได้
- สีไม่ใช่ตัวบอกความหมายอย่างเดียว
- ห้ามลดขนาดเพื่อประหยัดพื้นที่จนอ่านไม่ออก: body เป้าหมาย 16px, label/control สำคัญ ≥14px, metadata รอง ≥12px และ input ≥16px
```

## PROMPT B — ภาพตัวละคร

```text
Full-body 3D stylized character mascot (Pixar-like soft shading, clean even studio lighting):
friendly Thai motorcycle mechanic, short swept-back black hair, light stubble, confident warm smile,
thumbs up with right hand, left arm relaxed.
Outfit: black and dark-red racing pit-crew shirt with large white "RCMB" lettering on the chest,
brown work cargo pants with a small tool pouch on the belt, black work boots, black wristwatch.
Entire figure head to boots, centered, front view, neutral stance, margin around the figure.
Background: perfectly flat solid chroma green (#00FF00), no gradient, no floor, no shadow under the feet,
no props, no extra text, no watermark. Nothing green on the character.
```

ลบพื้นเขียวออกแล้วบันทึกเป็น WebP โปร่งใสสูง 520px

**ชุดท่าทางฐาน (มี 6 ท่า — `src/assets/images/mascot/rcmb_<ท่า>.webp`, รวม ~138 kB)**
ภาพที่มีอยู่เป็นท่าของชุดทีมช่างฐานเท่านั้น; การผลิตภาพสำหรับ wardrobe 7+3 และคู่ `outfitId × poseId` ให้ยึด [`RCMB_MASCOT_KIT_SPEC.md`](RCMB_MASCOT_KIT_SPEC.md) เพื่อไม่ให้ prompt ชุดฐานทับ outfit ที่เลือก
สั่งภาพท่าของชุดฐานทีละภาพโดยแนบภาพท่าแรกเป็นตัวอ้างอิง แล้วเปลี่ยนเฉพาะย่อหน้า "New pose":

```text
The exact same 3D stylized character as the reference image (same face, hair, RCMB shirt, cargo pants,
boots, wristwatch, shading, lighting, proportions and colors). New pose: <ท่า>.
Full body head to boots, centered, front view. Background: flat solid chroma green (#00FF00),
no floor, no shadow, no props, no text. Nothing green on the character.
```

| ท่า | คำสั่งท่า | ใช้เมื่อ |
| --- | --- | --- |
| `idle` | arms crossed, friendly confident smile | ยืนรอ / ย่ออยู่ |
| `explain` | index finger raised, other hand on hip, talking | เปิดกล่องข้อความ กำลังคุย |
| `think` | hand on chin, eyes up to the side | กำลังคิดคำตอบ |
| `alert` | surprised, both palms forward "careful" | ส่งข้อความไม่สำเร็จ |
| `tired` | shoulders dropped, weary apologetic half-smile | ออฟไลน์ |
| `happy` | thumbs up, warm smile | มีคำตอบใหม่ที่ยังไม่ได้เปิด |

ทุกภาพต้องจัดกลางบนผืนขนาดเท่ากัน (204×520) เพื่อให้สลับท่าแล้วตัวละครไม่ขยับ
คอมโพเนนต์ซ้อนทุกท่าไว้แล้วสลับด้วย opacity 300ms (ไม่กระพริบ ไม่ต้องรอโหลด)

## Checklist
- [ ] มาสคอตตัวเดียว ลากหนี / ย่อ / ซ่อนได้ และเรียกกลับได้เสมอ
- [ ] ทุกสถานะดูได้ที่ `/?mascot-demo`
- [ ] คีย์บอร์ดครบ (โฟกัส / เปิด / ย้าย / Esc) และมี aria-label
- [ ] กล่องข้อความไม่ล้นจอ ไม่ว่าลากตัวละครไปตรงไหน
- [ ] สีมีข้อความ/ไอคอนกำกับ
- [ ] ปิดอนิเมชันเมื่อ reduce motion
- [ ] ไม่มี logic ธุรกิจ / API ในคอมโพเนนต์ UI
