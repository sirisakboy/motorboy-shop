/**
 * MotorBoy Pro - ตารางราคามาตรฐานร้าน (Shop Price List)
 *
 * แหล่งความจริงของ "ราคาขายอะไหล่ + ค่าแรง" ทั้งร้าน แยก 3 กลุ่มรถ:
 *   motorcycle = มอเตอร์ไซค์ / bicycle = จักรยาน / ebike = จักรยานไฟฟ้า
 *
 * kind:
 *   part    = อะไหล่ (มี min/max ไว้ต่อรอง, seed สต็อก 0)
 *   labor   = ค่าแรง (ราคาตายตัวตามตาราง)
 *   package = เหมาจ่าย (ราคารวมจบ เช่น ปะยาง/เช็คระยะ — ลงบิลเป็นบรรทัดค่าแรงบรรทัดเดียว)
 *
 * กติกา matching (ดู matchShopEntries):
 *  - จับเฉพาะ entries ของ vehicle ที่ detect ได้ (กันอะไหล่จักรยานโผล่บิลมอไซค์)
 *  - keyword ยาวสุดชนะต่อ (category, kind) — เสมอเก็บไว้เป็นตัวเลือก
 *  - package ชนะก็ต่อเมื่อ keyword ยาวกว่า part/labor อย่างชัดเจน (กัน "ถ่ายน้ำมันเครื่อง" โดนเหมาเป็นเช็คระยะ 350)
 *    ถ้าเสมอกันและไม่มี labor ประกบ ให้ package (ครบกว่า) — ถ้ามี labor ประกบ ให้แยกชิ้น
 *  - entry ที่จับได้จะ "claim" system ไว้กันชั้นกฎเก่าดึงซ้ำ (ดู ShopClaims)
 *
 * หมายเหตุปรับแต่งจากไฟล์ต้นฉบับ (กันบิลบวม):
 *  - ตัด keyword กว้างเกิน: 'เบรก' ออกจากคลัช/แรงดิสก์, 'เช็ค' ออกจากเช็คระยะ1000, 'ลุย' ออกจากขาตั้ง,
 *    'ล้อหน้า' ออกจากแรงมอเตอร์, 'เกียร์' ออกจากคัทเปล/เฟือง/ตูดเกียร์ (ใช้คำเฉพาะแทน)
 *  - เติมคำสะกดทางเลือก: ไฟเลี้ยว, บันได, แบริ่ง, โช้ค/โช๊ค ทั้งสองแบบ, steerer
 */

import type { LaborSystem, ShopVehicle } from './laborCatalog';

export type { ShopVehicle };
export type ShopKind = 'part' | 'labor' | 'package';

export interface ShopPriceEntry {
  vehicleType: ShopVehicle;
  category: string;
  name: string;
  kind: ShopKind;
  defaultPrice: number;
  minPrice?: number;
  maxPrice?: number;
  unit?: string;
  keywords: string[];
  /** ระบบงาน — ใช้ claim กันชั้นกฎเก่าดึงซ้ำ */
  system: LaborSystem;
  /** claim ระบบอื่นเพิ่ม (งานเดียวคลุมหลายระบบ เช่น แรงหลอดไฟ/แบต) */
  claimSystems?: LaborSystem[];
}

/** keyword สั้นกว่านี้ไม่นับ (กันคำกว้างอย่าง "ไฟ"/"จอ" ดูดมั่ว) */
export const SHOP_MIN_KW_LEN = 3;

