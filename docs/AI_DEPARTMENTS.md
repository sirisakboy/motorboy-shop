# แผนก AI ของร้าน — พฤติกรรมปัจจุบัน

แหล่ง truth ของ routing คือ `src/lib/aiDepartments.ts` และ model catalog คือ `src/lib/aiModelCatalog.ts`. Chat/vision pin ไปที่ Gemini Helium รุ่นเดียว; เมื่อ Helium ใช้ไม่ได้จะจบที่ Local-0.1 โดยไม่ retry Gemini รุ่นอื่น. ตารางด้านล่างอธิบายสิ่งที่โค้ดทำ ไม่ใช่การรับประกันคุณภาพหรือความพร้อมของ runtime. ดูเหตุผล Free tier ที่ [docs/AI_MODEL_ALLOCATION.md](./AI_MODEL_ALLOCATION.md).

## งานและ fallback

| แผนก | ขอบเขตงาน | เส้นทาง chat (Cloudflare และ Express) | การใช้งาน / หมายเหตุ |
|---|---|---|---|
| บัญชี/งานระบบ | บิล, action, สต็อก | local probe เฉพาะข้อมูลร้านที่ยืนยันได้ → Gemini เมื่อมี server key → Local-0.1 | Action ยังต้องให้ช่างตรวจและกดยืนยัน |
| ประเมินราคา | ประเมินจากข้อมูลที่ส่งให้เท่านั้น | local probe เมื่อมีราคาจริง → Gemini เมื่อมี server key → Local-0.1 | ถ้าไม่มีข้อมูล grounded ห้ามเดาราคา |
| รถไฟฟ้า | E-bike/EV | Gemini เมื่อมี server key → Local-0.1 พร้อมคู่มือ EV ในเครื่อง | ไม่ฟันธงสาเหตุหากไม่มีหลักฐาน |
| ดูภาพ | ภาพและเฟรมวิดีโอ | Gemini Vision ผ่าน server key → Local-0.1 พร้อมระบุว่าไม่ได้วิเคราะห์ หากใช้ไม่ได้ | ไม่ส่งเสียงให้ chat |
| Whisper speech-to-text | ถอดคำพูดจาก Notebook และ Android live speech input | ไม่ใช่ chat cascade | Cloudflare ใช้ Workers AI Whisper ผ่าน route แยก; Express ตอบ 503 ให้พิมพ์แทน |
| เรื่องร้าน | คิว, สต็อก, วันเวลา, sync | ถามข้อมูลร้านในเครื่องก่อนเมื่อ grounded → Gemini เมื่อจำเป็น/มี server key → Local-0.1 | ข้อมูลจริงที่ตอบได้ไม่ต้องส่งขึ้นคลาวด์ |
| ช่างคุย | อาการ/คำถามทั่วไป | Gemini เมื่อมี server key → Local-0.1 | ไม่รับ provider/model/key override จาก client |

**Chat/vision ใช้เฉพาะ Gemini server-side → Local-0.1. Workers AI ไม่อยู่ใน chat cascade และใช้เฉพาะ Whisper speech-to-text (Notebook/Android).** รายการจริงและแผนที่ส่งให้ UI/health สร้างจาก `departmentSummary(runtimeCapabilities)`; readiness ของ Workers AI ไม่มีผลต่อแผน chat. `/api/health` รายงาน Gemini key presence แยกจาก `voiceTranscription.workersAiReady` และไม่คืนค่าความลับ.

## Whisper speech-to-text (Notebook/Android)

- `POST /api/voice-note/transcribe` เป็น route แยกจาก chat ใช้ Workers AI Whisper สำหรับถอดคำพูดเท่านั้น; Notebook และ Android live speech input ใช้ route ร่วมกัน. ไม่มี provider selection, client key หรือ external speech fallback.
- `GET /api/voice-note/status` รายงาน binding availability และขนาดไฟล์สูงสุด 300,000 ไบต์; สถานะ binding ไม่รับประกันว่าโมเดลจะสำเร็จในคำขอจริง.
- Cloudflare ไม่มี binding/โมเดลไม่ตอบ/เสียงไม่มีคำพูด/ไฟล์เกินขนาด: route คืนข้อผิดพลาดที่อธิบายได้; UI ให้พิมพ์แทน.
- Express ไม่มี Workers AI binding และไม่มี offline speech-to-text จึงตอบ 503 (413 เมื่อเกินเพดาน).
- Notebook ปิด microphone stream ก่อนส่งคลิป; Android live speech ใช้ MediaRecorder + VAD แบ่งคลิปขณะ session ไมค์ยังเปิดอยู่ แล้วปล่อย stream เมื่อหยุด/จบ session; ไม่ใช้ Android native SpeechRecognizer.

## ความจริงของข้อมูลและ action

- Local-0.1 probe ใช้ได้ต่อเมื่อพบข้อมูลจริงที่ตรงคำถาม; ไม่มีข้อมูลที่ grounding ได้ก็ไม่ควรสร้างยอดขาย คิว ราคา หรือตัวตนลูกค้า.
- Gemini request ผ่าน redaction และส่งเฉพาะ context ที่คัดแล้ว; invoice history, bulk customer records และข้อมูลระบุตัวตนไม่ใช่ context สำหรับ chat.
- Action ที่เสนอเป็น pending confirmation; ต้องให้ช่างตรวจและกดยืนยันในแอป. ข้อความตอบรับจาก AI อย่างเดียวไม่ใช่หลักฐานว่ามีการเขียนข้อมูล.
- `/api/public-ai/status` ตรวจ reachability เพื่อ diagnostics เท่านั้น ไม่ได้อยู่ในเส้นทางคำตอบ.

## Regression tests

```bash
npm run test:ai-config
npm run test:gemini-api
npm run test:dept
npm run test:cf
npm run test:express
npm run test:ux
```
