# การจัดสรรโมเดล AI ตามงานและโควต้าฟรี

เอกสารนี้อธิบาย source code และเอกสารผู้ให้บริการที่ใช้อ้างอิงสำหรับการตั้งค่าแบบ free-tier-first; ไม่ใช่การรับประกันว่าทุก project/key จะเข้าถึงโมเดลได้หรือจะไม่ถูกเรียกเก็บเงิน

## แผนที่ใช้ในโค้ด

| งาน/ฟีเจอร์ | Gemini model ที่ pin ไว้ | Gemini model สำรอง | ทางออกสุดท้าย | เหตุผล |
|---|---|---|---|---|
| แชทข้อความ, ความรู้ช่างทั่วไป, ประเมินเบื้องต้น | `gemini-helium` | ไม่มี | Local-0.1 | Helium เป็น stable multimodal model สำหรับงานทั่วไป; ใช้ thinking level `LOW` คุม latency/token โดยไม่ส่ง sampling parameters ที่โมเดลเลิกแนะนำ |
| วิเคราะห์รูปและเฟรมวิดีโอ | `gemini-helium` | ไม่มี | Local-0.1 (ต้องบอกตรง ๆ ว่าไม่ได้วิเคราะห์สื่อ) | Helium รองรับทั้งภาพและข้อความ; ใช้ thinking level `MEDIUM` สำหรับเหตุผลจากภาพ |
| ถอดคำพูดใน Notebook / Android | Cloudflare Workers AI `@cf/openai/whisper-large-v3-turbo` | ไม่มีการส่งต่อไป Gemini | ให้พิมพ์ข้อความแทน | Whisper เป็น speech-to-text โดยเฉพาะ อยู่คนละ route กับ chat; ไม่ใช้กับเสียงเครื่องยนต์ |
| อ่านคำตอบออกเสียง / คำสั่งเสียงในอุปกรณ์ | Browser SpeechSynthesis / local command fast path | — | ใช้การพิมพ์/กดคำสั่งในแอป | ทำในอุปกรณ์ ไม่ใช้ Gemini หรือ Workers AI |
| คิวงาน/สต็อก/ข้อมูลร้านที่มีข้อมูลจริงในเครื่อง | Local-0.1 probe ก่อนในแผนกที่กำหนด | Gemini เฉพาะเมื่อข้อมูล local ไม่พอและแผนกอนุญาต | Local-0.1 | ไม่ส่งข้อมูลร้านขึ้นคลาวด์และไม่ใช้ Gemini เมื่อคำตอบ grounded ในเครื่องได้ |

Chat และ vision pin ที่ Gemini Helium รุ่นเดียวกัน ซึ่งรองรับข้อความและภาพ; thinking level ปรับตามงาน. หาก Gemini ใช้ไม่ได้ไม่ว่าด้วยเหตุใด รวม HTTP 404/429 จะใช้ Local-0.1 ทันทีโดยไม่ลอง Gemini รุ่นอื่น. โควต้ายังคงเป็นระดับ project; ทั้ง Gemini และ Whisper ใช้ key/binding ฝั่งเซิร์ฟเวอร์เท่านั้น และ client เลือก provider/model ไม่ได้. งานบิลและสต็อกยังต้องผ่านกฎ action และให้ช่างยืนยันในแอป ไม่ได้ให้โมเดลเขียนข้อมูลเอง

## การ pin model และการจัดการ error

Catalog ใช้ `gemini-helium` ซึ่งเป็น stable model ID รองรับ Gemini API `generateContent` ทั้งข้อความและภาพ; ไม่มี model ID `auto` หรือ automatic model selector ที่ใช้เลือก Gemini รุ่นใดก็ได้ใน API ที่ตรวจสอบ จึงระบุ Helium โดยตรงแทนการใช้ alias ที่ติดตามรุ่นล่าสุด. ไม่มี Gemini 3.x alternate: แต่ละคำขอเรียก Helium เพียงครั้งเดียว แล้วไป Local-0.1 เมื่อ key/สิทธิ์, model access, payload, quota/rate limit, network, timeout หรือ provider มีปัญหา.

`thinkingConfig.thinkingLevel` เป็น `LOW` สำหรับ chat, `MEDIUM` สำหรับ vision และ `MINIMAL` สำหรับ probe. ไม่ส่ง `temperature`, `top_p` หรือ `top_k` ตาม migration guidance. Metadata บอก model ที่เรียกและ `modelVersion` ถ้าผู้ให้บริการส่งกลับ. Probe แสดง `usageMetadata` จาก provider ถ้ามี; เป็นเพียง token usage ของ probe ไม่ใช่ราคา, ยอดใช้รวม หรือ quota คงเหลือ. Chat API ไม่เปิดเผย token metadata ให้ client. `/api/ai/check` ทดสอบ chat model เท่านั้นด้วย fixed prompt สั้น ๆ และไม่ส่งข้อมูลลูกค้า/บิล/สต็อก แต่เป็นการเรียก `generateContent` จริงและใช้โควต้าเล็กน้อย; มันไม่ได้ส่งภาพเพื่อรับรอง vision model จึงไม่ใช่ health check ที่เรียกอัตโนมัติ