export const SHOP_PRICE_LIST: ShopPriceEntry[] = [
  // ============== มอเตอร์ไซค์ (Motorcycle) ==============
  // ราคาอ้างอิงไฟล์จริงของร้าน (ต้นทุน/ปลีก/พร้อมติดตั้ง) — ปรับให้เหมาะเขตบ้านนอกแล้ว
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่องมอเตอร์ไซค์ 0.8L', kind: 'part', defaultPrice: 115, minPrice: 95, maxPrice: 170, keywords: ['น้ำมันเครื่อง', 'ถ่ายน้ำมันเครื่อง'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่องฮอนด้า 0.8L', kind: 'part', defaultPrice: 115, minPrice: 95, maxPrice: 130, keywords: ['น้ำมันเครื่องฮอนด้า', 'ฮอนด้า0.8'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่อง ปตท. 0.8L', kind: 'part', defaultPrice: 95, minPrice: 80, maxPrice: 120, keywords: ['น้ำมันเครื่องปตท', 'ปตท0.8'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่องคาสตอล 0.8L', kind: 'part', defaultPrice: 120, minPrice: 100, maxPrice: 150, keywords: ['น้ำมันเครื่องคาสตอล', 'คาสตอล0.8'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่องยามาฮ่า 0.8L', kind: 'part', defaultPrice: 120, minPrice: 95, maxPrice: 140, keywords: ['น้ำมันเครื่องยามาฮ่า', 'ยามาฮ่า0.8'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเครื่อง 2T 0.5L', kind: 'part', defaultPrice: 60, minPrice: 50, maxPrice: 95, keywords: ['น้ำมัน2T', 'ออโต้ลูป', '2ที', 'น้ำมัน2ที'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเกียร์ เทรน 1.0L', kind: 'part', defaultPrice: 120, minPrice: 90, maxPrice: 140, keywords: ['น้ำมันเกียร์'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำมันเฟืองท้าย 0.120L', kind: 'part', defaultPrice: 50, minPrice: 35, maxPrice: 60, keywords: ['น้ำมันเฟืองท้าย', 'เฟืองท้าย'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'น้ำยาหม้อน้ำ 1.0L', kind: 'part', defaultPrice: 120, minPrice: 80, maxPrice: 140, keywords: ['น้ำยาหม้อน้ำ', 'หม้อน้ำ'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'น้ำมันเครื่อง', name: 'ค่าแรงถ่ายน้ำมันเครื่อง', kind: 'labor', defaultPrice: 30, keywords: ['ถ่ายน้ำมันเครื่อง', 'น้ำมันเครื่อง'], system: 'oil' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ผ้าเบรกหน้า/หลัง (ชุด)', kind: 'part', defaultPrice: 45, minPrice: 35, maxPrice: 90, keywords: ['เบรก', 'ผ้าเบรก', 'เบรกไม่อยู่'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ผ้าเบรก (ดั้ม) เล็ก', kind: 'part', defaultPrice: 70, minPrice: 60, maxPrice: 90, keywords: ['ดั้มเล็ก', 'ดรัมเล็ก', 'ผ้าเบรกดั้มเล็ก'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ผ้าเบรก (ดั้ม) ใหญ่', kind: 'part', defaultPrice: 90, minPrice: 60, maxPrice: 120, keywords: ['ดั้มใหญ่', 'ดรัมใหญ่', 'ผ้าเบรกดั้มใหญ่'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ค่าแรงเปลี่ยนผ้าเบรก', kind: 'labor', defaultPrice: 30, keywords: ['เปลี่ยนผ้าเบรก', 'ผ้าเบรก'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ปะยางใน (แทง)', kind: 'package', defaultPrice: 60, keywords: ['ยางรั่ว', 'ปะยาง', 'ยางแบน'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ปะยางแบบถอด', kind: 'package', defaultPrice: 100, keywords: ['ปะยาง', 'ถอดยาง'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ปะยางนอกเรเดียล (สตรีม)', kind: 'package', defaultPrice: 100, minPrice: 80, maxPrice: 150, keywords: ['ปะยางนอก', 'ยางเรเดียล', 'เรเดียล', 'เรเดียน', 'สตรีมยางนอก'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ยางนอกขอบ 17 (เส้น)', kind: 'part', defaultPrice: 350, minPrice: 300, maxPrice: 450, keywords: ['ยางนอก', 'เปลี่ยนยางนอก', 'ยางใหม่'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ยางในขอบ 17 (เส้น)', kind: 'part', defaultPrice: 120, keywords: ['ยางใน', 'เปลี่ยนยางใน', 'ยางแตกใน'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'เปลี่ยนยางนอก-ใน (ขอบ 17)', kind: 'package', defaultPrice: 420, keywords: ['เปลี่ยนยางนอกใน', 'เปลี่ยนยางนอก-ใน', 'เปลี่ยนนอกใน', 'ยางนอกใน', 'นอกพร้อมใน', 'ทั้งนอกทั้งใน'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'ยาง', name: 'ค่าแรงเปลี่ยนยางนอก-ใน', kind: 'labor', defaultPrice: 30, keywords: ['เปลี่ยนยาง'], system: 'tire-wheel' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'ชุดโซ่สเตอร์ (หน้า-หลัง+โซ่)', kind: 'part', defaultPrice: 390, minPrice: 320, maxPrice: 500, keywords: ['โซ่', 'สเตอร์', 'โซ่หย่อน', 'โซ่ดัง', 'ขับไม่ไป'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'ชุดโซ่สเตอร์อย่างดี', kind: 'part', defaultPrice: 560, minPrice: 480, maxPrice: 700, keywords: ['โซ่สเตอร์อย่างดี', 'ชุดโซ่สเตอร์อย่างดี'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'โซ่ธรรมดา (เส้น)', kind: 'part', defaultPrice: 150, minPrice: 120, maxPrice: 180, keywords: ['โซ่ธรรมดา'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'โซ่อย่างดี (เส้น)', kind: 'part', defaultPrice: 220, minPrice: 180, maxPrice: 250, keywords: ['โซ่อย่างดี'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'สเตอร์หน้าธรรมดา', kind: 'part', defaultPrice: 50, minPrice: 35, maxPrice: 60, keywords: ['สเตอร์หน้าธรรมดา', 'สเตอร์หน้า'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'สเตอร์หน้าอย่างดี', kind: 'part', defaultPrice: 70, minPrice: 50, maxPrice: 80, keywords: ['สเตอร์หน้าอย่างดี'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'สเตอร์หลังธรรมดา', kind: 'part', defaultPrice: 150, minPrice: 120, maxPrice: 180, keywords: ['สเตอร์หลังธรรมดา', 'สเตอร์หลัง'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'สเตอร์หลังอย่างดี', kind: 'part', defaultPrice: 220, minPrice: 180, maxPrice: 250, keywords: ['สเตอร์หลังอย่างดี'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'ค่าแรงเปลี่ยนชุดโซ่สเตอร์', kind: 'labor', defaultPrice: 30, keywords: ['เปลี่ยนโซ่', 'เปลี่ยนสเตอร์'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'โซ่-สเตอร์', name: 'ตั้งโซ่-หยอดน้ำมันโซ่', kind: 'labor', defaultPrice: 10, keywords: ['ตั้งโซ่', 'โซ่หย่อน'], system: 'chain-drive' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'ปรับตั้งวาล์ว', kind: 'labor', defaultPrice: 100, keywords: ['วาล์ว', 'ตั้งวาล์ว', 'เครื่องดัง', 'เสียงดัง'], system: 'engine-top' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'ล้างคาร์บู / ล้างหัวฉีด', kind: 'labor', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['คาร์บู', 'ล้างคาร์บู', 'หัวฉีด', 'เร่งไม่ขึ้น', 'เครื่องสะดุด'], system: 'carb' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'เปลี่ยนแหวน-ลูกสูบ (ค่าแรง)', kind: 'labor', defaultPrice: 500, minPrice: 400, maxPrice: 800, keywords: ['แหวน', 'ลูกสูบ', 'ควันขาว', 'ควันดำ', 'เครื่องหลวม'], system: 'engine-top' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'ชุดลูกสูบ+แหวน', kind: 'part', defaultPrice: 600, minPrice: 450, maxPrice: 1200, keywords: ['ลูกสูบ', 'แหวน', 'ควันขาว'], system: 'engine-top' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'แบตเตอรี่มอเตอร์ไซค์', kind: 'part', defaultPrice: 280, minPrice: 220, maxPrice: 600, keywords: ['แบต', 'แบตเตอรี่', 'สตาร์ทไม่ติด', 'ไฟไม่เข้า'], system: 'battery' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'หลอดไฟหน้า', kind: 'part', defaultPrice: 25, minPrice: 10, maxPrice: 40, keywords: ['ไฟหน้า', 'ไฟขาด', 'หลอดไฟ'], system: 'lighting' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'ค่าแรงเปลี่ยนหลอดไฟ/แบต', kind: 'labor', defaultPrice: 15, keywords: ['ไฟ', 'แบต'], system: 'battery', claimSystems: ['battery', 'lighting'] },
  { vehicleType: 'motorcycle', category: 'ช่วงล่าง', name: 'เปลี่ยนน้ำมันโช๊คหน้า (คู่)', kind: 'package', defaultPrice: 150, keywords: ['น้ำมันโช๊ค', 'โช๊ครั่ว', 'โช๊คแข็ง', 'น้ำมันโช้ค', 'โช้ครั่ว'], system: 'suspension' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'เปลี่ยนผ้าเบรกมอเตอร์ไซค์ เหมาจ่าย', kind: 'package', defaultPrice: 120, keywords: ['เบรก', 'ผ้าเบรก', 'เบรกหมด'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'ทั่วไป', name: 'เช็คระยะ 1000 โล (มาตรฐาน)', kind: 'package', defaultPrice: 250, keywords: ['เช็คระยะ', 'บริการ'], system: 'general' },
  { vehicleType: 'motorcycle', category: 'ทั่วไป', name: 'เช็คระยะ 4000-6000 โล', kind: 'package', defaultPrice: 350, keywords: ['เช็คระยะ', 'ถ่ายน้ำมันเครื่อง'], system: 'general' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ดิสก์เบรกหน้า/หลัง (โฟโค)', kind: 'part', defaultPrice: 350, minPrice: 250, maxPrice: 700, keywords: ['ดิสก์เบรก', 'จานเบรก', 'โฟโค', 'disc rotor', 'เบรกสั่น'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ค่าเบรกเฉย DOT 4 (เติม)', kind: 'part', defaultPrice: 70, minPrice: 50, maxPrice: 120, unit: 'ขวด', keywords: ['เบรกเฉย', 'brake fluid', 'น้ำเบรก', 'น้ำมันเบรก', 'DOT4'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ค่าแรงเปลี่ยนดิสก์+ผ้าเบรก', kind: 'labor', defaultPrice: 200, minPrice: 150, maxPrice: 300, keywords: ['เปลี่ยนดิสก์', 'เบรกสั่น'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'เบรก', name: 'ด้ายเบรกหน้า/หลัก (เส้น)', kind: 'part', defaultPrice: 90, minPrice: 60, maxPrice: 180, keywords: ['ด้ายเบรก', 'สายเบรก', 'เบรกหลวม', 'เบรกความดัน'], system: 'brake' },
  { vehicleType: 'motorcycle', category: 'ลูกปืน', name: 'ลูกปืนล้อ (ตลับ 6200-6304)', kind: 'part', defaultPrice: 50, minPrice: 30, maxPrice: 60, keywords: ['ลูกปืน', 'ลูกปืนล้อ', 'ลูกปืนแตก'], system: 'bearing' },
  { vehicleType: 'motorcycle', category: 'ลูกปืน', name: 'ค่าแรงเปลี่ยนลูกปืนล้อ', kind: 'labor', defaultPrice: 100, keywords: ['เปลี่ยนลูกปืน', 'ลูกปืนแตก', 'ลูกปืนล้อ'], system: 'bearing' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'หลอดไฟเลี้ยย/ไฟหลัง', kind: 'part', defaultPrice: 40, minPrice: 25, maxPrice: 80, keywords: ['ไฟเลี้ยย', 'ไฟเลี้ยว', 'ไฟหลัง', 'หลอดไฟไกล'], system: 'lighting' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'ฟิล์มกระจกมอเตอร์ไซค์', kind: 'part', defaultPrice: 300, minPrice: 200, maxPrice: 600, unit: 'ข้าง', keywords: ['ฟิล์ม', 'กระจกฝ้าย', 'โทนไฟ'], system: 'lighting' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟ', name: 'แผงไฟหน้า (ฮีดไลท์)', kind: 'part', defaultPrice: 450, minPrice: 300, maxPrice: 800, keywords: ['แผงไฟ', 'ไฟหน้า', 'ฮีดไลท์', 'ไฟเสียง'], system: 'lighting' },
  { vehicleType: 'motorcycle', category: 'ช่วงล่าง', name: 'ค่าแรงซ่อม/ปรึกษาโช๊ค', kind: 'labor', defaultPrice: 100, keywords: ['โช๊ค', 'โช้ค', 'ช่วงล่าง', 'ปรึกษา'], system: 'suspension' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'คลัชจับมอเตอร์ไซค์ (ชุด)', kind: 'part', defaultPrice: 350, minPrice: 250, maxPrice: 700, keywords: ['คลัช', 'คลัชจับ', 'หัวกด'], system: 'clutch' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'ค่าแรงปรับคลัช', kind: 'labor', defaultPrice: 80, keywords: ['คลัชปรับ', 'คลัชจับ'], system: 'clutch' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'สายฟูเซอร์ 15A (เซ็นท์)', kind: 'part', defaultPrice: 15, minPrice: 10, maxPrice: 30, unit: 'ลูก', keywords: ['ฟูเซอร์', 'fuse', 'ไฟดับ', 'เติมไฟ'], system: 'electrical' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'กรองอากาศมอเตอร์ไซค์', kind: 'part', defaultPrice: 100, minPrice: 60, maxPrice: 200, keywords: ['กรองอากาศ', 'air filter', 'ไอน้ํา'], system: 'filter' },
  { vehicleType: 'motorcycle', category: 'เครื่องยนต์', name: 'ชุดคาร์บู/ฮีคอล (ใหม่)', kind: 'part', defaultPrice: 600, minPrice: 400, maxPrice: 1200, keywords: ['คาร์บู', 'ฮีคอล', 'เร่งไม่ขึ้น'], system: 'carb' },
  { vehicleType: 'motorcycle', category: 'ระบบไฟฟ้า', name: 'คีย์มอเตอร์ไซค์ (แผ่น)', kind: 'part', defaultPrice: 400, minPrice: 250, maxPrice: 800, unit: 'ตัว', keywords: ['คีย์มอ', 'คีย์รถ', 'สตาร์ท'], system: 'electrical' },
  { vehicleType: 'motorcycle', category: 'ทั่วไป', name: 'เช็คระยะ 1 ปี/10000 กม.', kind: 'package', defaultPrice: 450, keywords: ['เช็คระยะ', 'บริการ', 'เซอร์วิส', '10000กม.'], system: 'general' },

  // ============== จักรยาน (Bicycle) ==============
  { vehicleType: 'bicycle', category: 'ยาง', name: 'ยางในจักรยาน (เส้น)', kind: 'part', defaultPrice: 80, minPrice: 60, maxPrice: 250, keywords: ['ยางใน', 'เปลี่ยนยางใน', 'ยางรั่ว', 'ยางแบน', 'ยางแตก'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ยาง', name: 'ยางนอกจักรยาน (เส้น)', kind: 'part', defaultPrice: 200, minPrice: 150, maxPrice: 800, keywords: ['ยางนอก', 'เปลี่ยนยางนอก'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ยาง', name: 'ปะยางใน', kind: 'package', defaultPrice: 40, keywords: ['ปะยาง', 'ยางรั่ว', 'ยางแบน'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ยาง', name: 'ค่าแรงเปลี่ยนยางนอก-ใน', kind: 'labor', defaultPrice: 50, keywords: ['เปลี่ยนยาง'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบรก', name: 'ผ้าเบรกจักรยาน (คู่)', kind: 'part', defaultPrice: 60, minPrice: 40, maxPrice: 200, keywords: ['เบรก', 'ผ้าเบรก', 'เบรกไม่อยู่'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบรก', name: 'ตั้งเบรก (หน้า/หลัง)', kind: 'labor', defaultPrice: 40, keywords: ['ตั้งเบรก', 'เบรก', 'เบรกติด', 'เบรกไม่อยู่'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบรก', name: 'เปลี่ยนผ้าเบรก (คู่) รวมแรง', kind: 'package', defaultPrice: 100, keywords: ['เบรก', 'ผ้าเบรก', 'เปลี่ยนผ้าเบรก'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เกียร์', name: 'ตั้งเกียร์ (ระบบสปีด)', kind: 'labor', defaultPrice: 80, minPrice: 50, maxPrice: 150, keywords: ['ตั้งเกียร์', 'เกียร์', 'เกียร์เพี้ยน', 'เปลี่ยนเกียร์ไม่ได้', 'ตีนผี'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เกียร์', name: 'สายเกียร์ (เส้น)', kind: 'part', defaultPrice: 40, keywords: ['สายเกียร์', 'สายขาด'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'โซ่', name: 'โซ่จักรยาน (เส้น)', kind: 'part', defaultPrice: 120, minPrice: 80, maxPrice: 300, keywords: ['โซ่', 'โซ่ขาด', 'เปลี่ยนโซ่'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'โซ่', name: 'ค่าแรงต่อโซ่/เปลี่ยนโซ่', kind: 'labor', defaultPrice: 40, keywords: ['โซ่', 'โซ่ขาด', 'ต่อโซ่'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ทั่วไป', name: 'เช็คทั่วคัน + ขันน็อต + หยอดน้ำมันโซ่', kind: 'package', defaultPrice: 100, keywords: ['เช็ค', 'เซอร์วิส', 'บริการ', 'ขันน็อต'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ล้อ', name: 'ดึงซี่ลวด-ตั้งล้อ (ล้อ)', kind: 'labor', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['ดึงซี่', 'ตั้งล้อ', 'ล้อแปด', 'ซี่ขาด', 'ซี่หลวม'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ล้อ', name: 'ซี่ลวด (อัน)', kind: 'part', defaultPrice: 5, keywords: ['ซี่ขาด', 'ซี่หลวม'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบาะ', name: 'เบาะจักรยานทั่วไป', kind: 'part', defaultPrice: 150, keywords: ['เบาะ', 'เบาะชำรุด'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'แป้นถีบ', name: 'แป้นถีบ (คู่)', kind: 'part', defaultPrice: 80, keywords: ['แป้น', 'บันไต', 'บันได', 'แป้นพัง'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบรก', name: 'ดิสก์เบรก (โฟโค 160/180มม.)', kind: 'part', defaultPrice: 250, minPrice: 150, maxPrice: 600, keywords: ['ดิสก์เบรก', 'disc rotor', 'เบรกดิสก์', 'เบรกสั่น'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'เบรก', name: 'ค่าแรงเปลี่ยน/ตั้งดิสก์เบรก', kind: 'labor', defaultPrice: 80, keywords: ['ดิสก์เบรก', 'ตั้งเบรก', 'บีบเบรก'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ล้อ', name: 'เซร์นิมล้อหน้า/หลัง (ชุด)', kind: 'part', defaultPrice: 60, minPrice: 40, maxPrice: 150, unit: 'ชุด', keywords: ['เซร์นิม', 'แบริ่ง', 'bearing', 'ล้อหยุด', 'ล้อสั่น'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ล้อ', name: 'ค่าแรงตั้งเซร์นิม/หยอดน้ำมัน', kind: 'labor', defaultPrice: 50, keywords: ['เซร์นิม', 'แบริ่ง', 'ตั้งล้อ', 'หยอดน้ำมันล้อ'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ขับ', name: 'คัทเปล/สายช่วง (เส้น)', kind: 'part', defaultPrice: 80, minPrice: 50, maxPrice: 200, keywords: ['คัทเปล', 'chainring', 'สายช่วง'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ขับ', name: 'เชื่อก/มาวอน (เซ็นท์)', kind: 'part', defaultPrice: 120, minPrice: 80, maxPrice: 300, keywords: ['มาวอน', 'เชื่อก', 'cog'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ขับ', name: 'สายโซ่/เทป (เส้น)', kind: 'part', defaultPrice: 70, keywords: ['สายโซ่', 'เทป', 'chain lube'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ที่นั่ง', name: 'เบาะปั่น (สต๊อคมาตรฐาน)', kind: 'part', defaultPrice: 200, minPrice: 120, maxPrice: 500, keywords: ['เบาะ', 'เซล', 'เบาะปั่น'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ที่นั่ง', name: 'พัดลม/ฟีเซอร์หน้า', kind: 'part', defaultPrice: 60, minPrice: 40, maxPrice: 150, keywords: ['ฟีเซอร์', 'fender', 'ป้องกันน้ำ'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'หน้า', name: 'โฟล์ด/หัวขจร (เส้น)', kind: 'part', defaultPrice: 90, minPrice: 50, maxPrice: 200, keywords: ['หัวขจร', 'steerer', 'โฟล์ด'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ทั่วไป', name: 'ดู๊กซ์เซอร์/เวอร์แนชไม่สตอั้นด์', kind: 'part', defaultPrice: 300, minPrice: 150, maxPrice: 800, keywords: ['ดู๊กซ์', 'verailleur', 'เปลี่ยนเกียร์'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ทั่วไป', name: 'หนีฟัน/เครื่องมือแทงยาง', kind: 'part', defaultPrice: 25, minPrice: 15, maxPrice: 50, unit: 'อัน', keywords: ['หนีฟัน', 'tire lever', 'เครื่องมือแทง'], system: 'bicycle' },
  { vehicleType: 'bicycle', category: 'ทั่วไป', name: 'พับจอ LED แคบคลายสต์', kind: 'part', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['led', 'ไฟจอ', 'ไฟดวง'], system: 'bicycle' },

  // ============== จักรยานไฟฟ้า (E-bike) ==============
  { vehicleType: 'ebike', category: 'แบตเตอรี่', name: 'แบตเตอรี่ลิเธียม 48V 12Ah', kind: 'part', defaultPrice: 3500, minPrice: 2800, maxPrice: 5500, keywords: ['แบต', 'แบตเตอรี่', 'แบตเสื่อม', 'วิ่งไม่ไกล', 'ชาร์จไม่เข้า'], system: 'battery' },
  { vehicleType: 'ebike', category: 'แบตเตอรี่', name: 'แบตเตอรี่ตะกั่ว 48V (4 ก้อน)', kind: 'part', defaultPrice: 2400, minPrice: 2000, maxPrice: 3500, keywords: ['แบต', 'แบตตะกั่ว', 'แบตเสื่อม'], system: 'battery' },
  { vehicleType: 'ebike', category: 'แบตเตอรี่', name: 'ค่าวัด-เช็คแบตเตอรี่', kind: 'labor', defaultPrice: 100, keywords: ['เช็คแบต', 'แบตเสื่อม', 'วัดไฟ'], system: 'battery' },
  { vehicleType: 'ebike', category: 'มอเตอร์', name: 'ค่าแรงซ่อม/เปลี่ยนมอเตอร์', kind: 'labor', defaultPrice: 300, minPrice: 200, maxPrice: 500, keywords: ['มอเตอร์', 'มอเตอร์เสีย', 'ไฟฟ้าไม่ทำงาน'], system: 'motor' },
  { vehicleType: 'ebike', category: 'มอเตอร์', name: 'มอเตอร์ฮับล้อหลัง 350W', kind: 'part', defaultPrice: 1800, minPrice: 1500, maxPrice: 2800, keywords: ['มอเตอร์', 'มอเตอร์เสีย', 'เปลี่ยนมอเตอร์'], system: 'motor' },
  { vehicleType: 'ebike', category: 'คอนโทรลเลอร์', name: 'กล่องคอนโทรลเลอร์ 48V', kind: 'part', defaultPrice: 450, minPrice: 350, maxPrice: 800, keywords: ['คอนโทรลเลอร์', 'กล่อง', 'วิ่งไม่ได้', 'ไฟติดแต่ไม่วิ่ง'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'คอนโทรลเลอร์', name: 'ค่าแรงเปลี่ยนคอนโทรลเลอร์', kind: 'labor', defaultPrice: 150, keywords: ['คอนโทรลเลอร์', 'กล่อง'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ระบบชาร์จ', name: 'ที่ชาร์จแบตเตอรี่ 48V', kind: 'part', defaultPrice: 350, minPrice: 250, maxPrice: 600, keywords: ['ที่ชาร์จ', 'ชาร์จไม่เข้า', 'สายชาร์จ', 'อะแดปเตอร์'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'เบรก', name: 'ผ้าเบรคอีไบค์ (คู่)', kind: 'part', defaultPrice: 80, keywords: ['เบรก', 'ผ้าเบรก', 'เบรกไม่อยู่', 'ดิสก์'], system: 'brake' },
  { vehicleType: 'ebike', category: 'เบรก', name: 'ตั้งเบรก-เปลี่ยนผ้าเบรก (รวมแรง)', kind: 'package', defaultPrice: 150, keywords: ['เบรก', 'ผ้าเบรก', 'เบรกติด'], system: 'brake' },
  { vehicleType: 'ebike', category: 'ยาง', name: 'ปะยางอีไบค์ (แทง)', kind: 'package', defaultPrice: 60, keywords: ['ยางรั่ว', 'ปะยาง', 'ยางแบน'], system: 'tire-wheel' },
  { vehicleType: 'ebike', category: 'ยาง', name: 'ยางนอกอีไบค์ (หนา)', kind: 'part', defaultPrice: 450, minPrice: 350, maxPrice: 800, keywords: ['ยางนอก', 'เปลี่ยนยาง'], system: 'tire-wheel' },
  { vehicleType: 'ebike', category: 'ยาง', name: 'ยางในอีไบค์', kind: 'part', defaultPrice: 130, keywords: ['ยางใน', 'ยางรั่ว'], system: 'tire-wheel' },
  { vehicleType: 'ebike', category: 'ยาง', name: 'ค่าแรงเปลี่ยนยาง', kind: 'labor', defaultPrice: 100, keywords: ['เปลี่ยนยาง', 'ยางแตก'], system: 'tire-wheel' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'มือเร่ง (คันเร่ง)', kind: 'part', defaultPrice: 180, keywords: ['คันเร่ง', 'มือเร่ง', 'เร่งไม่ไป', 'คันเร่งค้าง'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'จอแสดงผล / มิเตอร์', kind: 'part', defaultPrice: 450, keywords: ['มิเตอร์', 'จอไม่ติด', 'หน้าจอ'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'กุญแจสวิตช์เปิด-ปิด', kind: 'part', defaultPrice: 150, keywords: ['กุญแจ', 'สวิตช์', 'เปิดไม่ติด'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ทั่วไป', name: 'เช็คระบบไฟฟ้าทั้งคัน', kind: 'package', defaultPrice: 200, keywords: ['เช็ค', 'เซอร์วิส', 'ไฟฟ้า', 'ระบบ'], system: 'general' },
  { vehicleType: 'ebike', category: 'แบตเตอรี่', name: 'ชาร์จแบตเตอรี่เต็ม (48V 2A)', kind: 'labor', defaultPrice: 30, minPrice: 20, maxPrice: 100, keywords: ['ชาร์จแบต', 'ชาร์จเต็ม', 'charging'], system: 'battery' },
  { vehicleType: 'ebike', category: 'ระบบชาร์จ', name: 'อะแดปเตอร์/สายชาร์จมากซ์', kind: 'part', defaultPrice: 250, minPrice: 150, maxPrice: 500, keywords: ['อะแดปเตอร์', 'สายชาร์จ', 'ชาร์จไม่เข้า'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'มอเตอร์', name: 'มอเตอร์หน้า 250W (หูโตๆ)', kind: 'part', defaultPrice: 1500, minPrice: 1200, maxPrice: 2500, keywords: ['มอเตอร์หน้า', 'มอเตอร์250W', 'hub front'], system: 'motor' },
  { vehicleType: 'ebike', category: 'มอเตอร์', name: 'ค่าแรงซ่อมมอเตอร์ล้อหน้า', kind: 'labor', defaultPrice: 200, minPrice: 150, maxPrice: 400, keywords: ['มอเตอร์หน้า', 'ล้อหน้ามอเตอร์'], system: 'motor' },
  { vehicleType: 'ebike', category: 'คอนโทรลเลอร์', name: 'คอนโทรลเลอร์ 36V (แทน)', kind: 'part', defaultPrice: 350, minPrice: 250, maxPrice: 600, keywords: ['คอนโทรลเลอร์', '36V', 'กล่องควบคุม'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ระบบชาร์จ', name: 'ที่เสียบชาร์จ (พอร์ท)', kind: 'part', defaultPrice: 200, minPrice: 150, maxPrice: 400, keywords: ['ที่ชาร์จ', 'พอร์ตชาร์จ', 'ชาร์จไม่เข้า'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ระบบชาร์จ', name: 'ค่าแรงเปลี่ยนที่เสียบชาร์จ', kind: 'labor', defaultPrice: 100, keywords: ['เปลี่ยนที่ชาร์จ', 'พอร์ตชาร์จ', 'ชาร์จไม่เข้า'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'สวิตช์ไฟหน้า/หลัง', kind: 'part', defaultPrice: 60, minPrice: 40, maxPrice: 120, keywords: ['สวิตช์ไฟ', 'ไฟหน้า', 'ไฟหลัง', 'ไฟไม่ติด'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'ปุ่มเปิด/ปิดไฟไกล', kind: 'part', defaultPrice: 50, minPrice: 30, maxPrice: 100, keywords: ['ปุ่มไฟ', 'สวิตช์ไฟ', 'ไฟไม่ติด'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'เซนเซอร์ความเร็ว (มาวอน)', kind: 'part', defaultPrice: 250, minPrice: 150, maxPrice: 500, keywords: ['เซนเซอร์ความเร็ว', 'มาวอน', 'speed sensor', 'หน้าจอไม่บอกความเร็ว'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟ-สวิตช์', name: 'จอมิเตอร์ดิจิทัล (รีเมค)', kind: 'part', defaultPrice: 600, minPrice: 400, maxPrice: 1200, keywords: ['จอมิเตอร์', 'หน้าจอ', 'display', 'ไม่แสดงความเร็ว'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ทั่วไป', name: 'มิจาน/โคมป์ยึ๊ก', kind: 'part', defaultPrice: 80, minPrice: 50, maxPrice: 150, unit: 'ตัว', keywords: ['มิจาน', 'โคมป์ยึ๊ก', 'kickstand'], system: 'general' },
  { vehicleType: 'ebike', category: 'ทั่วไป', name: 'แม่เหล็กเซนเซอร์มาวอน', kind: 'part', defaultPrice: 100, minPrice: 60, maxPrice: 200, unit: 'อัน', keywords: ['แม่เหล็ก', 'เซนเซอร์', 'มาวอน', 'หน้าจอมิ่อ'], system: 'general' },
  { vehicleType: 'ebike', category: 'ทั่วไป', name: 'กระแสยางอีไบค์ (เส้น)', kind: 'part', defaultPrice: 80, keywords: ['กระแสยาง', 'tire lever', 'แทงยาง'], system: 'general' },

  // ---- จักรยานไฟฟ้า 350W: ชิ้นส่วนที่เจอบ่อยตอนวินิจฉัยจริง (เพิ่มหมวดใหม่กันไปเบียดตัวชนะเดิม) ----
  { vehicleType: 'ebike', category: 'เบรกตัดไฟ', name: 'สวิตช์ตัดไฟเบรก (Brake Cut-off)', kind: 'part', defaultPrice: 80, minPrice: 50, maxPrice: 200, unit: 'ตัว', keywords: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'ตัดไฟเบรก', 'brake cut-off', 'เบรกแล้วไม่ตัด'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'เบรกตัดไฟ', name: 'ค่าแรงเปลี่ยน/ตั้งสวิตช์ตัดไฟเบรก', kind: 'labor', defaultPrice: 100, minPrice: 80, maxPrice: 200, keywords: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'ตัดไฟเบรก', 'เบรกแล้วไม่วิ่ง', 'เบรกค้าง'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'เซนเซอร์', name: 'ฮอลล์เซนเซอร์มอเตอร์ (Hall Sensor ชุด 3 ตัว)', kind: 'part', defaultPrice: 150, minPrice: 100, maxPrice: 350, unit: 'ชุด', keywords: ['ฮอลล์เซนเซอร์', 'hall sensor', 'เซนเซอร์มอเตอร์', 'ฮอลล์เสีย'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'เซนเซอร์', name: 'ค่าแรงเปลี่ยนฮอลล์เซนเซอร์ (ผ่ามอเตอร์)', kind: 'labor', defaultPrice: 250, minPrice: 200, maxPrice: 400, keywords: ['ฮอลล์เซนเซอร์', 'hall sensor', 'ฮอลล์เสีย', 'ผ่ามอเตอร์'], system: 'motor' },
  { vehicleType: 'ebike', category: 'ไฟเมน', name: 'ฟิวส์เมน + กล่องฟิวส์ (30-40A)', kind: 'part', defaultPrice: 60, minPrice: 30, maxPrice: 150, unit: 'ชุด', keywords: ['ฟิวส์เมน', 'ฟิวส์ขาด', 'กล่องฟิวส์'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟเมน', name: 'คอนเนกเตอร์/ปลั๊กกันน้ำ (XT60, หัวจั๊ก 3 ขา)', kind: 'part', defaultPrice: 40, minPrice: 20, maxPrice: 120, unit: 'ชุด', keywords: ['ปลั๊กหลวม', 'คอนเนกเตอร์', 'ปลั๊กกันน้ำ', 'xt60', 'ขั้วหลวม'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟเมน', name: 'DC-DC Converter 48V ลง 12V (ไฟหน้า/แตร/ไฟเลี้ยว)', kind: 'part', defaultPrice: 250, minPrice: 150, maxPrice: 500, keywords: ['dc-dc', 'แปลงไฟ 12v', 'ไฟหน้าหรี่', 'แตรไม่ดัง'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟเมน', name: 'ค่าแรงซ่อมชุดสายไฟ/เปลี่ยนปลั๊ก/ไล่สายขาดใน', kind: 'labor', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['สายไฟขาด', 'ปลั๊กหลวม', 'ขั้วหลวม', 'เดินสายไฟ', 'สายขาดใน'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'BMS', name: 'BMS 48V 13S (บอร์ดป้องกันแบตลิเธียม)', kind: 'part', defaultPrice: 450, minPrice: 300, maxPrice: 900, keywords: ['bms', 'บอร์ดแบต', 'แบตตัดเอง', 'เซลล์ไม่สมดุล'], system: 'battery' },
  { vehicleType: 'ebike', category: 'BMS', name: 'ค่าแรงเปลี่ยน/บาลานซ์ BMS', kind: 'labor', defaultPrice: 200, minPrice: 150, maxPrice: 400, keywords: ['bms', 'บอร์ดแบต', 'แบตตัดเอง', 'บาลานซ์เซลล์'], system: 'battery' },
  { vehicleType: 'ebike', category: 'ลูกปืนดุม', name: 'ลูกปืนดุมมอเตอร์ (6000/6200/6201 ซีลกันน้ำ)', kind: 'part', defaultPrice: 120, minPrice: 60, maxPrice: 300, unit: 'ลูก', keywords: ['ลูกปืนดุม', 'ลูกปืนมอเตอร์', 'ดุมล้อดัง', 'ลูกปืนล้อแตก'], system: 'bearing' },
  { vehicleType: 'ebike', category: 'ลูกปืนดุม', name: 'ค่าแรงอัดลูกปืนดุมมอเตอร์ + ซีลกันน้ำ', kind: 'labor', defaultPrice: 200, minPrice: 150, maxPrice: 350, keywords: ['ลูกปืนดุม', 'ลูกปืนมอเตอร์', 'ดุมล้อดัง'], system: 'bearing' },
  { vehicleType: 'ebike', category: 'ลูกปืนดุม', name: 'แหวนกันหมุนแกนมอเตอร์ (Torque Washer)', kind: 'part', defaultPrice: 60, minPrice: 30, maxPrice: 150, unit: 'คู่', keywords: ['แหวนกันหมุน', 'torque washer', 'แกนหมุนตาม'], system: 'motor' },
  { vehicleType: 'ebike', category: 'ชุดสายมอเตอร์', name: 'ชุดสายเฟสมอเตอร์ + สายฮอลล์ (ทนความร้อน)', kind: 'part', defaultPrice: 200, minPrice: 120, maxPrice: 450, unit: 'ชุด', keywords: ['สายเฟส', 'สายมอเตอร์', 'สายฮอลล์', 'สายมอเตอร์ขาด'], system: 'motor' },
  { vehicleType: 'ebike', category: 'วินิจฉัย', name: 'ค่าแรงวินิจฉัยระบบไฟฟ้า EV ด้วยมิเตอร์ (ไล่สวิตช์เบรก > มือเร่ง > ฮอลล์ > สายเฟส > ขั้วแบต)', kind: 'labor', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['วิ่งสะดุด', 'ตัดไฟเป็นช่วง', 'สะดุด', 'ดับกลางทาง', 'ไฟติดแต่ไม่วิ่ง', 'บิดไม่ไป', 'ไม่วิ่ง', 'วินิจฉัยรถไฟฟ้า', 'เช็คระบบไฟฟ้า'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ไฟเมน', name: 'ค่าแรงไล่สายขาดใน/ขั้วหลวมเป็นขี้เกลือ (อาการวิ่งสะดุด)', kind: 'labor', defaultPrice: 150, minPrice: 100, maxPrice: 300, keywords: ['วิ่งสะดุด', 'ตัดไฟเป็นช่วง', 'ขี้เกลือ', 'สายขาดใน'], system: 'electrical' },
  { vehicleType: 'ebike', category: 'ดูแลรักษา', name: 'สเปรย์ล้างหน้าสัมผัสไฟฟ้า + จารบีทาขั้ว', kind: 'part', defaultPrice: 120, minPrice: 80, maxPrice: 250, unit: 'ชุด', keywords: ['contact cleaner', 'ล้างหน้าสัมผัส', 'ขี้เกลือ', 'จารบีขั้วแบต'], system: 'general' },
  { vehicleType: 'ebike', category: 'ดูแลรักษา', name: 'ตรวจตามระยะรถไฟฟ้า (เหมา: ยาง+เบรก+แรงขัน+ขั้วแบต+วัดแรงดันแบต)', kind: 'package', defaultPrice: 300, minPrice: 200, maxPrice: 500, keywords: ['เช็คระยะรถไฟฟ้า', 'ตรวจตามระยะรถไฟฟ้า', 'เซอร์วิสรถไฟฟ้า'], system: 'general' },
];

/* ---------- normalize ฉบับย่อ (กันวงจรอ้างอิงกับ autoBillService) ---------- */
const SHOP_SCRIPT_MAP: Array<[RegExp, string]> = [
  [/wave/gi, 'เวฟ'], [/dream/gi, 'ดรีม'], [/click/gi, 'คลิก'], [/clutch/gi, 'คลัตช์'],
];

export function normShop(s: string): string {
  let out = (s || '').toLowerCase().replace(/\s+/g, '');
  for (const [re, th] of SHOP_SCRIPT_MAP) out = out.replace(re, th);
  return out;
}

/** จับกลุ่มรถจากข้อความช่าง — เจอคำเฉพาะทางก่อน ค่าเริ่มต้นมอเตอร์ไซค์ */
export function detectShopVehicle(text: string): ShopVehicle {
  const t = normShop(text);
  // 'มอเตอร์สตาร์ท' = ไดสตาร์ทมอเตอร์ไซค์ ห้ามนับเป็นอีไบค์
  if (t.includes(normShop('มอเตอร์สตาร์ท'))) return 'motorcycle';
  // ต้องเช็ค "รถไฟฟ้า" ก่อน "จักรยาน" เสมอ — ไม่งั้นคำว่า "จักรยานไฟฟ้า" จะหลุดไปเป็นจักรยานธรรมดา
  // แล้วบิลจะเสนอโซ่จักรยาน/วีเบรก แทนมอเตอร์ คอนโทรลเลอร์ และแบตเตอรี่
  const ebikeHints = [
    'อีไบค์', 'ebike', 'e-bike', 'รถไฟฟ้า', 'จักรยานไฟฟ้า', 'จักรยานยนต์ไฟฟ้า', 'มอเตอร์ไฟฟ้า',
    'คอนโทรลเลอร์', 'controller', 'กล่องควบคุม', 'แบตลิเธียม', 'แบตตะกั่ว', 'bms',
    'มอเตอร์ฮับ', 'hub motor', 'มอเตอร์ดุม', 'ดุมมอเตอร์', 'สกู๊ตเตอร์ไฟฟ้า', 'ที่ชาร์จ', 'พอร์ตชาร์จ',
    '48v', '36v', '60v', '72v',
    '350w', '350วัต', '250w', '500w', 'เซนเซอร์ความเร็ว', 'จอมิเตอร์', 'ฮอลล์เซนเซอร์',
    'มือเร่ง', 'คันเร่งไฟฟ้า', 'สวิตช์ตัดไฟเบรก', 'วิ่งไม่ไกล', 'ไฟติดแต่ไม่วิ่ง', 'ชาร์จไม่เข้า',
    // สำเนียงอีสาน (ร้านเปิดโหมดอีสานได้): บ่ = ไม่
    'วิ่งบ่ไกล', 'ชาร์จบ่เข้า', 'ไฟติดแต่บ่วิ่ง', 'บิดบ่ไป',
  ];
  if (ebikeHints.some((h) => t.includes(normShop(h)))) return 'ebike';
  const bikeHints = [
    'จักรยาน', 'ตีนผี', 'วีเบรก', 'ชิฟเตอร์', 'ชิพเตอร์', 'ซี่ลวด', 'เซร์นิม',
    'แป้นถีบ', 'ดู๊กซ์', 'โซ่จักรยาน', 'เบรกจักรยาน', 'เกียร์จักรยาน',
  ];
  if (bikeHints.some((h) => t.includes(normShop(h)))) return 'bicycle';
  return 'motorcycle';
}

export interface ShopBillLine {
  name: string;
  price: number;
  kind: 'part' | 'labor';
  system: LaborSystem;
  note?: string;
  minPrice?: number;
  maxPrice?: number;
  unit?: string;
}

export interface ShopClaims {
  /** system ที่ package เหมาแล้ว — ชั้นเก่าข้ามทั้ง part+labor */
  all: Set<LaborSystem>;
  /** system ที่มี part ร้านแล้ว — ชั้นเก่าข้าม part */
  parts: Set<LaborSystem>;
  /** system ที่มี labor ร้านแล้ว — ชั้นเก่าข้าม labor */
  labors: Set<LaborSystem>;
}

interface ScoredEntry {
  entry: ShopPriceEntry;
  /** ความยาว keyword ที่ตรงที่สุด */
  bestKw: number;
  /** จำนวน keyword ที่ตรง */
  hits: number;
}

/**
 * จับคู่ข้อความช่างกับตารางราคาร้าน (เฉพาะ vehicle ที่ detect ได้)
 * คืน bill lines + claims กันชั้นกฎเก่าดึงซ้ำ
 */
export function matchShopEntries(rawText: string, vehicle?: ShopVehicle): { items: ShopBillLine[]; claims: ShopClaims } {
  const empty: { items: ShopBillLine[]; claims: ShopClaims } = {
    items: [],
    claims: { all: new Set(), parts: new Set(), labors: new Set() },
  };
  const v = vehicle || detectShopVehicle(rawText);
  const lower = normShop(rawText);
  if (!lower) return empty;

  // 1. เก็บ candidate ต่อ (category, kind) — keyword ยาวสุดชนะ เสมอกันเก็บเป็นตัวเลือก
  const byCatKind = new Map<string, ScoredEntry[]>();
  for (const entry of SHOP_PRICE_LIST) {
    if (entry.vehicleType !== v) continue;
    let bestKw = -1;
    let hits = 0;
    for (const kw of entry.keywords) {
      const nk = normShop(kw);
      if (nk.length < SHOP_MIN_KW_LEN) continue;
      if (lower.includes(nk)) {
        hits++;
        if (nk.length > bestKw) bestKw = nk.length;
      }
    }
    if (bestKw < 0) continue;
    const key = `${entry.category}|||${entry.kind}`;
    const list = byCatKind.get(key) || [];
    list.push({ entry, bestKw, hits });
    byCatKind.set(key, list);
  }
  const winners = new Map<string, ScoredEntry[]>();
  for (const [key, list] of byCatKind) {
    const maxKw = Math.max(...list.map((s) => s.bestKw));
    winners.set(key, list.filter((s) => s.bestKw === maxKw));
  }

  // 2. ตัดสิน package ระดับโลก (กันเหมาจ่ายข้ามหมวดรั่ว เช่น เช็คระยะ4000 โผล่คู่กับถ่ายน้ำมัน)
  // เก็บเฉพาะ package ที่ keyword ยาวกว่างานแยกชิ้นทั้งหมด — เสมอโดยไม่มี labor ประกบให้ package
  const tentativeParts = new Map<string, ScoredEntry[]>();
  const tentativeLabors = new Map<string, ScoredEntry[]>();
  let globalPartKw = -1;
  let globalLaborKw = -1;
  for (const [key, list] of winners) {
    const [, kind] = key.split('|||');
    for (const s of list) {
      if (kind === 'part') {
        tentativeParts.set(key, list);
        if (s.bestKw > globalPartKw) globalPartKw = s.bestKw;
      } else if (kind === 'labor') {
        tentativeLabors.set(key, list);
        if (s.bestKw > globalLaborKw) globalLaborKw = s.bestKw;
      }
    }
  }
  const categories = new Set(SHOP_PRICE_LIST.filter((e) => e.vehicleType === v).map((e) => e.category));
  const items: ShopBillLine[] = [];
  const claims: ShopClaims = { all: new Set(), parts: new Set(), labors: new Set() };
  const claimAll = (e: ShopPriceEntry) => {
    claims.all.add(e.system);
    for (const s of e.claimSystems || []) claims.all.add(s);
  };
  const pushEntry = (s: ScoredEntry, kind: 'part' | 'labor') => {
    items.push({ name: s.entry.name, price: s.entry.defaultPrice, kind, system: s.entry.system, note: 'ราคามาตรฐานร้าน', minPrice: s.entry.minPrice, maxPrice: s.entry.maxPrice, unit: s.entry.unit });
    const target = kind === 'part' ? claims.parts : claims.labors;
    target.add(s.entry.system);
    for (const cs of s.entry.claimSystems || []) target.add(cs);
  };

  for (const cat of categories) {
    const pkgs = winners.get(`${cat}|||package`) || [];
    let pkgWins: ScoredEntry | null = null;
    if (pkgs.length > 0) {
      const bestPkgKw = Math.max(...pkgs.map((s) => s.bestKw));
      if (bestPkgKw > globalPartKw && bestPkgKw > globalLaborKw) {
        const sorted = [...pkgs.filter((s) => s.bestKw === bestPkgKw)]
          .sort((a, b) => b.hits - a.hits || a.entry.defaultPrice - b.entry.defaultPrice);
        pkgWins = sorted[0];
      } else if (bestPkgKw >= Math.max(globalPartKw, globalLaborKw) && globalLaborKw < 0 && bestPkgKw >= 0) {
        // เสมอกันโดยไม่มี labor ประกบ — เหมาจ่ายครบกว่า (เช่น ยางรั่ว -> ปะ 60 ดีกว่าเบิกยางในเปล่าๆ)
        const sorted = [...pkgs.filter((s) => s.bestKw === bestPkgKw)]
          .sort((a, b) => b.hits - a.hits || a.entry.defaultPrice - b.entry.defaultPrice);
        pkgWins = sorted[0];
      }
    }
    if (pkgWins) {
      items.push({ name: `${pkgWins.entry.name} (เหมาจ่าย)`, price: pkgWins.entry.defaultPrice, kind: 'labor', system: pkgWins.entry.system, note: 'เหมาจ่าย', minPrice: pkgWins.entry.minPrice, maxPrice: pkgWins.entry.maxPrice, unit: pkgWins.entry.unit });
      claimAll(pkgWins.entry);
    } else {
      for (const s of tentativeParts.get(`${cat}|||part`) || []) pushEntry(s, 'part');
      for (const s of tentativeLabors.get(`${cat}|||labor`) || []) pushEntry(s, 'labor');
    }
  }
  return { items, claims };
}

/** ดึงเฉพาะอะไหล่ (kind part) ของตารางร้าน — ใช้ seed สต็อกตั้งต้น */
export function shopPartsForSeed(): ShopPriceEntry[] {
  return SHOP_PRICE_LIST.filter((e) => e.kind === 'part');
}
