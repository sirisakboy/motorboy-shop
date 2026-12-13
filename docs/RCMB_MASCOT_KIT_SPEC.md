# RCMB Mascot Kit — portable character, wardrobe & daily look spec

> **สถานะ:** มีภาพ candidate ครบ 10 ลุคและหน้า lookbook/selector แบบ local-only ที่ `/?mascot-wardrobe`; production v1 ใช้ภาพท่าหลัก 6 ภาพกับ activity labels 13 สถานะ; ลุค 02 เป็น candidate ของ mascot v2 จาก reference ใหม่และยังมีภาพเดียว ไม่ครบ matrix 6 poses × 10 outfits จึงยังไม่เปิด v2 ใน production
> **Review gate:** ลุค 02 ยังเป็น candidate รอ review/pose matrix; ลุค 03 (แขนดูคล้ายรอยสัก), 06 (พื้นหลัง checkerboard ติดภาพ) และ 08 (มีสัญลักษณ์คล้ายมงกุฎ) ถูกทำเครื่องหมายรอตรวจ; ชุดพิเศษ 08–10 ยังไม่มี calendar mapping
> **Brand use:** RCMB เป็น character core ที่ใช้ร่วมได้หลายโปรเจกต์; MotorBoy Shop เป็นหนึ่ง adapter ไม่ใช่ที่อยู่ของตัวละครทั้งหมด
> **App UI prompt:** [`MASCOT_UI_PROMPT.md`](MASCOT_UI_PROMPT.md) · **Master mobile redesign:** [`FULL_SYSTEM_AUDIT_PLAN.md`](FULL_SYSTEM_AUDIT_PLAN.md)

## 1. เป้าหมายของ kit

สร้าง RCMB AI MotorBoy ให้จำได้ว่าเป็นคนเดิมทุกครั้ง แต่มีชุดสะอาดและทรงผมหลายแบบสำหรับหมุนเวียนรายวัน โดยไม่ผูก character asset เข้ากับข้อมูลลูกค้า, invoice, inventory หรือ API ของแอปใดแอปหนึ่ง

- ใช้ซ้ำใน MotorBoy Shop และโปรเจกต์อื่นโดยเปลี่ยนเพียง adapter/theme/ข้อความ
- Character core ยังคงเป็นช่างมอเตอร์ไซค์ไทยวัยผู้ใหญ่ ผมดำ หนวดเคราจางและบุคลิกเป็นมิตร; version 1 เป็นมาสคอตหลักปัจจุบัน ส่วนลุค 02 ใช้ reference ใหม่เป็น **candidate mascot v2** โดยคง identity markers แต่ใช้ภาพประกอบ/การเรนเดอร์เวอร์ชันใหม่
- `mascotVersion` ต้อง pin ต่อ asset; การหมุนรายวันไม่สุ่มเปลี่ยนเวอร์ชัน, ใบหน้า, บุคลิก, ความสามารถ หรือคำตอบ — เปลี่ยนเฉพาะชุดภายในเวอร์ชันที่เลือก และ v2 ยังไม่แทนมาสคอตจริงจนกว่าจะผ่าน review และมี pose matrix ครบ
- แปรผันได้เฉพาะ **ทรงผมในขอบเขตเดิม + เสื้อผ้า + รองเท้า + accessory/ปลอกแขนลายสักแบบถอดได้**; ไม่เปลี่ยนรูปร่าง/ใบหน้า
- “คนอาบน้ำทุกวัน” หมายถึงภาพสะอาด สดใหม่ เสื้อผ้าแห้งและดูแลแล้ว; ลุคสายปาร์ตี้/ถนนเป็นแนวชุดเท่านั้น ไม่แสดงการดื่มหรือใช้ยาเป็นพฤติกรรม
- Mood/style ได้แรงบันดาลใจจาก key art เกมเมืองร้อน/แสง neon ช่วง golden hour แบบ cinematic เท่านั้น; ห้ามใช้โลโก้, ตัวละคร, font, UI, pose ที่จำเพาะ หรือ art asset ของ GTA VI/Rockstar
- ไม่ให้ AI เลือกชุดจากอารมณ์/ข้อมูลลูกค้า; เลือกตามวันที่ ปฏิทินวันสำคัญที่ตรวจสอบได้ และกติกาหมุนชุดรายวันเท่านั้น; **ไม่เกี่ยวกับราคาซ่อม ขาย ต้นทุน หรือ logic ธุรกิจ**

## 2. Identity lock — ส่วนที่ห้ามสุ่ม

