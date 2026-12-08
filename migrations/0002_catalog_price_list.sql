-- MotorBoy Shop: initial extracted parts, services, and labor price catalog
-- Source: user-provided OCR transcription, 2026-12-03
-- This is a price catalog only. It deliberately does not invent stock quantity or purchase cost.
CREATE TABLE IF NOT EXISTS catalog_import_batches (
  batch_id TEXT PRIMARY KEY,
  source_description TEXT NOT NULL,
  item_count INTEGER NOT NULL CHECK (item_count >= 0),
  imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_price_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  item_name TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  item_type TEXT NOT NULL CHECK (item_type IN ('part', 'service', 'labor')),
  price_min INTEGER NOT NULL CHECK (price_min >= 0),
  price_max INTEGER NOT NULL CHECK (price_max >= price_min),
  price_basis TEXT NOT NULL DEFAULT 'ต่อรายการ',
  currency TEXT NOT NULL DEFAULT 'THB',
  source_batch_id TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_batch_id) REFERENCES catalog_import_batches(batch_id)
);

CREATE INDEX IF NOT EXISTS idx_catalog_price_category
  ON catalog_price_items(category, is_active);
CREATE INDEX IF NOT EXISTS idx_catalog_price_name
  ON catalog_price_items(item_name, variant);
CREATE INDEX IF NOT EXISTS idx_catalog_price_type
  ON catalog_price_items(item_type, is_active);

INSERT INTO catalog_import_batches (batch_id, source_description, item_count, imported_at)
VALUES ('price-extract-2026-12-03-01', 'OCR price list provided by shop owner on 2026-12-03; 49 rows; duplicate labels merged only when identical source row', 49, '2026-12-03T08:25:00.000Z')
ON CONFLICT(batch_id) DO UPDATE SET
  source_description = excluded.source_description,
  item_count = excluded.item_count,
  imported_at = excluded.imported_at;

