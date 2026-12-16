# เสียงใน MotorBoy: transcription, TTS และคำสั่งเร็ว

เอกสารนี้แยกความสามารถที่มีจริงตาม runtime ออกจากสิ่งที่ต้องพึ่งอุปกรณ์หรือบริการ.

## Whisper speech-to-text (Notebook/Android)

- Notebook อัดคลิปด้วย `MediaRecorder`; Android live speech input ใช้ `MediaRecorder` แบ่งประโยคสั้น. ทั้งคู่ส่ง `audioBase64` และ `mimeType` ไป `/api/voice-note/transcribe`.
- Cloudflare Pages route ใช้ Workers AI Whisper (`WHISPER_MODEL`) สำหรับถอดคำพูดเท่านั้น; ไม่รับ provider override และไม่เรียก provider ภายนอก. Workers AI ไม่อยู่ใน chat/vision cascade.
- Workers AI binding ต้องมีใน runtime; สถานะ `/api/voice-note/status` บอกเพียงว่ามี binding หรือไม่ ไม่ใช่ผลทดสอบโมเดล. การทำงานจริงยืนยันเมื่อได้ HTTP success และ transcript.
- ขนาดเสียงดิบสูงสุด 300,000 ไบต์. เกินเพดานได้ 413; ไม่มี binding ได้ 503; โมเดลล้มเหลว/ไม่พบคำพูดแสดงข้อความผิดพลาดและทางเลือกพิมพ์.
- Express ไม่มี Cloudflare binding และไม่มี offline STT จึงไม่ถอดเสียง; ให้พิมพ์แทน.
- ไม่มี provider key ใน Settings, request headers หรือ environment examples. Migration ลบ preference/credential ที่เก็บโดย app รุ่นก่อน.

## การอัดและ microphone

Notebook ใช้ MediaRecorder และหยุด/ปล่อย media stream ก่อนส่งคลิป; Android live speech ใช้ MediaRecorder + VAD แบ่งประโยคและส่งแต่ละคลิปผ่าน Whisper route ขณะ session ไมค์ยังเปิดอยู่ แล้วปล่อย stream เมื่อหยุด/จบ session. Android ไม่ใช้ native SpeechRecognizer. ถ้า permission หรือ recorder ใช้ไม่ได้ ให้ผู้ใช้พิมพ์ข้อความแทน.

## TTS และ voice commands

- อ่านคำตอบด้วย browser `speechSynthesis`; เสียงภาษาไทยขึ้นกับเสียงที่ติดตั้ง/เปิดใช้ใน browser/Android.
- `voiceEngine.matchVoiceCommand` ตรวจคำสั่งสั้นที่รองรับก่อนส่งข้อความให้แชท. คำถามทั่วไปไม่ควรถูกทำเป็น action โดยอัตโนมัติ.
- Hands-free recognition บน Android ใช้ Whisper transcription route แยกจาก chat; browser/PWA ใช้ speech API ที่อุปกรณ์รองรับ.
- เสียงเครื่องยนต์เก็บไว้เล่นฟังในเครื่อง; chat ไม่รับหรือวิเคราะห์ audio waveform และ Whisper รับคำพูดเท่านั้น ไม่วิเคราะห์เสียงเครื่องยนต์. ให้ช่างพิมพ์คำบรรยายอาการ.

## ตรวจสอบ

```bash
npm run test:voice-safety
npm run test:speech-start-race
npm run test:cloud-speech
npm run test:cf
npm run test:express
npm run cf:ai:check
```