| ล็อกไว้ทุกภาพ | อนุญาตให้เปลี่ยน |
|---|---|
| ใบหน้า/ระยะตา/คิ้ว/จมูก/สีผิว/อายุผู้ใหญ่/สัดส่วน/รูปร่าง/มือ/ความสูง/หนวดเคราจางภายใน mascotVersion ที่ pin แล้ว | ทรงผมและเสื้อผ้าตาม wardrobe ID; เปลี่ยนสไตล์ภาพได้เฉพาะ version ที่ผู้ใช้อนุมัติ (ตอนนี้ลุค 02 = illustrated v2); ไม่เปลี่ยนผิวหรือรูปร่างจริง |
| ชื่อ/wordmark `RCMB` ตามแบบอ้างอิงและตำแหน่งบนอกเดิม | accent สีในชุดตาม wardrobe ID แต่ต้องยังอ่านว่าเป็น RCMB |
| บุคลิกสุภาพ เป็นมิตร ไม่ล้อเลียนช่างหรือลูกค้า | ท่าทางแสดงอารมณ์ตาม pose; ไม่ปรับความเป็นมิตรเป็นการยิ้มเยาะ/ก้าวร้าว |
| ขนาด canvas, จุดวางเท้า, แนวกึ่งกลาง, มุมกล้องและแสงหลัก | แสงขอบ/สีสะท้อนฉากเล็กน้อย โดย silhouette ยังอ่านชัดบน UI สว่างและมืด |

**ห้าม:** เปลี่ยนเชื้อชาติ/เพศ/อายุ/รูปร่างแบบสุ่ม, สักถาวรหรือเปลี่ยนผิวจริง (ลายสักใช้ปลอกแขน/temporary decal ที่ถอดได้เท่านั้น), เพิ่มแผล/เครื่องประดับถาวรเอง, เปื้อนน้ำมัน/ฝุ่น/เลือด, ใช้เครื่องดื่ม/ยา/อุปกรณ์เสพหรืออาวุธเป็นพร็อพ, ใช้ตราแก๊ง/สปอนเซอร์จริงโดยไม่ได้รับอนุญาต

## 3. 7 ชุดวันปกติ + 3 ชุดวันสำคัญ — รวม 10 ชุด

การแบ่งชุดตามที่กำหนดคือ **7 ลุควันปกติสุ่มแบบไม่มีตาราง/แพตเทิร์น + 3 ลุคพิเศษที่เลือกจากปฏิทินจริง**. ทั้งหมดมีหน้าที่ช่วยบอกวัน ไม่ใช่แค่ความสวยงาม และไม่เกี่ยวกับราคาซ่อม ขาย ต้นทุน หรือ workflow ร้าน.

### 3.1 7 ลุคหมุนเวียนวันปกติ — สุ่ม ไม่มีรูปแบบ และห้ามซ้ำเมื่อวาน

