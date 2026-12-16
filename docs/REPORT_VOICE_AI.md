# รายงานตรวจเส้นทางเสียง — 2026-11-12

นี่คือ snapshot จาก source/tests ปัจจุบัน ไม่ใช่การทดสอบกับ Cloudflare production. ความพร้อมของ Workers AI จริงต้องตรวจใน runtime ที่ deploy แล้ว.

## ผลตรวจ

| ความสามารถ | สถานะจากโค้ด | ข้อจำกัดที่ต้องสื่อสาร |
|---|---|---|
| Notebook และ Android live speech-to-text บน Cloudflare | ใช้ Workers AI Whisper ผ่าน `/api/voice-note/transcribe` route เดียวกัน | binding ไม่รับประกันว่าโมเดลตอบสำเร็จ; limit 300,000 raw bytes; เมื่อไม่พร้อมให้พิมพ์แทน |
| Speech-to-text บน Express | unavailable, 503 (413 เมื่อไฟล์เกินเพดาน) | ไม่มี offline transcription ใน runtime นี้ |
| Speech capture | Notebook หยุด stream ก่อนอัปโหลด; Android ใช้ MediaRecorder + VAD แบ่งคลิปขณะ session ไมค์ยังเปิด และปล่อย stream เมื่อหยุด | ถ้า microphone/permission ล้มเหลวให้พิมพ์แทน |
| TTS | browser SpeechSynthesis | เสียง/สำเนียงขึ้นกับอุปกรณ์และ browser |
| Engine sound | เล่นเสียงในเครื่องเท่านั้น | ไม่มีการส่งหรือวิเคราะห์เสียงเครื่องยนต์ด้วย AI; Whisper ถอดคำพูดเท่านั้น |

`/api/voice-note/status` รายงาน binding/runtime และเพดานไฟล์เท่านั้น ไม่ใช่การ probe Whisper. คำขอจริงต้องได้รับผลจาก endpoint จึงนับว่าถอดเสียงสำเร็จ.

## Regression tests

`test:cf` ครอบคลุม binding missing, Whisper-only call, response shape, cache, byte limit และ client request ที่ไม่ส่ง provider/credential. `test:express` ครอบคลุม 503/413 และบล็อก external `fetch`. `test:voice-safety`, `test:speech-start-race` และ `test:cloud-speech` ตรวจ microphone/recognition lifecycle.

รัน production diagnostic ได้ด้วย `npm run cf:ai:check`; คำสั่งนี้อ่านสถานะ health/voice endpoint เท่านั้น ไม่สร้างคำขอถอดเสียงจริงและไม่รายงาน API key.