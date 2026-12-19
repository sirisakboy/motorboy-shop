# ตรวจระบบ AI — ขอบเขตและผลตรวจปัจจุบัน

เอกสารนี้บันทึกพฤติกรรมที่ source ปัจจุบันและ regression tests ยืนยันได้; ไม่ถือข้อความจากคำตอบ AI หรือ mock เป็นหลักฐานว่าระบบ production เรียก provider สำเร็จจริง.

## Runtime routing

- Cloudflare/Express chat และ vision: ใช้ Gemini Helium (`gemini-helium`) เท่านั้น ผ่าน key ฝั่งเซิร์ฟเวอร์ → Local-0.1 เมื่อ Helium ล้มเหลว; ไม่มี Gemini 3.x alternate. ตั้ง `LOW` thinking ให้ chat และ `MEDIUM` ให้ vision; response/report อาจมี model version จริงจาก provider. ดู [การจัดสรรโมเดลและ Free tier](./AI_MODEL_ALLOCATION.md).
- Model ID รุ่นเก่าเคยเกิด deprecation/route replacement; Helium ใช้ stable model ID. 404 ยังอาจเกิดจาก project access, endpoint หรือ deploy เก่า; key presence ไม่ใช่หลักฐานว่าเรียกได้.
- Browser ไม่ส่งหรือเก็บ Gemini key; client เรียก fixed `/api/chat` และไม่สามารถ override provider/model. Settings แสดง readiness เท่านั้น ไม่เปิดช่อง credential.
- Workers AI ไม่อยู่ใน chat/vision cascade. Notebook และ Android live speech-to-text ใช้ route แยก `POST /api/voice-note/transcribe` ผ่าน Workers AI Whisper บน Cloudflare; Express ส่ง 503. Free allocation 10,000 Neurons/วันเป็นก้อนรวมระดับ account และไม่ใช่ quota เฉพาะแอป; เมื่อไม่มี binding/โมเดลตอบไม่ได้หรือไฟล์เกิน 300,000 ไบต์ ให้พิมพ์แทน. Status endpoint รายงาน binding ไม่ใช่การทดสอบโมเดล.
- TTS ใช้ browser speech synthesis ในอุปกรณ์. เสียงและภาษาที่มีให้จริงขึ้นกับ browser/ระบบปฏิบัติการ.
- `/api/ai/check` เป็น opt-in connectivity probe ที่ส่ง fixed prompt สั้นไป `generateContent` จริง จึงใช้ quota เล็กน้อย; ไม่ส่งข้อมูลลูกค้า/ร้าน. เรียก Helium เพียงครั้งเดียวและรายงาน model/version ที่ตอบหรือวินิจฉัย error อย่างปลอดภัย.
- `/api/public-ai/status` มีไว้ตรวจ configuration/reachability เท่านั้น ไม่ได้สร้างคำตอบแชท. `quota.chat` และ `quota.voiceTranscriptions` เป็น app-side request counters ไม่ใช่ provider token/Neuron meter หรือ remaining quota.

## ข้อมูลและ action

- ร้านใหม่เริ่มด้วย AI memories ว่าง ไม่เติม sample memories เพื่อทำให้หน้า/คำตอบดูมีข้อมูล.
- Migration กรองเฉพาะ legacy sample records ที่ fingerprint ตรงกับตัวอย่างเก่า; record ที่ร้านแก้แล้วหรือไม่ตรง fingerprint ต้องคงอยู่. Fixtures สำหรับ migration อยู่ใน tests เท่านั้น.
- คำถาม/คำตอบ Local-0.1 ใช้เฉพาะข้อมูลในเครื่องหรือ knowledge rule ที่ชัดเจน. ห้ามอ้างว่ามีการวิเคราะห์เสียงเครื่องยนต์, บันทึก, ซิงค์, หรือทำรายการ หากไม่มีผลจาก service/action จริง.
- Action ที่ AI เสนอเริ่มเป็น `pending_confirmation`; ผู้ใช้ต้องตรวจและกดยืนยัน. การมี action card ไม่ได้ยืนยันว่าการบันทึก downstream สำเร็จ.
- ก่อนส่ง context ที่จำเป็นให้ Gemini ระบบคัดและ redact PII; ข้อมูลลูกค้าและบิลยัง local-only ตาม contract ของ Cloud Sync. Gemini key ไม่อยู่ใน request body ฝั่ง browser หรือ response/log.

## Regression coverage

- `test:ai-config`: migration ลบ legacy credential/model preferences แบบไม่ mutate input และ Settings ไม่มีช่อง credential.
- `test:gemini-api`: server REST client ใช้ key ใน header, ตรวจ payload text/vision/thinking, เรียก Helium ครั้งเดียวแม้ 404/429, provider usage metadata, validation และ error redaction.
- `test:real-data`: ร้านใหม่ไม่มี memories ตัวอย่าง, cleanup เก็บ record ที่แก้แล้ว, mascot demo/wardrobe ถูกจำกัดใน development.
- `test:field-symptom`: legacy sample fingerprint/tombstone, edit preservation, privacy และ sync behavior.
- `test:cf`: Cloudflare handlers, mock Gemini, Whisper-only route/status, privacy, release/workflow and deploy assertions.
- `test:express`: HTTP behavior จริงบน Express, Gemini/Local-0.1, transcription unavailable และ mocked outbound fetch.
- `test:mascot-activity` / `test:mascot-characters`: 13 activities ใช้ 12 canonical transparent RCMB poses; identity คงเดิมระหว่าง Gemini/fallback.

รันชุดหลัก: `npm run test:ai-config && npm run test:gemini-api && npm run test:real-data && npm run test:field-symptom && npm run test:cf && npm run test:express && npm run test:offline && npm run test:mascot-activity && npm run test:mascot-characters`.
