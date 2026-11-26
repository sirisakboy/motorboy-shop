/**
 * MotorBoy Pro - ตารางค่าแรงมาตรฐานร้าน (Labor Catalog)
 *
 * แหล่งความจริงเดียวของ "ชื่อ + ราคาค่าแรง" ทั้งร้าน แยก 2 เรท:
 *   shop      = อะไหล่ร้าน (ราคาปกติ)
 *   own-parts = ลูกค้านำอะไหล่มาเอง (งานยาง/โซ่ใช้สูตรค่าแรงร้าน ×2 มีพื้น 60/50,
 *               นอกนั้น +20% ตามกฎร้าน mem-6, รับประกันเฉพาะงานติดตั้ง)
 *
 * ใช้ 3 ทาง:
 *  1) autoBillService ขั้น 1d — เจอคำว่า "ถอดล้อ/รื้อชุดสี/..." ดึงค่าแรงถอดประกอบลงบิลอัตโนมัติ
 *  2) applyBillModeToItems — แปลงบิลทั้งใบเป็นโหมดลูกค้านำมาเอง (อะไหล่ 0฿ + เรทนำมาเอง)
 *  3) QuickInvoiceModal — ตัวเลือก "เพิ่มค่าแรงมาตรฐาน" ให้จิ้มลงบิลได้ทันที ไม่ต้องพิมพ์เอง
 *
 * หมายเหตุ: ไฟล์นี้ตั้งใจไม่ import รันไทม์จาก autoBillService (กันวงจรอ้างอิง)
 * จึงมี normLabor() ของตัวเอง — ตรรกะเดียวกับ normText() แบบย่อ
 */

export type BillMode = 'shop' | 'own-parts';

/** กลุ่มรถ — ใช้แยกโลกจักรยาน/อีไบค์/มอเตอร์ไซค์ไม่ให้ค่าแรงปนกัน */
export type ShopVehicle = 'motorcycle' | 'bicycle' | 'ebike';

/** ระบบงาน — ใช้กันดึงค่าแรงซ้ำซ้อน (เช่น "เปลี่ยนยาง" แล้ว ไม่ต้องบวก "ถอดล้อ" อีก) */
export type LaborSystem =
  | 'tire-wheel'
  | 'brake'
  | 'chain-drive'
  | 'belt-drive'
  | 'clutch'
  | 'electrical'
  | 'battery'
  | 'lighting'
  | 'filter'
  | 'engine-top'
  | 'carb'
  | 'fuel'
  | 'oil'
  | 'suspension'
  | 'steering'
  | 'cables'
  | 'body-removal'
  | 'bicycle'
  | 'motor'
  | 'bearing'
  | 'general';

export interface LaborCatalogItem {
  id: string;
  /** ชื่อที่พิมพ์ลงบิล — SYMPTOM_RULES ทุกข้อต้องอ้าง id ที่มีในตาราง (มี test ตรวจ) */
  name: string;
  /** คำค้นในข้อความช่าง (เทียบแบบ normalize แล้ว) */
  keywords: string[];
  /** ราคาปกติ (อะไหล่ร้าน) */
  shopPrice: number;
  system: LaborSystem;
  category: string;
  /** true = งานที่ไม่เกี่ยวกับอะไหล่ (ตั้งวาล์ว/ปะยาง/เช็คระบบ) โหมดนำมาเองราคาเดิม */
  noParts?: boolean;
  /** true = งานถอดประกอบ — ดึงอัตโนมัติเฉพาะเมื่อระบบนั้นยังไม่มีงานเปลี่ยน (กันบวกซ้ำ) */
  standalone?: boolean;
  /** จำกัดกลุ่มรถ (ไม่ระบุ = ทุกกลุ่ม) — กันค่าแรงจักรยาน/อีไบค์โผล่บิลมอไซค์ */
  vehicles?: ShopVehicle[];
  note?: string;
}

/** กฎร้าน mem-6: ลูกค้านำอะไหล่มาเอง คิดค่าแรงเพิ่ม 20% (ยกเว้นงานยาง/โซ่ที่ใช้ราคาเหมารวมค่าเครื่องมือ) */
export const OWN_PARTS_LABOR_RATE = 1.2;

