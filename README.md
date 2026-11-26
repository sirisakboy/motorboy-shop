# MotorBoy - บอย อะไหล่ยนต์ (PRO AI)

ผู้ช่วย AI เฉพาะทางสำหรับช่างซ่อมรถจักรยานยนต์ วิเคราะห์อาการเสีย ถอดรหัสไฟเครื่องยนต์กระพริบ PGM-FI / Y-MJET, สเปกแรงขันน็อต (Torque), ระยะตั้งวาล์ว, ฐานข้อมูลลูกค้า, ระบบคลังอะไหล่ และระบบออกบิล/ใบเสร็จ

## Features
- **น้องซิ่ง AI (Gemini + Poolside หลักคู่กัน / Offline Hybrid)**: ผู้ช่วยช่างสาวอัจฉริยะ วิเคราะห์อาการเสียและแนะนำแนวทางแก้ไขทีละสเต็ป
- **สเปก & ถอดรหัส FI โค้ด**: ค้นหารหัสไฟเครื่องยนต์กระพริบ, ตารางแรงขันน็อต (Torque Spec), ระยะตั้งวาล์ว และการอ่านสภาพสีหัวเทียน
- **คู่มือช่าง (Knowledge Base)**: ขั้นตอนการวิเคราะห์ระบบไฟชาร์จ, แก้ปัญหารถสายพาน CVT ออกตัวสั่น, การวัดแรงดันปั๊มติ๊ก, และระบบหม้อน้ำ Overheat
- **ฐานข้อมูลลูกค้า & ประวัติซ่อม**: จัดการรายชื่อลูกค้า ทะเบียนรถ และบันทึกประวัติการซ่อมพร้อมรายการอะไหล่และค่าแรง (Local Room Database)
- **คลังอะไหล่ (Inventory Tracker)**: จัดการสต็อกอะไหล่ แจ้งเตือนสินค้าใกล้หมด ปรับจำนวนสต็อกรวดเร็ว
- **ออกบิล / ใบเสร็จด่วน (Quick Invoice)**: คำนวณค่าอะไหล่และค่าแรง สรุปยอดรวมสุทธิ พร้อมฟังก์ชันคัดลอกและแชร์บิล
- **เครื่องมือวิเคราะห์เสริม**: ฟังก์ชันจำลองการวิเคราะห์เสียงเครื่องยนต์ (Audio Sound Analyzer) และสแกนสภาพอะไหล่ (Part Visual Inspector)
- **Night Shift / High Contrast Theme**: ธีมมืดสไตล์การแข่งรถ และโหมดถนอมสายตา

## รันในเครื่อง (พัฒนา)

```bash
npm ci
npm run dev          # Express + เว็บ ที่ http://localhost:3000 (PORT=... เปลี่ยนพอร์ตได้)
npm run lint         # ตรวจ type ทั้ง src/, server.ts และ functions/
npm run test:bill    # ชุดทดสอบตรรกะบิล/ค่าแรง (ต้องผ่านครบ)
npm run build        # ได้ dist/ สำหรับ deploy
```

## Deploy ขึ้น Cloudflare (แผนฟรี ไม่ต้องล็อกอิน)

เว็บ + API + ฐานข้อมูลคลาวด์ + AI รันบนแผนฟรีของ Cloudflare ได้ทั้งหมด:
**Pages** (เว็บ) + **Pages Functions** (API `/api/*` เส้นทางเดิม ไม่ต้องแก้โค้ดฝั่งหน้าเว็บ) + **D1** (ฐานข้อมูลซิงค์ของร้าน)
+ **Gemini → Workers AI → สำรองในเครื่อง** (สาย AI 3 ชั้น ร้านไม่ตายแม้ AI ล่ม)

```bash
npx wrangler login
npm run build
npx wrangler d1 create motorboy-db     # คัดลอก database_id ที่ได้ไปใส่ใน wrangler.toml
npm run cf:db:migrate:remote
npm run cf:secret:gemini               # ถ้ามีคีย์ Gemini (ไม่มีก็ข้าม — ใช้ Workers AI ฟรีได้)
npm run cf:deploy                      # ตรวจความพร้อมอัตโนมัติก่อนอัปโหลด
```

คู่มือฉบับเต็ม (โควต้า, การทดสอบ, โดเมน, ตารางแก้ปัญหา): **[docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md)**

> deploy แบบนี้ **ไม่มีระบบล็อกอิน** ตามนโยบายร้าน — ป้องกันด้วย rate limit ต่อ IP
> และข้อมูลชื่อ/เบอร์ลูกค้ากับบิลที่ค้างจะไม่ถูกส่งขึ้นคลาวด์ (ข้อมูลหลักยังอยู่ในเครื่องร้านเสมอ)

### โปรเจกต์นี้ไม่ผูกกับ Google Cloud แล้ว

เดิม repo ผูกกับโครงการ Google Cloud ที่ AI Studio สร้างให้อัตโนมัติ (`firebase-applet-config.json`) ซึ่งถูกลบ/หมดอายุไปแล้ว
จึงถอดออกทั้งก้อน: Firebase Auth + Firestore (`firebase`, `firebase-admin` — ลดไป 153 แพ็กเกจ),
หน้าล็อกอิน Google, Google Calendar / Contacts / Drive ที่ต้องพึ่ง token ของโครงการนั้น
รายละเอียดสิ่งที่เปลี่ยนและวิธีเสียบกลับ: [docs/DEPLOY_CLOUDFLARE.md หัวข้อ 13](docs/DEPLOY_CLOUDFLARE.md)

การซิงค์ข้ามเครื่องยังทำได้เหมือนเดิมผ่าน backend ของร้านเอง (Express ในเครื่อง หรือ Cloudflare D1 ตอน deploy)