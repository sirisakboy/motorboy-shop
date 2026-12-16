# MotorBoy Shop × RCMB AI MotorBoy — แผน Mobile-First Redesign

> **สถานะ:** เอกสารวางแผนเท่านั้น — รอบนี้ไม่แก้ component, data model, workflow หรือไฟล์ภาพจริง
> **ขอบเขตหลัก:** ออกแบบและตรวจบนมือถือก่อน; desktop/tablet อยู่นอกขอบเขต ไม่ได้สั่งลบหรือทำให้ของเดิมเสีย
> **ใช้เอกสารนี้เป็น master plan:** แนวทางระดับ component ยังอยู่ใน [`MOBILE_UX_GUIDELINE.md`](MOBILE_UX_GUIDELINE.md); สเปกมาสคอตที่พกไปโปรเจกต์อื่นได้อยู่ใน [`RCMB_MASCOT_KIT_SPEC.md`](RCMB_MASCOT_KIT_SPEC.md)

## 1. เป้าหมายและขอบเขต

เป้าหมายคือให้ช่าง/เจ้าของร้านทำงานจริงบนมือถือได้โดยไม่ต้องไล่เปิดเครื่องมือหลายหน้า ไม่ต้องจำว่าปุ่มอยู่ตรงไหน และไม่ต้องให้ AI เดาหรือแก้ข้อมูลการเงิน/สต็อกเอง

### ขอบเขตหน้าจอ

- ออกแบบสำหรับ **สมาร์ตโฟนแนวตั้ง 320–430 CSS px**: ตรวจอย่างน้อย 320×640, 360×800, 390×844 และ 430×932 รวม safe area และคีย์บอร์ดเปิด
- แตะด้วยนิ้วเปียก/เลอะน้ำมันได้: ปุ่มตัดสินใจหลัก ≥48×48 CSS px และเว้นระยะกด
- **ไม่ออกแบบ breakpoint, dashboard หรือ interaction สำหรับ tablet/desktop ในรอบนี้** และไม่ตัดโค้ดรองรับเดิมออก; แค่ไม่ใช้จอเหล่านั้นเป็นเกณฑ์ตัดสินงานมือถือ
- รวมกรณี Android WebView, แสงกลางแจ้ง, แสงร้านช่วงกลางคืน, เน็ตช้า/หลุด และจอแคบที่มี safe area

### นอกขอบเขตรอบเอกสาร

- ยังไม่ลงมือสร้าง UI ใหม่, เปลี่ยน schema, ย้ายข้อมูล, ทำบัญชี/ภาษีให้เป็นระบบจริง หรือผลิต mascot wardrobe/event assets
- ยังไม่เพิ่ม AI permission ให้ดำเนินการเรื่องเงิน, ปรับราคา, รับ/คืนมัดจำ, ตัดสต็อก หรือซื้อของโดยอัตโนมัติ
- ยังไม่ทำสำเนา GTA VI, Rockstar, ตัวละคร, โลโก้, ฟอนต์, ภาพหน้าจอ หรือ UI ของเกม ใช้ได้เพียงแรงบันดาลใจด้านบรรยากาศภาพยนตร์/แสงเมือง/สีช่วงพระอาทิตย์ตก แล้วสร้างภาษาภาพ MotorBoy/RCMB ของเราเอง

## 2. ฐานของเดิมที่ต้องใช้ต่อ ไม่สร้างซ้ำ

ตารางนี้มาจากการไล่ดู route/component ใน `App.tsx`, `GarageLayout.tsx` และเอกสาร domain ที่มีอยู่ ใช้เป็นฐานวางงาน ไม่ใช่การยืนยันว่าทุก feature ผ่าน browser/device test แล้ว