/**
 * เรทนำมาเองแยกตามระบบงาน — สูตร "ค่าแรงร้าน × ตัวคูณ" กันราคาตกยุค (อนาคตขึ้นค่าแรงร้าน เรทนี้ขยับตามเอง)
 * floor = ราคาพื้นกันตกต่ำกว่าทุน (แรงช่าง+ค่าเครื่องมือสึกหรอ+ไฟเครื่องถอดยาง)
 * ที่มาตัวเลข (วิเคราะห์ไฟล์ต้นทุนร้าน ก.ย. 2026): margin ปกติยาง ~70/งาน, โซ่ชุด 80-100/งาน
 * ยางใช้เครื่องถอดยาง (×2) / โซ่สเตอร์ใช้เครื่องมือตัด-ย้ำโซ่ (×2) — นอกนั้นใช้กฎ +20%
 * หมายเหตุ: ถ้าอะไหล่ขึ้นราคาแต่ค่าแรงนิ่งเกิน 2-3 ปี ให้ทบทวน floor ใหม่
 */
export interface OwnPartsRate {
  /** ตัวคูณจากค่าแรงฐานของระบบ */
  mult: number;
  /** ราคาพื้นกันตกต่ำกว่าทุน */
  floor: number;
  /** id ค่าแรงฐานใน LABOR_CATALOG (งานมาตรฐานของระบบ) */
  baseLaborId: string;
}
export const OWN_PARTS_RATE_BY_SYSTEM: Record<string, OwnPartsRate> = {
  'tire-wheel': { mult: 2, floor: 60, baseLaborId: 'labor-tire' },
  'chain-drive': { mult: 2, floor: 50, baseLaborId: 'labor-chain-sprocket' },
};

/** ค่าแรงนำมาเองของระบบงานนี้ (ปัดลงท้าย 5) — 0 = ระบบนี้ไม่มีเรทพิเศษ */
export function ownPartsRateForSystem(system: string): number {
  const r = OWN_PARTS_RATE_BY_SYSTEM[system];
  if (!r) return 0;
  const base = LABOR_CATALOG.find((l) => l.id === r.baseLaborId)?.shopPrice ?? 0;
  if (base <= 0) return r.floor;
  return ceilTo5(Math.max(r.floor, base * r.mult));
}

export const OWN_PARTS_WARRANTY = 'รับประกันเฉพาะงานติดตั้ง • อะไหล่ลูกค้านำมาเองไม่รับประกัน';
export const BILL_MODE_LABEL: Record<BillMode, string> = {
  shop: 'อะไหล่ร้าน',
  'own-parts': 'ลูกค้านำมาเอง',
};

/** ปัดขึ้นเป็นเลขลงท้าย 5 (40→50, 72→75, 144→145) — เรทร้านบ้านนอกจำง่าย */
export function ceilTo5(n: number): number {
  return Math.ceil(n / 5) * 5;
}

/** ค่าแรงโหมดลูกค้านำมาเอง: +20% ปัดขึ้นลงท้าย 5 (งานไม่เกี่ยวอะไหล่ราคาเดิม) */
export function ownPartsLaborPrice(shopPrice: number, noParts = false): number {
  if (noParts || shopPrice <= 0) return shopPrice;
  return ceilTo5(shopPrice * OWN_PARTS_LABOR_RATE);
}