| ID | ลุค | ผม/ศีรษะ → เสื้อ → ท่อนล่าง → รองเท้า | ขอบเขตภาพ |
|---|---|---|---|
| `01-shorts-daywear` | ขาสั้น | ผมดำสั้นหวีเรียบ → เสื้อยืดแขนสั้นโทน RCMB พร้อม wordmark → cargo shorts คลุมเข่า → sneaker หุ้มส้น | ลุควันสบาย; ไม่ใช้รองเท้าแตะในบริบททำงาน |
| `02-racing-team-v2` | RCMB Racing Team · mascot v2 | ผมดำสั้นยุ่งนิด ๆ ตาม key art → เสื้อทีมช่างแขนสั้นดำแดงมี RCMB chest patch → cargo shorts คลุมเข่า → รองเท้าหุ้มข้อสีดำ | candidate illustrated v2 ตามภาพอ้างอิงผู้ใช้; ไม่มีสปอนเซอร์จริงหรือรองเท้าแตะ; ใช้เป็นลุค 02 เท่านั้นและยังไม่เปิด production |
| `03-removable-ink-sleeve` | ลายสัก | textured crop → เสื้อแขนสั้นสีดำติด RCMB mark → ยีนส์เข้ม → high-top sneaker; เพิ่มปลอกแขน/temporary tattoo sleeve ที่ถอดได้ | ลายอยู่บนเครื่องแต่งกาย ไม่เปลี่ยนผิวหรือเพิ่มรอยสักถาวร |
| `04-tank-top-summer` | เสื้อกล้าม | ผมหยักศกสั้นเรียบร้อย → เสื้อกล้าม RCMB ทรงสุภาพ → cargo shorts → sneaker หุ้มส้น | ลุควันพัก/อากาศร้อน; ไม่เปลี่ยนรูปร่างหรือทำให้ sexualized |
| `05-afterparty` | ปาร์ตี้ดึก (อ้างอิง “ขี้เหล้า/เมายา” แบบเสื้อผ้าเท่านั้น) | ผมหวีหลวมแต่สะอาด → overshirt ลายสก็อตเปิดทับเสื้อยืด RCMB → ยีนส์ดำ → sneaker สีเข้ม | ไม่มีขวด แก้ว ยา อุปกรณ์เสพ หรือท่ามึนเมา; เปลี่ยนเฉพาะชุด |
| `06-jigo-urban-biker` | จิ๊กโก๋/นักเลง/เด็กแว้นแบบแฟชั่น | ผมสั้นหวีเสย → hoodie หรือแจ็กเก็ตยีนส์/บอมเบอร์มี RCMB mark → ยีนส์ดำหรือ cargo มี knee protection → high-top/work boot; หมวกกันน็อกติดสายรัดเมื่อเป็นลุคขี่รถ | กวนแบบขี้เล่น; ไม่มีอาวุธ ตราแก๊ง ท่าข่มขู่ หรือขับขี่เสี่ยงบนถนน |
| `07-track-racer` | นักแข่งสนาม | ผมเดิมหรือหมวกแข่งเปิด visor/ถือหมวกใต้แขน → racing suit มีแผ่นป้องกันและตรา RCMB → ชุดชิ้นเดียวพร้อม knee protection → racing boots และ gloves | สนามปิด ไม่มีสปอนเซอร์จริง; ไม่สื่อให้แข่งบนถนน |

Catalog มีลุคปกติ 7 ชุด แต่การ preview rotation ต้องอยู่ใน `mascotVersion` เดียวกันเพื่อไม่สลับ identity/art style: v1 มี 6 ลุค (01, 03–07) และไม่ซ้ำเมื่อวาน; v2 ขณะนี้มีเพียงลุค 02 จึงล็อกไว้และปิด auto-rotation จนกว่าจะมี candidate v2 เพิ่มและผ่าน review. ห้ามสุ่มข้าม version หรืออ้างว่าชุด v2 พร้อม production.

### 3.2 3 ลุควันสำคัญจากปฏิทินจริง

สาม ID นี้เป็น event look ไม่เข้ากองสุ่มวันปกติ; ใช้เมื่อวัน/โอกาสตรงกับปฏิทินที่ยืนยันหรือผู้ใช้ตั้งไว้เท่านั้น:

| ID | วัน/ลุค | ชุดเต็มตัวและการใช้ |
|---|---|---|
| `08-thai-traditional` | ชุดไทย — วันใส่รอยืนยัน | ผมดำหวีเรียบ → เสื้อไทยผู้ชายประยุกต์/เสื้อผ้าไทยคอตั้งผ้าทอพร้อม RCMB mark แบบเล็ก → โจงกระเบนหรือกางเกงไทยสีสุภาพ → รองเท้าหนังหุ้มส้นสีเข้ม; **ยังไม่กำหนดวันใส่** จนกว่าจะยืนยันกับผู้ใช้; ไม่มีเครื่องยศ/เครื่องหมายราชการ |
| `09-festival-important-day` | เทศกาล/วันสำคัญ | เปลี่ยน variant ตาม event ที่ยืนยัน: สงกรานต์ใช้เสื้อลายดอก/เสื้อสีสดกับ quick-dry/ขาสั้นและรองเท้าหุ้มส้น; วันสำคัญไทยใช้ชุดสุภาพหรือผ้าไทยประยุกต์; ปีใหม่/ตรุษจีนใช้ accent แดง-ทองอย่างจำกัด; ทุกแบบมี RCMB mark |
| `10-mourning` | ไว้อาลัย — ต้องมี | เสื้อดำ/charcoal แขนยาวหรือสุภาพ → กางเกงดำ → รองเท้าดำหุ้มส้น; ริบบิ้น/ปลอกแขนดำขนาดเล็กได้; wordmark RCMB เป็น monochrome; มี variant อย่างน้อย 2 แบบสำหรับช่วงไว้อาลัยหลายวัน |

