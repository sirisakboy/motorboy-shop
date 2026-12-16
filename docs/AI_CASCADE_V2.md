# เส้นทาง AI ปัจจุบันของ MotorBoy

อัปเดตจาก source tree ปัจจุบัน: 2026-11-12. เอกสารนี้แทนบันทึกการออกแบบ routing รุ่นก่อน

## เส้นทางที่ใช้งานจริง

| งาน | Cloudflare Pages Functions | Express / เครื่องพัฒนา | ข้อจำกัดที่ต้องบอกผู้ใช้ |
|---|---|---|---|
| แชทข้อความ | Gemini ผ่าน `GEMINI_API_KEY` ฝั่งเซิร์ฟเวอร์ → Local-0.1 | เส้นทางเดียวกัน; ใช้ `process.env.GEMINI_API_KEY` → Local-0.1 | ไม่มี key/เรียก Gemini ไม่สำเร็จ/หมดเวลา: Local-0.1 ตอบ; client เลือก provider/model ไม่ได้ |
| คำถามร้านที่มีข้อมูลจริง | local probe เฉพาะแผนกที่กำหนด; ถ้าไม่ grounded จึงส่ง context ที่คัดแล้วให้ Gemini → Local-0.1 | กฎเดียวกัน; คำตอบที่ grounded อยู่ในเครื่อง | ห้ามสร้างคิว สต็อก ลูกค้า หรือราคาแทนข้อมูลที่ไม่มี |
| รูป/เฟรมวิดีโอ | Gemini Vision ผ่าน server key → Local-0.1 | เส้นทางเดียวกัน | เมื่อ Gemini ไม่พร้อม/ใช้ไม่ได้ Local-0.1 ไม่วิเคราะห์ภาพ; metadata ระบุ `mediaAnalyzed: false` และคำตอบต้องไม่อ้างว่าเห็นภาพแล้ว |
| Whisper speech-to-text | Workers AI Whisper ผ่าน route แยก; ใช้กับ Notebook และ Android live speech input | ไม่มีบริการถอดเสียง; HTTP 503 | หากไม่มี binding, โมเดลไม่ตอบ หรือไฟล์เกิน 300,000 ไบต์ ให้พิมพ์แทน; ไม่มี offline STT |
| อ่านคำตอบออกเสียง | Browser SpeechSynthesis ในเครื่อง | Browser SpeechSynthesis ในเครื่อง | ความพร้อมของเสียงขึ้นกับ browser/อุปกรณ์ ไม่ใช่บริการเสียงจาก AI provider |

**Workers AI ใช้เฉพาะ Whisper speech-to-text; ไม่อยู่ใน chat หรือ vision cascade.** Route `/api/voice-note/transcribe` ใช้ร่วมกันโดย Notebook และ Android speech input. Binding `[ai]` / `AI` ใน `wrangler.toml` มีไว้สำหรับ transcription เท่านั้น. Gemini ใช้ server secret `GEMINI_API_KEY`; ตั้ง server-side เท่านั้นและห้ามใช้ `VITE_` prefix, ส่งจาก browser หรือเก็บใน `localStorage`.

## ขอบเขตความปลอดภัยและความถูกต้อง

- Client ไม่เลือก chat provider/model และไม่ส่ง provider credential header หรือ credential field. Browser เรียก fixed `/api/chat` โดยไม่มี Gemini key.
- ไม่มีช่องตั้ง API key ใน Settings. Migration ลบ legacy credential/model fields ที่เคยบันทึกใน browser config แล้วตรึง route ปัจจุบัน.
- `/api/health` และ `/api/public-ai/status` รายงาน readiness/diagnostics เท่านั้น; ไม่คืนค่า Gemini key และ probe public endpoints ไม่สร้างคำตอบให้แชท.
- `/api/voice-note/status` รายงาน Workers AI binding และขนาดสูงสุด ไม่ทดสอบโมเดลจริง. ผลสำเร็จยืนยันได้เมื่อส่งคลิปและได้รับ transcript เท่านั้น.
- คลิปเสียงจาก Engine Sound Analyzer ใช้เล่นฟังในเครื่อง; Whisper transcription รับคำพูด ไม่วิเคราะห์เสียงเครื่องยนต์. Chat ปฏิเสธไฟล์เสียงต้นฉบับที่ไม่รองรับ.
- ทุก mutation/action ในแชทต้องรอผู้ใช้กดยืนยันใน UI; คำตอบ AI ไม่ได้แปลว่ามีการบันทึกหรือซิงค์แล้ว.

## ตรวจและทดสอบ

```bash
npm run test:ai-config
npm run test:gemini-api
npm run test:dept
npm run test:cf
npm run test:express
npm run cf:ai:check
```

`test:express` ยิง HTTP เข้า Express จริงและใช้ mock Gemini upstream; `test:cf` ทดสอบ handlers ด้วย Gemini/Workers AI mocks ในหน่วยความจำ โดยไม่เรียก provider ภายนอก.