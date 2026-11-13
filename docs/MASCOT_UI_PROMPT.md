# พรอมต์สร้าง AI Mascot UI — ฉบับ Racing MotorBoy (RCMB)

ฉบับปรับจากพรอมต์ต้นแบบให้ตรงกับงานของร้านซ่อมมอเตอร์ไซค์ และตรงกับของจริงในโปรเจกต์นี้
(`src/components/mascot/`) — เฉพาะ **UI + การแสดงผล** ไม่มี logic ธุรกิจ

ดูทุกสถานะได้ที่ `/?mascot-demo` (ไม่ต้องต่อ backend)

## สิ่งที่ปรับจากต้นแบบ และเหตุผล

| หัวข้อ | ต้นแบบ | ฉบับของเรา | เหตุผล |
| --- | --- | --- | --- |
| ตัวละคร | หนุ่มแจ็คเก็ตหนังโลโก้ M | ช่าง RCMB เสื้อทีมดำ-แดง ชูนิ้วโป้ง | ตรงแบรนด์ร้าน |
| สีแบรนด์ AI | ม่วง `#7C6CFF` | อำพัน `#F5B544` | สีผู้ช่วยที่ใช้ทั้งแอป |
| สีเตือน | `#FFB86B` | ส้ม `#FF8A4C` | ต้องแยกจากอำพันให้ออก |
| z-index | 40 | 85 (แชทเต็ม 90) | ต้องลอยทับหน้าต่างเครื่องมือ (z-50/60) ได้ |
| ความสูงตัวละคร | 190 / 220 / 88 | จอใหญ่เท่าเดิม · มือถือ 140 / 160 / 76 | จอมือถือหน้างานเล็ก ไม่บังรายการ |
| ตำแหน่งเริ่มต้น | ขวาล่าง 12px | ขวาล่าง 12px · มือถือยกขึ้น 68px | เว้นแถบเมนูล่าง |
| กล่องข้อความ | 232 / 264px | 264 / 300px | ข้อความไทย + ทางลัดคำถาม |
| ตัวอักษร | ข้อความ 11px ปุ่ม 10px | ข้อความ 13px · ปุ่ม 11px · ทางลัด 12px · หัว 10px | ช่างอ่านระหว่างทำงาน มือเลอะ จอห่างตา |
| สลับฝั่งกล่อง | ซ้าย ↔ ขวา | ซ้าย → ขวา → เหนือ/ใต้ ตามที่ว่าง | จอมือถือกว้างไม่พอวางข้างเมื่อลากไปกลางจอ |
| ปุ่ม "ซ่อน" | หายไปเลย | เหลือชิป "AI · เงียบ" | ช่างต้องเรียกกลับได้เสมอ |
| เพิ่ม | — | ทางลัดคำถามของหน้านั้น (สูงสุด 3) + ปุ่มสุ่มชุดใหม่ | หัวใจของงาน: ถามไวไม่ต้องพิมพ์ |
| เพิ่ม | — | ป้าย "โฟกัส: <ชื่อหน้า>" 4 วิ เมื่อเปลี่ยนหน้า | ให้รู้ว่า AI ตามมาหน้าไหน โดยไม่เด้งกล่อง |
| เพิ่ม | — | ปุ่มหลัก = "เปิดแชทเต็ม" | คำตอบยาว / การ์ดอะไหล่ / ส่งรูป-เสียง อยู่ในแชทเต็ม |

## PROMPT A — สร้างคอมโพเนนต์มาสคอต (UI only)