| ด้านงาน | ของเดิมที่นำมาใช้ | ข้อเท็จจริง/สิ่งที่ต้องคงไว้ |
|---|---|---|
| โครงแอปและเมนู | `src/App.tsx`, `src/layouts/GarageLayout.tsx`, `src/components/Dashboard.tsx` | มี dashboard, active case, drawer เครื่องมือ และ bottom nav มือถือแถวเดียว 5 ช่องแล้ว; ห้ามเพิ่มแถบนำทางซ้ำหรือทำ action เดียวให้มีปุ่มซ้อนบนจอเดียว |
| เปิดเคส | `NewCaseModal.tsx` | มี flow รับรถ 4 ขั้น, ลูกค้า, รุ่น/เลขไมล์, อาการ และ AI repair insight; ออกแบบต่อจาก flow นี้ ไม่เริ่มเก็บข้อมูลซ้ำ |
| ผู้ช่วยและ action | `MascotChatPanel`, `AIGarageManagerBar`, `GarageActionCard`, `JobPartsTracker`, `FieldSymptomManual` | มีบริบทงานและ action card; AI ต้องเสนอเหตุผล/ข้อมูลที่ใช้และรอช่างอนุมัติเมื่อกระทบข้อมูลจริง |
| วิเคราะห์รูป / บันทึกเสียง | `PartInspectorModal.tsx`, `EngineSoundAnalyzerModal.tsx`, `HandsFreeDashboardModal.tsx`, `VoiceCallModal.tsx`, `NotebookModal.tsx` | Chat/vision ใช้ Gemini ผ่าน server-side `GEMINI_API_KEY` → Local-0.1; Workers AI ใช้เฉพาะ Whisper speech-to-text route แยกที่ Notebook และ Android live input ใช้ร่วมกัน. เสียงเครื่องยนต์บันทึก/เล่นในเครื่องและให้ช่างพิมพ์คำบรรยาย (ไม่ส่งไฟล์ให้แชท); Whisper ไม่วิเคราะห์เสียงเครื่องยนต์; เมื่อถอดเสียงไม่ได้ให้พิมพ์แทน |
| ผังและตลาดอะไหล่ | `PartsVisualLibrary.tsx`, `DiagramZoomViewer.tsx`, `PartOfferPicker.tsx`, `functions/api/parts/fiche/*`, `functions/api/parts/biggo/*` | รักษารหัสอะไหล่, รุ่นรถ, ความเข้ากันได้, แหล่งข้อมูลและเวลาอ้างอิงเมื่อส่งรายการเข้าบิล |
| ลูกค้า/ประวัติ | `CustomerDatabase.tsx`, `CustomerRepairHistoryModal.tsx` | ใช้ customer/job identity ที่มีอยู่และค้นจากชื่อ/เบอร์/ทะเบียน; อย่าขอข้อมูลส่วนตัวซ้ำโดยไม่จำเป็น |
| บิล/มัดจำ/กำไร | `QuickInvoiceModal.tsx`, `CustomerInvoiceSlip.tsx`, `src/services/invoiceMath.ts`, `SalesDashboard.tsx` | มีช่องมัดจำ/ชำระแล้ว, balance due และคำนวณกำไรจากข้อมูลต้นทุน; ใช้ `invoiceMath.ts` เป็นแหล่งคำนวณเดียวและไม่โชว์ต้นทุน/กำไรในสลิปลูกค้า |
| คลัง/สั่งซื้อ | `InventoryTrackerModal.tsx`, `src/hooks/useInventory.ts`, inventory demand report/bot | มีรายการสินค้า, ราคาทุน/ขาย, จุดสั่งซื้อ, คำแนะนำเติมของ และใบสั่งซื้อบางส่วน; ต้นทุนที่ไม่มีหลักฐานต้องแสดงว่าไม่ยืนยัน ไม่แต่งกำไร |
| ยอดขาย | `SalesDashboard.tsx`, invoice history | มีสรุปยอดและรายละเอียดกำไรรายบิล/ยอดค้าง; ค่อยแสดงตามสิทธิ์และบริบท ไม่ยัดทุกตัวเลขไว้หน้าแรก |
| งานซ่อม/นัดหมาย | `MaintenanceScheduleModal.tsx`, `RepairCalendarModal.tsx`, `CustomerRepairHistoryModal.tsx` | มีตารางเช็กระยะ, นัดหมายและประวัติงาน; ใช้ active case/รถให้ต่อเนื่อง |
| เครื่องมือ/ความรู้ช่าง | `ToolMaintenanceModal.tsx`, `ValveSpecsModal.tsx`, `WiringDiagramModal.tsx`, `EvBikeManualModal.tsx` | เป็นเครื่องมืออ้างอิงที่ควรอยู่ในเมนู/บริบท ไม่แย่งพื้นที่จาก flow งานหลัก |
| ตั้งค่า/ข้อมูล/AI | `SettingsModal.tsx`, `OfflineSyncModal.tsx`, `AIMemoryModal.tsx`, `db.ts`, `syncManager.ts` | มีการตั้งค่า, offline, sync, backup, memory; ต้องแยกสถานะ “บันทึกในเครื่อง”, “รอ sync”, “sync สำเร็จ” ให้ชัด |
| RCMB | `src/components/mascot/*`, `src/assets/images/mascot/*`, `docs/MASCOT_UI_PROMPT.md` | UI ปัจจุบันผูกกับแอปอยู่; แผนใหม่แยก character/wardrobe/pose kit ออกจาก business logic เพื่อใช้ซ้ำได้ |

### ช่องว่างที่ต้องยืนยันก่อนถือว่าเสร็จ

- **มัดจำ:** ของเดิมคำนวณยอดรับแล้ว/ยอดคงเหลือได้ แต่ต้องตรวจใน flow จริงว่ามีหลักฐานการรับเงิน, เวอร์ชันใบเสนอราคา, การอนุมัติ scope, การเพิ่มงาน, การยกเลิก/คืนเงิน และประวัติการแก้ไขครบหรือไม่ ห้ามเรียก “ระบบคุ้มครองข้อพิพาท” จนกว่าจะตรวจได้
- **เงินสำรองฉุกเฉิน/งบซื้อและซ่อมเครื่องมือ:** จากการไล่หน้าต่างใน `App.tsx` ยังไม่พบ owner-only budget/reserve ledger แบบ end-to-end ให้ถือเป็น **ช่องว่างที่ต้องออกแบบ** ไม่ใช่ feature ที่ทำเสร็จแล้ว
- **อะไหล่แต่ง/ติดตั้ง:** มี line item, stock และข้อมูลอะไหล่ แต่ต้องยืนยันว่ามี checklist ความเข้ากันได้, รูปก่อน/หลัง, ค่าแรงติดตั้ง, การยอมรับงาน และ warranty linkage ครบหรือไม่
- **กำไรสุทธิ:** ต้นทุนหาย/ประมาณการ/ไม่ยืนยันต้องไม่แสดงเป็นกำไรยืนยัน และต้องแยกยอดขาย, เงินรับ, ลูกหนี้, ภาษี, ต้นทุน และเงินสำรองออกจากกัน
- **Hit area ของ RCMB ยังไม่ผ่านเกณฑ์จาก source review:** `MascotBubble.tsx` มีปุ่มหลัก `h-8` (32px), input/send `h-9` (36px), quick reply และ footer controls ที่ยังไม่ประกาศ hit area ≥44/48px. เป็น gap สำหรับ implementation/retest ภายหลัง; รอบนี้ไม่แก้ component และไม่มี browser/device evidence.
- **Reduced motion / ancestry ตรวจจาก source:** `MascotOverlay` สร้าง `.mascot-root` ทั้ง normal และ quiet state; `MascotBubble` เป็น descendant โดยตรง (ไม่ใช้ portal). `mascot.css` ครอบ `.mascot-root *` และ `.mascot-panel *` ด้วย `animation:none`/`transition:none` เมื่อเปิด `prefers-reduced-motion`; `src/index.css` ยังมี global reduced-motion rule. Critical alert beacon เป็น cue คงที่ ไม่มี pulse; pending activities ใช้ progress track เคลื่อนช้า ๆ และ breathing ของมาสคอตแอมพลิจูดต่ำ. นี่เป็นการตรวจจาก source เท่านั้น ไม่ใช่ browser/device acceptance.
- **Overlay/layer source review:** overlay ใช้ z-95, full chat z-90; `App.tsx` ตั้ง overlay เป็น `hidden` ระหว่าง VoiceCall/HandsFree/full chat และ `VEIL_SELECTOR` ซ่อนเมื่อพบ `div.fixed.inset-0` ยกเว้น surface ที่ประกาศ `data-mascot-may-show="true"` (เช่น OEM workspace). นี่เป็น source review เท่านั้น ไม่ได้ยืนยันพฤติกรรมทุก modal ด้วย browser/device test.

## 3. หลักการออกแบบร่วม

