# เส้นทาง AI ปัจจุบันของ MotorBoy

เอกสารนี้อธิบาย routing ตาม source tree และ regression tests ปัจจุบัน และแทนบันทึกการออกแบบ routing รุ่นก่อน

## เส้นทางที่ใช้งานจริง

| งาน | Cloudflare Pages Functions | Express / เครื่องพัฒนา | ข้อจำกัดที่ต้องบอกผู้ใช้ |
|---|---|---|---|
| แชทข้อความ | Gemini Helium `gemini-helium` (ครั้งเดียว) → Local-0.1 เมื่อ Helium ล้มเหลว | เส้นทางเดียวกัน; ใช้ `process.env.GEMINI_API_KEY` | ไม่มี key/เรียกผิดพลาดหรือหมดเวลา: Local-0.1 ตอบ; ไม่มี Gemini 3.x alternate และ client เลือก provider/model ไม่ได้ |
| คำถามร้านที่มีข้อมูลจริง | local probe เฉพาะแผนกที่กำหนด; ถ้าไม่ grounded จึงส่ง context ที่คัดแล้วให้ Gemini → Local-0.1 | กฎเดียวกัน; คำตอบที่ grounded อยู่ในเครื่อง | ห้ามสร้างคิว สต็อก ลูกค้า หรือราคาแทนข้อมูลที่ไม่มี |
| รูป/เฟรมวิดีโอ | Gemini Helium `gemini-helium` (ครั้งเดียว) → Local-0.1 เมื่อ Helium ล้มเหลว | เส้นทางเดียวกัน | เมื่อ Gemini ไม่พร้อม/ใช้ไม่ได้ Local-0.1 ไม่วิเคราะห์ภาพ; metadata ระบุ `mediaAnalyzed: false` และคำตอบต้องไม่อ้างว่าเห็นภาพแล้ว |
| Whisper speech-to-text | Workers AI Whisper `@cf/openai/whisper-large-v3-turbo` ผ่าน route แยก; ใช้กับ Notebook และ Android live speech input | ไม่มีบริการถอดเสียง; HTTP 503 | Free allocation 10,000 Neurons/วันเป็นก้อนรวม Workers AI ใน account; หากไม่มี binding, โมเดลไม่ตอบ หรือไฟล์เกิน 300,000 ไบต์ ให้พิมพ์แทน; ไม่มี offline STT |
| อ่านคำตอบออกเสียง | Browser SpeechSynthesis ในเครื่อง | Browser SpeechSynthesis ในเครื่อง | ความพร้อมของเสียงขึ้นกับ browser/อุปกรณ์ ไม่ใช่บริการเสียงจาก AI provider |

**Workers AI ใช้เฉพาะ Whisper speech-to-text; ไม่อยู่ใน chat หรือ vision cascade.** Route `/api/voice-note/transcribe` ใช้ร่วมกันโดย Notebook และ Android speech input. Binding `[ai]` / `AI` ใน `wrangler.toml` มีไว้สำหรับ transcription เท่านั้น. Gemini ใช้ server secret `GEMINI_API_KEY`; ตั้ง server-side เท่านั้นและห้ามใช้ `VITE_` prefix, ส่งจาก browser หรือเก็บใน `localStorage`.

Gemini Helium เป็นโมเดลเดียวสำหรับ chat/vision; ใช้ thinking level `LOW` กับ chat และ `MEDIUM` กับ vision, โดยไม่ส่ง `temperature`, `top_p` หรือ `top_k` ที่ migration guide แนะนำให้ถอดออก. Free-tier token pricing ใช้ได้เมื่อ project เข้าเกณฑ์จริง; active RPM/TPM/RPD ยังเป็นราย project/model และ billing-enabled project อาจคิดค่าใช้จ่าย. `/api/ai/check` เรียก generate จริงด้วย prompt สั้นและใช้โควต้าเล็กน้อย. ตัวนับรายวันใน `/api/health` ไม่ใช่ provider token/Neuron meter หรือ spend cap. อ่านเหตุผลและแหล่งทางการที่ [docs/AI_MODEL_ALLOCATION.md](./AI_MODEL_ALLOCATION.md).

## ขอบเขตความปลอดภัยและความถูกต้อง

- Client ไม่เลือก chat provider/model และไม่ส่ง provider credential header หรือ credential field. Browser เรียก fixed `/api/chat` โดยไม่มี Gemini key.
- ไม่มีช่องตั้ง API key ใน Settings. Migration ลบ legacy credential/model fields ที่เคยบันทึกใน browser config แล้วตรึง route ปัจจุบัน.
- `/api/health` และ `/api/public-ai/status` รายงาน readiness/diagnostics เท่านั้น; ไม่คืนค่า Gemini key และ probe public endpoints ไม่สร้างคำตอบให้แชท. `/api/ai/check` เป็นปุ่ม opt-in ที่ยิง Gemini จริงด้วย fixed prompt สั้น.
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