- แยก calendar mapping เป็นข้อมูลแก้ไขได้: **ชุดไทยมีแน่นอน แต่วันที่/โอกาสใส่ยัง TBD**; ไม่เดาว่าต้องตรงกับเทศกาลใด
- วันเทศกาล วันพระ และวันสำคัญอ้างอิงปฏิทินที่ตรวจสอบของ locale/ปีนั้น; วันจันทรคติหรือวันหยุดเลื่อนต้องตรวจทุกปี
- Event ที่ต่อเนื่องหลายวันต้องมีอย่างน้อย 2 variant; ชุดไทยเปลี่ยนผ้าหรือลายได้โดยคงรูปแบบไทย, ชุดไว้อาลัยเปลี่ยนทรงแขน/ชั้นนอกได้แต่คงโทนดำสุภาพ
- ชุดไว้อาลัยแสดงเฉพาะช่วงที่ยืนยันจาก calendar หรือผู้ใช้ตั้งเอง; ไม่สุ่มชุดสีสดทับ dress code และไม่สร้างสัญลักษณ์/ภาพบุคคลโดยพลการ
- ถ้ามีหลาย event วันเดียว ให้ใช้ลำดับ: ไว้อาลัยที่ยืนยันแล้ว → event ที่ผู้ใช้ระบุ → เทศกาล/วันสำคัญจาก calendar → สุ่ม 7 ลุควันปกติ

### 3.3 กติกาภาพ

- ทุกลุคคง identity markers และ wordmark RCMB ตาม mascotVersion ที่ pin; ลุค 02 เป็น candidate illustrated v2 ที่ผู้ใช้เลือกเป็น slot 02; การสุ่มรายวันเปลี่ยนเฉพาะเสื้อผ้าภายใน version ไม่เปลี่ยน state หรือบุคลิก
- ลายสักใช้ปลอกแขน/temporary decal ที่ถอดได้; ไม่เปลี่ยนสีผิวหรือเพิ่มลายถาวรใน character model
- ลุคปาร์ตี้/สตรีตเป็น reference เสื้อผ้าตามคำเรียกเท่านั้น; ห้ามใส่ขวด แก้ว สารเสพติด อุปกรณ์เสพ อาวุธ ตราแก๊ง หรือสร้างอาการมึนเมา/ก้าวร้าว
- ลุคนักแข่ง/เด็กแว้นไม่ใช้โลโก้ทีมจริง ไม่แสดงการขับเสี่ยงบนถนน; หมวกและอุปกรณ์นิรภัยแสดงให้ถูกต้อง
- เสื้อผ้าทุกชุดสะอาดและเหมาะกับบริบท; ชุดเทศกาล/ไว้อาลัยต้องอ่านความหมายได้โดยไม่พึ่งสีอย่างเดียว

## 4. Pose / expression แยกจาก wardrobe

ใช้ pose ID เดิมเป็น state semantics; outfit ไม่ใช่ state ของ AI และไม่เปลี่ยนความหมายของคำตอบ

| pose ID | ใช้กับ state | ภาพที่ต้องคง |
|---|---|---|
| `idle` | รอ/ย่อ | กอดอกและยิ้มมั่นใจอย่างเป็นมิตร; เป็นท่าพัก ไม่เรียกร้องความสนใจ |
| `explain` | อธิบาย | ชูนิ้วชี้อย่างสุภาพ อีกมือวางที่สะโพก; ไม่ชี้ตำหนิผู้ใช้ |
| `think` | กำลังคิด | มือแตะคาง มองขึ้นด้านข้าง; ไม่ทำให้ดูตื่นตระหนกหรือไม่มั่นใจเกินจริง |
| `alert` | เตือน/ส่งไม่สำเร็จ | ยกฝ่ามือเป็น gesture “ระวัง” แบบนุ่มนวล; ไม่ทำหน้าตกใจรุนแรง |
| `tired` | offline/ขอโทษ | ไหล่ลดลงเล็กน้อยและสีหน้าขอโทษ; สื่อว่าระบบออฟไลน์โดยไม่ทำให้ผู้ใช้รู้สึกผิด |
| `happy` | มีผลสำเร็จ | thumbs-up และยิ้มอบอุ่นแบบพอดี; ไม่ฉลองเกินเรื่องการเงิน |

### Activity state ที่ UI แสดง

`MascotActivity` เป็นสถานะงาน/คำบอกผู้ใช้ ส่วน `MascotPose` คือภาพท่าทางจริง — v1 ใช้ภาพ fallback 6 ภาพที่มีอยู่โดยเจตนา เพื่อไม่สร้าง art style หรือ identity ใหม่โดยไม่ได้ review:

| Activity | ข้อความ | ภาพ pose ที่ใช้ | motion |
|---|---|---|---|
| `idle` | พร้อมใช้งาน | `idle` | ลอยเบา ๆ |
| `welcome` | ทักทาย | `happy` | พักนิ่ง |
| `explain` | อธิบาย | `explain` | พักนิ่ง |
| `think` | กำลังคิด | `think` | หายใจเบามาก |
| `working` | กำลังประมวลผล | `think` | หายใจเบามาก |
| `scanning` | กำลังตรวจสอบ | `think` | หายใจเบามาก |
| `connecting` | กำลังเชื่อมต่อ | `think` | หายใจเบามาก |
| `waiting` | รอการตอบสนอง | `idle` | ลอยช้ามาก + status bar |
| `success` | สำเร็จ | `happy` | แสดงสั้น 1.8 วินาที ไม่มี bounce |
| `alert` | แจ้งเตือน | `alert` | คงที่ |
| `error` | เกิดข้อผิดพลาด | `alert` | คงที่ |
| `tired` | พักผ่อน | `tired` | พักนิ่ง |
| `happy` | ดีใจ | `happy` | พักนิ่ง |

เริ่มคำขอออนไลน์ด้วย `connecting`, ไฟล์แนบด้วย `scanning`; เมื่อได้ metadata ให้ `working`/`think`, เมื่อมีข้อความให้ `explain`, ถ้าไม่มี token/activity ต่อ 6.5 วินาทีให้ `waiting`, สำเร็จชั่วคราวเป็น `success`, ข้อผิดพลาดเป็น `error`. ไม่มีเปอร์เซ็นต์ progress ที่แต่งขึ้น; bar ที่เคลื่อนเบา ๆ หมายถึงยังรอผล ไม่ได้อ้างเปอร์เซ็นต์จริง. ปิด motion ทั้งหมดเมื่อ `prefers-reduced-motion: reduce`.

**Asset rule:** ก่อนเปิดหมุน 7 ชุดปกติและ 3 ชุด event จริง ต้องมี `outfitId × poseId` ครบทุกคู่ที่ UI จะเรียก หรือมี fallback ใน event family เดียวกันที่ตั้งใจและผ่านรีวิว; activity label ไม่ได้แปลว่ามีภาพ pose ใหม่. ห้ามเอาหน้าหรือเสื้อคนละชุดมาซ้อนกันให้เห็นรอยต่อ

## 5. Daily rotation — 7 ชุดสุ่มวันปกติ + 3 ชุดตามปฏิทิน

