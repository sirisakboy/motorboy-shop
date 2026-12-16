/**
 * MotorBoy Pro - 3-Layer Auto Bill Service (ทำบิลออโต ไม่ให้ AI เดาอย่างเดียว)
 *
 * ช่างแค่พูด "รับรถ Wave110i เบรกไม่อยู่ โซ่ดัง" -> ได้บิล draft พร้อมราคา กดยืนยันอย่างเดียว
 *
 *   ชั้นที่ 1 Rule-based  (เร็วที่สุด)  - POPULAR_PARTS_CATALOG (= service_catalog ของร้าน) + กฎอาการ->งาน
 *   ชั้นที่ 2 Memory-based (แม่นที่สุด) - aiMemoryService ทับราคากลางด้วยราคาที่ช่างเคยสอน (เช่น mem-3 โซ่สเตอร์ 80฿)
 *   ชั้นที่ 3 AI-based    (คำแนะนำ)     - aiService chat route ช่วยวินิจฉัย เติมเฉพาะส่วนที่ 2 ชั้นแรกขาด (async)
 *
 * ออกแบบให้รันใน browser ได้ทั้งหมด (garageActionEngine เรียกชั้น 1+2 แบบ sync ได้ทันที)
 */

import { POPULAR_PARTS_CATALOG, biggoService } from './biggoService';
import { aiMemoryService } from './aiMemoryService';
import { loadAIService } from './aiServiceLoader';
import { getSuggestedTools } from './toolSuggestionEngine';
import {
  LABOR_CATALOG,
  findLaborMatches,
  applyBillModeToItems,
  OWN_PARTS_WARRANTY,
  type BillMode,
  type LaborSystem,
} from './laborCatalog';
import { matchShopEntries, detectShopVehicle, type ShopVehicle } from './shopPriceList';
import { indexedLaborPrice } from '../lib/laborIndex';
import { db } from '../lib/db';
import type { InvoiceLineItem } from './garageActionEngine';

export type BillItemKind = 'part' | 'labor';
export type BillItemSource = 'rule' | 'memory' | 'shop' | 'ai';

export interface AutoBillItem {
  name: string;
  unitPrice: number;
  kind: BillItemKind;
  qty: number;
  partNo?: string;
  note?: string;
  source: BillItemSource;
}

export interface AutoBillDraft {
  billNo: string;
  symptoms: string;
  vehicleType: string;
  customerName?: string;
  items: AutoBillItem[];
  partsTotal: number;
  laborTotal: number;
  grandTotal: number;
  /** โหมดราคา: shop = อะไหล่ร้าน / own-parts = ลูกค้านำมาเอง (อะไหล่ 0฿ + เรทนำมาเอง ยาง 60/โซ่ 50/อื่น +20%) */
  billMode: BillMode;
  diagnosis: string;
  /** ชื่องานแพ็คเกจ (ถ้าตรงงานใหญ่) — ขายเป็นแพ็คเกจ ไม่ใช่แยกชิ้น */
  packageName?: string;
  /** ช่วงต่อรองราคาบ้านนอก เช่น "ต่อรองได้ 1,800-฿2,800" */
  priceRange?: string;
  /** เงื่อนไขรับประกันที่พิมพ์ลงบิล เช่น "รับประกันควันขาว 3 เดือน" */
  warranty?: string;
  /** เครื่องมือพิเศษที่ช่างต้องเตรียมก่อนรื้อ (จาก toolSuggestionEngine + สูตรร้าน) */
  toolsToPrepare?: string[];
  aiSuggestionLog: {
    symptoms: string;
    matched: Array<{ name: string; unitPrice: number; kind: BillItemKind; source: BillItemSource }>;
    diagnosis?: string;
    family?: VehicleFamily;
    at: string;
  };
  status: 'draft';
}

/* ------------------------------------------------------------------ */
/* แพ็คเกจงานใหญ่ — ขายเป็นแพ็คเกจ ไม่ใช่แยกชิ้น (ผ่าเครื่อง/ฟิตเครื่อง) */
/* ------------------------------------------------------------------ */

export interface ServicePackage {
  id: string;
  vehicleType: string;
  category: string;
  name: string;
  kind: 'package' | 'labor';
  /** รุ่นรถที่เข้าข่าย — ต้องตรงอย่างน้อย 1 (ว่าง = ทุกรุ่น) กันแมตช์มั่วข้ามรุ่น */
  models: string[];
  /** อาการ/งาน — ต้องตรงอย่างน้อย 1 */
  symptoms: string[];
  /** ราคารวมเหมา — ต้องเท่ากับผลรวม breakdown ข้างล่างเสมอ */
  defaultPrice: number;
  /** ช่วงต่อรองราคาบ้านนอก (โชว์ในบิลให้ช่าง) */
  minPrice?: number;
  maxPrice?: number;
  warranty?: string;
  /** เครื่องมือพิเศษสูตรร้าน (จะรวมกับของ toolSuggestionEngine ตอนสร้างบิล) */
  tools: string[];
  note: string;
  breakdown: Array<{ name: string; unitPrice: number; kind: BillItemKind; partNo?: string; note?: string }>;
}

/**
 * แพ็คเกจฟิตเครื่องราคาบ้านนอก สำหรับรถแม่บ้านเก่า (รุ่นเก่า พังบ่อย บิลใหญ่)
 * ครอบคลุม: Wave100/Dream (คาบู), Wave110i 2009-2019 (ตัวเจ็บประจำร้าน),
 * Wave125 คาบู/ปลาวาฬเก่า, Finn/Spark/Smash + ค่าโรงกลึงคว้านเสื้อ
 * รุ่นใหม่ๆ (Wave125i 2023, Click/PCX 160, Giorno+) ยังไม่พัง — ไม่มีแพ็คเกจให้โดยตั้งใจ
 */