1. **หนึ่งจอ = หนึ่งงานหลัก:** มี primary action ชัดที่สุดหนึ่งรายการ; action รองอยู่ในแถวรองหรือ “เพิ่มเติม” และไม่มีปุ่มซ้ำสำหรับการกระทำเดียวกัน
2. **บริบทเคสไม่หาย:** ทุกหน้าที่เกี่ยวกับงานซ่อมรู้ว่ากำลังทำรถคันไหน/ลูกค้าคนไหน; ออกจากเครื่องมือแล้วกลับจุดเดิมได้
3. **เปิดเผยทีละชั้น:** แสดงสิ่งที่ต้องตัดสินใจตอนนี้ ซ่อนข้อมูลขั้นสูงในแผงพับ/ขั้นถัดไป แต่ห้ามซ่อนค่าใช้จ่าย เงื่อนไข หรือปุ่มยกเลิกที่จำเป็น
4. **ไม่เติมข้อมูลปลอม:** ไม่มีตัวเลข/ราคา/สต็อก/สถานะให้แสดง ให้บอกว่า “ยังไม่ระบุ/ยังไม่ยืนยัน” ห้ามโชว์ 0 ที่ทำให้เข้าใจว่าตรวจแล้ว
5. **AI เป็นผู้ช่วย ไม่ใช่ผู้อนุมัติ:** วิเคราะห์/สรุป/เสนอได้; การรับเงิน, มัดจำ, ออกบิล, แก้ราคา, ตัดสต็อก, รับของ, ซื้อเครื่องมือ และเปลี่ยนสถานะงานต้องมีผู้ใช้ตรวจและยืนยัน
6. **ไม่ใช้สีอย่างเดียว:** สถานะต้องมีข้อความและ/หรือไอคอน; ตัวเลข/ป้ายเตือนอ่านได้ทั้งโหมดสว่างและมืด
7. **เป็นมิตรต่อสมาธิและอารมณ์:** ไม่มีสี/เสียง/กระพริบเร่งโดยไม่จำเป็น, ไม่ตำหนิผู้ใช้, ไม่ทำให้ข้อมูลผิดดูเหมือนเหตุฉุกเฉิน, ใช้ข้อความสั้นพร้อมทางแก้
8. **ความเป็นส่วนตัวตามงาน:** หน้าลูกค้าเห็นข้อมูลที่จำเป็น; ต้นทุน/กำไร/งบสำรองเป็นข้อมูลฝั่งร้าน ไม่ติดไปในใบเสนอราคา/สลิปลูกค้า
9. **กติกาของเดิมยังอยู่:** คงปุ่ม ≥48px, safe-area, ฟอนต์ไทย, reduced motion, dialog/focus และ no-horizontal-overflow ตาม `MOBILE_UX_GUIDELINE.md`

## 4. แบ่งงานเป็น 2 เฟสหลัก

### เฟส 1 — จัดการใช้งานและลดความรก (Information Architecture + Task UX)

**เป้าหมาย:** ช่างทำ flow สำคัญตั้งแต่รับรถจนปิดงานได้ โดยไม่ต้องไล่หาเมนูหรือกรอกข้อมูลซ้ำ

1. ทำ screen inventory จากตารางในหัวข้อ 5 และระบุแต่ละหน้าว่า: ใครใช้, มาทำอะไร, ข้อมูลที่ต้องเห็น, action หลัก, action รอง, ข้อมูลที่ต้องซ่อน, กลับทางไหน
2. วาด flow งานจริง: รับรถ → ระบุลูกค้า/รถ → บันทึกอาการ/หลักฐาน → วิเคราะห์และถามเพิ่ม → ทำใบเสนอราคา → ให้ลูกค้าอนุมัติ/รับมัดจำ → ซ่อมหรือติดตั้ง → เพิ่มรายการเมื่อ scope เปลี่ยน → ตรวจงาน → คิดเงินส่วนที่เหลือ → ส่งมอบ/นัดเช็กระยะ
3. ใช้ bottom nav มือถือแถวเดียวที่มีอยู่เป็น baseline; จัดเมนูตามงานประจำวันและความถี่ ไม่ทำแถวล่างที่สอง; ถ้าจะลดจำนวนแท็บให้ทดสอบกับผู้ใช้ก่อน ห้ามตัดทางเข้าฟังก์ชัน
4. ทำ dashboard ให้ตอบ “วันนี้มีอะไรต้องทำ?” ก่อน: เคสปัจจุบัน/งานค้าง/นัดหมายถัดไป/ของขาดที่มีผลต่อคิว; ยอดขายและกำไรอยู่ใน card รองตามสิทธิ์
5. ใช้ active case เดียวร่วมกันระหว่าง AI, ตรวจอาการ, ผังอะไหล่, stock, quote และ invoice; ห้ามสร้างเคส/ลูกค้าซ้ำเพื่อเปิดเครื่องมือแต่ละตัว
6. แยก “ใบประเมิน/ใบเสนอราคา” ออกจาก “ใบแจ้งหนี้/ใบเสร็จ” ใน mental model แม้ยังใช้ service คำนวณร่วมกัน; ลูกค้าเห็นเฉพาะราคา/มัดจำ/ยอดคงเหลือ/เงื่อนไข ส่วนร้านเห็นต้นทุน/กำไร/แหล่งราคา
7. เพิ่มแบบแผนบันทึกหลักฐานสำหรับมัดจำ/อนุมัติ: quote version, รายการ/ค่าแรง/ราคา, สิ่งที่ยังไม่รวม, ceiling ที่ลูกค้ายอมรับ, ยอดมัดจำ, ช่องทาง/เวลา/เลขอ้างอิง, ผู้รับเงิน, ผู้อนุมัติ และการเปลี่ยน scope ที่ต้องขออนุมัติใหม่
8. ออกแบบหน้าผู้ดูแลร้านสำหรับ **งบซื้อ/ซ่อมเครื่องมือและเงินสำรองฉุกเฉิน** แยกจากรายรับ/กำไรและเงินลูกค้า; ระบุยอดตั้งต้น, รายการเพิ่ม/ถอน, ผู้อนุมัติ, หลักฐาน, เป้าหมาย และยอดคงเหลือ — เป็นข้อเสนอใหม่ ต้องผ่านการทบทวน data/privacy ก่อนเขียนโค้ด
9. กำหนด state/error/empty/offline ของทุก modal; มีทางกลับ/ลองใหม่/บันทึกต่อ และไม่สูญเสีย input เมื่อเปลี่ยนแท็บหรือปิดคีย์บอร์ด
10. ทดสอบ prototype แบบ task-based บนมือถือจริงกับเจ้าของร้าน/ช่าง: เปิดเคส, หาอาการ, ทำราคาและมัดจำ, หาอะไหล่, ตรวจยอดคงเหลือ, เติมของ, ปิดงาน/นัดซ้ำ