- เลือก `outfitId` ใน app adapter/wardrobe selector ไม่สุ่มใน `MascotOverlay` render function; เปลี่ยนวันเปลี่ยนเฉพาะเสื้อผ้า ไม่เปลี่ยนตัวตนหรือความหมายของ AI
- ใช้วันที่ท้องถิ่นของโปรเจกต์; MotorBoy ตั้งต้น `Asia/Bangkok` และ locale ไทย แสดงวันในสัปดาห์ + วันที่/เดือน + พ.ศ. + วันสำคัญถ้ามี เช่น `วันนี้ · วัน[ชื่อ] [วันที่] [เดือน] พ.ศ.[ปี] · [วันสำคัญ]`
- ป้ายวัน/วันที่อยู่ใกล้ RCMB และย่อได้เมื่อ mascot อยู่สถานะเงียบ/ย่อ; แสดงวันสำคัญที่ช่างอาจพลาด เช่น วันหยุดไทย/วันพระ วันร้านหยุด-เปิดพิเศษ วันอบรม หรือวันที่ผู้ใช้เพิ่มเอง โดยแสดงรายการเด่นเพียงหนึ่งรายการ
- เมื่อวันเปลี่ยนหรือแอปกลับมา foreground หลังวันใหม่ ให้อ่าน calendar หนึ่งครั้ง เลือก `outfitId` หนึ่งครั้ง และคงลุคนั้นตลอดวันข้าม route, เปิด/ปิด mascot, re-render และ reload
- **วันปกติ:** สุ่มโอกาสเท่ากันจาก 7 ID (`01`–`07`) โดยตัดลุคของเมื่อวานออกก่อน (ถ้าเมื่อวานเป็นลุคปกติจะเหลือ 6 ตัวเลือก); ไม่มีตารางจันทร์–อาทิตย์/ลำดับวน และลุคเดิมกลับมาได้หลังเว้นวัน จึงไม่ซ้ำเมื่อวานแต่ไม่สร้างแพตเทิร์น
- **วันพิเศษ:** ไม่เข้ากองสุ่มวันปกติ; เลือก `08-thai-traditional`, `09-festival-important-day` หรือ `10-mourning` ตาม calendar/การตั้งค่าที่ตรวจสอบได้; วันใส่ชุดไทยยังรอยืนยันตามข้อ 3.2
- ถ้าวันสำคัญยาวหลายวัน ให้มี variant อย่างน้อย 2 แบบและสุ่ม variant ที่ไม่ซ้ำกับเมื่อวานโดยยังเคารพ dress code; ลุคไว้อาลัยคงโทนดำ
- ลำดับความสำคัญเมื่อหลาย event ตรงกัน: ไว้อาลัยที่ยืนยันแล้ว → event ที่ผู้ใช้เลือก → เทศกาล/วันสำคัญจาก calendar → สุ่ม 7 ชุดปกติ
- ปฏิทินมาจากข้อมูลที่ตรวจสอบแล้วตาม locale/ปีนั้น (วันหยุดไทย/วันพระ/เทศกาลและวันเลื่อน); ถ้ายืนยัน event ไม่ได้ ให้ไม่แสดงชื่อวันสำคัญและใช้ชุดปกติ ห้าม AI เดาวันเอง
- บันทึกเฉพาะ `rotationDate`, `outfitId`, `eventId`, `eventVariant`, `lastEffectiveLookKey` และ `selectorVersion` ใน app-local store เพื่อไม่ซ้ำเมื่อวานและคงชุดเดิมตลอดวัน
- การสุ่มวันปกติใช้แหล่งสุ่มในเครื่อง ไม่ใช้ข้อมูลลูกค้า/เคส/ประวัติซ่อมหรือข้อมูลร้านเป็น seed; calendar และชุดอยู่ใน presentation layer และไม่ส่งข้อมูลวันส่วนตัวขึ้น server/AI
- การรับประกันไม่ซ้ำข้าม reload ต้องมี app-local persistence; ห้ามใช้ `localDateOrdinal mod 7` หรือสูตรอิงวันที่แบบวนรอบ เพราะทำให้เกิดแพตเทิร์นซ้ำ. ถ้าอ่าน/เขียน storage ไม่ได้ ให้คงลุคที่เลือกไว้ในหน่วยความจำระหว่าง session; ถ้าเปิด session ใหม่โดยไม่มีลุคเดิม ให้ปิดการหมุนอัตโนมัติและใช้ presentation fallback เดิมของ adapter โดยไม่อ้างว่าเป็นลุคสุ่ม/ไม่ซ้ำ. ให้ถือ acceptance ข้อนี้ว่าไม่ผ่านจน persistence กลับมาใช้งานได้
- ถ้าวันเปลี่ยนระหว่างกรอกงาน/อนุมัติ/บันทึกเสียง/ใช้กล้อง ให้ป้ายวันที่อัปเดตได้ แต่เลื่อนการเปลี่ยน asset ไปยัง safe point หลังจบ action; ไม่ขัดจังหวะและไม่สูญเสียงาน
- เปลี่ยนภาพสั้น ๆ และเคารพ `prefers-reduced-motion`; ไม่ให้ pose, ขนาด, baseline หรือ safe position กระโดด
- ถ้า asset ของ event/pose ยังไม่มี ให้ใช้ fallback ใน event family เดียวกัน; ห้ามสุ่มไปชุดปกติที่ไม่เหมาะกับวันนั้น

## 6. โครงสร้างแยกสำหรับ reuse ข้ามโปรเจกต์ (เสนอ; ยังไม่สร้าง code package)

```text
packages/rcmb-mascot/                    # portable core — ไม่มี business logic
├── README.md                            # วิธีนำไปใช้ / versioning / attribution
├── spec/identity.md                     # character sheet + identity lock
├── manifest/character.v1.json           # characterId, canvas, palette refs, asset version
├── manifest/wardrobe.v1.json            # 7 random normal IDs + 3 calendar IDs + head-to-toe/event metadata
├── manifest/poses.v1.json               # pose IDs และ state semantics
├── prompts/                             # identity-lock / outfit / pose generation templates
├── source/                               # source master/approved reference; เก็บแยกจาก app bundle
├── exports/webp/<outfit>/<pose>.webp    # transparent, optimized renders
├── schema/                               # TypeScript/JSON schema สำหรับ props และ manifests
└── licenses/asset-provenance.md          # แหล่ง/สิทธิ์/เวอร์ชันของทุกไฟล์

apps/motorboy-shop/rcmb-adapter/          # per-app adapter
├── theme.ts                              # map brand colors to token slots
├── copy.ts                               # ชื่อ/ข้อความของโปรเจกต์
├── state-map.ts                          # AI state → pose; ไม่มีธุรกิจใน core
└── actions.ts                            # event callbacks ที่ app อนุมัติเอง
```