## ข้อเท็จจริงเรื่อง Free tier

### Google Gemini Developer API

- Google ระบุราคา token input/output เป็น free สำหรับ Free tier ของ `gemini-helium`; หาก project ผูก billing/อยู่ paid tier อาจเกิดค่าใช้จ่ายตาม billing tier. การใช้ model ID ที่มี free-tier pricing ไม่ได้บังคับ project ให้เป็น Free tier และ Free tier ก็ยังมี rate limits/ข้อจำกัดตาม project/model
- Google วัด limit ตาม RPM, TPM และ RPD; ค่าเป็นราย project และแตกต่างตาม model/account tier. RPD รีเซ็ตเวลาเที่ยงคืน Pacific และ AI Studio เป็นแหล่งดู active limits ของ project จริง. ไม่มีค่ากลางที่ app จะใช้รับประกันโควต้าของทุก key ได้
- App ไม่มีข้อมูล billing tier หรือจำนวน token ที่เหลือ และไม่ได้ใช้ app-side counter เป็น spend cap. ตรวจ billing/tier/limit ใน [Google AI Studio](https://aistudio.google.com/rate-limit?timeRange=last-28-days); เมื่อ provider ตอบ 429 ระบบไม่ retry model อื่นและตอบด้วย Local-0.1

แหล่งทางการ: [Gemini Helium model and pricing](https://aistudio.google.com/docs/models/gemini-helium), [Gemini Helium migration/API parameters](https://aistudio.google.com/docs/whats-new-gemini-helium), [Gemini thinking levels](https://aistudio.google.com/docs/thinking), [Gemini model/version IDs](https://aistudio.google.com/docs/models), [Gemini API rate limits](https://aistudio.google.com/docs/rate-limits)

### Cloudflare Workers AI / Whisper

- Workers AI มี free allocation 10,000 Neurons/วัน; รวมการใช้งาน AI ใน account และ reset ที่ 00:00 UTC. บน Workers Paid การใช้งานเกิน free allocation มีค่าใช้จ่ายตาม Neurons
- ราคาที่ Cloudflare แสดงสำหรับ `@cf/openai/whisper-large-v3-turbo` คือ 46.63 Neurons/นาทีเสียง. ดังนั้น 10,000/46.63 ≈ 214 นาที/วัน เป็นเพียงเพดานคำนวณเชิงทฤษฎีหากไม่มี workload อื่นและไม่มี overhead — ไม่ใช่ quota เฉพาะ MotorBoy หรือการรับประกันเวลาถอดเสียง
- งาน Workers AI อื่นใน account แบ่ง allocation เดียวกัน; ตรวจ Neuron usage จริงใน Cloudflare dashboard. Route cache ผลเสียงซ้ำช่วงสั้น ๆ และตัวนับใน `/api/health` ไม่ใช่ Neuron meter

แหล่งทางการ: [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Workers AI limits](https://developers.cloudflare.com/workers-ai/platform/limits/)

## ตัวนับในแอปไม่ใช่ provider quota

`GET /api/health` บน Cloudflare Pages Functions แสดง `quota.chat` เป็นจำนวนคำตอบ Gemini ที่สำเร็จในวันตามเวลาไทย และ `quota.voiceTranscriptions` เป็นจำนวนถอดเสียง Whisper ที่สำเร็จและไม่มาจาก cache ในวันตามเวลาไทย (Express ไม่เก็บตัวนับนี้). ตัวเลขเหล่านี้เป็นเพียงจำนวน request ที่แอปสังเกตเห็น; ไม่ใช่ token count, Neurons ที่ใช้, จำนวนคงเหลือ, Google RPD หรือรอบรีเซ็ตของผู้ให้บริการ. ความล้มเหลวและ connectivity probe ไม่ถูกรวมในตัวนับ chat

## ตรวจสอบและทดสอบ

```bash
npm run test:gemini-api
npm run test:cf
npm run test:express
npm run test:dept
npm run lint
```

ทั้งหมดใช้ mock สำหรับผู้ให้บริการ. หากต้องตรวจ key/model จริง ให้เปิด Settings แล้วกด **ทดสอบเรียก Gemini จริง**; ผลระบุ runtime, model ID, `modelVersion` และจำนวน token ที่ provider รายงานสำหรับ probe ถ้าส่งกลับ; ตัวเลขนี้ไม่ใช่ค่าใช้จ่ายหรือ quota คงเหลือ. อย่าส่ง API key เข้า browser, log หรือแชท และอย่าแปล `geminiReady: true` ว่า model/โควต้าพร้อมแล้ว