**เกณฑ์ผ่านเฟส 1:**

- เข้า flow เปิดเคสได้จากทางเข้าหลักโดยไม่ค้นเมนูย่อย; ไม่มี action หลักซ้ำบน viewport เดียว
- จาก active case ไปดูอาการ/อะไหล่/ทำใบเสนอราคาได้โดยไม่กรอกชื่อ/รุ่นรถซ้ำ และกลับเคสเดิมได้
- ก่อนรับมัดจำ/เปลี่ยนยอด/ตัดสต็อก ผู้ใช้เห็นสรุปรายการและกดอนุมัติอย่างชัดเจน; การแก้ไขย้อนหลังมี audit path
- ไม่แสดงกำไรยืนยันถ้าต้นทุนไม่ยืนยัน; ไม่ส่งต้นทุน/เงินสำรองไปมุมมองลูกค้า
- ทุก flow มี empty/error/offline/cancel path; ไม่มีการยืนยันซ้ำจากการแตะสองครั้ง
- ผ่าน width 320/360/390/430px โดยไม่เลื่อนแนวนอน และกดปุ่มหลักมือเดียวได้

### เฟส 2 — ภาพลักษณ์และการอ่านง่ายตามแสง (Visual System + Interaction Polish)

**ทิศทางภาพ:** “โรงรถมอเตอร์ไซค์ไทยในแสง golden hour/เมืองยามค่ำแบบ cinematic” ผสมความรู้สึก racing ที่เป็น MotorBoy/RCMB เอง ใช้ความเข้มและสีสะท้อนแบบ trailer game เป็น **inspiration เท่านั้น** ไม่เลียนแบบงาน GTA VI โดยตรง

- สี/วัสดุหลัก: graphite, midnight-blue, warm paper, brushed metal; ใช้แดง MotorBoy/amber เป็นจุดนำสายตา; teal หรือ magenta เป็น accent เล็กน้อย ไม่ใช้ neon หลายสีเป็นพื้นพร้อมกัน
- ทำสอง preset ให้ผู้ใช้เลือก: **กลางแจ้ง/สว่าง** (พื้น warm off-white, ตัวอักษรเข้ม, เส้นแบ่งชัด) และ **โรงรถ/แสงน้อย** (พื้น charcoal/navy แบบ matte, ตัวอักษร warm-white, accent จำกัด) พร้อม system/manual toggle
- ไม่พึ่ง ambient-light sensor; การเปลี่ยนธีมต้องไม่เด้งหรือกระพริบกลางงาน และไม่เปลี่ยนสีสถานะทางการเงินโดยไม่บอก
- ใช้ contrast ตาม WCAG 2.2 AA เป็นเกณฑ์ตรวจจริง; สีเตือน/สำเร็จมีข้อความ+ไอคอน และ focus ring มองเห็นบนทั้งสอง theme
- ตัวเลขสำคัญ เช่น ยอด quote/มัดจำ/ค้าง/สต็อก ใช้ tabular numerals, แบ่งหลักพัน, หน่วยชัด และขนาดเด่นกว่าคำอธิบาย; label สำคัญไม่ต่ำกว่า 14px โดยทั่วไป, body 16px เป็นเป้าหมาย
- ใช้ spacing 4/8px rhythm, card hierarchy 2–3 ชั้น, border/เงาเท่าที่จำเป็น; ไม่ใส่ glass blur, glow, gradient หรือ texture หลังข้อความยาว
- กล้อง/รูปอะไหล่และภาพผังต้องมีกรอบสะอาด, caption แหล่งที่มา/เวลา, ปุ่มซูม/กลับชัด; ไม่ใช้ภาพตกแต่งแย่งพื้นที่อ่าน
- motion สั้นและมีเหตุผล; ปิด/ลดได้เมื่อ `prefers-reduced-motion`; ห้ามกระพริบ, parallax, loop ที่ดึงสายตา หรือเสียงแจ้งเตือนที่ไม่ได้ขอ
- RCMB เป็น focal accent ที่น่าเชื่อถือและไม่บังงาน; wardrobe เปลี่ยนได้แบบรายวันตาม kit แยก แต่ไม่เปลี่ยนระหว่างกรอก/อนุมัติธุรกรรม

**เกณฑ์ผ่านเฟส 2:** ตรวจคู่ screenshot โหมดสว่าง/มืดในมือถือจริง, กลางแดด/แสงร้าน, keyboard open, reduced motion, text zoom และ accessibility; ทุกหน้าต้องใช้ token/component เดียวกัน ไม่ออกแบบให้สวยเฉพาะหน้า Dashboard

## 5. Screen-by-screen coverage (รายการหลักของแอป)