### Boundary ระหว่าง core กับ adapter

- Core export: `characterId`, pinned `mascotVersion`, `outfitId`, `eventId`, `poseId`, image/metadata, presentation-only props (`name`, `theme`, `size`, `reducedMotion`, `weekdayLabel`, `dateLabel`, `occasionLabel`)
- App adapter/calendar provider คำนวณวันและอ่านเฉพาะปฏิทินที่ตรวจสอบแล้ว จากนั้นส่ง label/ชุดที่เลือกให้ core; core ไม่เดาวันหยุดเอง. Action เช่น เปิดแชท/ยืนยัน/ยกเลิกส่งกลับเป็น callback ให้แอปตัดสินใจ
- Core ห้าม import `aiService`, `invoiceMath`, inventory/customer types, API, storage ของแอป หรืออ่านข้อความลูกค้าเอง
- Adapter ของโปรเจกต์ใหม่เลือก theme/ชื่อ/ข้อความ/การกระทำได้ โดยไม่ fork ตัวตนหรือทำ asset character ใหม่
- version ของ character/wardrobe/pose manifest ต้อง pin ได้; เปลี่ยน identity lock หรือ asset ต้องเพิ่ม version และมี migration/fallback note

## 7. Prompt template และบันทึกการผลิตภาพ

> Candidate 01, 03–10 อ้างอิง RCMB idle เดิม; ลุค 02 สร้างใหม่แบบ incremental จาก reference ที่ผู้ใช้ส่ง (ภาพ key art ใช้ล็อก mascot v2, ภาพเต็มตัวใช้กำหนดชุดทีมดำแดง/กางเกง cargo). ไฟล์ final อยู่ใน `src/assets/images/mascot/wardrobe/` — 9 ลุคเป็น WebP 204×520; ลุค 06 ยังเป็น WebP 896×1200 ที่มี checkerboard ติดพื้นหลัง จึงไม่ใช่ alpha asset ที่พร้อมใช้
>
> ลุค 02 เป็น illustrated mascot v2 ที่แยก version ชัดเจน; ตัดโลโก้สปอนเซอร์จริงและรองเท้าแตะออกจากภาพที่ผลิต. การทำต่อจะยืนยันทีละชุด ไม่สร้าง 10 ลุคใหม่พร้อมกัน. ภาพ 03, 06, 08 ยังเป็น **needs-review**; ภาพอื่นเป็น candidate ไม่ใช่ final approval
>
> Runtime ของหน้า lookbook ใช้ไฟล์ bundle ใน repo และ localStorage (`motorboy:mascot-wardrobe:v1`) เท่านั้น — ไม่มี remote wardrobe config, API, CDN หรือ AI call. ภาพทั้งสิบถูกโหลด eager เพื่อให้ PWA service worker cache หลังเปิดหน้าโดยมี service worker ควบคุมแล้ว; cold-start offline ก่อนมี app shell/asset cache ยังไม่รับประกัน. localStorage ป้องกันการ override จากบริการภายนอก แต่ไม่ใช่ tamper-proof ต่อ extension/devtools หรือสคริปต์ same-origin ที่ถูกแทรกเข้าหน้า

```text
Create an original, polished full-body RCMB mascot render for the pinned mascotVersion.
Match the approved reference style for that version (v1 3D or v2 illustrated); preserve the adult Thai mechanic's identity,
skin tone, age, black hair, light stubble, body proportions, hands and friendly confident expression within that version.
Do not change mascotVersion unless the user explicitly approves a new version; outfit IDs must pin their version.
Keep the RCMB wordmark from the approved reference in the same chest zone; do not invent or misspell text.
Do not copy or reference any existing game character, title screen, UI, font or copyrighted costume.
Wardrobe ID: <one exact daily look or date-specific event outfit from wardrobe.v1.json>.
The look is a clothing/date cue within its pinned mascotVersion; never change identity, state, occupation, authority or behavior because of outfit/date.
For party/street looks, use clothing only: no alcohol, drugs, paraphernalia, weapons, gang insignia, intoxicated expression or dangerous action.
For festival/mourning looks, follow the verified event brief; keep mourning attire respectful and do not use it on an ordinary date.
Hair: <exact style from that outfit>; keep the same natural black hair color and face identity.
Pose ID: <one approved pose from poses.v1.json>; pose may change, outfit may not.
Art direction: original cinematic tropical-city / golden-hour workshop light, restrained red/amber/petrol accents,
realistic clean fabrics, subtle rim light; readable silhouette on both light and dark app surfaces.
Full body head-to-shoes, front three-quarter at most, centered, same baseline and camera distance on every render.
Transparent background, no floor, no cast shadow, no tools unless the pose asset explicitly requires them,
no extra text, no watermark, no dirty clothes, no oil stains, no sweat, no missing limbs or cropped shoes.
Canvas: 204×520 composition, 520px output height, consistent safe margin; export optimized alpha WebP.
```