INSERT INTO catalog_price_items (
  id, category, item_name, variant, item_type,
  price_min, price_max, price_basis, currency, source_batch_id,
  is_active, created_at, updated_at
) VALUES
('tyre-out-60-100-17','ยางนอก','ยางนอก','60/100-17','part',380,380,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('tyre-out-70-90-17','ยางนอก','ยางนอก','70/90-17','part',480,480,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('tyre-out-80-90-17','ยางนอก','ยางนอก','80/90-17','part',530,530,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('dirt-tyre-250-17','ดอกวิบาก','ดอกวิบาก','2.50-17','part',530,530,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('dirt-tyre-275-17','ดอกวิบาก','ดอกวิบาก','2.75-17','part',580,580,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('dirt-tyre-300-17','ดอกวิบาก','ดอกวิบาก','3.00-17','part',590,590,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('truck-tyre-275-17','ดอกสิบล้อ','ดอกสิบล้อ','2.75-17','part',530,530,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('truck-tyre-300-17','ดอกสิบล้อ','ดอกสิบล้อ','3.00-17','part',580,580,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('truck-tyre-9090-14','ดอกสิบล้อ','ดอกสิบล้อ','90/90-14','part',550,550,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('truck-tyre-8090-14','ดอกสิบล้อ','ดอกสิบล้อ','80/90-14','part',500,500,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-genuine-428-14-45','ชุดสเตอร์แท้','ชุดสเตอร์แท้','428-14-45','part',780,780,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-genuine-428-14-42','ชุดสเตอร์แท้','ชุดสเตอร์แท้','428-14-42','part',700,700,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-genuine-428-14-40','ชุดสเตอร์แท้','ชุดสเตอร์แท้','428-14-40','part',650,650,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-genuine-428-14-36','ชุดสเตอร์แท้','ชุดสเตอร์แท้','428-14-36','part',600,600,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('inner-tube-200-250-17','ยางใน','ยางใน','2.00-2.50-17','part',140,140,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('inner-tube-275-300-17','ยางใน','ยางใน','2.75-3.00-17','part',160,160,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('inner-tube-200-250-14','ยางใน','ยางใน','2.00-2.50-14','part',140,140,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('inner-tube-275-300-14','ยางใน','ยางใน','2.75-3.00-14','part',160,160,'ต่อเส้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-regular-428-14-45','ชุดสเตอร์ธรรมดา','ชุดสเตอร์ธรรมดา','428-14-45','part',450,450,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-regular-428-14-42','ชุดสเตอร์ธรรมดา','ชุดสเตอร์ธรรมดา','428-14-42','part',450,450,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-regular-428-14-40','ชุดสเตอร์ธรรมดา','ชุดสเตอร์ธรรมดา','428-14-40','part',450,450,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('sprocket-regular-428-14-36','ชุดสเตอร์ธรรมดา','ชุดสเตอร์ธรรมดา','428-14-36','part',450,450,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-oil-standard','น้ำมันเครื่องและงานซ่อม','น้ำมันเครื่อง ธรรมดา','','service',120,120,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-oil-semi-synthetic','น้ำมันเครื่องและงานซ่อม','น้ำมันเครื่อง กึ่งสังเคราะห์','','service',140,140,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-oil-fully-synthetic','น้ำมันเครื่องและงานซ่อม','น้ำมันเครื่อง สังเคราะห์ 100%','','service',280,420,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-carb-clean','น้ำมันเครื่องและงานซ่อม','ล้างคาร์บูเรเตอร์','','service',280,380,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-valve-adjust','น้ำมันเครื่องและงานซ่อม','ปรับตั้งวาล์ว','','service',150,150,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-front-brake-pad-genuine','น้ำมันเครื่องและงานซ่อม','ผ้าเบรกหน้า แท้','','part',280,280,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-front-brake-pad-regular','น้ำมันเครื่องและงานซ่อม','ผ้าเบรกหน้า ธรรมดา','','part',150,150,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-rear-brake-pad-genuine','น้ำมันเครื่องและงานซ่อม','ผ้าเบรกหลัง แท้','','part',220,220,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-rear-brake-pad-regular','น้ำมันเครื่องและงานซ่อม','ผ้าเบรกหลัง ธรรมดา','','part',150,150,'ต่อชุด','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-front-brake-pump','น้ำมันเครื่องและงานซ่อม','ปั๊มเบรกบน','','part',480,580,'ต่อชิ้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('part-rear-brake-pump','น้ำมันเครื่องและงานซ่อม','ปั๊มเบรกล่าง','','part',750,750,'ต่อชิ้น','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('service-spokes-wheel-align','น้ำมันเครื่องและงานซ่อม','ซี่ล้อ ตั้งศูนย์','','service',380,380,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-rear-shock-replace','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','เปลี่ยนโช๊คหลัง','','labor',280,280,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-swingarm-replace','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','เปลี่ยนอาร์มหลัง','','labor',380,380,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-brake-pad','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ผ้าเบรก','','labor',80,80,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-inner-tube','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ยางใน','','labor',100,100,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-outer-tyre','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ยางนอก','','labor',180,180,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-bulb','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','หลอดไฟ','','labor',60,60,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-engine-oil','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','น้ำมันเครื่อง','','labor',50,50,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-exhaust','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ท่อไอเสีย','','labor',180,180,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-chain-sprocket-set','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ชุดโซ่สเตอร์','','labor',250,250,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-fuel-pump','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ปั๊มน้ำมัน','','labor',250,250,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-kanu','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','คานู','','labor',250,250,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-clutch-cover-open','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','เปิดซ่อมฝาคลัช','','labor',600,600,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-stator-cover-open','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','เปิดซ่อมฝั่งจานไฟ','','labor',600,600,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-chain-cut','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ตัดโซ่','','labor',60,60,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z'),
('labor-chain-adjust','ค่าแรง (ลูกค้านำอะไหล่มาเอง)','ดึงโซ่','','labor',30,30,'ต่อครั้ง','THB','price-extract-2026-12-03-01',1,'2026-12-03T08:25:00.000Z','2026-12-03T08:25:00.000Z')
ON CONFLICT(id) DO UPDATE SET
  category = excluded.category,
  item_name = excluded.item_name,
  variant = excluded.variant,
  item_type = excluded.item_type,
  price_min = excluded.price_min,
  price_max = excluded.price_max,
  price_basis = excluded.price_basis,
  currency = excluded.currency,
  source_batch_id = excluded.source_batch_id,
  is_active = 1,
  updated_at = excluded.updated_at;

-- Keep the batch count reconciled with the actual source rows.
UPDATE catalog_import_batches
SET item_count = (SELECT COUNT(*) FROM catalog_price_items WHERE source_batch_id = 'price-extract-2026-12-03-01')
WHERE batch_id = 'price-extract-2026-12-03-01';