| พื้นที่ / source file | เฟส 1: จัดอะไรให้ง่าย | เฟส 2: ภาพ/สถานะที่วางแผน | สิ่งที่ห้ามซ่อน/ทำหาย |
|---|---|---|---|
| App shell — `App.tsx`, `GarageLayout.tsx` | หนึ่ง bottom nav, drawer สำหรับเครื่องมือไม่ประจำ, active-case strip, ปิด modal แล้วกลับตำแหน่งเดิม | header/footer, safe-area, active/disabled/focus, light/dark | เคสที่กำลังทำ, สถานะ offline/sync, ปุ่มย้อนกลับ/ปิด |
| วันนี้/ภาพรวม — `Dashboard.tsx`, `SalesDashboard.tsx` | เรียงงานวันนี้/active case/นัด/ของขาดก่อน; ยอดขาย/กำไรเป็นส่วนรองและ owner-only | สรุปเป็น cards สั้น, ตัวเลขอ่านได้, chart ไม่ต้อง zoom | งานค้าง/ยอดที่ต้องตาม, แหล่งและวันที่ของตัวเลข |
| รับรถ/เปิดเคส — `NewCaseModal.tsx` | คง 4 ขั้นแต่ถามเฉพาะข้อมูลจำเป็น, ค้นลูกค้าเดิมก่อน, อาการเป็นคำสั้น/ภาพ/เสียง, review ก่อนเริ่ม | stepper, progress, input focus, no visual overload | รถ/เลขไมล์/อาการ, consent, กลับแก้ขั้นก่อนหน้า |
| วิเคราะห์และจัดการงาน — chat/`AIGarageManagerBar.tsx`/`GarageActionCard.tsx`/`JobPartsTracker.tsx` | สรุป “พบอะไร/ยังไม่รู้/ขั้นต่อไป”; หนึ่งคำถามต่อครั้ง; action card ต้องตรง active case | source/confidence/status chips ที่อ่านได้ ไม่ใช้สีอย่างเดียว | หลักฐาน, ความไม่แน่นอน, ปุ่มอนุมัติ/ยกเลิก, ผู้แก้ข้อมูล |
| ตรวจรูป/เสียง — `PartInspectorModal.tsx`, `EngineSoundAnalyzerModal.tsx` | ปุ่มเริ่ม/หยุด/ถ่ายซ้ำชัด; แสดง permission, recording, processing, error และแนบเข้าเคส | กรอบกล้อง/เสียงเรียบ, waveform ไม่เร้า, state ที่อ่านเร็ว | privacy notice, สถานะกำลังบันทึก, ไฟล์/ผลที่ยังไม่ได้บันทึก |
| ผัง/อะไหล่/ตลาด — `PartsVisualLibrary.tsx`, `PartOfferPicker.tsx`, `DiagramZoomViewer.tsx` | ค้นรุ่น/หมวด/Part No. เป็นทางสั้น; เลือกหนึ่งรายการแล้วส่งต่อเข้าบิลพร้อม source | viewer เต็มความกว้าง, control แตะง่าย, รายการราคาและอายุข้อมูล | compatibility, Part No., OEM/market source, ราคาประเมิน vs ราคายืนยัน |
| ใบเสนอราคา/มัดจำ/บิล — `QuickInvoiceModal.tsx`, `CustomerInvoiceSlip.tsx`, `invoiceMath.ts` | แบ่งมุมร้าน/มุมลูกค้า; line items, ค่าแรง, discount, deposit, balance; เพิ่มงานต้อง re-approve | ยอดรวม sticky, breakdown พับได้, receipt อ่านได้ใน LINE | total, paid/deposit, remaining, terms, ผู้อนุมัติ, การชำระไม่สำเร็จ |
| ลูกค้า/ประวัติ — `CustomerDatabase.tsx`, `CustomerRepairHistoryModal.tsx` | ค้นจากเบอร์/ทะเบียน/ชื่อ; เข้าเคส/บิล/ประวัติจาก customer card; รวม duplicate path | timeline, สถานะอ่านเร็ว, ปุ่มโทร/นัดไม่แย่งพื้นที่ | ประวัติที่เลือก, การแก้/ลบ, privacy boundaries |
| คลัง/สั่งซื้อ — `InventoryTrackerModal.tsx`, `useInventory.ts` | ค้นก่อน เพิ่ม/แก้/นับ/รับของ/PO; สต็อกใกล้หมดแยกจากยอดขาย; ไม่ให้รายการรก | status badge, quantity เด่น, ฟอร์มเพิ่มทีละกลุ่ม | จำนวนจริง/หน่วย, cost unknown, cost reference, stock adjustment confirmation |
| ราคา/ต้นทุน/กำไร — `PRICING_ENGINE.md`, invoice & sales services | ต้นทุนที่ยืนยัน/ประมาณ/ไม่ทราบแยก state; แยก gross/net/tax/receivable; ห้ามแก้ invoice เก่าเงียบ | chart/summary อ่านได้, date range ชัด, owner-only finance view | สูตร/รุ่น pricing policy, VAT mode, missing-cost warnings |
| มัดจำและเงินสำรอง — ต่อจาก invoice + finance ledger ที่ต้องออกแบบ | quote version, approval, payment evidence/refund/void, owner-only tool/emergency reserve ledger; รายการเปลี่ยนแปลงย้อนดูได้ | แยก “เงินลูกค้า”, “เงินร้าน”, “เงินสำรอง”, “งบเครื่องมือ” ด้วย label+สี+icon | ห้ามแสดง reserve เป็นกำไร/เงินสดใช้ได้; ห้ามใช้ค่า non-refundable ที่ตั้งเองโดยไม่มี policy review |
| บำรุงรถ/คิวนัด — `MaintenanceScheduleModal.tsx`, `RepairCalendarModal.tsx` | แสดงวันถึงกำหนด/เลยนัด/รถที่เกี่ยวข้อง; สร้างนัดจากเคสเดิม | timeline/list ก่อน calendar grid บนจอเล็ก | วันเวลา, รถ/ลูกค้า, สถานะเตือน, action โทร/เลื่อนนัด |
| เครื่องมือ — `ToolMaintenanceModal.tsx` | งานบำรุง, เสีย, ต้องซ่อม/ซื้อ, เหตุผล/งบและอนุมัติโดยเจ้าของ | status + due date + cost แบบ card, ไม่ทำ dashboard ซ้อน | เครื่องมือที่กระทบความปลอดภัย, due/repair status, ยอดใช้จ่ายจริง |
| คู่มือช่าง — `ValveSpecsModal.tsx`, `WiringDiagramModal.tsx`, `EvBikeManualModal.tsx` | ค้นเร็วตามรุ่น/ระบบ; เก็บเครื่องมืออ้างอิงไว้ใน “เพิ่มเติม” และเปิดต่อจาก active case ได้ | แผนภาพ/ตัวเลขเน้นอ่าน ไม่ใช้ neon เป็นพื้น | รุ่นรถ/หน่วย/ข้อควรระวังและแหล่งข้อมูล |
| เสียง/มือเลอะ/จดงาน — `HandsFreeDashboardModal.tsx`, `VoiceCallModal.tsx`, `NotebookModal.tsx` | ปุ่ม mic state เดียว, start/stop, fallback พิมพ์/จด; ใช้ case context เดียวกัน | voice states ชัด, อนิเมชันน้อย, ปุ่มวางสาย/หยุดเด่น | ไมค์กำลังเปิดหรือไม่, transcript ยังไม่บันทึก, action รออนุมัติ |
| ตั้งค่า/ซิงค์/สำรอง — `SettingsModal.tsx`, `OfflineSyncModal.tsx`, `AIMemoryModal.tsx` | จัดหมวด AI/ร้าน/ข้อมูล/สำรอง; advanced ใช้ accordion; สถานะ sync แยกจาก internet | สถานะ 3 ขั้น, cards, แถบ progress ที่ไม่กระพริบ | ขอบเขตข้อมูลก่อน sync/export/delete, ตัวตนร้าน, restore point |
| RCMB overlay — `src/components/mascot/*` | อยู่กับหน้าที่ถูกต้อง, ปิด/ย่อได้, ไม่บัง primary action, ไม่เด้งเองระหว่างกรอก | ภาพ clean cinematic; ชุดเปลี่ยนรายวันพร้อมป้ายวัน/วันที่/วันสำคัญและชุดเทศกาล/ไว้อาลัย; ไม่โยงกับราคาซ่อม/ขาย | label/ความหมายของ AI, ปุ่มอนุมัติ, focus ของงานหลัก |