## 8. Acceptance checklist before enabling daily wardrobe and date cue

- [x] มี static candidate render ครบ 7 ลุคปกติ + 3 ลุคพิเศษ และเก็บเป็นไฟล์ local ใน repo
- [x] มีหน้า `/?mascot-wardrobe` สำหรับดู/เลือก/ล็อกชุด โดยใช้ localStorage และไม่มี remote config
- [ ] Canonical character reference and RCMB wordmark master approved/versioned; all 7 normal and 3 special looks preserve the same face/body/identity
- [ ] All 10 looks specify hair/headwear, top, bottoms and shoes; tattoo design uses removable sleeves/decals only
- [ ] Festival dates use a verified locale/year calendar; every multi-day festival and mourning family has at least two approved variants
- [ ] Party/street/jigo looks remain clothing-only, without substances, paraphernalia, weapons, gang marks or dangerous action
- [ ] Date badge shows the correct local weekday, date/month/year and verified event name; Thai setting uses `Asia/Bangkok` and พ.ศ.
- [ ] Consecutive normal dates never repeat the same effective look; consecutive mourning/festival days rotate variants without breaking dress code
- [ ] All 7 normal + 3 special looks × required poses and every enabled event variant × required poses exist, or have reviewed same-event fallbacks
- [ ] Total asset payload is measured for base and event assets; optimize exports without harming readability
- [ ] Outfit remains stable across screens/reloads for the day; no render-time randomness or repeated daily selection
- [ ] App-local persistence is available; if it fails, rotation fails closed (no date-modulo cycle and no claim that the no-repeat acceptance passed)
- [ ] Date can update without changing an outfit mid-form, approval, camera/voice capture or error recovery
- [ ] Reduced-motion and transparent-image contrast checked on light/dark mobile themes
- [ ] Generic core builds without MotorBoy API/business imports; at least one second sample adapter proves the kit is reusable
- [ ] Asset provenance and rights recorded; no copied GTA VI/Rockstar artwork or real-world gang/brand insignia

## 9. สิ่งที่ยังไม่ทำ / ขอบเขต phase นี้

- ยังไม่มี portable package `packages/rcmb-mascot`, versioned JSON manifest, source 3D model หรือ second-project adapter; catalog/selector ปัจจุบันอยู่ใน MotorBoy Shop เพื่อ review เท่านั้น
- Candidate ทั้ง 10 เป็นภาพท่ายืนเดียว; ยังไม่มี `outfitId × poseId` matrix ครบ 60 ภาพ จึง **ไม่เปลี่ยน** `MascotOverlay` หรือชุด/ท่าของแชทจริง
- ภาพ 03, 06, 08 รอตรวจตาม note ใน catalog; ภาพ 06 ยังมี checkerboard ติดพื้นหลัง. ทุกภาพต้องได้รับการตรวจจากผู้ใช้ก่อนถือเป็น approved brand asset
- หน้าสุ่มรายวันมีไว้ทดสอบ selector แบบ local-only; ไม่มี calendar integration, ไม่เลือกชุดพิเศษเอง และไม่อ้างว่าเป็นปฏิทินวันสำคัญจริง
- การแก้ภาพทำกับไฟล์ local ใน repo ได้; ตอน runtime ไม่มีเครื่องมือแก้ภาพหรือ config จาก server. localStorage ใช้ควบคุม preview บนอุปกรณ์เดียว ไม่ใช่ระบบป้องกันการแก้โดยเจ้าของเครื่อง/extension/devtools
- งานถัดไปคือเก็บ review ของ 03/06/08, อนุมัติ art direction/wordmark, สร้าง pose matrix ที่เหลือ และทำ calendar mapping ก่อนเชื่อมกับ overlay; master plan อยู่ใน `FULL_SYSTEM_AUDIT_PLAN.md` / `MASCOT_UI_PROMPT.md`