export const SERVICE_PACKAGES: ServicePackage[] = [
  {
    id: 'pkg-fit-wave110i',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Wave110i 2009-2019 (ตัวเจ็บประจำร้าน)',
    kind: 'package',
    models: ['เวฟ110i', '110i', 'เวฟ110'],
    symptoms: ['ควันขาว', 'สตาร์ทยาก', 'เบาดับ', 'กินน้ำมันเครื่อง', 'วาล์วยัน', 'โซ่ราวลิ้นดัง', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 2800,
    minPrice: 2400,
    maxPrice: 3500,
    warranty: 'รับประกันควันขาว 3 เดือน',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ'],
    note: 'ชุดลูกสูบ 50mm, วาล์วไอดีไอเสีย Wave110i, ซีลก้านวาล์ว, โซ่ราวลิ้น+กระบอกดันโซ่, ประเก็นชุดใหญ่, ปั๊มติ๊กเช็คแรงดัน 3.0Bar, น้ำมันเครื่อง, ค่าแรงผ่า 1200',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Wave110i 50mm (แท้)', unitPrice: 520, kind: 'part', partNo: 'PISTON-W110-STD' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 280, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่+โอริง', unitPrice: 220, kind: 'part' },
      { name: 'โซ่ราวลิ้น+กระบอกดันโซ่', unitPrice: 240, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 1200, kind: 'labor' },
      { name: 'น้ำมันเครื่อง+หัวเทียน', unitPrice: 140, kind: 'part' },
    ],
  },
  {
    id: 'pkg-fit-wave100',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Wave100 / Dream100 / Wave110 คาบู (ควันขาว)',
    kind: 'package',
    models: ['เวฟ100', 'เวฟ100s', 'ดรีม100', 'ดรีม', 'dream', 'เวฟ110คาบู'],
    symptoms: ['ควันขาว', 'กินน้ำมันเครื่อง', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 2200,
    minPrice: 1800,
    maxPrice: 2800,
    warranty: 'รับประกันควันขาว 3 เดือน',
    tools: ['ตัวดูดจานไฟแม่เหล็ก Dream/Wave100 เกลียว 27mm', 'บล็อกหัวเทียนยาว', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ชุดลูกสูบ STD-50+แหวน+สลัก+กิ๊บ, วาล์วไอดีไอเสีย+ซีลก้านวาล์ว, ประเก็นชุดใหญ่, น้ำมันเครื่อง, ค่าแรงผ่า+ประกอบ+ตั้งวาล์ว, ค่าโรงกลึงคว้านเสื้อ 200',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Wave100 STD-50 (แท้)', unitPrice: 550, kind: 'part', partNo: 'PISTON-W100-STD' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 300, kind: 'part' },
      { name: 'ประเก็นชุด+โอริง', unitPrice: 180, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 800, kind: 'labor' },
      { name: 'น้ำมันเครื่อง 4T', unitPrice: 170, kind: 'part' },
    ],
  },
  {
    id: 'pkg-fit-wave125carb',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Wave125 คาบู / Wave125R/S',
    kind: 'package',
    models: ['เวฟ125', 'เวฟ125r', 'เวฟ125s', '125คาบู'],
    symptoms: ['ควันขาว', 'ดังก้าน', 'กินน้ำมันเครื่อง', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 3000,
    minPrice: 2600,
    maxPrice: 3800,
    warranty: 'รับประกันงานฟิตเครื่อง 3 เดือน',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ'],
    note: 'ชุดลูกสูบ 52.4mm, ก้านสูบ+ลูกปืนข้างข้อ (ถ้าดังก้าน), วาล์ว125, ประเก็น, โซ่ราวลิ้น, น้ำมันเครื่องสังเคราะห์',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน 52.4mm Wave125 (แท้)', unitPrice: 580, kind: 'part', partNo: 'PISTON-W125-STD' },
      { name: 'วาล์วไอดี+ไอเสีย Wave125+ซีลก้านวาล์ว', unitPrice: 320, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่+โอริง', unitPrice: 220, kind: 'part' },
      { name: 'โซ่ราวลิ้น Wave125', unitPrice: 260, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 1200, kind: 'labor' },
      { name: 'น้ำมันเครื่องสังเคราะห์', unitPrice: 220, kind: 'part' },
    ],
  },
  {
    id: 'pkg-fit-whale',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Wave125i ปลาวาฬเก่า 2012-2017',
    kind: 'package',
    models: ['เวฟ125i', 'ปลาวาฬ', '125i'],
    symptoms: ['ควันขาว', 'กินน้ำมันเครื่อง', 'เครื่องดัง', 'โซ่ราวลิ้นหย่อน', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 3200,
    minPrice: 2800,
    maxPrice: 4000,
    warranty: 'รับประกันงานฟิตเครื่อง 3 เดือน',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ'],
    note: 'ลูกสูบ 52.4mm 125i, วาล์ว125i, ซีลก้านวาล์ว, โซ่ราวลิ้น125i+ตัวดันโซ่, ประเก็นชุดใหญ่, น้ำมันเครื่องสังเคราะห์แท้ 10W-40',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน 52.4mm Wave125i (แท้)', unitPrice: 580, kind: 'part', partNo: 'PISTON-W125I-STD' },
      { name: 'วาล์วไอดี+ไอเสีย Wave125i+ซีลก้านวาล์ว', unitPrice: 320, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่ Wave125i+โอริง', unitPrice: 240, kind: 'part' },
      { name: 'โซ่ราวลิ้น Wave125i+ตัวดันโซ่', unitPrice: 280, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 1400, kind: 'labor' },
      { name: 'น้ำมันเครื่องสังเคราะห์ 10W-40', unitPrice: 180, kind: 'part' },
    ],
  },
  {
    id: 'pkg-fit-led',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Wave125i LED 2018-2022 / Wave110i LED 2021',
    kind: 'package',
    models: ['led', 'เวฟ125i led', 'เวฟ110i led', '125i 2018', '125i 2020', '110i 2021'],
    symptoms: ['ควันขาว', 'กินน้ำมันเครื่อง', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 3200,
    minPrice: 2800,
    maxPrice: 4000,
    warranty: 'รับประกันงานฟิตเครื่อง 3 เดือน',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ'],
    note: 'เหมือนปลาวาฬเก่า แต่ใช้ลูกสูบ LED แท้, ประเก็น LED',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน LED 52.4mm (แท้)', unitPrice: 580, kind: 'part', partNo: 'PISTON-LED-STD' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 320, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่ LED+โอริง', unitPrice: 240, kind: 'part' },
      { name: 'โซ่ราวลิ้น+ตัวดันโซ่', unitPrice: 280, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 1400, kind: 'labor' },
      { name: 'น้ำมันเครื่องสังเคราะห์ 10W-40', unitPrice: 180, kind: 'part' },
    ],
  },
  {
    id: 'pkg-fit-dream110i',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Dream110i / Super Cub 110i',
    kind: 'package',
    models: ['ดรีม110i', 'dream110i', 'ซุปเปอร์คัพ', 'super cub', 'c100', 'c70', 'ดรีมซุปเปอร์คัพ'],
    symptoms: ['ควันขาว', 'กินน้ำมันเครื่อง', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 2600,
    minPrice: 2200,
    maxPrice: 3200,
    warranty: 'รับประกันควันขาว 3 เดือน',
    tools: ['ตัวดูดจานไฟแม่เหล็ก 27mm', 'บล็อกหัวเทียนยาว', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Dream110i, วาล์ว, ประเก็น, โซ่ราวลิ้น, น้ำมันเครื่อง, ค่าแรงผ่า+ประกอบ',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Dream110i (แท้)', unitPrice: 520, kind: 'part', partNo: 'PISTON-DREAM-STD' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 280, kind: 'part' },
      { name: 'ประเก็นชุด+โอริง', unitPrice: 200, kind: 'part' },
      { name: 'โซ่ราวลิ้น+กระบอกดันโซ่', unitPrice: 240, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 200, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ', unitPrice: 1020, kind: 'labor' },
      { name: 'น้ำมันเครื่อง 4T', unitPrice: 140, kind: 'part' },
    ],
  },
  {
    id: 'pkg-2t-nova',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Nova Tena / Dash 110/125 (2จังหวะ)',
    kind: 'package',
    models: ['โนวา', 'nova', 'เทน่า', 'tena', 'แดช', 'dash', 'โนวาเทน่า', 'โนวาแดช'],
    symptoms: ['ควันขาว', 'ลูกติด', 'ก้านดัง', 'แหวนตาย', 'สตาร์ทยาก', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 2400,
    minPrice: 1900,
    maxPrice: 3200,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟ Nova 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Nova+แหวน, ก้าน+ลูกปืนข้างข้อ(ถ้าดังก้าน), ซีลข้างข้อซ้ายขวา, ประเก็นชุดใหญ่, ลูกปืนปลายก้าน, น้ำมันเกียร์+ออโต้ลูป, ค่าแรงผ่า 2T',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Nova Tena/Dash (แท้)', unitPrice: 450, kind: 'part', partNo: 'PISTON-NOVA-STD' },
      { name: 'ซีลข้างข้อซ้าย+ขวา (ถ้ารั่วสตาร์ทยาก)', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่ Nova/Dash', unitPrice: 200, kind: 'part' },
      { name: 'น้ำมันเกียร์ 2T', unitPrice: 120, kind: 'part' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ+ตั้งมาร์ค', unitPrice: 1300, kind: 'labor' },
    ],
  },
  {
    id: 'pkg-2t-sonic',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Sonic 125 เก่า / LS125 / LS125R (2จังหวะ)',
    kind: 'package',
    models: ['โซนิค', 'sonic', 'แอลเอส', 'ls125', 'ls', 'แดช125', 'dash125'],
    symptoms: ['ควันขาว', 'ลูกติด', 'ก้านดัง', 'วาล์วไอเสีย', 'สตาร์ทยาก', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 3000,
    minPrice: 2500,
    maxPrice: 4000,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟ Sonic 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Sonic 52-54mm, ก้าน+ลูกปืนข้างข้อ(ถ้าดัง), วาล์วไอเสีย 2T, ซีลข้างข้อ, ประเก็นชุด, โรงกลึง 250',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Sonic 125 52mm (แท้)', unitPrice: 580, kind: 'part', partNo: 'PISTON-SONIC-52' },
      { name: 'วาล์วไอเสีย 2T (YPVS/RC Valve)', unitPrice: 380, kind: 'part' },
      { name: 'ซีลข้างข้อซ้าย+ขวา', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่ Sonic/LS', unitPrice: 200, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 250, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ', unitPrice: 1260, kind: 'labor' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
    ],
  },
  {
    id: 'pkg-2t-jr',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง JR 120 / Tiara 120 (ยามาฮ่า 2จังหวะ)',
    kind: 'package',
    models: ['jr120', 'jr 120', 'เจอาร์', 'jr', 'tiara', 'เทียร่า'],
    symptoms: ['ควันขาว', 'ลูกติด', 'ก้านดัง', 'สตาร์ทยาก', 'ypvs', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 2800,
    minPrice: 2300,
    maxPrice: 3800,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟ JR 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ JR120 54mm, ก้าน JR+ลูกปืนข้างข้อ(ถ้าดัง), ซีลข้างข้อ, ประเก็นชุด JR, วาล์ว YPVS เช็ค, ค่าแรงผ่า',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน JR120 54mm (แท้)', unitPrice: 550, kind: 'part', partNo: 'PISTON-JR120-54' },
      { name: 'ก้านสูบ JR+ลูกปืนข้างข้อ (ถ้าดังก้าน)', unitPrice: 750, kind: 'part' },
      { name: 'ซีลข้างข้อซ้าย+ขวา', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุด JR', unitPrice: 200, kind: 'part' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ', unitPrice: 970, kind: 'labor' },
    ],
  },
  {
    id: 'pkg-2t-akira',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Akira / Stinger / Leo 120 (2จังหวะ)',
    kind: 'package',
    models: ['อากีร่า', 'akira', 'สติงเกอร์', 'stinger', 'ลีโอ', 'leo'],
    symptoms: ['ควันขาว', 'ลูกติด', 'สตาร์ทยาก', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 2500,
    minPrice: 2000,
    maxPrice: 3400,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Akira/Stinger/Leo, ก้าน+ลูกปืนข้างข้อ(ถ้าดัง), ซีลข้างข้อ, ประเก็นชุด, หรีดวาล์วเช็ค',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Akira/Leo (แท้)', unitPrice: 550, kind: 'part', partNo: 'PISTON-AKIRA-STD' },
      { name: 'ซีลข้างข้อซ้าย+ขวา', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่', unitPrice: 200, kind: 'part' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
      { name: 'หรีดวาล์ว+แผ่นหรีด (ถ้าอ้า)', unitPrice: 220, kind: 'part' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ', unitPrice: 1200, kind: 'labor' },
    ],
  },
  {
    id: 'pkg-2t-beat',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Beat 110 / Beat R (2จังหวะ)',
    kind: 'package',
    models: ['บีท', 'beat'],
    symptoms: ['ควันขาว', 'ลูกติด', 'สตาร์ทยาก', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 2200,
    minPrice: 1800,
    maxPrice: 3000,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Beat, ก้าน+ลูกปืนข้างข้อ(ถ้าดัง), ซีลข้างข้อ, ประเก็นชุด Beat, ค่าแรงผ่า',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Beat 110 (แท้)', unitPrice: 450, kind: 'part', partNo: 'PISTON-BEAT-STD' },
      { name: 'ซีลข้างข้อซ้าย+ขวา', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุด Beat', unitPrice: 200, kind: 'part' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ', unitPrice: 1220, kind: 'labor' },
    ],
  },
  {
    id: 'pkg-2t-mate',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Mate 100 / Mate 111 / Touch 110 (2จังหวะ)',
    kind: 'package',
    models: ['เมท', 'mate', 'ทัช', 'touch'],
    symptoms: ['ควันขาว', 'สตาร์ทยาก', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง', '2จังหวะ'],
    defaultPrice: 2100,
    minPrice: 1700,
    maxPrice: 2800,
    warranty: 'รับประกันงานฟิตเครื่อง 2T 3 เดือน',
    tools: ['ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ประแจปอนด์ขันฝาสูบ 1/2"'],
    note: 'ลูกสูบ Mate/Touch, ก้าน(ถ้าดัง), ซีลข้างข้อ, ประเก็นชุด, ค่าแรงผ่า',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Mate/Touch (แท้)', unitPrice: 450, kind: 'part', partNo: 'PISTON-MATE-STD' },
      { name: 'ซีลข้างข้อซ้าย+ขวา', unitPrice: 180, kind: 'part' },
      { name: 'ประเก็นชุด', unitPrice: 200, kind: 'part' },
      { name: 'น้ำมันออโต้ลูป 2T', unitPrice: 150, kind: 'part' },
      { name: 'ค่าแรงผ่าเครื่อง 2T+ประกอบ', unitPrice: 1120, kind: 'labor' },
    ],
  },
  {
    id: 'pkg-fit-finn',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจฟิตเครื่อง Finn 115 / Spark 115i / Smash 110/115',
    kind: 'package',
    models: ['ฟินน์', 'finn', 'สปาร์ค', 'spark', 'สแมช', 'smash', 'เบส125', 'shooter'],
    symptoms: ['ควันขาว', 'กินน้ำมันเครื่อง', 'หลวม', 'ผ่าเครื่อง', 'ฟิตเครื่อง'],
    defaultPrice: 2600,
    minPrice: 2200,
    maxPrice: 3200,
    warranty: 'รับประกันควันขาว 3 เดือน',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ'],
    note: 'ชุดลูกสูบ Finn/Spark/Smash, วาล์ว, ซีลก้านวาล์ว, ประเก็นชุด',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน Finn/Spark/Smash (แท้)', unitPrice: 600, kind: 'part', partNo: 'PISTON-FINN-STD' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 340, kind: 'part' },
      { name: 'ประเก็นชุด+โอริง', unitPrice: 200, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ', unitPrice: 220, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ', unitPrice: 1060, kind: 'labor' },
      { name: 'น้ำมันเครื่อง 4T', unitPrice: 180, kind: 'part' },
    ],
  },
  {
    id: 'pkg-overhaul-big',
    vehicleType: 'motorcycle',
    category: 'ฟิตเครื่อง',
    name: 'แพ็คเกจผ่าเครื่องใหญ่ (คว้าน+ข้อเหวี่ยง)',
    kind: 'package',
    models: ['เวฟ110i', '110i', 'เวฟ125', '125i', 'ปลาวาฬ', 'เวฟ110'],
    // หมายเหตุ: ไม่มี "คว้าน" ลอยๆ — กันแย่งงาน "ส่งคว้านเสื้อ" (ต้องได้ค่าโรงกลึง 200 ไม่ใช่แพ็คเกจ 4200)
    symptoms: ['ผ่าเครื่อง', 'ข้อเหวี่ยงดัง', 'ลูกปืนข้อแตก', 'ก้านดัง', 'ฟิตเครื่อง'],
    defaultPrice: 4200,
    minPrice: 3800,
    maxPrice: 4800,
    warranty: 'รับประกันงานผ่าเครื่อง 3 เดือน (ควันขาว/กินน้ำมันเครื่อง)',
    tools: ['ประแจปอนด์ขันฝาสูบ 1/2"', 'ตัวดูดจานไฟแม่เหล็ก 27mm', 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ', 'ปลอกรัดสวมแหวนลูกสูบ 50-70mm'],
    note: 'รวม: ลูกสูบ 53mm+แหวน, วาล์ว+ซีล, ประเก็นชุดใหญ่, โรงกลึงคว้าน+อัดก้านข้อ, ค่าแรงผ่า+ประกอบ+ตั้งวาล์ว, น้ำมันเครื่อง+กรอง',
    breakdown: [
      { name: 'ชุดลูกสูบ+แหวน 53mm (แท้)', unitPrice: 750, kind: 'part', partNo: 'PISTON-53MM' },
      { name: 'วาล์วไอดี+ไอเสีย+ซีลก้านวาล์ว', unitPrice: 420, kind: 'part' },
      { name: 'ประเก็นชุดใหญ่+โอริง', unitPrice: 260, kind: 'part' },
      { name: 'ค่าโรงกลึงคว้านเสื้อ+อัดก้านข้อ', unitPrice: 600, kind: 'labor' },
      { name: 'ค่าแรงผ่าเครื่อง+ประกอบ+ตั้งวาล์ว', unitPrice: 1900, kind: 'labor' },
      { name: 'น้ำมันเครื่อง+กรองอากาศ', unitPrice: 270, kind: 'part' },
    ],
  },
  {
    id: 'svc-lathe-bore',
    vehicleType: 'motorcycle',
    category: 'เครื่องมือพิเศษ',
    name: 'ค่าโรงกลึงคว้านเสื้อสูบ + ขัดเสื้อ',
    kind: 'labor',
    models: [],
    symptoms: ['โรงกลึง', 'ขัดเสื้อ', 'คว้านเสื้อ', 'ส่งคว้าน'],
    defaultPrice: 200,
    tools: [],
    note: 'ส่งโรงกลึงประจำอำเภอ คว้านไซส์ 25, 50, 75, 100',
    breakdown: [
      { name: 'ค่าโรงกลึงคว้านเสื้อสูบ+ขัดเสื้อ', unitPrice: 200, kind: 'labor', note: 'ส่งโรงกลึงประจำอำเภอ' },
    ],
  },
];

/**
 * หาแพ็คเกจงานใหญ่ — ต้องตรง "รุ่นรถ + อาการ" คู่กัน (กันแมตช์มั่วข้ามรุ่น เช่น ล้างคาบู Click)
 * คะแนน = ความยาวรุ่นที่ตรง + ความยาวอาการที่ตรง (ยาวสุดชนะ = จำเพาะสุด)
 * เสมอ -> เลือกราคาต่ำกว่า (ไม่บิลเกินโดยปริยาย ช่างบวกเพิ่มในบิลได้)
 */
export function findServicePackage(symptoms: string): ServicePackage | null {
  const lower = normText(symptoms);
  let best: ServicePackage | null = null;
  let bestScore = 0;
  for (const pkg of SERVICE_PACKAGES) {
    let modelLen = 0;
    for (const m of pkg.models) {
      const k = normText(m);
      if (k.length >= 2 && lower.includes(k) && k.length > modelLen) modelLen = k.length;
    }
    if (pkg.models.length > 0 && modelLen === 0) continue;
    let symLen = 0;
    for (const s of pkg.symptoms) {
      const k = normText(s);
      if (k.length >= 2 && lower.includes(k) && k.length > symLen) symLen = k.length;
    }
    if (symLen === 0) continue;
    const score = modelLen + symLen;
    if (score > bestScore || (score === bestScore && best !== null && pkg.defaultPrice < best.defaultPrice)) {
      best = pkg;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

export type VehicleFamily =
  | 'wave100_carb'
  | 'wave110i_old'
  | 'wave125_carb'
  | 'wave125i_whale_old'
  | 'wave_led'
  | 'dream_cub'
  | 'finn_spark_smash'
  | 'nova_dash'
  | 'sonic_ls125'
  | 'jr_tiara'
  | 'beat'
  | 'mate_touch'
  | 'akira_leo'
  | 'unknown';

/**
 * จับตระกูลรถแม่บ้านเก่าจากข้อความช่าง — เช็ค LED/รุ่นจำเพาะก่อนรุ่นกว้างเสมอ
 * (เช่น "เวฟ125i LED" ต้องได้ wave_led ไม่ใช่ wave125i_whale_old)
 */
export function detectBikeFamily(text: string): VehicleFamily {
  const t = normText(text);
  const has = (...kws: string[]) => kws.some((k) => t.includes(normText(k)));
  if (has('led')) return 'wave_led';
  // 2 จังหวะก่อน 4 จังหวะ — โมเดลเฉพาะทางกว่า (เช่น "แดช125" ต้องได้ sonic ไม่ใช่ nova)
  if (has('โซนิค', 'sonic', 'แอลเอส', 'ls125', 'แดช125', 'dash125')) return 'sonic_ls125';
  if (has('jr120', 'jr 120', 'เจอาร์', 'jr', 'tiara', 'เทียร่า')) return 'jr_tiara';
  if (has('บีท', 'beat')) return 'beat';
  if (has('เมท', 'mate', 'ทัช', 'touch')) return 'mate_touch';
  if (has('อากีร่า', 'akira', 'สติงเกอร์', 'stinger', 'ลีโอ', 'leo')) return 'akira_leo';
  if (has('โนวา', 'nova', 'เทน่า', 'tena', 'แดช', 'dash')) return 'nova_dash';
  if (has('ดรีม110i', 'dream110i', 'ซุปเปอร์คัพ', 'super cub', 'c100', 'c70')) return 'dream_cub';
  if (has('เวฟ100', 'เวฟ100s', 'ดรีม100', 'dream100', 'เวฟ110คาบู')) return 'wave100_carb';
  if (has('ดรีม', 'dream')) return 'wave100_carb'; // ดรีมลอยๆ = ดรีม100 คาบูเก่า (เจอบ่อยสุดบ้านนอก)
  if (has('110i')) return 'wave110i_old'; // 110i ลอยๆ = ตัวเก่า (รุ่นใหม่ยังไม่พัง)
  if (has('ปลาวาฬ', '125i')) return 'wave125i_whale_old'; // เช็คก่อน 125 คาบู เพราะ "เวฟ125i" มี "เวฟ125" อยู่ข้างใน
  if (has('เวฟ125', 'wave125', '125คาบู', '125r', '125s')) return 'wave125_carb';
  if (has('ฟินน์', 'finn', 'สปาร์ค', 'spark', 'สแมช', 'smash', 'เบส125', 'best', 'shooter')) return 'finn_spark_smash';
  return 'unknown';
}

/** คำนามหลักของเครื่องมือ — ใช้กันชื่อซ้ำเวลาสูตรร้านกับ engine เรียกของชิ้นเดียวกันคนละชื่อ */
const TOOL_KEY_NOUNS = [
  'ประแจปอนด์',
  'ดูดจานไฟ',
  'กิ๊บ',
  'ปลอกรัด',
  'ฟิลเลอร์เกจ',
  'บล็อกหัวเทียน',
  'ขูดปะเก็น',
];
function toolKey(s: string): string | null {
  const hit = TOOL_KEY_NOUNS.find((k) => s.includes(k));
  return hit || null;
}

/** รวมเครื่องมือพิเศษ: สูตรร้าน + toolSuggestionEngine (essential/special) กันซ้ำ เกิน 6 ชิ้นตัด */
function collectPackageTools(pkg: ServicePackage, symptoms: string, bikeModel = ''): string[] {
  const out: string[] = [...pkg.tools];
  try {
    const suggested = getSuggestedTools(bikeModel, symptoms);
    for (const t of suggested) {
      if (t.importance !== 'essential' && t.category !== 'special' && t.category !== 'measuring') continue;
      const label = t.spec ? `${t.name} (${t.spec})` : t.name;
      const short = t.name.replace(/\(.*?\)/g, '').trim();
      const lk = toolKey(label);
      if (
        out.some((x) => {
          if (x.includes(short) || short.includes(x.replace(/\(.*?\)/g, '').trim())) return true;
          // กันซ้ำข้ามชื่อเรียก: "คีมกิ๊บสลักลูกสูบ" vs "คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ"
          return !!lk && toolKey(x) === lk;
        })
      ) {
        continue;
      }
      out.push(label);
      if (out.length >= 6) break;
    }
  } catch {
    // engine ไม่พร้อม — ใช้สูตรร้านอย่างเดียว
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** แมปรุ่นรถอังกฤษ -> ไทย (ใช้เทียบทั้งสองฝั่ง เลยไม่พังไม่ว่าช่างจะพิมพ์สคริปต์ไหน) */
const SCRIPT_MAP: Array<[RegExp, string]> = [
  [/wave/gi, 'เวฟ'], [/dream/gi, 'ดรีม'], [/sonic/gi, 'โซนิค'], [/nova/gi, 'โนวา'], [/tena/gi, 'เทน่า'],
  [/dash/gi, 'แดช'], [/beat/gi, 'บีท'], [/mate/gi, 'เมท'], [/touch/gi, 'ทัช'], [/akira/gi, 'อากีร่า'],
  [/stinger/gi, 'สติงเกอร์'], [/leo/gi, 'ลีโอ'], [/finn/gi, 'ฟินน์'], [/spark/gi, 'สปาร์ค'], [/smash/gi, 'สแมช'],
  [/tiara/gi, 'เทียร่า'], [/cub/gi, 'คัพ'], [/click/gi, 'คลิก'], [/scoopy/gi, 'สกู๊ปปี้'],
];

/**
 * รวมสคริปต์ไทย/อังกฤษ + ตัดช่องว่าง — พิมพ์ "Wave110i" / "wave 110i" ต้องเจอเหมือน "เวฟ110i"
 * (เสียงพูด STT ออกมาเป็นไทย แต่พิมพ์มือมักเป็นอังกฤษ — รองรับทั้งคู่)
 */
export function normText(s: string): string {
  let out = (s || '').toLowerCase().replace(/\s+/g, '');
  for (const [re, th] of SCRIPT_MAP) out = out.replace(re, th);
  return out;
}

const QTY_UNIT = '(?:ชิ้น|อัน|หัว|เส้น|ชุด|กระป๋อง|ขวด|ลูก|กล่อง|คู่|ข้าง|ตัว)';

function parseSpokenQuantity(content: string, keyword: string): number {
  const kw = escapeRegExp(keyword);
  const patterns = [
    new RegExp(`${kw}\\s*[x×]\\s*(\\d{1,2})`, 'i'),
    new RegExp(`${kw}\\s*(\\d{1,2})\\s*${QTY_UNIT}`, 'i'),
    new RegExp(`(\\d{1,2})\\s*${QTY_UNIT}\\s*${kw}`, 'i'),
  ];
  for (const re of patterns) {
    const m = content.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 99) return n;
    }
  }
  return 1;
}

function parseSpokenPrice(content: string, keyword: string): number {
  const kw = escapeRegExp(keyword);
  const m = content.match(new RegExp(`${kw}\\s*(\\d{2,5})(?:\\s*บาท|\\s*฿)?`, 'i'));
  if (m) {
    const n = parseInt(m[1], 10);
    if (n > 0 && n <= 99999) return n;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* ชั้นที่ 1: Rule-based — กฎอาการ -> งานซ่อม (เร็วที่สุด ไม่ต้องรอ AI) */
/* ------------------------------------------------------------------ */

export type { BillMode };
export { OWN_PARTS_WARRANTY };

interface SymptomRule {
  symptoms: string[];
  partTag?: string;
  /** อ้าง id ใน LABOR_CATALOG — ราคา/ชื่อยึดตามตาราง (กันราคา 2 ที่ไม่ตรงกัน) */
  laborId: string;
  system: LaborSystem;
  /**
   * จำกัดกลุ่มรถที่ใช้กฎนี้ (ไม่ระบุ = มอเตอร์ไซค์/รถน้ำมันเท่านั้น)
   * สำคัญมากสำหรับงานรถไฟฟ้า: ถ้าไม่กรอง เคส "จักรยานไฟฟ้าบิดไม่ไป" จะไปดึงหัวเทียน/คลัตช์มาบิล
   */
  vehicles?: ShopVehicle[];
}

/** ดึงชื่อ+ราคาค่าแรงจากตารางกลาง (rule ไม่เก็บราคาเอง) */
function ruleLabor(rule: SymptomRule): { name: string; price: number } {
  const entry = LABOR_CATALOG.find((l) => l.id === rule.laborId);
  if (!entry) throw new Error(`SYMPTOM_RULES อ้าง laborId ไม่มีในตาราง: ${rule.laborId}`);
  return { name: entry.name, price: indexedLaborPrice(entry.shopPrice) };
}

/** ตรวจว่า SYMPTOM_RULES ทุกข้ออ้าง laborId ที่มีในตาราง (กันราคา 2 ที่ไม่ตรงกัน) — คืน id ที่หลุด */
export function checkLaborCatalogCoverage(): string[] {
  return SYMPTOM_RULES.filter((r) => !LABOR_CATALOG.some((l) => l.id === r.laborId)).map((r) => r.laborId);
}

const SYMPTOM_RULES: SymptomRule[] = [
  { symptoms: ['เบรกไม่อยู่', 'เบรกไม่ค่อยอยู่', 'เบรกลื่น', 'เบรกดัง', 'เบรกหมด', 'เบรกไม่กิน'], partTag: 'ผ้าเบรก', laborId: 'labor-brake-pad', system: 'brake' },
  { symptoms: ['จานเบรกคด', 'จานเบรกบาง', 'จานคด'], partTag: 'จานเบรก', laborId: 'labor-brake-disc', system: 'brake' },
  { symptoms: ['โซ่ดัง', 'โซ่ยาน', 'โซ่หย่อน', 'โซ่ตก', 'โซ่ตึง'], partTag: 'โซ่', laborId: 'labor-chain-adjust', system: 'chain-drive' },
  { symptoms: ['สเตอร์หมด', 'สเตอร์แหลม', 'สเตอร์สึก'], partTag: 'สเตอร์', laborId: 'labor-chain-sprocket', system: 'chain-drive' },
  { symptoms: ['สายพานขาด', 'สายพานหย่อน', 'เม็ดสึก', 'เม็ดแตก', 'ออกตัวสั่น'], partTag: 'สายพาน', laborId: 'labor-belt-roller', system: 'belt-drive' },
  { symptoms: ['คลัตช์ลื่น', 'คลัทช์ลื่น', 'คลัตช์หมด', 'ออกตัวอืด', 'บิดไม่ไป'], partTag: 'คลัตช์', laborId: 'labor-clutch', system: 'clutch' },
  { symptoms: ['สตาร์ทไม่ติด', 'สตาร์ทติดยาก'], partTag: 'หัวเทียน', laborId: 'labor-electrical', system: 'electrical' },
  { symptoms: ['เบาดับ', 'ดับกลางอากาศ', 'รอบตก', 'เครื่องสะดุด'], partTag: 'หัวฉีด', laborId: 'labor-throttle', system: 'engine-top' },
  { symptoms: ['ควันขาว', 'ควันดำ', 'กินน้ำมันเครื่อง'], laborId: 'labor-check-engine', system: 'engine-top' },
  { symptoms: ['คาบูตัน', 'น้ำมันท่วมคาบู', 'จูนคาบู', 'ล้างคาบู'], partTag: 'คาบู', laborId: 'labor-carb', system: 'carb' },
  { symptoms: ['ถ่ายน้ำมัน', 'เปลี่ยนน้ำมัน', 'ครบระยะ'], partTag: 'น้ำมันเครื่อง', laborId: 'labor-oil', system: 'oil' },
  { symptoms: ['ยางแบน', 'ยางรั่ว', 'ยางหมด', 'ยางแตก'], partTag: 'ยางนอก', laborId: 'labor-tire', system: 'tire-wheel' },
  { symptoms: ['ตะปูตำ', 'แทงไหม', 'ปะยาง', 'สตรีมยาง'], laborId: 'labor-patch', system: 'tire-wheel' },
  { symptoms: ['แบตหมด', 'ไฟไม่พอ', 'ไฟตก'], partTag: 'แบต', laborId: 'labor-battery', system: 'battery' },
  { symptoms: ['ไฟหน้าไม่ติด', 'ไฟไม่ติด', 'หลอดขาด'], partTag: 'หลอดไฟ', laborId: 'labor-bulb', system: 'lighting' },
  { symptoms: ['กรองตัน', 'กรองสกปรก'], partTag: 'กรองอากาศ', laborId: 'labor-airfilter', system: 'filter' },
  { symptoms: ['วาล์วดัง', 'วาล์วยัน', 'ตั้งวาล์ว'], laborId: 'labor-valve', system: 'engine-top' },
  { symptoms: ['โซ่ราวลิ้นดัง', 'โซ่ราวลิ้นหย่อน', 'โซ่ราวลิ้นหย่อนยาน'], laborId: 'labor-timingchain', system: 'engine-top' },
  { symptoms: ['โช้คแตก', 'โช้คย้วย', 'โช้คดัง', 'โช๊คแตก', 'โช๊คย้วย', 'โช๊คดัง', 'โช้คแข็ง', 'โช๊คแข็ง'], laborId: 'labor-shock', system: 'suspension' },
  { symptoms: ['ซีลโช้ค', 'โช้ครั่ว', 'โช้คหน้าซึม', 'น้ำมันโช้ค', 'น้ำมันโช๊ค', 'โช๊ครั่ว'], partTag: 'ซีลโช้ค', laborId: 'labor-forkoil', system: 'suspension' },
  { symptoms: ['คอหลวม', 'แฮนด์ส่าย', 'ลูกปืนคอ'], partTag: 'ลูกปืนคอ', laborId: 'labor-neckbearing', system: 'steering' },
  { symptoms: ['สายคันเร่งขาด', 'สายเบรกขาด', 'สายไมล์ขาด', 'ไมล์ไม่ขึ้น'], laborId: 'labor-cable', system: 'cables' },
  { symptoms: ['กล่องคอนโทรลเลอร์เสีย', 'กล่องควบคุมเสีย', 'controllerเสีย', 'เปลี่ยนกล่องคอนโทรลเลอร์'], partTag: 'กล่องคอนโทรลเลอร์', laborId: 'labor-controller', system: 'electrical', vehicles: ['ebike'] },
  // ---------- จักรยานไฟฟ้า / รถไฟฟ้า (E-Bike) รุ่นทั่วไป 350W ----------
  // ลำดับสาเหตุยึดตามคู่มือ EV: สวิตช์ตัดไฟเบรกค้าง > มือเร่ง > ฮอลล์ > สายเฟส/ขั้วแบต > คอนโทรลเลอร์
  { symptoms: ['ไฟติดแต่ไม่วิ่ง', 'บิดไม่ไป', 'รถไม่วิ่ง', 'ไม่วิ่งเลย', 'สตาร์ทไม่ติด'], partTag: 'สวิตช์ตัดไฟเบรก', laborId: 'labor-ebike-diagnose', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['มือเร่งค้าง', 'คันเร่งค้าง', 'มือเร่งเสีย', 'คันเร่งไม่คืน', 'รถพุ่งเอง'], partTag: 'มือเร่ง', laborId: 'labor-ebike-throttle', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'เบรกแล้วไม่ตัด', 'เบรกค้าง'], partTag: 'สวิตช์ตัดไฟเบรก', laborId: 'labor-ebike-brake-cutoff', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['วิ่งสะดุด', 'ตัดไฟเป็นช่วง', 'สะดุดเป็นช่วง', 'ดับกลางทาง', 'วูบดับ'], partTag: 'คอนเนกเตอร์', laborId: 'labor-ebike-wiring', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['ฮอลล์เซนเซอร์', 'ฮอลล์เสีย', 'hall sensor'], partTag: 'ฮอลล์เซนเซอร์', laborId: 'labor-ebike-hall', system: 'motor', vehicles: ['ebike'] },
  { symptoms: ['มอเตอร์ดัง', 'มอเตอร์สั่น', 'มอเตอร์ร้อน', 'มอเตอร์หอน', 'มอเตอร์ไม่หมุน'], partTag: 'มอเตอร์ฮับ', laborId: 'labor-ebike-motor', system: 'motor', vehicles: ['ebike'] },
  { symptoms: ['แบตตัดเอง', 'bms', 'เซลล์ไม่สมดุล', 'บาลานซ์เซลล์'], partTag: 'bms', laborId: 'labor-ebike-bms', system: 'battery', vehicles: ['ebike'] },
  { symptoms: ['แรงตก', 'วิ่งไม่ไกล', 'ขึ้นเนินไม่ไหว', 'แบตหมดเร็ว', 'วิ่งได้ระยะสั้น'], partTag: 'แบตเตอรี่ลิเธียม', laborId: 'labor-ebike-battery-check', system: 'battery', vehicles: ['ebike'] },
  { symptoms: ['ชาร์จไม่เข้า', 'ไฟชาร์จไม่เข้า', 'ชาร์จแล้วไฟเขียว', 'ที่ชาร์จเสีย'], partTag: 'ที่ชาร์จ', laborId: 'labor-ebike-charger', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['ลูกปืนดุม', 'ดุมล้อดัง', 'ลูกปืนมอเตอร์'], partTag: 'ลูกปืนดุมมอเตอร์', laborId: 'labor-ebike-hub-bearing', system: 'bearing', vehicles: ['ebike'] },
  { symptoms: ['จอไม่ติด', 'จอมิเตอร์ดับ', 'หน้าจอดับ', 'กุญแจสวิตช์เสีย'], partTag: 'จอแสดงผล', laborId: 'labor-ebike-display', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['ขั้วแบตหลวม', 'ขี้เกลือ', 'ปลั๊กหลวม', 'สายไฟขาด'], partTag: 'คอนเนกเตอร์', laborId: 'labor-ebike-wiring', system: 'electrical', vehicles: ['ebike'] },
  { symptoms: ['เช็คระยะรถไฟฟ้า', 'ตรวจตามระยะรถไฟฟ้า', 'เซอร์วิสรถไฟฟ้า'], laborId: 'labor-ebike-service', system: 'general', vehicles: ['ebike'] },
];

/**
 * tag ทั่วไปที่ไม่จำเพาะพอจะชี้ตัวอะไหล่ได้ตัวเดียว
 * (เช่น "เวฟ" อยู่ในของ 20+ รายการ — ต้องมี tag จำเพาะกว่านี้ถึงจะหยิบได้)
 */
const GENERIC_TAGS = new Set([
  'เวฟ', 'honda', 'yamaha', 'suzuki', 'kawasaki', 'แท้', 'เทียบแท้', 'ตรงรุ่น',
  '2จังหวะ', '2t', 'น้ำมัน',
]);

/** หาอะไหล่ใน catalog จาก tag ภาษาช่าง (tag ยาวสุดชนะ, เสมอเลือกถูกสุด — ไม่บิลเกิน) */
function findCatalogPart(keyword: string) {
  const kw = keyword.toLowerCase();
  let best: (typeof POPULAR_PARTS_CATALOG)[number] | null = null;
  let bestLen = 0;
  let bestPrice = Infinity;
  for (const part of POPULAR_PARTS_CATALOG) {
    if (typeof part.price !== 'number' || part.price <= 0) continue;
    for (const tag of part.tags || []) {
      if (tag.length >= 2 && kw.includes(tag.toLowerCase())) {
        if (tag.length > bestLen || (tag.length === bestLen && part.price < bestPrice)) {
          best = part;
          bestLen = tag.length;
          bestPrice = part.price;
        }
      }
    }
  }
  return best;
}

/**
 * หมวดหมู่ POPULAR_PARTS_CATALOG -> ระบบงาน (ใช้กัน 1c ดึงซ้ำเมื่อตารางร้านเคลมแล้ว)
 */
const PART_CATEGORY_SYSTEM: Record<string, LaborSystem> = {
  'ระบบเบรก': 'brake',
  'ระบบขับเคลื่อน': 'chain-drive',
  'ระบบส่งกำลัง': 'belt-drive',
  'ระบบจุดระเบิด': 'electrical',
  'ระบบน้ำมันเชื้อเพลิง': 'fuel',
  'ระบบไฟฟ้า': 'electrical',
  'เครื่องมือช่าง': 'general',
  'น้ำมันเครื่อง': 'oil',
  'กรองอากาศ': 'filter',
  'ยางนอก-ยางใน': 'tire-wheel',
  'แบตเตอรี่': 'battery',
  'ระบบควบคุม': 'cables',
  'อุปกรณ์ตกแต่ง': 'general',
  'ช่วงล่าง': 'suspension',
  'เครื่องยนต์ 2T': 'engine-top',
  'สิ้นเปลือง 2T': 'oil',
  'เครื่องยนต์': 'engine-top',
  'รถไฟฟ้า': 'electrical',
  'จักรยาน': 'bicycle',
};

/**
 * ระบบงาน "รายตัว" ของอะไหล่รถไฟฟ้า — หมวด 'รถไฟฟ้า' ใน catalog มีทั้งแบต มอเตอร์ ไฟฟ้า ลูกปืน ยาง เบรก
 * ถ้าเคลมระดับหมวดอย่างเดียว ตารางร้านที่เสนอ BMS/แบตลิเธียม ไปแล้ว (system battery)
 * จะกันไม่ได้ เพราะแมประดับหมวดเป็น electrical → BMS จาก catalog โผล่ซ้ำในบิลใบเดียวกัน
 */
const EV_PART_SYSTEM: Record<string, LaborSystem> = {
  'bg-59': 'electrical', // กล่องคอนโทรลเลอร์
  'bg-66': 'motor',      // มอเตอร์ฮับ 350W
  'bg-67': 'battery',    // แบตลิเธียม 48V
  'bg-68': 'battery',    // แบตตะกั่ว 48V
  'bg-69': 'electrical', // ที่ชาร์จ 48V
  'bg-70': 'electrical', // มือเร่ง
  'bg-71': 'motor',      // ฮอลล์เซนเซอร์
  'bg-72': 'electrical', // สวิตช์ตัดไฟเบรก
  'bg-73': 'electrical', // จอแสดงผล
  'bg-74': 'battery',    // BMS
  'bg-75': 'bearing',    // ลูกปืนดุมมอเตอร์
  'bg-76': 'motor',      // แหวนกันหมุน
  'bg-77': 'electrical', // คอนเนกเตอร์กันน้ำ
  'bg-78': 'electrical', // DC-DC converter
  'bg-79': 'motor',      // ชุดสายเฟส+สายฮอลล์
  'bg-80': 'tire-wheel', // ยางนอกรถไฟฟ้า
  'bg-81': 'brake',      // ผ้าเบรกรถไฟฟ้า
  'bg-82': 'electrical', // กุญแจสวิตช์
  'bg-83': 'electrical', // พอร์ตชาร์จ
  'bg-84': 'electrical', // ฟิวส์เมน
};

/**
 * ชั้นที่ 1: ค้น service_catalog ด้วยอาการ + ชื่ออะไหล่ที่ช่างพูด
 * คืน items พร้อมราคา (sync — เรียกตอนช่างพูด "ออกบิล" ได้ทันที)
 *
 * ลำดับ: ตารางราคาร้าน (shop — ราคามาตรฐานที่เจ้าของร้านกำหนด ชนะ)
 * -> กฎอาการ -> ชื่ออะไหล่ตรงรุ่น -> ตารางค่าแรง (กันซ้ำด้วย claims + seen sets)
 */
export function searchServiceCatalog(symptoms: string, _vehicleType = 'motorcycle'): AutoBillItem[] {
  const items: AutoBillItem[] = [];
  const lower = normText(symptoms);
  const seenPart = new Set<string>();
  const seenLabor = new Set<string>();
  // งานจักรยานแยกโลกกับมอเตอร์ไซค์ — กันกฎโซ่/สเตอร์มอไซค์ดูดงานจักรยาน (เช่น "จักรยานโซ่หย่อน")
  const vehicle: ShopVehicle = detectShopVehicle(symptoms);
  const isBicycle = vehicle === 'bicycle';

  const pushPart = (name: string, unitPrice: number, qty: number, partNo?: string, note?: string, source: BillItemSource = 'rule') => {
    const key = name.toLowerCase();
    if (seenPart.has(key) || unitPrice <= 0) return;
    seenPart.add(key);
    items.push({ name, unitPrice, kind: 'part', qty, partNo, note, source });
  };
  const pushLabor = (name: string, unitPrice: number, note?: string, source: BillItemSource = 'rule') => {
    const key = name.toLowerCase();
    if (seenLabor.has(key)) return;
    seenLabor.add(key);
    items.push({ name, unitPrice, kind: 'labor', qty: 1, note, source });
  };

  // ชั้น 0. ตารางราคาร้าน — ราคาเจ้าของร้านกำหนด ชนะทุกชั้น + เคลม system กันดึงซ้ำ
  const shop = matchShopEntries(symptoms, vehicle);
  for (const s of shop.items) {
    if (s.kind === 'part') pushPart(s.name, s.price, 1, undefined, s.note || 'ราคามาตรฐานร้าน', 'shop');
    else pushLabor(s.name, s.price, s.note || 'ราคามาตรฐานร้าน', 'shop');
  }
  const claimedAll = shop.claims.all;
  const claimedParts = shop.claims.parts;
  const claimedLabors = shop.claims.labors;

  // 1a. ค่าแรงที่พิมพ์ชัดๆ: "ค่าแรง 100"
  let hasExplicitLabor = false;
  for (const m of symptoms.matchAll(/(?:ค่าแรง|ค่าเช็ค|ค่าเซอร์วิส|ค่าซ่อม|ค่าเปลี่ยน|ค่าตรวจ)\s*(\d{1,5})/gi)) {
    const fee = parseInt(m[1], 10);
    if (fee > 0) {
      pushLabor('ค่าแรงบริการซ่อม', fee, 'ช่างแจ้ง');
      hasExplicitLabor = true;
    }
  }

  // 1b. กฎอาการ -> อะไหล่ + ค่าแรง (เช่น "เบรกไม่อยู่" -> ผ้าเบรกหน้า 180 + ค่าแรง 40)
  // ราคา/ชื่อค่าแรงยึดตาม LABOR_CATALOG — จำระบบงานที่จับได้แล้วไว้กันดึงซ้ำในขั้น 1d
  const firedSystems = new Set<LaborSystem>();
  const isEBike = vehicle === 'ebike';
  for (const rule of SYMPTOM_RULES) {
    if (isBicycle && rule.system !== 'bicycle') continue;
    // รถไฟฟ้า/รถน้ำมันแยกโลกกันเด็ดขาด: กฎที่ไม่ระบุ vehicles ถือเป็นกฎเครื่องยนต์สันดาป
    if (isEBike !== Boolean(rule.vehicles?.includes('ebike'))) continue;
    if (claimedAll.has(rule.system)) continue;
    if (!rule.symptoms.some((s) => lower.includes(normText(s)))) continue;
    firedSystems.add(rule.system);
    if (rule.partTag && !claimedParts.has(rule.system)) {
      const part = findCatalogPart(rule.partTag);
      if (part && part.price) {
        const qty = parseSpokenQuantity(symptoms, rule.partTag);
        const spoken = parseSpokenPrice(symptoms, rule.partTag);
        pushPart(part.name, spoken > 0 ? spoken : part.price, qty, part.partNo, 'กฎอาการ->อะไหล่');
      }
    }
    if (!claimedLabors.has(rule.system)) {
      const labor = ruleLabor(rule);
      pushLabor(labor.name, labor.price, 'กฎอาการ->ค่าแรง');
    }
  }

  // 1c. ชื่ออะไหล่ตรงๆ จาก catalog (เช่น "หัวเทียน 2 หัว") — เติมส่วนที่กฎอาการไม่จับ
  // ต้องตรง tag จำเพาะเท่านั้น (ข้าม tag ทั่วไปอย่าง "เวฟ"/"น้ำมัน" กันหยิบมั่ว)
  // เก็บ candidate ทั้งหมดก่อน แล้วหยิบ tag ยาวสุดก่อน — tag สั้นที่เป็นส่วนหนึ่งของ tag ยาวกว่า
  // ที่หยิบแล้ว (เช่น "โช้ค" ใน "ซีลโช้ค") ถูกข้าม กันบิลบวมซ้ำซ้อน (tag เท่ากันยังให้คู่กันเป็นตัวเลือก)
  {
    const candidates: Array<{ part: (typeof POPULAR_PARTS_CATALOG)[number]; hitTag: string }> = [];
    for (const part of POPULAR_PARTS_CATALOG) {
      if (typeof part.price !== 'number' || part.price <= 0) continue;
      // อะไหล่ต่างโลกกันไม่ปนกัน: จักรยาน/รถไฟฟ้า/มอเตอร์ไซค์แยกกัน
      if (vehicle === 'bicycle' && part.category !== 'จักรยาน') continue;
      if (vehicle === 'ebike' && part.category !== 'รถไฟฟ้า') continue;
      if (vehicle === 'motorcycle' && (part.category === 'จักรยาน' || part.category === 'รถไฟฟ้า')) continue;
      if (seenPart.has(part.name.toLowerCase())) continue;
      // ตารางร้านเคลมระบบนี้แล้ว — ข้าม (กันดึงซ้ำ)
      const sys = EV_PART_SYSTEM[part.id] || PART_CATEGORY_SYSTEM[part.category];
      if (sys && (claimedParts.has(sys) || claimedAll.has(sys))) continue;
      const hitTag = (part.tags || [])
        .filter((t) => {
          const nt = normText(t);
          return nt.length >= 2 && !GENERIC_TAGS.has(nt) && lower.includes(nt);
        })
        .sort((a, b) => normText(b).length - normText(a).length)[0];
      if (hitTag) candidates.push({ part, hitTag });
    }
    candidates.sort((a, b) => normText(b.hitTag).length - normText(a.hitTag).length);
    // เมล็ดกันซ้ำ: tag ของอะไหล่ที่กฎ 1b หยิบแล้ว (เช่น "ซีลโช้ค") — กัน tag สั้นกว่า
    // ของชิ้นอื่น (เช่น "โช้ค" ของ YSS) โผล่ซ้ำในบิลใบเดียวกัน
    const acceptedTags: string[] = [];
    for (const it of items) {
      if (it.kind !== 'part') continue;
      const src = POPULAR_PARTS_CATALOG.find((p) => p.name.toLowerCase() === it.name.toLowerCase());
      for (const t of src?.tags || []) {
        const nt = normText(t);
        if (nt.length >= 4 && !GENERIC_TAGS.has(nt) && !acceptedTags.includes(nt)) acceptedTags.push(nt);
      }
    }
    for (const { part, hitTag } of candidates) {
      if (seenPart.has(part.name.toLowerCase())) continue;
      const nt = normText(hitTag);
      if (acceptedTags.some((acc) => acc.length > nt.length && acc.includes(nt))) continue;
      acceptedTags.push(nt);
      const qty = parseSpokenQuantity(symptoms, hitTag);
      const spoken = parseSpokenPrice(symptoms, hitTag);
      pushPart(part.name, spoken > 0 ? spoken : part.price, qty, part.partNo, 'ตรงรุ่น Wave110i');
    }
  }

  // 1d. ตารางค่าแรงร้าน — คำถอดประกอบ/บริการที่กฎอาการไม่ครอบ ("ถอดล้อเช็คดุม", "รื้อชุดสี")
  // รอบ 1: งานเปลี่ยน/ซ่อมตามชื่อ (rule-linked) — ชื่อซ้ำกับกฎข้ามผ่าน seenLabor อยู่แล้ว
  // รอบ 2: งานถอดประกอบ (standalone) — ข้ามเมื่อระบบนั้นมีงานแล้ว กันบวกซ้ำ
  //   (เช่น "เปลี่ยนยาง" แล้วไม่บวก "ถอดล้อ" อีก; แต่ "ถอดล้อเช็คดุม" เพียวๆ ได้ค่าถอด)
  // ข้ามทั้งขั้นเมื่อช่างแจ้งค่าแรงชัดๆ แล้ว (กันบวกซ้ำยอดที่ช่างคุมเอง)
  if (!hasExplicitLabor) {
    const round1Systems = new Set<LaborSystem>();
    // ตารางร้านเคลมแล้วข้าม (กันบวกซ้ำ) + งานต่างโลกข้าม (จักรยาน/อีไบค์/มอไซค์)
    const shopBlocked = new Set<LaborSystem>([...claimedLabors, ...claimedAll]);
    for (const entry of findLaborMatches(lower, seenLabor, shopBlocked, vehicle)) {
      if (entry.standalone) continue;
      if (isBicycle && entry.system !== 'bicycle') continue;
      pushLabor(entry.name, indexedLaborPrice(entry.shopPrice), 'ตารางค่าแรงร้าน');
      round1Systems.add(entry.system);
    }
    const hasChangeVerb = /เปลี่ยน/.test(symptoms);
    const blocked = new Set<LaborSystem>([...firedSystems, ...round1Systems, ...shopBlocked]);
    for (const entry of findLaborMatches(lower, seenLabor, blocked, vehicle)) {
      if (!entry.standalone) continue;
      if (isBicycle && entry.system !== 'bicycle') continue;
      if (hasChangeVerb && entry.id.startsWith('labor-rm-')) continue;
      pushLabor(entry.name, indexedLaborPrice(entry.shopPrice), 'ตารางค่าแรงร้าน');
    }
  }

  return items;
}

/* ------------------------------------------------------------------ */
/* ชั้นที่ 2: Memory-based — ราคาที่ช่างเคยสอน ทับราคากลาง (แม่นที่สุด) */
/* ------------------------------------------------------------------ */

function stripLaborPrefix(name: string): string {
  return name.replace(/^(ค่าแรง|ค่าซ่อม|ค่าบริการ|ค่าเช็ค|ค่าเปลี่ยน|ค่าตรวจ)\s*/i, '').trim();
}

/** ตัดคำนำหน้าหน่วยนับ/ค่าแรงทั้งสองฝั่งก่อนเทียบ (ชุด/คู่/เส้น/หัว/ลูก/อัน/ค่าแรง...)
 * เช่น memory "ชุดโซ่สเตอร์" ต้องเจอ labor "ค่าแรงเปลี่ยนโซ่สเตอร์" */
function stripAffix(s: string): string {
  return s
    .replace(/^(ค่าแรง|ค่าซ่อม|ค่าบริการ|ค่าเช็ค|ค่าเปลี่ยน|ค่าตรวจ|ชุด|คู่|เส้น|หัว|ลูก|อัน)\s*/i, '')
    .trim();
}

/** แยก "คำสำคัญ + ราคา" ออกจากข้อความความจำ เช่น "เปลี่ยนชุดโซ่สเตอร์ Wave/Dream คิด 80 บาท" */
function extractTaughtPrices(
  content: string,
): Array<{ keywords: string[]; price: number; freeLabor: boolean; laborOnly: boolean; partOnly: boolean }> {
  const out: Array<{ keywords: string[]; price: number; freeLabor: boolean; laborOnly: boolean; partOnly: boolean }> = [];
  const segments = content.split(/[,;，、\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    // มีกริยางานช่าง = ราคานี้คือ "ค่าแรง" ห้ามเอาไปทับราคาอะไหล่ (เช่น เปลี่ยนโซ่สเตอร์ 80฿ คือค่าแรง ไม่ใช่ราคาโซ่)
    const laborOnly = /(เปลี่ยน|ล้าง|เช็ค|ตรวจ|ตั้ง|ถอด|ใส่|ประกอบ|ค่าแรง|ค่าซ่อม|ค่าบริการ)/i.test(seg);
    const m = seg.match(/(.+?)\s*(?:คิด|ราคา|ค่าซ่อม|ค่าแรง|ค่าบริการ)?\s*(\d+)\s*บาท/);
    if (m) {
      const keywords = m[1]
        .replace(/(เปลี่ยน|ล้าง|เช็ค|ตรวจ|ตั้ง|ซ่อม|ค่าแรง|ค่าซ่อม|คิด|ราคา)/gi, ' ')
        .split(/[\s/()]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 4);
      if (keywords.length > 0) {
        out.push({ keywords, price: parseInt(m[2], 10), freeLabor: false, laborOnly, partOnly: !laborOnly });
      }
    } else if (/ฟรี\s*ค่าแรง/.test(seg)) {
      const keywords = seg
        .replace(/(ฟรี|ค่าแรง|เมื่อ|ที่ร้าน|ให้|ใช้|เท่านั้น)/gi, ' ')
        .split(/[\s/()]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 4);
      if (keywords.length > 0) out.push({ keywords, price: 0, freeLabor: true, laborOnly: true, partOnly: false });
    }
  }
  return out;
}

/**
 * ชั้นที่ 2: เอาราคาที่ช่างเคยสอนใน aiMemoryService มาทับราคากลาง
 * ตัวอย่าง mem-3 "เปลี่ยนชุดโซ่สเตอร์ Wave คิด 80 บาท" -> ค่าแรงโซ่สเตอร์เหลือ 80 ทันที
 */
export type MemoryPricingRule = {
  category: 'part_pricing' | 'shop_rule' | 'learned_solution';
  title: string;
  content: string;
};

export function applyMemoryPricing(items: AutoBillItem[], memorySnapshot?: MemoryPricingRule[]): AutoBillItem[] {
  let memories: MemoryPricingRule[] = [];
  try {
    // Optional explicit snapshot keeps tests/import workflows deterministic; production reads only shop-taught memories.
    memories = memorySnapshot ?? aiMemoryService
      .getMemories()
      .filter((m): m is typeof m & MemoryPricingRule => m.category === 'part_pricing' || m.category === 'shop_rule' || m.category === 'learned_solution');
  } catch {
    return items;
  }
  if (memories.length === 0) return items;

  return items.map((item) => {
    // ราคามาตรฐานร้าน (shop) ชนะทุกชั้น — ข้าม memory pricing (เจ้าของร้านกำหนดล่าสุดแล้ว)
    if (item.source === 'shop') return item;
    const core = stripAffix(stripLaborPrefix(item.name));
    for (const mem of memories) {
      for (const taught of extractTaughtPrices(mem.content)) {
        // เทียบ kind ให้ตรง: ราคาแรงงานห้ามทับราคาอะไหล่ (และกลับกัน)
        if (taught.laborOnly && item.kind !== 'labor') continue;
        if (taught.partOnly && item.kind !== 'part') continue;
        // keyword สั้นๆ อย่าง "Wave" (4 ตัว) ห้ามใช้เทียบ — กว้างเกิน ทับมั่ว (เคยทำลูกสูบ 520 เหลือ 80)
        const hit = taught.keywords.some((kw) => {
          const ck = stripAffix(kw);
          if (ck.length < 5) return false;
          return item.name.includes(ck) || core.includes(ck) || (core.length >= 6 && ck.includes(core));
        });
        if (hit && taught.price !== item.unitPrice) {
          return {
            ...item,
            unitPrice: taught.price,
            note: `${item.note ? item.note + ' • ' : ''}ราคาช่างสอน (${mem.title})`,
            source: 'memory' as const,
          };
        }
      }
    }
    return item;
  });
}

/* ------------------------------------------------------------------ */
/* ชั้นที่ 3: AI-based — aiService chat route เติมส่วนที่ 2 ชั้นแรกขาด (async) */
/* ------------------------------------------------------------------ */

export interface AiDiagnosis {
  diagnosis: string;
  items: AutoBillItem[];
}

function parseAiDiagnosisJson(text: string): AiDiagnosis {
  const empty: AiDiagnosis = { diagnosis: '', items: [] };
  if (!text) return empty;
  const block =
    text.match(/```json\s*([\s\S]*?)```/i)?.[1] ||
    text.match(/```\s*([\s\S]*?)```/)?.[1] ||
    text;
  const objMatch = block.match(/\{[\s\S]*"suggestedItems"[\s\S]*\}/);
  if (!objMatch) return empty;
  try {
    const obj = JSON.parse(objMatch[0]) as {
      diagnosis?: string;
      suggestedItems?: Array<{ name?: string; unitPrice?: number | string; kind?: string }>;
    };
    const items: AutoBillItem[] = [];
    for (const raw of obj.suggestedItems || []) {
      const name = typeof raw.name === 'string' ? raw.name.trim() : '';
      const unitPrice = typeof raw.unitPrice === 'string' ? parseFloat(raw.unitPrice) : raw.unitPrice;
      if (!name || typeof unitPrice !== 'number' || Number.isNaN(unitPrice) || unitPrice <= 0) continue;
      items.push({
        name,
        unitPrice,
        kind: raw.kind === 'labor' ? 'labor' : 'part',
        qty: 1,
        note: 'AI วินิจฉัย',
        source: 'ai',
      });
    }
    return { diagnosis: typeof obj.diagnosis === 'string' ? obj.diagnosis.slice(0, 280) : '', items };
  } catch {
    return empty;
  }
}

/**
 * ชั้นที่ 3: ขอคำแนะนำผ่าน aiService chat route แล้ว parse เป็น JSON {diagnosis, suggestedItems}
 * Cloudflare/Express ใช้ Gemini เมื่อมี server key → Local-0.1 fallback · ล้มเหลวคืนค่าว่าง
 */
export async function getAiDiagnosis(symptoms: string, historyText = ''): Promise<AiDiagnosis> {
  const empty: AiDiagnosis = { diagnosis: '', items: [] };
  try {
    const aiService = await loadAIService();
    const prompt =
      `คุณเป็นช่างซ่อมมอเตอร์ไซค์ ตอบเป็น JSON เท่านั้น ห้ามมีข้อความอื่น:\n` +
      `อาการ: ${symptoms.slice(0, 500)}\n` +
      (historyText ? `ประวัติซ่อม:\n${historyText.slice(0, 800)}\n` : '') +
      `ตอบ: {"diagnosis": "สาเหตุที่น่าจะเป็น สั้นๆ 1 บรรทัด", ` +
      `"suggestedItems": [{"name": "ชื่ออะไหล่/งาน", "unitPrice": ตัวเลขบาท, "kind": "part หรือ labor"}]}`;
    const res = await Promise.race([
      aiService.sendMessage({ message: prompt }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 25_000)),
    ]);
    if (!res) return empty;
    return parseAiDiagnosisJson(res.fullText || '');
  } catch {
    return empty;
  }
}

/* ------------------------------------------------------------------ */
/* รวม + สร้างบิล draft                                                */
/* ------------------------------------------------------------------ */

/** รวมกันเบิ้ล: memory ทับ rule (ชื่อเดียวกัน), AI เติมเฉพาะชื่อที่ยังไม่มี */
export function mergeDedupe(...lists: AutoBillItem[][]): AutoBillItem[] {
  const map = new Map<string, AutoBillItem>();
  const order: string[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.name.toLowerCase();
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { ...item });
        order.push(key);
      } else if (item.source === 'memory' && prev.source !== 'memory') {
        map.set(key, { ...item });
      }
    }
  }
  return order.map((k) => map.get(k)!).filter(Boolean);
}

function totalsOf(items: AutoBillItem[]) {
  const partsTotal = items.filter((i) => i.kind === 'part').reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const laborTotal = items.filter((i) => i.kind === 'labor').reduce((s, i) => s + i.unitPrice * i.qty, 0);
  return { partsTotal, laborTotal, grandTotal: partsTotal + laborTotal };
}

/**
 * สร้างบิล draft จากเสียง/ข้อความช่าง — ชั้น 1 (rule) + ชั้น 2 (memory) แบบ sync
 * ช่างแค่พูด "รับรถ Wave110i เบรกไม่อยู่ โซ่ดัง" -> ได้รายการพร้อมราคา กดยืนยันอย่างเดียว
 * เจองานใหญ่ (ควันขาว/ผ่าเครื่อง/ฟิตเครื่อง) -> ดึงเป็นแพ็คเกจทั้งชุด ไม่แยกชิ้น
   * mode 'own-parts' = ลูกค้านำอะไหล่มาเอง -> อะไหล่ 0฿ + เรทนำมาเอง (ยาง 60/โซ่ 50/อื่น +20%) + ประกันเฉพาะงานติดตั้ง
 */
export function createAutoBill(
  symptoms: string,
  _vehicleType = 'motorcycle',
  customerName?: string,
  bikeModel = '',
  mode: BillMode = 'shop',
): AutoBillDraft {
  const pkg = findServicePackage(symptoms);
  let items: AutoBillItem[];
  let packageName: string | undefined;
  let warranty: string | undefined;
  let toolsToPrepare: string[] | undefined;
  let priceRange: string | undefined;

  if (pkg) {
    // งานใหญ่: แตกแพ็คเกจเป็นรายการย่อยให้ลูกค้าเห็น (ยอดรวม = ผลรวม breakdown เสมอ)
    // หมายเหตุ: โหมดแพ็คเกจข้ามกฎรายชิ้นทั้งหมด เพื่อไม่ให้ "ลูกสูบ 300฿" โผล่ซ้ำซ้อน
    items = applyMemoryPricing(
      pkg.breakdown.map((b) => ({
        name: b.name,
        unitPrice: b.unitPrice,
        kind: b.kind,
        qty: 1,
        partNo: b.partNo,
        note: b.note || pkg.name,
        source: 'rule' as const,
      })),
    );
    packageName = pkg.name;
    warranty = pkg.warranty;
    toolsToPrepare = collectPackageTools(pkg, symptoms, bikeModel);
    if (pkg.minPrice && pkg.maxPrice) {
      priceRange = `ต่อรองได้ ${pkg.minPrice.toLocaleString()}-฿${pkg.maxPrice.toLocaleString()}`;
    }
  } else {
    const ruleItems = searchServiceCatalog(symptoms, _vehicleType);
    items = mergeDedupe(applyMemoryPricing(ruleItems));
  }

  // โหมดลูกค้านำมาเอง — แปลงท้ายสุด (หลัง memory pricing) ทั้งแพ็คเกจและบิลเล็ก
  items = applyBillModeToItems(items, mode);
  if (mode === 'own-parts' && !warranty) warranty = OWN_PARTS_WARRANTY;

  const { partsTotal, laborTotal, grandTotal } = totalsOf(items);
  const family = detectBikeFamily(`${symptoms} ${bikeModel}`);
  const shopVehicle = detectShopVehicle(`${symptoms} ${bikeModel}`);
  return {
    // งานแพ็คเกจใช้เลข OVH- (Overhaul) แยกจากบิลเล็ก AUTO-
    billNo: `${packageName ? 'OVH' : 'AUTO'}-${Date.now().toString().slice(-6)}`,
    symptoms: symptoms.slice(0, 300),
    vehicleType: shopVehicle,
    customerName,
    items,
    partsTotal,
    laborTotal,
    grandTotal,
    billMode: mode,
    diagnosis: '',
    packageName,
    priceRange,
    warranty,
    toolsToPrepare,
    aiSuggestionLog: {
      symptoms: symptoms.slice(0, 300),
      matched: items.map((i) => ({ name: i.name, unitPrice: i.unitPrice, kind: i.kind, source: i.source })),
      family,
      at: new Date().toISOString(),
    },
    status: 'draft',
  };
}

/** เติมชั้น 3 (AI) ลงบิล draft — เติมเฉพาะชื่อที่ยังไม่มี ไม่ทับของเดิม */
export async function enrichBillWithAi(draft: AutoBillDraft, historyText = ''): Promise<AutoBillDraft> {
  const ai = await getAiDiagnosis(draft.symptoms, historyText);
  const merged = mergeDedupe(draft.items, ai.items);
  const { partsTotal, laborTotal, grandTotal } = totalsOf(merged);
  return {
    ...draft,
    items: merged,
    partsTotal,
    laborTotal,
    grandTotal,
    diagnosis: ai.diagnosis || draft.diagnosis,
    aiSuggestionLog: {
      ...draft.aiSuggestionLog,
      diagnosis: ai.diagnosis || undefined,
      matched: merged.map((i) => ({ name: i.name, unitPrice: i.unitPrice, kind: i.kind, source: i.source })),
    },
  };
}

/* ------------------------------------------------------------------ */
/* สั่งซื้อออโต้ — ของในร้านหมด (stock < 2) -> BigGo 3 ร้านถูกสุด + PO */
/* ------------------------------------------------------------------ */

export interface StockSuggestion {
  inShop: boolean;
  stock: number;
  cheapest?: { name: string; price: number; merchant: string; affiliateUrl: string };
}

function partTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .split(/[\s+\-/_,.]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);
}

/**
 * เช็คสต็อกหน้าร้านก่อน: มีของ (stock >= 2) จบ / น้อยกว่านั้นหรือไม่มีของ
 * -> ไปหาราคาออนไลน์ (แคช 24 ชม. ก่อน ถ้าหมดอายุค่อยยิง BigGo ใหม่)
 */
export async function checkStockAndSuggestOrder(partName: string): Promise<StockSuggestion> {
  try {
    let stock = 0;
    if (db) {
      const items = await db.inventory.toArray();
      const qTokens = partTokens(partName);
      const hit = items.find((i) => {
        if (!i?.name) return false;
        const hay = `${i.name} ${i.partNo || ''}`.toLowerCase();
        return qTokens.some((t) => hay.includes(t));
      });
      stock = hit ? hit.stock : 0;
      if (hit && hit.stock >= 2) return { inShop: true, stock: hit.stock };
    }
    // ของน้อย/ไม่มีของ -> ราคาออนไลน์
    const cached = await biggoService.getCachedOnlinePrices(partName);
    if (cached && cached.results.length > 0) {
      return { inShop: false, stock, cheapest: { ...cached.results[0] } };
    }
    const live = await biggoService.searchParts(partName);
    const priced = live
      .filter((r) => typeof r.price === 'number' && (r.price as number) > 0)
      .sort((a, b) => (a.price as number) - (b.price as number));
    if (priced.length > 0) {
      const c = priced[0];
      return {
        inShop: false,
        stock,
        cheapest: { name: c.name, price: c.price as number, merchant: c.merchant, affiliateUrl: c.affiliateUrl },
      };
    }
    return { inShop: false, stock };
  } catch {
    return { inShop: false, stock: 0 };
  }
}

/**
 * สร้างใบสั่งซื้ออัตโนมัติ (purchaseOrders) สำหรับอะไหล่ที่ในร้านหมด
 * เรียกตอนบันทึกบิล — คืนจำนวน PO ที่สร้าง
 */
export async function createPurchaseOrdersForBill(
  billId: string | undefined,
  billTitle: string,
  items: Array<{ name: string; type: 'part' | 'labor' }>,
): Promise<number> {
  let created = 0;
  try {
    if (!db) return 0;
    const existing = await db.purchaseOrders.toArray();
    for (const item of items) {
      if (item.type !== 'part') continue;
      const dup = existing.some(
        (p) => p.billId === (billId || '') && p.partName === item.name && p.status === 'pending',
      );
      if (dup) continue;
      const sug = await checkStockAndSuggestOrder(item.name);
      if (sug.inShop || !sug.cheapest) continue;
      await db.purchaseOrders.add({
        billId,
        billTitle,
        partName: item.name,
        status: 'pending',
        supplier: sug.cheapest.merchant,
        affiliateUrl: sug.cheapest.affiliateUrl,
        price: sug.cheapest.price,
        createdAt: new Date().toISOString(),
      });
      created++;
    }
  } catch {
    // PO ล้มเหลวไม่ควรพังflowบันทึกบิล
  }
  return created;
}

/**
 * ดึงใบสั่งซื้อที่ยังค้าง (pending/ordered) — ใช้โชว์ในหน้าคลังให้ช่างตามของได้
 * (ก่อนหน้านี้สร้างแล้วไม่มีที่ดู)
 */
export async function getPendingPurchaseOrders(): Promise<
  Array<{ id?: number; billId?: string; billTitle?: string; partName: string; status: string; supplier?: string; affiliateUrl?: string; price?: number; createdAt: string }>
> {
  try {
    if (!db) return [];
    const all = await db.purchaseOrders.toArray();
    return all
      .filter((p) => p.status !== 'received')
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch {
    return [];
  }
}

/** ปิดใบสั่งซื้อเมื่อรับของแล้ว (received) */
export async function markPurchaseOrderDone(id: number): Promise<void> {
  try {
    if (!db) return;
    await db.purchaseOrders.update(id, { status: 'received' });
  } catch {
    // เงียบไว้ — ไม่พังหน้าคลัง
  }
}

/** แปลงบิล draft -> lineItems object สำหรับ garage_action / repairSummaryService */
export function toInvoiceLineItems(draft: AutoBillDraft): InvoiceLineItem[] {
  return draft.items.map((i) => ({
    name: i.name,
    price: i.unitPrice,
    quantity: i.qty,
    cost: i.kind === 'labor' ? 0 : Math.round(i.unitPrice * 0.75),
    type: i.kind,
    note: i.source === 'rule' ? i.note : i.source === 'memory' ? 'ราคาช่างสอน' : i.source === 'shop' ? i.note || 'ราคามาตรฐานร้าน' : 'AI วินิจฉัย',
    partNo: i.partNo,
  }));
}

/* ------------------------------------------------------------------ */
/* บิลงานใหญ่รถแม่บ้านเก่า — ช่างพูดอาการ -> ได้บิล draft + เครื่องมือ  */
/* ------------------------------------------------------------------ */

export interface OldBikeBillInput {
  symptoms: string;
  bikeModel?: string;
  customerName?: string;
  phone?: string;
  /** ประวัติซ่อมเดิม (ข้อความ) ส่งให้ AI ประกอบการวินิจฉัย */
  chatHistoryText?: string;
}

export interface OldBikeBillResult {
  bill: {
    billNo: string;
    vehicleType: string;
    vehicleModel: string;
    symptoms: string;
    diagnosis: string;
    total: number;
    status: 'draft';
    aiSuggestionLog: AutoBillDraft['aiSuggestionLog'] & { family: VehicleFamily; isOldBike: boolean; isBigJob: boolean };
  };
  package: string | undefined;
  breakdown: AutoBillItem[];
  toolsNeeded: string[];
  total: number;
  family: VehicleFamily;
  /** อะไหล่หลัก (ลูกสูบ) ในร้านหมด -> แนะนำร้านออนไลน์ */
  stockNote?: { partName: string; price: number; merchant: string; affiliateUrl: string };
}

/**
 * ตัวอย่าง: autoBillForOldHouseWifeBikes({ symptoms: "เวฟ110i 2014 ควันขาว กินน้ำมันเครื่อง สตาร์ทยากตอนเช้า", bikeModel: "Wave110i 2014" })
 * -> บิล draft เลข OVH-123456 + แพ็คเกจฟิตเครื่อง Wave110i 2,800฿ + เครื่องมือที่ต้องเตรียม
 */
export async function autoBillForOldHouseWifeBikes(input: OldBikeBillInput): Promise<OldBikeBillResult> {
  const fullText = `${input.symptoms} ${input.bikeModel || ''}`;
  const family = detectBikeFamily(fullText);
  const draft = createAutoBill(input.symptoms, 'motorcycle', input.customerName, input.bikeModel || '');
  const enriched = await enrichBillWithAi(draft, input.chatHistoryText || '');

  const diagnosis =
    enriched.diagnosis ||
    (enriched.packageName
      ? `วิเคราะห์จากอาการ "${input.symptoms}" -> ${enriched.packageName} - แหวนหลวม ซีลก้านวาล์วรั่ว โซ่ราวลิ้นหย่อน`
      : '');

  // ลูกสูบไซส์ 53/54 มักไม่มีสต็อกในร้าน — เช็คแล้วแนบร้านออนไลน์มาให้เลย
  let stockNote: OldBikeBillResult['stockNote'];
  const piston = enriched.items.find((i) => i.kind === 'part' && /ลูกสูบ/.test(i.name));
  if (piston) {
    try {
      const sug = await checkStockAndSuggestOrder(piston.name);
      if (!sug.inShop && sug.cheapest) {
        stockNote = { partName: piston.name, ...sug.cheapest };
      }
    } catch {
      // เช็คสต็อกล้มเหลว — ข้าม ไม่พังบิล
    }
  }

  return {
    bill: {
      billNo: enriched.billNo,
      vehicleType: 'motorcycle',
      vehicleModel: input.bikeModel || family,
      symptoms: input.symptoms,
      diagnosis,
      total: enriched.grandTotal,
      status: 'draft',
      aiSuggestionLog: {
        ...enriched.aiSuggestionLog,
        diagnosis: diagnosis || undefined,
        family,
        isOldBike: family !== 'unknown',
        isBigJob: !!enriched.packageName,
      },
    },
    package: enriched.packageName,
    breakdown: enriched.items,
    toolsNeeded: enriched.toolsToPrepare || [],
    total: enriched.grandTotal,
    family,
    stockNote,
  };
}