## 6. ระบบ quote, มัดจำ และป้องกันความเข้าใจไม่ตรงกัน

นี่เป็นแนวออกแบบ flow ไม่ใช่คำแนะนำทางกฎหมาย และไม่ควรตั้งค่า “มัดจำไม่คืน” หรือข้อความสัญญาอัตโนมัติโดยไม่มีผู้เชี่ยวชาญ/เจ้าของร้านทบทวน

- ให้ใบเสนอราคามี **version + เวลา + รุ่นรถ + ขอบเขตงาน + รายการ parts/labor + สิ่งที่ไม่รวม + อายุราคา/เงื่อนไข**; ถ้าเพิ่มงานต้องสร้าง revision และขออนุมัติใหม่ก่อนทำ/คิดเงิน
- แสดงยอดเป็นลำดับ: `รวมก่อนลด → ส่วนลด → ยอดสุทธิ → รับชำระ/มัดจำ → คงเหลือ`; บอกว่าตัวเลขใดเป็นประมาณการและอะไรเป็นราคาที่ลูกค้าอนุมัติ
- ใส่ช่องอนุมัติที่ยืนยันได้ (ผู้อนุมัติ/เวลา/ช่องทาง/ข้อความเวอร์ชันที่ยอมรับ) และหลักฐานการจ่าย (วิธี, reference, รูปหรือไฟล์ถ้าผู้ใช้เลือกเก็บ)
- แยก deposit payment event ออกจากการแก้บิล; การคืนเงิน/ยกเลิก/void เป็น event ใหม่ ไม่ลบประวัติเดิม
- หน้าลูกค้า/ใบสลิปไม่แสดงต้นทุน, margin, note ภายใน, งบสำรองหรือข้อมูล AI ภายใน
- AI อธิบายส่วนต่าง/ช่วยร่าง quote ได้ แต่ห้ามเลือกเงื่อนไขมัดจำหรือรับรองความถูกต้องทางกฎหมายแทนเจ้าของร้าน
- เก็บเฉพาะหลักฐานที่จำเป็น ระบุ retention/export/delete policy ก่อนทำ upload หรือ cloud sync

## 7. RCMB AI: ช่วยจัดการความซับซ้อนโดยไม่เพิ่มความรก

- เริ่มจากบริบท active case; ถ้าไม่มีเคสให้เสนอ “เปิดเคส/ถามทั่วไป” แยกกัน ไม่ถือว่าข้อความทุกคำคือคำสั่งร้าน
- คำตอบมาตรฐาน: **สิ่งที่ทราบจากหลักฐาน → สิ่งที่ยังไม่ทราบ → สิ่งที่ควรตรวจต่อ → action เดียวที่ทำต่อได้**
- งานวินิจฉัยแสดงความมั่นใจ/แหล่งข้อมูล/ข้อจำกัด; AI ห้ามสร้างราคา, availability, compatibility, cost หรือสต็อกที่ไม่มีแหล่ง
- ถ้าข้อมูลขัดกัน ให้ถามคำถามเพิ่ม ไม่ฟันธง; ถ้าเป็น EV/ความปลอดภัยให้ safety warning เป็นข้อความธรรมดาอ่านชัด ไม่ใช้เอฟเฟกต์หวือหวา
- ทุก financial/stock/record mutation ผ่าน schema-validated action + summary + explicit human approval; cancellation ต้องหาเจอใน viewport เดียวกัน
- RCMB core ไม่เก็บข้อมูลลูกค้า/บิล/สต็อก; app adapter ส่งเฉพาะ context ที่จำเป็นและควบคุม privacy

## 8. Visual/UI contract สำหรับทุกหน้าต่าง

| องค์ประกอบ | กติกาที่วางแผน |
|---|---|
| Header | ชื่อหน้าสั้น + บริบทเคสเมื่อเกี่ยวข้อง + back/close; ห้ามเอา metadata/debug ID มาชนหัวงานหลัก |
| Scroll | หนึ่ง vertical scroll area ต่อ modal เป็นค่าเริ่มต้น; sticky footer อยู่เหนือ keyboard/safe area; ห้าม nested scroller ที่ทำให้ถึงรายการท้ายไม่ได้ |
| CTA | primary action หนึ่งปุ่ม, secondary ไม่เกินสองใน viewport แรก; destructive/financial action แยกและยืนยัน |
| Hit area | ทุก control ที่แตะได้ ≥44×44 CSS px บนเว็บ และ ≥48×48 CSS px ใน Android WebView; primary ≥48×48 CSS px; ห้ามทำ hitbox เล็กลงเพราะต้องการหน้าตากะทัดรัด |
| Typography | body เป้าหมาย 16px, label/control สำคัญ ≥14px, metadata รอง ≥12px, input ≥16px; ตรวจ text zoom/Thai wrapping |
| Forms | label อยู่ถาวร ไม่ใช้ placeholder แทน label; แบ่งเป็นขั้น/กลุ่ม; input number มีหน่วยและ range; เก็บ draft ก่อนเปลี่ยนแท็บ |
| Lists | search/filter ก่อน category grid ยาว; แถว item โชว์ชื่อ+รหัส/สถานะสำคัญ; metadata รองอยู่ใน detail |
| Charts | summary ก่อน chart; ช่วงวันที่/หน่วย/แหล่งข้อมูลอ่านได้; กด chart แล้วมี tabular detail; no fake zero |
| Errors | บอกว่าเกิดอะไร/มีข้อมูลไหนยังไม่ถูกบันทึก/ทำอะไรต่อ; ไม่ตำหนิผู้ใช้ |
| Notifications | แจ้งเฉพาะผลที่ต้องรู้; ไม่ซ้อน toast; ไม่ใช้ animation/เสียงทำให้ตกใจ |
| Mascot | overlay z-95 / full chat z-90; อยู่เหนือเฉพาะ workspace ที่อนุญาต; ซ่อนเมื่อ full-screen modal/lightbox/camera/voice critical control เปิด และห้ามบัง form/primary action |