export const LABOR_CATALOG: LaborCatalogItem[] = [
  // ---------- เบรก ----------
  { id: 'labor-brake-pad', name: 'ค่าแรงเปลี่ยนผ้าเบรก', keywords: ['เปลี่ยนผ้าเบรก', 'ผ้าเบรกหมด', 'เบรกหมด'], shopPrice: 30, system: 'brake', category: 'เบรก', vehicles: ['motorcycle'] },
  { id: 'labor-brake-disc', name: 'ค่าแรงเปลี่ยนดิสก์+ผ้าเบรก', keywords: ['เปลี่ยนดิสก์', 'จานเบรก', 'จานคด', 'จานเบรกบาง', 'ไล่น้ำมันเบรก', 'เบรกสั่น'], shopPrice: 200, system: 'brake', category: 'เบรก', vehicles: ['motorcycle'] },
  // ---------- ยาง-ล้อ ----------
  { id: 'labor-tire', name: 'ค่าแรงเปลี่ยนยางนอก-ใน', keywords: ['เปลี่ยนยาง'], shopPrice: 30, system: 'tire-wheel', category: 'ยาง-ล้อ', vehicles: ['motorcycle'] },
  { id: 'labor-patch', name: 'ค่าปะยางแทงไหม', keywords: ['ปะยาง', 'แทงไหม', 'ตะปูตำ', 'สตรีมยาง', 'ยางรั่วขอปะ'], shopPrice: 60, system: 'tire-wheel', category: 'ยาง-ล้อ', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-rm-frontwheel', name: 'ค่าถอด-ใส่ล้อหน้า', keywords: ['ถอดล้อหน้า', 'รื้อล้อหน้า', 'ยกล้อหน้า'], shopPrice: 60, system: 'tire-wheel', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-rm-rearwheel', name: 'ค่าถอด-ใส่ล้อหลัง', keywords: ['ถอดล้อหลัง', 'รื้อล้อหลัง', 'ยกล้อหลัง'], shopPrice: 60, system: 'tire-wheel', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  // ---------- ขับเคลื่อน (โซ่/สายพาน/คลัตช์) ----------
  { id: 'labor-chain-adjust', name: 'ค่าแรงตั้งโซ่', keywords: ['ตั้งโซ่'], shopPrice: 10, system: 'chain-drive', category: 'ขับเคลื่อน', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-chain-sprocket', name: 'ค่าแรงเปลี่ยนชุดโซ่สเตอร์', keywords: ['เปลี่ยนโซ่สเตอร์', 'โซ่สเตอร์', 'เปลี่ยนโซ่', 'เปลี่ยนสเตอร์'], shopPrice: 30, system: 'chain-drive', category: 'ขับเคลื่อน', vehicles: ['motorcycle'] },
  { id: 'labor-belt-roller', name: 'ค่าแรงเปลี่ยนสายพาน+เม็ดตุ้ม', keywords: ['เปลี่ยนสายพาน', 'สายพาน', 'เม็ดตุ้ม', 'เม็ดสึก', 'เม็ดแตก', 'ออกตัวสั่น'], shopPrice: 120, system: 'belt-drive', category: 'ขับเคลื่อน', vehicles: ['motorcycle'] },
  { id: 'labor-clutch', name: 'ค่าแรงเปลี่ยนก้อนคลัตช์', keywords: ['ก้อนคลัตช์', 'คลัตช์ลื่น', 'คลัทช์ลื่น', 'คลัตช์หมด', 'ออกตัวอืด'], shopPrice: 100, system: 'clutch', category: 'ขับเคลื่อน', vehicles: ['motorcycle'] },
  { id: 'labor-clutch-adjust', name: 'ค่าแรงปรับคลัช', keywords: ['คลัชปรับ', 'คลัชจับ'], shopPrice: 80, system: 'clutch', category: 'ขับเคลื่อน', vehicles: ['motorcycle'] },
  // ---------- เครื่องยนต์ ----------
  { id: 'labor-check-engine', name: 'ค่าแรงตรวจเช็คเครื่องยนต์', keywords: ['เช็คเครื่อง', 'ตรวจเครื่อง'], shopPrice: 100, system: 'engine-top', category: 'เครื่องยนต์', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-valve', name: 'ค่าแรงปรับตั้งวาล์ว', keywords: ['ตั้งวาล์ว', 'วาล์ว'], shopPrice: 100, system: 'engine-top', category: 'เครื่องยนต์', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-timingchain', name: 'ค่าแรงเปลี่ยนโซ่ราวลิ้น+ตั้งมาร์ค', keywords: ['โซ่ราวลิ้น', 'ตั้งมาร์ค'], shopPrice: 150, system: 'engine-top', category: 'เครื่องยนต์', vehicles: ['motorcycle'] },
  { id: 'labor-engine-piston', name: 'เปลี่ยนแหวน-ลูกสูบ (ค่าแรง)', keywords: ['แหวน', 'ลูกสูบ', 'ควันขาว', 'ควันดำ', 'เครื่องหลวม'], shopPrice: 500, system: 'engine-top', category: 'เครื่องยนต์', vehicles: ['motorcycle'] },
  { id: 'labor-throttle', name: 'ค่าแรงล้างลิ้นเร่ง+รีเซ็ตกล่อง', keywords: ['ล้างลิ้น', 'รีเซ็ตกล่อง', 'ลิ้นเร่งสกปรก'], shopPrice: 150, system: 'engine-top', category: 'เครื่องยนต์', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-carb', name: 'ค่าล้างคาร์บู+จูน', keywords: ['ล้างคาบู', 'ล้างคาร์บู', 'จูนคาบู', 'คาบูตัน', 'คาร์บู', 'น้ำมันท่วมคาบู', 'เปลี่ยนนมหนู'], shopPrice: 150, system: 'carb', category: 'เครื่องยนต์', vehicles: ['motorcycle'] },
  { id: 'labor-rm-carb', name: 'ค่าถอด-ใส่คาบู', keywords: ['ถอดคาบู', 'รื้อคาบู'], shopPrice: 60, system: 'carb', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-airfilter', name: 'ค่าแรงเปลี่ยนกรองอากาศ', keywords: ['เปลี่ยนกรอง'], shopPrice: 20, system: 'filter', category: 'เครื่องยนต์', vehicles: ['motorcycle'] },
  { id: 'labor-fuelpump', name: 'ค่าแรงเช็คปั๊มติ๊ก+วัดแรงดัน', keywords: ['เช็คปั๊มติ๊ก', 'วัดแรงดัน', 'ปั๊มติ๊กเสีย', 'ปั๊มติ๊กไม่ดัง'], shopPrice: 80, system: 'fuel', category: 'เครื่องยนต์', vehicles: ['motorcycle'] },
  // ---------- ไฟ-แบต ----------
  { id: 'labor-electrical', name: 'ค่าแรงตรวจเช็คระบบไฟ', keywords: ['เช็คระบบไฟ', 'ตรวจระบบไฟ', 'ไล่ระบบไฟ'], shopPrice: 60, system: 'electrical', category: 'ไฟ-แบต', vehicles: ['motorcycle'], noParts: true },
  { id: 'labor-battery', name: 'ค่าแรงเปลี่ยนแบตเตอรี่', keywords: ['เปลี่ยนแบต'], shopPrice: 30, system: 'battery', category: 'ไฟ-แบต', vehicles: ['motorcycle'] },
  { id: 'labor-bulb', name: 'ค่าแรงเปลี่ยนหลอดไฟ', keywords: ['เปลี่ยนหลอด'], shopPrice: 15, system: 'lighting', category: 'ไฟ-แบต', vehicles: ['motorcycle'] },
  { id: 'labor-bulb-battery', name: 'ค่าแรงเปลี่ยนหลอดไฟ/แบต', keywords: ['เปลี่ยนหลอดไฟ', 'เปลี่ยนแบต'], shopPrice: 15, system: 'battery', category: 'ไฟ-แบต', vehicles: ['motorcycle'] },
  // ---------- ลูกปืน ----------
  { id: 'labor-bearing', name: 'ค่าแรงเปลี่ยนลูกปืนล้อ', keywords: ['เปลี่ยนลูกปืน', 'ลูกปืนแตก', 'ลูกปืนล้อ'], shopPrice: 100, system: 'bearing', category: 'ลูกปืน', vehicles: ['motorcycle'] },
  // ---------- ช่วงล่าง-คอ ----------
  { id: 'labor-shock', name: 'ค่าแรงเปลี่ยนโช้ค', keywords: ['เปลี่ยนโช้ค', 'โช้คแตก', 'โช้คย้วย', 'โช๊คแตก'], shopPrice: 80, system: 'suspension', category: 'ช่วงล่าง-คอ', vehicles: ['motorcycle'] },
  { id: 'labor-shock-check', name: 'ค่าแรงซ่อม/ปรึกษาโช๊ค', keywords: ['ปรึกษาโช๊ค', 'ช่วงล่าง', 'ปรึกษาโช้ค'], shopPrice: 100, system: 'suspension', category: 'ช่วงล่าง-คอ', vehicles: ['motorcycle'] },
  { id: 'labor-forkoil', name: 'ค่าแรงเปลี่ยนซีลโช้ค+น้ำมันโช้ค (คู่)', keywords: ['ซีลโช้ค', 'น้ำมันโช้ค', 'โช้ครั่ว', 'โช้คหน้าซึม'], shopPrice: 150, system: 'suspension', category: 'ช่วงล่าง-คอ', vehicles: ['motorcycle'] },
  { id: 'labor-neckbearing', name: 'ค่าแรงเปลี่ยนลูกปืนคอ', keywords: ['ลูกปืนคอ', 'คอหลวม', 'แฮนด์ส่าย', 'ถ้วยคอ'], shopPrice: 150, system: 'steering', category: 'ช่วงล่าง-คอ', vehicles: ['motorcycle'] },
  { id: 'labor-rm-frontshock', name: 'ค่าถอด-ใส่โช้คหน้า (คู่)', keywords: ['ถอดโช้คหน้า', 'รื้อโช้คหน้า'], shopPrice: 150, system: 'suspension', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-rm-rearshock', name: 'ค่าถอด-ใส่โช้คหลัง (คู่)', keywords: ['ถอดโช้คหลัง', 'รื้อโช้คหลัง'], shopPrice: 80, system: 'suspension', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-rm-handle', name: 'ค่าถอด-ใส่แฮนด์+แผงคอ', keywords: ['ถอดแฮนด์', 'ถอดแผงคอ', 'รื้อแฮนด์'], shopPrice: 80, system: 'steering', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  // ---------- สาย-ชุดสี (ถอดประกอบ) ----------
  { id: 'labor-cable', name: 'ค่าแรงเปลี่ยนสายคันเร่ง/เบรก/ไมล์', keywords: ['สายคันเร่งขาด', 'สายเบรกขาด', 'สายไมล์ขาด', 'ไมล์ไม่ขึ้น', 'เปลี่ยนสาย'], shopPrice: 40, system: 'cables', category: 'ถอดประกอบ', vehicles: ['motorcycle'] },
  { id: 'labor-rm-body', name: 'ค่าถอด-ใส่ชุดสีทั้งคัน', keywords: ['ถอดชุดสี', 'รื้อชุดสี', 'ยกชุดสี', 'ถอดเปลือก'], shopPrice: 100, system: 'body-removal', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-rm-tank', name: 'ค่าถอด-ใส่ถังน้ำมัน+เบาะ', keywords: ['ถอดถัง', 'รื้อถัง', 'ถอดเบาะ', 'ยกถัง'], shopPrice: 50, system: 'body-removal', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  { id: 'labor-rm-crankcase', name: 'ค่าถอด-ใส่ฝาครอบแคร้ง', keywords: ['ถอดแคร้ง', 'ถอดฝาครอบ', 'รื้อแคร้ง', 'เปิดแคร้ง'], shopPrice: 60, system: 'body-removal', category: 'ถอดประกอบ', vehicles: ['motorcycle'], standalone: true },
  // ---------- บริการทั่วไป ----------
  { id: 'labor-oil', name: 'ค่าแรงเปลี่ยนถ่ายน้ำมันเครื่อง', keywords: ['ถ่ายน้ำมัน', 'เปลี่ยนถ่าย'], shopPrice: 30, system: 'oil', category: 'บริการทั่วไป', vehicles: ['motorcycle'] },
  { id: 'labor-service', name: 'ค่าแรงบริการตรวจเช็คและบำรุงรักษา', keywords: ['เช็คระยะ', 'ตรวจเช็คทั่วไป'], shopPrice: 150, system: 'general', category: 'บริการทั่วไป', vehicles: ['motorcycle'], noParts: true },
  // ---------- รถไฟฟ้า ----------
  { id: 'labor-controller', name: 'ค่าแรงเปลี่ยนกล่องคอนโทรลเลอร์', keywords: ['เปลี่ยนกล่อง', 'กล่องคอนโทรลเลอร์', 'กล่องควบคุม', 'controller'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  // ---------- จักรยานไฟฟ้า (ตามตารางร้าน) ----------
  { id: 'labor-ebike-battery-check', name: 'ค่าวัด-เช็คแบตเตอรี่', keywords: ['เช็คแบต', 'แบตเสื่อม', 'วัดไฟ'], shopPrice: 100, system: 'battery', category: 'รถไฟฟ้า', vehicles: ['ebike'], noParts: true },
  { id: 'labor-ebike-motor', name: 'ค่าแรงซ่อม/เปลี่ยนมอเตอร์', keywords: ['มอเตอร์เสีย', 'ไฟฟ้าไม่ทำงาน'], shopPrice: 300, system: 'motor', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-motor-front', name: 'ค่าแรงซ่อมมอเตอร์ล้อหน้า', keywords: ['มอเตอร์หน้า', 'ล้อหน้ามอเตอร์'], shopPrice: 200, system: 'motor', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-controller', name: 'ค่าแรงเปลี่ยนคอนโทรลเลอร์', keywords: ['เปลี่ยนคอนโทรลเลอร์', 'คอนโทรลเลอร์'], shopPrice: 150, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-tire', name: 'ค่าแรงเปลี่ยนยางอีไบค์', keywords: ['เปลี่ยนยาง', 'ยางแตก'], shopPrice: 100, system: 'tire-wheel', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-charge', name: 'ชาร์จแบตเตอรี่เต็ม (48V 2A)', keywords: ['ชาร์จแบต', 'ชาร์จเต็ม', 'charging'], shopPrice: 30, system: 'battery', category: 'รถไฟฟ้า', vehicles: ['ebike'], noParts: true },
  { id: 'labor-ebike-chargeport', name: 'ค่าแรงเปลี่ยนที่เสียบชาร์จ', keywords: ['เปลี่ยนที่ชาร์จ', 'พอร์ตชาร์จ', 'ชาร์จไม่เข้า'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  // ---------- จักรยานไฟฟ้า 350W: งานวินิจฉัย/ชิ้นส่วนเฉพาะ EV (ราคาตรงตารางร้าน shopPriceList) ----------
  { id: 'labor-ebike-diagnose', name: 'ค่าแรงวินิจฉัยระบบไฟฟ้า EV ด้วยมิเตอร์', keywords: ['ไฟติดแต่ไม่วิ่ง', 'วิ่งสะดุด', 'ตัดไฟเป็นช่วง', 'ดับกลางทาง', 'วินิจฉัยรถไฟฟ้า', 'เช็คระบบไฟฟ้า', 'บิดไม่ไป'], shopPrice: 150, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'], noParts: true },
  { id: 'labor-ebike-throttle', name: 'ค่าแรงเปลี่ยนมือเร่ง/คันเร่งไฟฟ้า', keywords: ['มือเร่ง', 'มือเร่งค้าง', 'คันเร่งค้าง', 'คันเร่งไฟฟ้า', 'throttle'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-brake-cutoff', name: 'ค่าแรงเปลี่ยนสวิตช์ตัดไฟเบรก', keywords: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'ตัดไฟเบรก', 'เบรกแล้วไม่ตัด', 'เบรกค้าง'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-hall', name: 'ค่าแรงเปลี่ยนฮอลล์เซนเซอร์ (ผ่ามอเตอร์)', keywords: ['ฮอลล์เซนเซอร์', 'ฮอลล์เสีย', 'hall sensor', 'ผ่ามอเตอร์'], shopPrice: 250, system: 'motor', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-bms', name: 'ค่าแรงเปลี่ยน/บาลานซ์ BMS', keywords: ['แบตตัดเอง', 'บอร์ดแบต', 'บาลานซ์เซลล์', 'เซลล์ไม่สมดุล', 'bms48v'], shopPrice: 200, system: 'battery', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-hub-bearing', name: 'ค่าแรงอัดลูกปืนดุมมอเตอร์ + ซีลกันน้ำ', keywords: ['ลูกปืนดุม', 'ลูกปืนมอเตอร์', 'ดุมล้อดัง'], shopPrice: 200, system: 'bearing', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-wiring', name: 'ค่าแรงซ่อมชุดสายไฟ/เปลี่ยนปลั๊ก/ไล่สายขาดใน', keywords: ['สายไฟขาด', 'ปลั๊กหลวม', 'ขั้วหลวม', 'ขี้เกลือ', 'สายขาดใน', 'เดินสายไฟ'], shopPrice: 150, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-charger', name: 'ค่าแรงตรวจ/เปลี่ยนที่ชาร์จแบตเตอรี่', keywords: ['ที่ชาร์จเสีย', 'เปลี่ยนที่ชาร์จ', 'ที่ชาร์จแบต', 'ไฟเขียวตลอด'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-display', name: 'ค่าแรงเปลี่ยนจอแสดงผล/กุญแจสวิตช์', keywords: ['จอไม่ติด', 'จอมิเตอร์', 'เปลี่ยนจอ', 'กุญแจสวิตช์'], shopPrice: 100, system: 'electrical', category: 'รถไฟฟ้า', vehicles: ['ebike'] },
  { id: 'labor-ebike-service', name: 'ตรวจตามระยะรถไฟฟ้า (เหมา: ยาง+เบรก+แรงขัน+ขั้วแบต+วัดแรงดันแบต)', keywords: ['เช็คระยะรถไฟฟ้า', 'ตรวจตามระยะรถไฟฟ้า', 'เซอร์วิสรถไฟฟ้า'], shopPrice: 300, system: 'general', category: 'รถไฟฟ้า', vehicles: ['ebike'], noParts: true },
  // ---------- จักรยาน (โซ่/เบรก/เกียร์) ----------
  { id: 'labor-bike-chain', name: 'ค่าแรงต่อโซ่/เปลี่ยนโซ่', keywords: ['โซ่จักรยาน', 'เปลี่ยนโซ่จักรยาน', 'โซ่จักรยานขาด', 'โซ่จักรยานตก', 'ต่อโซ่'], shopPrice: 40, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'] },
  { id: 'labor-bike-brake', name: 'ค่าแรงตั้งเบรกจักรยาน', keywords: ['เบรกจักรยาน', 'ผ้าเบรกจักรยาน', 'ตั้งเบรกจักรยาน', 'วีเบรก', 'เบรกจักรยานไม่อยู่', 'ตั้งเบรก'], shopPrice: 40, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'] },
  { id: 'labor-bike-gear', name: 'ค่าแรงตั้งเกียร์จักรยาน', keywords: ['ตั้งเกียร์', 'จูนเกียร์', 'เกียร์จักรยาน', 'เกียร์ไม่ขึ้น', 'ตีนผี'], shopPrice: 80, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'] },
  { id: 'labor-bike-tire', name: 'ค่าแรงเปลี่ยนยางนอก-ในจักรยาน', keywords: ['เปลี่ยนยาง'], shopPrice: 50, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'] },
  { id: 'labor-bike-spoke', name: 'ค่าดึงซี่ลวด-ตั้งล้อ', keywords: ['ดึงซี่', 'ตั้งล้อ', 'ล้อแปด', 'ซี่ขาด', 'ซี่หลวม'], shopPrice: 150, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'], noParts: true },
  { id: 'labor-bike-bearing', name: 'ค่าแรงตั้งเซร์นิม/หยอดน้ำมัน', keywords: ['เซร์นิม', 'แบริ่ง', 'ตั้งล้อ', 'หยอดน้ำมันล้อ'], shopPrice: 50, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'], noParts: true },
  { id: 'labor-bike-disc', name: 'ค่าแรงเปลี่ยน/ตั้งดิสก์เบรกจักรยาน', keywords: ['ดิสก์เบรก', 'บีบเบรก'], shopPrice: 80, system: 'bicycle', category: 'จักรยาน', vehicles: ['bicycle'] },
];

/* ---------- normalize ฉบับย่อ (กันวงจรอ้างอิงกับ autoBillService) ---------- */
const LABOR_SCRIPT_MAP: Array<[RegExp, string]> = [
  [/wave/gi, 'เวฟ'], [/dream/gi, 'ดรีม'], [/click/gi, 'คลิก'], [/clutch/gi, 'คลัตช์'],
];

export function normLabor(s: string): string {
  let out = (s || '').toLowerCase().replace(/\s+/g, '');
  for (const [re, th] of LABOR_SCRIPT_MAP) out = out.replace(re, th);
  return out;
}

const normKeywordsCache = new Map<string, string[]>();
function normKeywordsOf(item: LaborCatalogItem): string[] {
  let hit = normKeywordsCache.get(item.id);
  if (!hit) {
    hit = item.keywords.map(normLabor).filter((k) => k.length >= 2);
    normKeywordsCache.set(item.id, hit);
  }
  return hit;
}

/** หารายการในตารางจากชื่อ (เทียบชื่อตรงก่อน แล้วค่อย contains) */
export function getLaborCatalogEntry(name: string): LaborCatalogItem | null {
  const key = normLabor(name);
  if (!key) return null;
  const exact = LABOR_CATALOG.find((l) => normLabor(l.name) === key);
  if (exact) return exact;
  // ชื่อยาวกว่ามีโน้ตต่อท้าย — เทียบแบบ contains ทั้งสองฝั่ง
  let best: LaborCatalogItem | null = null;
  let bestLen = 0;
  for (const l of LABOR_CATALOG) {
    const ln = normLabor(l.name);
    if (key.includes(ln) && ln.length > bestLen) {
      best = l;
      bestLen = ln.length;
    }
  }
  return best;
}

/** ระบบงานของชื่อค่าแรง — เจอ entry ตรงใช้ system นั้น, บรรทัดแพ็กเกจเหมาจ่ายใช้ keyword สำรอง */
function systemOfLaborName(laborName: string): string | null {
  const entry = getLaborCatalogEntry(laborName);
  if (entry) return entry.system;
  const key = normLabor(laborName);
  if (
    key.includes(normLabor('เปลี่ยนยาง')) ||
    key.includes(normLabor('ปะยาง')) ||
    key.includes(normLabor('ยางนอก-ใน'))
  ) return 'tire-wheel';
  if (
    key.includes(normLabor('โซ่สเตอร์')) ||
    key.includes(normLabor('เปลี่ยนโซ่')) ||
    key.includes(normLabor('เปลี่ยนสเตอร์'))
  ) return 'chain-drive';
  return null;
}

/** ราคาโหมดลูกค้านำมาเองของชื่อค่าแรงนี้ (งานยาง/โซ่ใช้เรทระบบ ×2 มีพื้นกันตก, นอกนั้น +20% จากราคาปัจจุบัน) */
export function toOwnPartsPrice(laborName: string, currentPrice: number): number {
  const entry = getLaborCatalogEntry(laborName);
  if (entry?.noParts) return currentPrice;
  const rate = ownPartsRateForSystem(systemOfLaborName(laborName) ?? '');
  if (rate > 0 && !entry?.standalone) return rate;
  const base = entry ? entry.shopPrice : currentPrice;
  // ถ้าราคาปัจจุบันถูกแก้จากมาตรฐานแล้ว ให้ยึดราคาปัจจุบันเป็นฐาน
  const basis = entry && currentPrice !== entry.shopPrice ? currentPrice : base;
  return ownPartsLaborPrice(basis, false);
}

/**
 * จับคู่ข้อความช่างกับตารางค่าแรง (รับข้อความที่ normalize แล้ว เช่นผ่าน normText)
 * คืนรายการที่ยังไม่เคยถูกดึง (กันซ้ำด้วย excludeNames + ระบบงาน firedSystems)
 * vehicle ระบุกลุ่มรถเพื่อกรอง entries ที่จำกัดกลุ่ม (ไม่ระบุ = เอาหมด)
 */
export function findLaborMatches(
  normalizedText: string,
  excludeNames: Set<string> = new Set(),
  firedSystems: Set<string> = new Set(),
  vehicle?: ShopVehicle,
): LaborCatalogItem[] {
  const out: LaborCatalogItem[] = [];
  for (const item of LABOR_CATALOG) {
    if (firedSystems.has(item.system)) continue;
    if (vehicle && item.vehicles && !item.vehicles.includes(vehicle)) continue;
    if (excludeNames.has(item.name.toLowerCase())) continue;
    const hit = normKeywordsOf(item).some((kw) => kw.length >= 4 && normalizedText.includes(kw));
    if (hit) out.push(item);
  }
  return out;
}

/** หมวดหมู่ทั้งหมด (เรียงตามลำดับที่ปรากฏ) — ใช้ทำตัวเลือกใน UI */
export function laborCategories(): string[] {
  const seen: string[] = [];
  for (const l of LABOR_CATALOG) {
    if (!seen.includes(l.category)) seen.push(l.category);
  }
  return seen;
}

/* ---------- แปลงบิลทั้งใบเป็นโหมดลูกค้านำมาเอง ---------- */

export interface BillModeItem {
  name: string;
  unitPrice: number;
  kind: 'part' | 'labor';
  qty: number;
  partNo?: string;
  note?: string;
  source: 'rule' | 'memory' | 'shop' | 'ai';
}

/**
 * โหมดลูกค้านำมาเอง: อะไหล่ทุกชิ้นราคา 0 (ของลูกค้า • ไม่รับประกัน)
 * ค่าแรงงานยาง/โซ่ใช้สูตร ×2 มีพื้นกันตก, นอกนั้น +20% (งานไม่เกี่ยวอะไหล่ราคาเดิม)
 * คืน array ใหม่ ไม่แก้ของเดิม
 */
export function applyBillModeToItems<T extends BillModeItem>(items: T[], mode: BillMode): T[] {
  if (mode !== 'own-parts') return items;
  return items.map((it) => {
    if (it.kind === 'part') {
      return {
        ...it,
        unitPrice: 0,
        note: `${it.note ? it.note + ' • ' : ''}ลูกค้านำมาเอง • ไม่รับประกันอะไหล่`,
      };
    }
    const price = toOwnPartsPrice(it.name, it.unitPrice);
    return {
      ...it,
      unitPrice: price,
      note: `${it.note ? it.note + ' • ' : ''}เรทลูกค้านำมาเอง`,
    };
  });
}