```text
สร้าง UI คอมโพเนนต์ "AI Mascot Overlay" สำหรับเว็บแอป Racing MotorBoy (ผู้ช่วยร้านซ่อมมอเตอร์ไซค์)
เป็น React + TypeScript + Tailwind  ชื่อตัวละคร: RCMB

สำคัญ: ทำ "เฉพาะ UI/การแสดงผล"
- ห้ามเขียน logic วิเคราะห์ ตัดสินใจ business rule หรือเรียก API
- รับทุกอย่างทาง props (state, message, accent, isBusy, stats, suggestions) แล้วเรนเดอร์ตามนั้น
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
- position: fixed, z-index 85 (ต้องอยู่เหนือโมดัลของแอป), wrapper pointer-events: none
- เริ่มต้นมุมขวาล่าง 12px + safe-area · จอ < 1024px ยกขึ้น 68px เว้นแถบเมนูล่าง
- ตัวละครสูง: จอ ≥ 640px = 190 / 220 (กำลังคุย) / 88 (ย่อ) · มือถือ = 140 / 160 / 76
- ตัวละครเป็นภาพพื้นโปร่งใส ไม่มีกรอบ drop-shadow 0 10px 22px rgba(0,0,0,.55)
- กล่องข้อความกว้าง 264px (≥ 640px: 300px) ไม่เกิน 100vw-24px, radius 20px, padding 12px,
  พื้นโปร่งแสง + backdrop-blur, เงา 0 10px 30px rgba(0,0,0,.45), หางชี้ 10px หมุน 45°
- วางกล่องด้านซ้ายของตัวละครก่อน ถ้าไม่พอให้ไปขวา ถ้าไม่พอทั้งสองฝั่งให้ซ้อนเหนือ/ใต้ (ไม่มีหาง)
  กล่องต้องไม่ล้นจอทุกกรณี และเลื่อนในกล่องได้เมื่อสูงเกิน

=== สถานะ (แสดงผลอย่างเดียว) ===
- idle: ลอยขึ้นลงเบาๆ ไม่มีกล่อง
- talking: เปิดกล่อง ตัวละครขยาย
- busy (isBusy): spinner ในจุดสถานะ + ในกล่อง
- minimized: ย่อ กล่องพับ
- quiet: ชิปเล็ก "AI · เงียบ" (ถ้ามีคำตอบใหม่ต่อท้าย "· มีคำตอบใหม่") กดเพื่อเรียกกลับ
- hidden: return null (ใช้ตอนโหมดโทร/มือเลอะ และตอนเปิดแชทเต็ม)
- accent warning / critical: ขอบกล่องเปลี่ยนสี + ป้ายไอคอนและข้อความ + จุดกระพริบเมื่อ critical

=== ในกล่องข้อความ (บน → ล่าง) ===
1. หัว: RCMB 10px ตัวหนา tracking-wide + ไอคอน + "· <ชื่อหน้าที่โฟกัส>" + ปุ่มย่อ (chevron)
2. ป้ายระดับเตือน (เฉพาะ warning/critical): จุด + ไอคอน + ข้อความ
3. ข้อความ 13px line-height relaxed, role="status" aria-live="polite", สูงสุด ~176px แล้วเลื่อน
4. การ์ดตัวเลขของหน้า (สูงสุด 3 ช่อง): ป้าย 10px, ตัวเลข font-mono 12px
5. ทางลัดคำถาม สูงสุด 3 ข้อ (12px, ตัดคำด้วย …) + ปุ่มสุ่มชุดใหม่ — ซ่อนตอน busy
6. ปุ่มหลัก 1 ปุ่ม เต็มความกว้าง สูง 32px 11px ตัวหนา
7. ช่องพิมพ์ + ปุ่มส่ง (disabled เมื่อว่าง/กำลังคิด) — input 16px บนมือถือกัน iOS ซูม
8. แถวล่าง: "ให้ AI พูด" · "เสียงเปิด/เงียบอยู่" · "ซ่อน" — 11px ตัวหนา สีจาง hover เป็นสีหลัก

=== ปฏิสัมพันธ์ ===
- ลากด้วย pointer events (touch-action: none), cursor grab/grabbing, clamp ในจอ เว้นขอบ 8px
- จำตำแหน่งใน localStorage
- กดตัวละคร = เปิด/ปิดกล่อง · Esc ปิดกล่อง
- คีย์บอร์ด: Tab โฟกัส (ring 2px offset 2px), Enter/Space เปิดกล่อง, ลูกศร 16px (Shift 48px)
- aria-label: "RCMB — <สถานะ>. ลากเพื่อย้าย กดเพื่อเปิดกล่องข้อความ"
- เปลี่ยนหน้าที่โฟกัส → ป้าย "โฟกัส: <ชื่อหน้า>" เหนือหัว 4 วินาที (ไม่เด้งกล่องเอง)

=== อนิเมชัน ===
- ลอย translateY 0 → -5px, 7s infinite, cubic-bezier(0.22,0.8,0.3,1)
- เปิดกล่อง 300ms · เปลี่ยนสี/ขนาด 400ms
- หยุดทั้งหมดเมื่อ prefers-reduced-motion
- ห้าม bounce / หมุนวนต่อเนื่อง (ยกเว้น spinner ตอน busy)

=== สี ===
การ์ด #1C1F2E · พื้นยุบ #141725 · เส้น rgba(255,255,255,.09)
ข้อความ #ECEAF4 · รอง #A7A4B8 · จาง #8B88A0
ปกติ (อำพัน) #F5B544 · เตือน #FF8A4C · ผิดพลาด #F4A6A6 (ไม่ใช้แดงล้วน)
มุมโค้ง: กล่อง 20 · ปุ่ม 14 · ทางลัด 10 · input 12 · ชิป 999

=== กติกา ===
- มาสคอตตัวเดียวบนจอ (พบตัวที่สอง console.warn)
- ไม่บังงาน: ลากหนีได้ ย่อได้ ซ่อนได้
- สีไม่ใช่ตัวบอกความหมายอย่างเดียว
- ตัวอักษรขั้นต่ำ 10px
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

**ชุดท่าทาง (ทำแล้ว 6 ท่า — `src/assets/images/mascot/rcmb_<ท่า>.webp`, รวม ~138 kB)**
สั่งทีละภาพโดยแนบภาพท่าแรกเป็นตัวอ้างอิง แล้วเปลี่ยนเฉพาะย่อหน้า "New pose":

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