## 9. การตรวจและเกณฑ์ยอมรับ

### Viewport / สภาพจริง

- 320×640, 360×800, 390×844, 430×932 CSS px; keyboard open/closed; Android WebView และ mobile browser
- แสงกลางแจ้งและในโรงรถ, text size/zoom, safe area, portrait; desktop/tablet **ไม่อยู่ในชุด acceptance ของแผนนี้**
- มือเปียก/ใส่ถุงมือจำลอง: เป้าหมายหลักกดได้ด้วยนิ้วโป้ง, ระยะห่างไม่ชวนแตะผิด

### Journey tests

1. ลูกค้าใหม่ → เปิดเคส → เลือกรถ → บันทึกอาการ/ภาพ → review → กลับมาแก้โดยไม่ทำข้อมูลหาย
2. เคสเดิม → เปิดประวัติ → วิเคราะห์อาการต่อ → เปิดผัง/ตรวจรูป → ส่งอะไหล่เข้า quote พร้อมรหัส/แหล่ง
3. Quote → สรุปราคา → อนุมัติ scope → รับมัดจำ/แนบ reference → เพิ่มงานและขออนุมัติใหม่ → ออก final invoice → ยอดคงเหลือ/ใบเสร็จ
4. ติดตั้งอะไหล่แต่ง → ตรวจรุ่น/fitment → เพิ่มอะไหล่/ค่าแรง/หลักฐาน → ตรวจงาน/บันทึกประวัติ/warranty
5. เช็ก stock → cost verified/unknown → รับของ/PO → ปรับจำนวนพร้อม confirmation → ประวัติ stock movement
6. ปิดวัน → ยอดขาย/กำไรที่คำนวณจากต้นทุนจริง/ลูกหนี้ → แยกเงินสำรองฉุกเฉินและงบเครื่องมือ (เมื่อมี ledger) โดยไม่บวกซ้ำ
7. มือเลอะ/ออฟไลน์ → จดโน้ต/คำสั่งเสียง → เห็น transcript/action → อนุมัติด้วยมือหรือกลับไปพิมพ์

### Release checklist

- `npm run lint`, relevant unit/integration tests, data migration/backup tests (ถ้ามี), browser E2E และ real-device review
- screenshot ทุกหน้าหลัก 4 viewport widths; compare light/dark; check text wrap, horizontal overflow, keyboard, safe area, focus, Escape/back, dialog stacking
- accessibility: contrast, touch size, screen reader names, tab order/focus return, `prefers-reduced-motion`
- financial: totals use `invoiceMath.ts`; deposit ≤ total; payment/status reconcile; duplicate submit idempotent; customer view ไม่มี private cost; cost unknown ไม่ปลอมกำไร
- offline/sync: retry, duplicate sync, restore point, per-shop identity boundary, no lost inventory/customer/job state
- label ผลตรวจแยก **source review / unit-tested / browser-tested / physical-device-tested / production-tested**; ห้ามเขียนว่า “ผ่านมือถือแล้ว” จาก static test อย่างเดียว

## 10. ลำดับงานภายใน 2 เฟส (ไม่ใช่การขยายเป็นหลายเฟส)

| ลำดับ | เฟส | Deliverable สำหรับผู้ตรวจ |
|---|---|---|
| 1 | 1 | Screen inventory + task map + issue log ใช้รหัสคงที่ `MB-RD-###`; ระบุไฟล์ source/evidence/impact/acceptance |
| 2 | 1 | Prototype mobile: shell/dashboard/active case + flow เปิดเคส → วิเคราะห์ → quote/deposit; ทดสอบบน 360px ก่อน |
| 3 | 1 | Flow คลัง/สั่งซื้อ/งานติดตั้ง/นัดหมาย/เครื่องมือ; owner finance boundary และ reserve ledger spec |
| 4 | 1 | ทบทวน data/privacy/permission และยืนยันข้อความ quote/deposit; ห้าม deploy schema ก่อน backup/migration plan |
| 5 | 2 | Design tokens: bright/workshop-dark, typography, spacing, component states, chart, form, modal, toast |
| 6 | 2 | Visual pass ทุก screen ในตารางข้อ 5; original cinematic MotorBoy art direction, ไม่ยืม asset เกม |
| 7 | 2 | [`RCMB_MASCOT_KIT_SPEC.md`](RCMB_MASCOT_KIT_SPEC.md) ระบุ 7 ชุดวันปกติสุ่มแบบไม่มีแพตเทิร์น + 3 ชุดตามปฏิทิน (ชุดไทย/เทศกาล/ไว้อาลัย), ป้ายวัน-วันที่-วันสำคัญที่ช่างอาจพลาด และกติกาไม่ซ้ำวันก่อน; เป็น presentation-only ไม่เกี่ยวกับราคาซ่อม/ขาย; ขั้นถัดไปคือผลิต/ตรวจ asset matrix และแยก MotorBoy adapter |
| 8 | 2 | Mobile screenshot review, accessibility, real-device/low-light check, final acceptance log |

### Issue-log template สำหรับจับจุดให้ตรงตั้งแต่รอบแรก

```text
ID: MB-RD-___
เฟส: 1 / 2
หน้าที่/งาน: (ชื่อหน้าจอ + user task)
ไฟล์ปัจจุบัน: (path component/service/doc)
หลักฐาน: (ภาพ/วิดีโอ/ขั้นตอนเกิดซ้ำ/viewport)
ปัญหาและผลกระทบ: (เวลา, แตะผิด, ข้อมูลหาย, ราคาเข้าใจผิด, ภาระสายตา)
ต้องเห็นตอนนี้: ...
ซ่อน/ย้ายไปเพิ่มเติม: ...
แนวแก้ที่เสนอ: ...
เกณฑ์ผ่านที่วัดได้: ...
ข้อพึ่งพา/ความเสี่ยง: ...
ผู้ตัดสินใจ/สถานะ: proposed / accepted / deferred / rejected
```

## 11. ข้อห้ามด้านข้อมูล/ความเสี่ยง

- ห้าม destructive schema/data change ถ้าไม่มี backup, forward migration, rollback/restore test
- ห้ามเปิด Cloud Sync ให้หลายร้านใช้ข้อมูลร่วมกันจนมี shop-scoped identity/auth ที่ตรวจแล้ว
- ห้ามให้ AI ตั้งราคา/ส่วนลด/มัดจำ/งบสำรองหรือ commit stock movement โดยไม่มีผู้ใช้กดยืนยัน
- ห้ามใช้ตัวเลขแนะนำระดับประเทศแทนข้อมูลจริงของร้านโดยไม่ระบุ source/date/confidence; รายละเอียดราคาให้ยึด [`PRICING_ENGINE.md`](PRICING_ENGINE.md)
- ห้ามซ่อนรายการค้าง/ยอดติดลบ/ต้นทุนไม่ทราบไว้หลังสีหรือไอคอนอย่างเดียว
- ห้ามบังคับมาสคอตให้พูด/ขยับ/สุ่มเปลี่ยนชุดระหว่างผู้ใช้กำลังอ่านหรือยืนยันธุรกรรม
- ห้ามเปลี่ยน CI/CD trigger policy เดิมในงาน redesign: Web CI และ APK builds สั่ง manual ได้; ต้องคง auto-deploy เว็บเมื่อ push เข้า `main`; แผนนี้ไม่เปลี่ยน workflow

## 12. เอกสารและ artifact ที่เกี่ยวข้อง

- Master plan / screen coverage: ไฟล์นี้
- กฎ mobile component และงานที่เคยยืนยันแล้ว: [`MOBILE_UX_GUIDELINE.md`](MOBILE_UX_GUIDELINE.md)
- RCMB portable character/wardrobe package: [`RCMB_MASCOT_KIT_SPEC.md`](RCMB_MASCOT_KIT_SPEC.md)
- Current MotorBoy UI integration prompt: [`MASCOT_UI_PROMPT.md`](MASCOT_UI_PROMPT.md)
- ราคา/ต้นทุน/ภาษี: [`PRICING_ENGINE.md`](PRICING_ENGINE.md)
- การแบ่งหน้าที่ AI: [`AI_DEPARTMENTS.md`](AI_DEPARTMENTS.md) และ [`AI_CASCADE_V2.md`](AI_CASCADE_V2.md)
- ความรู้ชิ้นส่วน/ความหมายคำช่าง: [`PARTS_KNOWLEDGE.md`](PARTS_KNOWLEDGE.md)
- การซิงค์คลัง: [`INVENTORY_CLOUD_API.md`](INVENTORY_CLOUD_API.md)

> แผนนี้อัปเดตจาก feature inventory และข้อกำหนดมือถือที่มีอยู่ ไม่ได้ประกาศว่า redesign หรือ wardrobe ถูก implement แล้ว; เมื่อเริ่มทำจริงให้แก้ issue log และสถานะในแผนเดียวกัน เพื่อลดการรีวิวหลายรอบ

## 13. Audit checkpoint — 2026-11-12

รอบนี้ตรวจเอกสารใน `docs/` ทั้ง 20 ไฟล์และ `README.md`; ใช้ master plan เดิมเป็นแหล่งติดตาม ไม่สร้างแผนซ้ำ และไม่แก้ source/UI/CI configuration.

**ผลตรวจเชิงโครงสร้าง:** relative Markdown links ใน `docs/` 28 จุด resolve ครบ (ตรวจซ้ำรวม `README.md` ได้ 42 จุด ไม่มีลิงก์ขาด); source basenames ที่อ้างใน master plan 39 รายการพบใน repo; คำสั่ง `npm run` ใน Markdown ทั้งหมดตรงกับ scripts ใน `package.json`. รันทดสอบ `test:bill` 229, `test:cf` 663, `test:ux` 237 และ `test:dept` 88 ผ่านทั้งหมด. ผลนี้ไม่ใช่ browser/E2E/production/Android-device acceptance.

**เอกสารที่ปรับในรอบนี้:** แก้ชื่อ/ตำแหน่ง 5 แท็บให้ตรงกับ `GarageLayout`; แก้ workflow APK เป็น manual-only และแยกจาก auto-deploy เว็บบน `main`; ปรับ mascot prompt ให้กำหนด z-layer/modal veiling, non-blinking critical cue และขนาด hit-area เป็น acceptance target; อัปเดตจำนวนเทสต์ที่ยืนยันจากการรัน; ยกเลิก date-modulo fallback ที่สร้างรอบ 7 วัน.

**ช่องว่างที่ยังต้องทำตามแผน:** hit area ของ controls ใน `MascotBubble` ยังต่ำกว่าเกณฑ์; ยังไม่มี browser, screen-reader หรืออุปกรณ์จริงสำหรับ acceptance; wardrobe candidate v2 และ local lookbook/rotation มีแล้วแต่ยังคง local-only ห้ามเปิดเป็น production overlay ก่อน review และมี pose matrix ครบ; calendar adapter ยังต้องยืนยัน; ไม่ได้ตรวจ Cloudflare Dashboard, production endpoint, หรือข้อเท็จจริงด้านภาษี/ค่าแรงภายนอก.

**ความน่าเชื่อถือของวันที่ในเอกสาร:** มี timestamp หลัง 2026-11-12 ใน `README.md` (2026-11-30), `AI_SYSTEM_REVIEW.md` (2026-11-28), `DEPLOY_CLOUDFLARE.md` (2026-11-26/30), `MOBILE_UX_GUIDELINE.md` (2026-11-29/30 และ 2026-12-02/07), `PARTS_KNOWLEDGE.md` (2026-12-01/02), `PARTS_PICKER_FICHE.md` (2026-11-30), `PRICING_ENGINE.md` (checked 2026-12-04), `REPORT_ANDROID_FONTS.md`, `REPORT_VOICE_AI.md` และ `VOICE_AI.md` (2026-11-30). อย่าถือวันที่หรือคำกล่าวว่า production/device checked ในส่วนเหล่านี้เป็นประวัติที่ยืนยันแล้วจนกว่าจะตรวจยืนยันวันที่และหลักฐาน; snapshot ด้านภาษี/ค่าแรงใน `PRICING_ENGINE.md` ถูกทำเครื่องหมาย unverified ไว้แล้ว. `git log -1` ยังบันทึกวันที่ commit ล่าสุดเป็น 2026-12-10 ซึ่งอยู่หลังวัน audit; รอบนี้ถือเป็น metadata ของ repo ไม่ใช่หลักฐาน chronology.
