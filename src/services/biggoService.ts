import { apiUrl } from '../lib/apiUrl';
import Fuse from 'fuse.js';
import type { BigGoPart } from '../types';
import { db } from '../lib/db.ts';
import { partMarketSearchQuery } from '../lib/partSearchDictionary';
import { buildOfferGroup, dataUrlToBase64 } from '../lib/biggoOfferGroups';
import type { BigGoPartOfferGroup } from '../types';

export const POPULAR_PARTS_CATALOG: BigGoPart[] = [
  {
    id: 'bg-1',
    name: 'ชุดโซ่สเตอร์ พระอาทิตย์ (Jomthai Asahi) Wave 110i / 125i (428-14T/36T-104L)',
    partNo: 'JT-W110I-428',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda CZ-i'],
    price: 340,
    originalPrice: 420,
    merchant: 'Shopee Mall (Jomthai Official)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=ชุดโซ่สเตอร์+Wave+110i+พระอาทิตย์',
    inStock: true,
    category: 'ระบบขับเคลื่อน',
    tags: ['โซ่', 'สเตอร์', 'โซ่สเตอร์', 'chain', 'sprocket', 'พระอาทิตย์', 'เวฟ'],
  },
  {
    id: 'bg-2',
    name: 'ผ้าเบรกหน้าแท้เบิกศูนย์ Honda Wave 110i, Click 125i, PCX 150/160 (06455-KWB-601)',
    partNo: '06455-KWB-601',
    compatibleModels: ['Honda Wave 110i', 'Honda Click 125i', 'Honda Click 150i', 'Honda PCX 150'],
    price: 185,
    originalPrice: 220,
    merchant: 'Lazada TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ผ้าเบรกหน้า+06455-KWB-601+Honda',
    inStock: true,
    category: 'ระบบเบรก',
    tags: ['ผ้าเบรก', 'ผ้าดิสเบรก', 'เบรค', 'เบรก', 'brake pad', 'เบรคหน้า'],
  },
  {
    id: 'bg-3',
    name: 'สายพานแท้ศูนย์ Yamaha NMAX 155 / Aerox 155 (B65-E7641-00)',
    partNo: 'B65-E7641-00',
    compatibleModels: ['Yamaha NMAX 155', 'Yamaha Aerox 155', 'Yamaha NVX 155'],
    price: 390,
    originalPrice: 490,
    merchant: 'Shopee TH (Yamaha Pro Shop)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=สายพาน+NMAX+155+แท้ศูนย์',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['สายพาน', 'belt', 'v-belt', 'ชุดชาม', 'ออโตเมติก'],
  },
  {
    id: 'bg-4',
    name: 'หัวเทียน NGK Laser Iridium CPR8EAIX-9 (กล่องแท้ สำหรับ Wave125i, PCX, NMAX, Click)',
    partNo: 'CPR8EAIX-9',
    compatibleModels: ['Honda PCX 150/160', 'Yamaha NMAX 155', 'Honda Click 125/150', 'Honda Wave 125i'],
    price: 280,
    originalPrice: 350,
    merchant: 'BigGo Direct / NGK Store',
    rating: 5.0,
    affiliateUrl: 'https://biggo.co.th/s?q=หัวเทียน+NGK+CPR8EAIX-9',
    inStock: true,
    category: 'ระบบจุดระเบิด',
    tags: ['หัวเทียน', 'spark plug', 'ngk', 'iridium', 'จุดระเบิด'],
  },
  {
    id: 'bg-5',
    name: 'ปั๊มติ๊กเชื้อเพลิงแรงดันสูง Honda Wave 110i / Wave 125i ปลาวาฬ 3.0 Bar (16700-K03-H01)',
    partNo: '16700-K03-H01',
    compatibleModels: ['Honda Wave 110i (2012-2020)', 'Honda Wave 125i ปลาวาฬ'],
    price: 520,
    originalPrice: 650,
    merchant: 'Shopee Mall (AutoPro TH)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ปั๊มติ๊ก+Wave+110i+แท้',
    inStock: true,
    category: 'ระบบน้ำมันเชื้อเพลิง',
    tags: ['ปั๊มติ๊ก', 'ปั๊มน้ำมันเชื้อเพลิง', 'ปั้มติ๊ก', 'หัวฉีด', 'fuel pump'],
  },
  {
    id: 'bg-6',
    name: 'ชุดแผ่นชาร์จไฟ (Regulator/Rectifier) แท้ Honda Click 125i / Wave 110i (31600-KZR-601)',
    partNo: '31600-KZR-601',
    compatibleModels: ['Honda Click 125i', 'Honda Wave 110i New', 'Honda Scoopy-i'],
    price: 360,
    originalPrice: 450,
    merchant: 'Lazada TH (Motor Shop 99)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=แผ่นชาร์จ+Click+125i+31600-KZR-601',
    inStock: true,
    category: 'ระบบไฟฟ้า',
    tags: ['แผ่นชาร์จ', 'ไฟไม่ชาร์จ', 'regulator', 'rectifier', 'ไฟชาร์จ', 'แบตหมด'],
  },
  {
    id: 'bg-7',
    name: 'ฟิลเลอร์เกจ Feeler Gauge 32 ใบสแตนเลส (วัดระยะห่างวาล์ว 0.02 - 1.00 mm)',
    partNo: 'FG-32B-PRO',
    compatibleModels: ['ทุกรุ่น (Universal Mechanic Tool)'],
    price: 145,
    originalPrice: 220,
    merchant: 'BigGo Direct / ProTools TH',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=ฟิลเลอร์เกจ+ตั้งวาล์ว+มอเตอร์ไซค์',
    inStock: true,
    category: 'เครื่องมือช่าง',
    tags: ['ฟิลเลอร์เกจ', 'ตั้งวาล์ว', 'feeler gauge', 'เครื่องมือช่าง', 'วาล์วยัน'],
  },
  // ===== อะไหล่ Wave110i ยอดฮิต 20 รายการ (น้ำมันเครื่อง, กรองอากาศ, ยาง, แบต, โซ่) =====
  {
    id: 'bg-8',
    name: 'น้ำมันเครื่อง Honda 4T 10W-30 ฝาแดง 0.8 ลิตร (Wave 110i / 125i)',
    partNo: '08268-2MA8L1AT1',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Dream Super Cub'],
    price: 140,
    originalPrice: 170,
    merchant: 'Shopee Mall (Honda Genuine)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=น้ำมันเครื่อง+Honda+10W-30+Wave+110i',
    inStock: true,
    category: 'น้ำมันเครื่อง',
    tags: ['น้ำมันเครื่อง', 'น้ำมัน', 'ถ่ายน้ำมัน', 'engine oil', '10W-30', 'เวฟ'],
  },
  {
    id: 'bg-9',
    name: 'น้ำมันเครื่องสังเคราะห์ 100% 10W-40 4T 0.8 ลิตร (Wave 110i วิ่งทางไกล)',
    partNo: 'SYN-10W40-08',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Click 125i'],
    price: 250,
    originalPrice: 320,
    merchant: 'Lazada TH (MotoOil Shop)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=น้ำมันเครื่อง+สังเคราะห์+10W-40+Wave+110i',
    inStock: true,
    category: 'น้ำมันเครื่อง',
    tags: ['น้ำมันเครื่อง', 'สังเคราะห์', 'ถ่ายน้ำมัน', 'engine oil', '10W-40', 'เวฟ'],
  },
  {
    id: 'bg-10',
    name: 'ไส้กรองอากาศแท้ Honda Wave 110i (17210-K03-N10)',
    partNo: '17210-K03-N10',
    compatibleModels: ['Honda Wave 110i', 'Honda CZ-i'],
    price: 120,
    originalPrice: 150,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=กรองอากาศ+Wave+110i+แท้',
    inStock: true,
    category: 'กรองอากาศ',
    tags: ['กรองอากาศ', 'ไส้กรอง', 'air filter', 'เวฟ'],
  },
  {
    id: 'bg-11',
    name: 'ยางนอก IRC หน้า 2.25-17 ลาย NF63 (Wave 110i / 125i)',
    partNo: 'IRC-22517-NF63',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Dream Super Cub'],
    price: 450,
    originalPrice: 550,
    merchant: 'Shopee Mall (IRC Official)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ยางนอก+IRC+2.25-17+Wave+110i',
    inStock: true,
    category: 'ยางนอก-ยางใน',
    tags: ['ยางนอก', 'ยางหน้า', 'ยาง', 'tire', 'IRC', 'เวฟ'],
  },
  {
    id: 'bg-12',
    name: 'ยางนอก IRC หลัง 2.50-17 ลาย NF63 (Wave 110i / 125i)',
    partNo: 'IRC-25017-NF63',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Dream Super Cub'],
    price: 520,
    originalPrice: 620,
    merchant: 'Shopee Mall (IRC Official)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ยางนอก+IRC+2.50-17+Wave+110i',
    inStock: true,
    category: 'ยางนอก-ยางใน',
    tags: ['ยางนอก', 'ยางหลัง', 'ยาง', 'tire', 'IRC', 'เวฟ'],
  },
  {
    id: 'bg-13',
    name: 'ยางใน IRC 2.25/2.50-17 จุ๊บตรง (Wave 110i)',
    partNo: 'IRC-TUBE-225250',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'ทุกรุ่นล้อ 17'],
    price: 90,
    originalPrice: 120,
    merchant: 'Lazada TH (IRC Shop)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ยางใน+IRC+2.25+Wave+110i',
    inStock: true,
    category: 'ยางนอก-ยางใน',
    tags: ['ยางใน', 'ยาง', 'inner tube', 'IRC', 'เวฟ'],
  },
  {
    id: 'bg-14',
    name: 'แบตเตอรี่แห้ง FB FTZ5S 12V 5Ah (Wave 110i / 125i / Click)',
    partNo: 'FTZ5S-12V5A',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Click 125i', 'Honda Scoopy-i'],
    price: 650,
    originalPrice: 780,
    merchant: 'Shopee Mall (FB Battery Official)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=แบตเตอรี่+Wave+110i+12V',
    inStock: true,
    category: 'แบตเตอรี่',
    tags: ['แบต', 'แบตเตอรี่', 'battery', 'ไฟหมด', 'สตาร์ทไม่ติด', 'เวฟ'],
  },
  {
    id: 'bg-15',
    name: 'โซ่ DID 428HD ข้อหนา 104 ข้อ (Wave 110i / 125i)',
    partNo: 'DID-428HD-104',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda CZ-i'],
    price: 280,
    originalPrice: 350,
    merchant: 'Shopee TH (DID Shop)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=โซ่+DID+428+Wave+110i',
    inStock: true,
    category: 'ระบบขับเคลื่อน',
    tags: ['โซ่', 'chain', 'DID', 'โซ่ยาน', 'เวฟ'],
  },
  {
    id: 'bg-16',
    name: 'สเตอร์หลังพระอาทิตย์ 36 ฟัน Wave 110i (428-36T)',
    partNo: 'JT-428-36T-W110',
    compatibleModels: ['Honda Wave 110i', 'Honda CZ-i'],
    price: 180,
    originalPrice: 230,
    merchant: 'Lazada TH (Jomthai Official)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=สเตอร์หลัง+พระอาทิตย์+Wave+110i',
    inStock: true,
    category: 'ระบบขับเคลื่อน',
    tags: ['สเตอร์', 'สเตอร์หลัง', 'sprocket', 'พระอาทิตย์', 'เวฟ'],
  },
  {
    id: 'bg-17',
    name: 'ผ้าเบรกหลัง (ดรัมเบรก) แท้ Honda Wave 110i (06430-K03-N10)',
    partNo: '06430-K03-N10',
    compatibleModels: ['Honda Wave 110i', 'Honda CZ-i', 'Honda Dream Super Cub'],
    price: 150,
    originalPrice: 190,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=ผ้าเบรกหลัง+Wave+110i+แท้',
    inStock: true,
    category: 'ระบบเบรก',
    tags: ['ผ้าเบรก', 'ผ้าเบรค', 'เบรกหลัง', 'ดรัมเบรก', 'brake shoe', 'เวฟ'],
  },
  {
    id: 'bg-18',
    name: 'จานเบรกหน้า Wave 110i เจาะรูระบายความร้อน (220mm)',
    partNo: 'DISC-W110-220',
    compatibleModels: ['Honda Wave 110i'],
    price: 380,
    originalPrice: 480,
    merchant: 'Lazada TH (Motor Shop 99)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=จานเบรก+Wave+110i',
    inStock: true,
    category: 'ระบบเบรก',
    tags: ['จานเบรก', 'จานดิส', 'เบรกหน้า', 'brake disc', 'เวฟ'],
  },
  {
    id: 'bg-19',
    name: 'หัวเทียน NGK CPR6EA-9 เบอร์มาตรฐาน Wave 110i (แท้)',
    partNo: 'CPR6EA-9',
    compatibleModels: ['Honda Wave 110i', 'Honda CZ-i', 'Honda Dream Super Cub'],
    price: 85,
    originalPrice: 110,
    merchant: 'BigGo Direct / NGK Store',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=หัวเทียน+NGK+CPR6EA-9+Wave+110i',
    inStock: true,
    category: 'ระบบจุดระเบิด',
    tags: ['หัวเทียน', 'spark plug', 'ngk', 'จุดระเบิด', 'เวฟ'],
  },
  {
    id: 'bg-20',
    name: 'หลอดไฟหน้า 12V 35/35W ขั้ว T19 (Wave 110i / 125i)',
    partNo: 'BULB-T19-3535',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Dream Super Cub'],
    price: 65,
    originalPrice: 90,
    merchant: 'Shopee TH (AutoLight)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=หลอดไฟหน้า+Wave+110i',
    inStock: true,
    category: 'ระบบไฟฟ้า',
    tags: ['หลอดไฟ', 'ไฟหน้า', 'bulb', 'ไฟไม่ติด', 'เวฟ'],
  },
  {
    id: 'bg-21',
    name: 'สายคันเร่งแท้ Honda Wave 110i (17910-K03-N10)',
    partNo: '17910-K03-N10',
    compatibleModels: ['Honda Wave 110i'],
    price: 110,
    originalPrice: 140,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=สายคันเร่ง+Wave+110i+แท้',
    inStock: true,
    category: 'ระบบควบคุม',
    tags: ['สายคันเร่ง', 'คันเร่ง', 'throttle cable', 'เวฟ'],
  },
  {
    id: 'bg-22',
    name: 'สายเบรกหน้าแท้ Honda Wave 110i (45450-K03-N10)',
    partNo: '45450-K03-N10',
    compatibleModels: ['Honda Wave 110i'],
    price: 130,
    originalPrice: 160,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=สายเบรก+Wave+110i+แท้',
    inStock: true,
    category: 'ระบบเบรก',
    tags: ['สายเบรก', 'เบรก', 'brake cable', 'เวฟ'],
  },
  {
    id: 'bg-23',
    name: 'ปลอกแฮนด์ยางลายเดิม Wave 110i (คู่ซ้าย-ขวา)',
    partNo: 'GRIP-W110-PAIR',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Dream Super Cub'],
    price: 80,
    originalPrice: 120,
    merchant: 'Lazada TH (MotoGrip)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ปลอกแฮนด์+Wave+110i',
    inStock: true,
    category: 'อุปกรณ์ตกแต่ง',
    tags: ['ปลอกแฮนด์', 'ปลอกแฮน', 'grip'],
  },
  {
    id: 'bg-24',
    name: 'กระจกมองข้าง Wave 110i ก้านสั้น (คู่ซ้าย-ขวา)',
    partNo: 'MIRROR-W110-PAIR',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i'],
    price: 160,
    originalPrice: 220,
    merchant: 'Shopee TH (MotoParts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=กระจก+Wave+110i',
    inStock: true,
    category: 'อุปกรณ์ตกแต่ง',
    tags: ['กระจก', 'กระจกมองข้าง', 'mirror', 'เวฟ'],
  },
  {
    id: 'bg-25',
    name: 'โช้คหลัง YSS DTG 330mm Wave 110i (คู่)',
    partNo: 'YSS-DTG-W110',
    compatibleModels: ['Honda Wave 110i', 'Honda CZ-i'],
    price: 1150,
    originalPrice: 1450,
    merchant: 'Shopee Mall (YSS Official)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=โช้คหลัง+YSS+Wave+110i',
    inStock: true,
    category: 'ช่วงล่าง',
    tags: ['โช้ค', 'โช้คหลัง', 'shock', 'YSS', 'ช่วงล่าง', 'เวฟ'],
  },
  {
    id: 'bg-26',
    name: 'หัวฉีดน้ำมันแท้ Honda Wave 110i (16450-K03-N11)',
    partNo: '16450-K03-N11',
    compatibleModels: ['Honda Wave 110i'],
    price: 680,
    originalPrice: 850,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=หัวฉีด+Wave+110i+แท้',
    inStock: true,
    category: 'ระบบน้ำมันเชื้อเพลิง',
    tags: ['หัวฉีด', 'injector', 'น้ำมัน', 'สตาร์ทไม่ติด', 'เวฟ'],
  },
  {
    id: 'bg-27',
    name: 'กรองน้ำมันเบนซิน (กรองปั๊มติ๊ก) Wave110i แท้ (16707-K03-N10)',
    partNo: '16707-K03-N10',
    compatibleModels: ['Honda Wave110i', 'Honda Wave125i ปลาวาฬ'],
    price: 95,
    originalPrice: 130,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=กรองเบนซิน+Wave110i+แท้',
    inStock: true,
    category: 'ระบบน้ำมันเชื้อเพลิง',
    tags: ['กรองเบนซิน', 'กรองน้ำมัน', 'ปั๊มติ๊ก', 'fuel filter', 'เวฟ'],
  },
  // ===== อะไหล่ 2 จังหวะแยกชิ้น (Nova/Sonic/JR/Beat/Mate/Akira) =====
  {
    id: 'bg-28',
    name: 'ลูกสูบ+แหวน Nova Tena/Dash 110 STD-100 (Art/NPR)',
    partNo: 'PISTON-NOVA-STD',
    compatibleModels: ['Honda Nova Tena', 'Honda Nova Dash 110', 'Honda Nova RS'],
    price: 450,
    originalPrice: 600,
    merchant: 'Shopee TH (2T Parts Shop)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+โนวา+เทน่า',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ลูกสูบโนวา', 'ลูกสูบเทน่า', 'ลูกสูบแดช', 'ชุดลูกสูบโนวา', 'โนวา'],
  },
  {
    id: 'bg-29',
    name: 'ลูกสูบ+แหวน Sonic 125 / LS125 52mm-54mm',
    partNo: 'PISTON-SONIC-52',
    compatibleModels: ['Honda Sonic 125', 'Honda LS125', 'Honda LS125R', 'Honda Dash 125'],
    price: 580,
    originalPrice: 750,
    merchant: 'Shopee TH (2T Parts Shop)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+โซนิค+125',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ลูกสูบโซนิค', 'ลูกสูบโซนิค125', 'ลูกสูบLS125', 'ลูกสูบLS', 'ชุดลูกสูบโซนิค', 'โซนิค'],
  },
  {
    id: 'bg-30',
    name: 'ลูกสูบ+แหวน JR 120 / Tiara 120 54mm',
    partNo: 'PISTON-JR120-54',
    compatibleModels: ['Yamaha JR 120', 'Yamaha JR 120S', 'Yamaha Tiara 120'],
    price: 550,
    originalPrice: 700,
    merchant: 'Lazada TH (Yamaha 2T Shop)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+JR120',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ลูกสูบJR120', 'ลูกสูบเจอาร์120', 'ลูกสูบเทียร่า', 'JR'],
  },
  {
    id: 'bg-31',
    name: 'ก้านสูบ+ลูกปืนข้างข้อ Nova/Sonic/JR (ถ้าดังก้าน)',
    partNo: 'ROD-2T-STD',
    compatibleModels: ['Honda Nova Tena', 'Honda Sonic 125', 'Yamaha JR 120', 'Honda Dash'],
    price: 750,
    originalPrice: 1100,
    merchant: 'Shopee TH (2T Parts Shop)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ก้านสูบ+2จังหวะ',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ก้านสูบโนวา', 'ก้านสูบโซนิค', 'ก้านสูบJR120', 'ก้านสูบ', 'ลูกปืนข้างข้อ', 'อัดก้าน'],
  },
  {
    id: 'bg-32',
    name: 'ซีลข้างข้อซ้าย+ขวา Nova/Sonic/JR/Dash (คู่)',
    partNo: 'SEAL-CRANK-2T',
    compatibleModels: ['Honda Nova Tena', 'Honda Sonic 125', 'Yamaha JR 120', 'Honda Dash', 'ทุกรุ่น 2 จังหวะ'],
    price: 180,
    originalPrice: 250,
    merchant: 'Shopee TH (Seal Shop)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ซีลข้างข้อ+2จังหวะ',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ซีลข้างข้อ', 'ซีลข้อเหวี่ยง', 'ซีลข้างข้อโนวา', 'ซีลข้างข้อโซนิค', 'ซีลข้างข้อJR'],
  },
  {
    id: 'bg-33',
    name: 'ประเก็นชุดใหญ่ Nova Tena/Dash/Sonic/JR (2จังหวะ)',
    partNo: 'GASKET-2T-SET',
    compatibleModels: ['Honda Nova Tena', 'Honda Sonic 125', 'Yamaha JR 120', 'Honda Dash'],
    price: 200,
    originalPrice: 280,
    merchant: 'Lazada TH (2T Parts Shop)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ประเก็น+2จังหวะ',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['ประเก็นโนวา', 'ประเก็นโซนิค', 'ประเก็นJR', 'ปะเก็น2จังหวะ', 'ประเก็น'],
  },
  {
    id: 'bg-34',
    name: 'หรีดวาล์ว+แผ่นหรีด Nova/Sonic/JR (ถ้าอ้า)',
    partNo: 'REED-2T-SET',
    compatibleModels: ['Honda Nova Tena', 'Honda Sonic 125', 'Yamaha JR 120'],
    price: 220,
    originalPrice: 350,
    merchant: 'Shopee TH (2T Parts Shop)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=หรีดวาล์ว+2จังหวะ',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['หรีดวาล์ว', 'แผ่นหรีด', 'หรีดอ้า', 'หรีดวาล์วโนวา', 'หรีดวาล์วโซนิค'],
  },
  {
    id: 'bg-35',
    name: 'วาล์วไอเสีย 2T Sonic/LS125/JR120 (YPVS/RC Valve)',
    partNo: 'YPVS-2T-STD',
    compatibleModels: ['Honda Sonic 125', 'Honda LS125', 'Yamaha JR 120'],
    price: 380,
    originalPrice: 550,
    merchant: 'Lazada TH (2T Parts Shop)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=วาล์ว+YPVS+2จังหวะ',
    inStock: true,
    category: 'เครื่องยนต์ 2T',
    tags: ['วาล์วไอเสีย2T', 'วาล์วYPVS', 'RCวาล์ว', 'วาล์วโซนิค', 'วาล์วJR'],
  },
  {
    id: 'bg-36',
    name: 'น้ำมันออโต้ลูป 2T 1 ลิตร (ใส่ถังแยก)',
    partNo: 'OIL-2T-1L',
    compatibleModels: ['ทุกรุ่น 2 จังหวะ'],
    price: 150,
    originalPrice: 220,
    merchant: 'Shopee TH (Oil Shop)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=น้ำมัน+ออโต้ลูป+2T',
    inStock: true,
    category: 'สิ้นเปลือง 2T',
    tags: ['ออโต้ลูป', 'น้ำมัน2ที', 'น้ำมันออโต้ลูป'],
  },
  {
    id: 'bg-37',
    name: 'น้ำมันเกียร์ 2T 10W-30 1 ลิตร (Nova/Sonic/JR)',
    partNo: 'GEAROIL-2T-1L',
    compatibleModels: ['Honda Nova Tena', 'Honda Sonic 125', 'Yamaha JR 120', 'ทุกรุ่น 2 จังหวะ'],
    price: 120,
    originalPrice: 180,
    merchant: 'Shopee TH (Oil Shop)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=น้ำมันเกียร์+2T',
    inStock: true,
    category: 'สิ้นเปลือง 2T',
    tags: ['น้ำมันเกียร์2T', 'น้ำมันเกียร์โนวา', 'น้ำมันเกียร์โซนิค', 'น้ำมันเกียร์'],
  },
  // ===== อะไหล่ 4 จังหวะแยกชิ้น (Wave100/110i/125/Dream — สำหรับบิลลูกค้าขอแยก) =====
  {
    id: 'bg-38',
    name: 'ลูกสูบ+แหวน+สลัก+กิ๊บ Wave100/Dream100 STD',
    partNo: 'PISTON-W100-STD',
    compatibleModels: ['Honda Wave 100', 'Honda Dream 100', 'Honda Wave 110'],
    price: 480,
    originalPrice: 600,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+เวฟ100',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ลูกสูบเวฟ100', 'ลูกสูบดรีม100', 'แหวนเวฟ100', 'ชุดลูกสูบเวฟ100'],
  },
  {
    id: 'bg-39',
    name: 'ลูกสูบ+แหวน Wave110i 50mm (แท้ศูนย์ 13101-KWW-000)',
    partNo: 'PISTON-W110-STD',
    compatibleModels: ['Honda Wave 110i'],
    price: 520,
    originalPrice: 650,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+เวฟ110i',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ลูกสูบ110i', 'ลูกสูบเวฟ110i', 'ชุดลูกสูบ110i'],
  },
  {
    id: 'bg-40',
    name: 'ลูกสูบ+แหวน Wave125 / Wave125i 52.4mm STD',
    partNo: 'PISTON-W125-STD',
    compatibleModels: ['Honda Wave 125', 'Honda Wave 125i'],
    price: 580,
    originalPrice: 750,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกสูบ+เวฟ125',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ลูกสูบ125', 'ลูกสูบเวฟ125', 'ลูกสูบปลาวาฬ', 'ชุดลูกสูบ125'],
  },
  {
    id: 'bg-41',
    name: 'วาล์วไอดี+ไอเสีย Wave100/Wave110i/Dream (คู่+ซีลก้านวาล์ว)',
    partNo: 'VALVE-W100-110I',
    compatibleModels: ['Honda Wave 100', 'Honda Wave 110i', 'Honda Dream 100'],
    price: 280,
    originalPrice: 350,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=วาล์ว+เวฟ110i',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['วาล์วเวฟ100', 'วาล์ว110i', 'วาล์วไอดี', 'วาล์วไอเสีย'],
  },
  {
    id: 'bg-42',
    name: 'วาล์วไอดี+ไอเสีย Wave125 / 125i ปลาวาฬ (คู่+ซีล)',
    partNo: 'VALVE-W125',
    compatibleModels: ['Honda Wave 125', 'Honda Wave 125i'],
    price: 320,
    originalPrice: 420,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=วาล์ว+เวฟ125',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['วาล์ว125', 'วาล์วเวฟ125', 'วาล์วปลาวาฬ'],
  },
  {
    id: 'bg-43',
    name: 'โซ่ราวลิ้น Wave100/Wave110i/Dream + กระบอกดันโซ่',
    partNo: 'CAMCHAIN-W110I',
    compatibleModels: ['Honda Wave 100', 'Honda Wave 110i', 'Honda Dream 100'],
    price: 240,
    originalPrice: 320,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=โซ่ราวลิ้น+เวฟ110i',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['โซ่ราวลิ้นเวฟ100', 'โซ่ราวลิ้น110i', 'กระบอกดันโซ่', 'ตัวดันโซ่'],
  },
  {
    id: 'bg-44',
    name: 'โซ่ราวลิ้น Wave125 / 125i ปลาวาฬ',
    partNo: 'CAMCHAIN-W125',
    compatibleModels: ['Honda Wave 125', 'Honda Wave 125i'],
    price: 280,
    originalPrice: 360,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=โซ่ราวลิ้น+เวฟ125',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['โซ่ราวลิ้น125', 'โซ่ราวลิ้นปลาวาฬ', 'โซ่ราวลิ้นเวฟ125'],
  },
  {
    id: 'bg-45',
    name: 'ประเก็นชุดใหญ่ Wave100/Dream/Wave110 คาบู',
    partNo: 'GASKET-W100-SET',
    compatibleModels: ['Honda Wave 100', 'Honda Dream 100', 'Honda Wave 110'],
    price: 180,
    originalPrice: 250,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ประเก็น+เวฟ100',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ปะเก็นเวฟ100', 'ปะเก็นดรีม', 'ประเก็นชุดใหญ่'],
  },
  {
    id: 'bg-46',
    name: 'ประเก็นชุดใหญ่ Wave110i / Wave125i (ครบชุด)',
    partNo: 'GASKET-110I-SET',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i'],
    price: 220,
    originalPrice: 300,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ประเก็น+เวฟ110i',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ประเก็น110i', 'ประเก็น125i', 'ประเก็นปลาวาฬ', 'ประเก็นชุดใหญ่110i'],
  },
  {
    id: 'bg-47',
    name: 'ก้านสูบ+ลูกปืนข้างข้อ Wave125 / Wave100 (ถ้าดังก้าน)',
    partNo: 'ROD-W125-STD',
    compatibleModels: ['Honda Wave 125', 'Honda Wave 100', 'Honda Wave 110i'],
    price: 850,
    originalPrice: 1200,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ก้านสูบ+เวฟ125',
    inStock: true,
    category: 'เครื่องยนต์',
    tags: ['ก้านสูบ', 'ดังก้าน', 'ก้านหลวม', 'ลูกปืนข้างข้อ', 'ข้อเหวี่ยงดัง'],
  },
  // ===== อะไหล่ออโตเมติก + งานบริการทั่วไป (ปิดช่องโหว่บิลเล็ก) =====
  {
    id: 'bg-48',
    name: 'เม็ดตุ้มน้ำหนัก Click125i / PCX / Scoopy-i ชุด 6 เม็ด (15g มาตรฐาน)',
    partNo: '22123-KWN-901',
    compatibleModels: ['Honda Click 125i', 'Honda PCX 150', 'Honda Scoopy-i'],
    price: 180,
    originalPrice: 240,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=เม็ดตุ้ม+Click+125i',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['เม็ดตุ้ม', 'เม็ดชาม', 'เม็ดคลิก', 'เม็ดClick', 'roller'],
  },
  {
    id: 'bg-49',
    name: 'ชุดชามหน้า Click125i / PCX150 พร้อมบูช (23120-KZR-601)',
    partNo: '23120-KZR-601',
    compatibleModels: ['Honda Click 125i', 'Honda PCX 150'],
    price: 550,
    originalPrice: 700,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ชามหน้า+Click+125i',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['ชามหน้า', 'ชุดชามหน้า', 'ชามคลิก', 'ชามClick'],
  },
  {
    id: 'bg-50',
    name: 'ก้อนคลัตช์ 3 ก้อน Click125i / PCX / NMAX (22535-KWN-900)',
    partNo: '22535-KWN-900',
    compatibleModels: ['Honda Click 125i', 'Honda PCX 150', 'Yamaha NMAX 155'],
    price: 380,
    originalPrice: 480,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.8,
    affiliateUrl: 'https://biggo.co.th/s?q=ก้อนคลัตช์+Click+125i',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['ก้อนคลัตช์', 'คลัตช์3ก้อน', 'ผ้าคลัตช์', 'คลัตช์', 'คลัทช์'],
  },
  {
    id: 'bg-51',
    name: 'สปริงคลัตช์หลัง Click / PCX / NMAX (เดิมศูนย์)',
    partNo: '23233-KWN-901',
    compatibleModels: ['Honda Click 125i', 'Honda PCX 150', 'Yamaha NMAX 155'],
    price: 150,
    originalPrice: 200,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=สปริงคลัตช์+Click',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['สปริงคลัตช์', 'สปริงคลัทช์'],
  },
  {
    id: 'bg-52',
    name: 'ซีลโช้คหน้า 26mm + กันฝุ่น Wave110i / Click (คู่)',
    partNo: 'SEAL-FORK-26',
    compatibleModels: ['Honda Wave 110i', 'Honda Click 125i', 'Honda Wave 125i'],
    price: 120,
    originalPrice: 180,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ซีลโช้คหน้า+เวฟ110i',
    inStock: true,
    category: 'ช่วงล่าง',
    tags: ['ซีลโช้ค', 'ซีลโช้คหน้า', 'โช้ครั่ว'],
  },
  {
    id: 'bg-53',
    name: 'ชุดซ่อมคาบู Wave100 / Dream (นมหนู+เข็มลูกลอย+ปะเก็น)',
    partNo: 'CARB-KIT-W100',
    compatibleModels: ['Honda Wave 100', 'Honda Dream 100', 'Honda Wave 110 คาบู'],
    price: 160,
    originalPrice: 220,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ชุดซ่อมคาบู+เวฟ100',
    inStock: true,
    category: 'ระบบน้ำมันเชื้อเพลิง',
    tags: ['ชุดซ่อมคาบู', 'นมหนู', 'คาบู', 'คาบูตัน'],
  },
  {
    id: 'bg-54',
    name: 'สายไมล์แท้ Honda Wave110i / Wave125i (44830-K03-N10)',
    partNo: '44830-K03-N10',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i'],
    price: 90,
    originalPrice: 130,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=สายไมล์+เวฟ110i',
    inStock: true,
    category: 'ระบบควบคุม',
    tags: ['สายไมล์', 'ไมล์ไม่ขึ้น'],
  },
  {
    id: 'bg-55',
    name: 'สายพานแท้ศูนย์ Honda Click 125i / Click 150i (23100-KZR-601)',
    partNo: '23100-KZR-601',
    compatibleModels: ['Honda Click 125i', 'Honda Click 150i'],
    price: 320,
    originalPrice: 410,
    merchant: 'Shopee TH (Honda Genuine Parts)',
    rating: 4.9,
    affiliateUrl: 'https://biggo.co.th/s?q=สายพาน+Click+125i+แท้',
    inStock: true,
    category: 'ระบบส่งกำลัง',
    tags: ['สายพานคลิก', 'สายพานClick', 'สายพานClick125'],
  },
  {
    id: 'bg-56',
    name: 'น้ำมันโช้คหน้า 1 ลิตร (เบอร์ 10W สำหรับรถแม่บ้าน)',
    partNo: 'FORK-OIL-10W',
    compatibleModels: ['ทุกรุ่น (Universal)'],
    price: 130,
    originalPrice: 170,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=น้ำมันโช้คหน้า',
    inStock: true,
    category: 'ช่วงล่าง',
    tags: ['น้ำมันโช้ค', 'น้ำมันโช้คหน้า'],
  },
  {
    id: 'bg-57',
    name: 'ชุดแทงไหมปะยางฉุกเฉิน (ไหม 5 เส้น + กาว + เหล็กแทง)',
    partNo: 'PATCH-KIT-01',
    compatibleModels: ['ทุกรุ่น (Universal)'],
    price: 90,
    originalPrice: 130,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ชุดแทงไหมปะยาง',
    inStock: true,
    category: 'ยางนอก-ยางใน',
    tags: ['แทงไหม', 'ไหมปะยาง', 'ชุดปะยาง'],
  },
  {
    id: 'bg-58',
    name: 'ลูกปืนคอ+ถ้วยคอ Wave110i / Wave125i / Click (ชุด)',
    partNo: 'NECK-W110I-SET',
    compatibleModels: ['Honda Wave 110i', 'Honda Wave 125i', 'Honda Click 125i'],
    price: 180,
    originalPrice: 250,
    merchant: 'Shopee TH (Motor Shop 99)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกปืนคอ+เวฟ110i',
    inStock: true,
    category: 'ช่วงล่าง',
    tags: ['ลูกปืนคอ', 'คอหลวม', 'ถ้วยคอ'],
  },
  {
    id: 'bg-59',
    name: 'กล่องคอนโทรลเลอร์รถไฟฟ้า 48V/60V (sine wave 350W)',
    partNo: 'CTRL-EV-48V',
    compatibleModels: ['รถไฟฟ้า (Universal EV)'],
    price: 450,
    originalPrice: 580,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=กล่องคอนโทรลเลอร์+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['กล่องคอนโทรลเลอร์', 'กล่องควบคุม', 'controller', 'กล่องEV'],
  },
  {
    id: 'bg-66',
    name: 'มอเตอร์ฮับล้อหลัง 350W 48V (Hub Motor BLDC พร้อมฮอลล์เซนเซอร์)',
    partNo: 'HUB-EV-350W-48V',
    compatibleModels: ['จักรยานไฟฟ้า 350W 48V (รุ่นทั่วไป)'],
    price: 1800,
    originalPrice: 2300,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=มอเตอร์ฮับ+350W+48V',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['มอเตอร์ฮับ', 'มอเตอร์ฮับล้อหลัง', 'hub motor', 'มอเตอร์350w', 'ดุมมอเตอร์'],
  },
  {
    id: 'bg-67',
    name: 'แบตเตอรี่ลิเธียม 48V 12Ah (13S พร้อม BMS + กล่อง)',
    partNo: 'BAT-EV-LI-48V12',
    compatibleModels: ['จักรยานไฟฟ้า 48V (รุ่นทั่วไป)'],
    price: 3500,
    originalPrice: 4200,
    merchant: 'Shopee TH (EV Battery)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=แบตเตอรี่ลิเธียม+48V+12Ah',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['แบตลิเธียม', 'แบตเตอรี่ลิเธียม', 'แบต48v', 'แบตลิเธียม48v'],
  },
  {
    id: 'bg-68',
    name: 'แบตเตอรี่ตะกั่วกรด 48V 12Ah (4 ก้อน 12V)',
    partNo: 'BAT-EV-SLA-48V12',
    compatibleModels: ['จักรยานไฟฟ้า 48V (รุ่นทั่วไป)'],
    price: 2400,
    originalPrice: 2900,
    merchant: 'Shopee TH (EV Battery)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=แบตเตอรี่+ตะกั่ว+48V+12Ah',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['แบตตะกั่ว', 'แบตเตอรี่ตะกั่ว', 'แบตน้ำ48v'],
  },
  {
    id: 'bg-69',
    name: 'ที่ชาร์จแบตเตอรี่ลิเธียม 48V 2A (54.6V หัว XLR)',
    partNo: 'CHG-EV-48V-2A',
    compatibleModels: ['จักรยานไฟฟ้า 48V ลิเธียม 13S'],
    price: 350,
    originalPrice: 480,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ที่ชาร์จแบตเตอรี่+48V+2A',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ที่ชาร์จ', 'ที่ชาร์จแบต', 'ที่ชาร์จ48v', 'อะแดปเตอร์ชาร์จ'],
  },
  {
    id: 'bg-70',
    name: 'มือเร่งไฟฟ้า 3 สาย (Throttle แบบบิด พร้อมจอแสดงแบต)',
    partNo: 'THR-EV-HALL',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 180,
    originalPrice: 260,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=มือเร่ง+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['มือเร่ง', 'คันเร่งไฟฟ้า', 'มือเร่งค้าง', 'คันเร่งค้าง', 'throttle'],
  },
  {
    id: 'bg-71',
    name: 'ชุดฮอลล์เซนเซอร์มอเตอร์ 3 ตัว (Hall Sensor 41F/49E)',
    partNo: 'HALL-EV-SET3',
    compatibleModels: ['มอเตอร์ฮับ BLDC (Universal EV)'],
    price: 150,
    originalPrice: 220,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=ฮอลล์เซนเซอร์+มอเตอร์',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ฮอลล์เซนเซอร์', 'hall sensor', 'ฮอลล์เสีย', 'เซนเซอร์มอเตอร์'],
  },
  {
    id: 'bg-72',
    name: 'สวิตช์ตัดไฟเบรก Brake Cut-off (คู่ซ้าย-ขวา)',
    partNo: 'BKO-EV-PAIR',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 80,
    originalPrice: 140,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=สวิตช์ตัดไฟเบรก+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'ตัดไฟเบรก', 'เบรกแล้วไม่ตัด'],
  },
  {
    id: 'bg-73',
    name: 'จอแสดงผลดิจิทัลรถไฟฟ้า (แสดงแบต/ความเร็ว/ระยะทาง)',
    partNo: 'DSP-EV-LCD',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 450,
    originalPrice: 620,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=จอแสดงผล+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['จอแสดงผล', 'จอมิเตอร์', 'จอไม่ติด', 'จอรถไฟฟ้า'],
  },
  {
    id: 'bg-74',
    name: 'BMS 48V 13S 20A (บอร์ดป้องกันแบตลิเธียม)',
    partNo: 'BMS-EV-48V13S',
    compatibleModels: ['แบตลิเธียม 48V 13S'],
    price: 450,
    originalPrice: 650,
    merchant: 'Shopee TH (EV Battery)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=BMS+48V+13S',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['bms', 'บอร์ดแบต', 'แบตตัดเอง', 'เซลล์ไม่สมดุล', 'bms48v'],
  },
  {
    id: 'bg-75',
    name: 'ลูกปืนดุมมอเตอร์ 6200/6201 ซีลกันน้ำ (คู่)',
    partNo: 'BRG-EV-HUB-PAIR',
    compatibleModels: ['มอเตอร์ฮับ 350W (Universal EV)'],
    price: 120,
    originalPrice: 200,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ลูกปืนดุมมอเตอร์+6200',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ลูกปืนดุม', 'ลูกปืนมอเตอร์', 'ดุมล้อดัง', 'ลูกปืนดุมแตก'],
  },
  {
    id: 'bg-76',
    name: 'แหวนกันหมุนแกนมอเตอร์ Torque Washer (คู่)',
    partNo: 'TW-EV-AXLE',
    compatibleModels: ['มอเตอร์ฮับ (Universal EV)'],
    price: 60,
    originalPrice: 100,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=แหวนกันหมุน+มอเตอร์',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['แหวนกันหมุน', 'torque washer', 'แกนหมุนตาม'],
  },
  {
    id: 'bg-77',
    name: 'ชุดคอนเนกเตอร์กันน้ำ XT60 + หัวจั๊ก 3 ขา (10 ชุด)',
    partNo: 'CON-EV-XT60',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 40,
    originalPrice: 80,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.7,
    affiliateUrl: 'https://biggo.co.th/s?q=XT60+คอนเนกเตอร์',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['คอนเนกเตอร์', 'ปลั๊กกันน้ำ', 'xt60', 'ปลั๊กหลวม', 'ขั้วหลวม'],
  },
  {
    id: 'bg-78',
    name: 'DC-DC Converter 48V ลง 12V 10A (ไฟหน้า/แตร/ไฟเลี้ยว)',
    partNo: 'DCDC-EV-48-12',
    compatibleModels: ['รถไฟฟ้า 48V/60V (Universal EV)'],
    price: 250,
    originalPrice: 380,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=DC-DC+converter+48V+12V',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['dc-dc', 'แปลงไฟ 12v', 'ไฟหน้าหรี่', 'แตรไม่ดัง'],
  },
  {
    id: 'bg-79',
    name: 'ชุดสายเฟสมอเตอร์ + สายฮอลล์ (ซิลิโคนทนความร้อน)',
    partNo: 'WIRE-EV-PHASE',
    compatibleModels: ['มอเตอร์ฮับ (Universal EV)'],
    price: 200,
    originalPrice: 300,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=สายเฟส+มอเตอร์+ไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['สายเฟส', 'สายมอเตอร์', 'สายฮอลล์', 'สายมอเตอร์ขาด'],
  },
  {
    id: 'bg-80',
    name: 'ยางนอกรถไฟฟ้า 16x2.125 (เนื้อหนา ทนโหลดมอเตอร์)',
    partNo: 'TIRE-EV-16',
    compatibleModels: ['จักรยานไฟฟ้า ล้อ 16 นิ้ว'],
    price: 450,
    originalPrice: 600,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=ยางนอก+16x2.125+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ยางนอกรถไฟฟ้า', 'ยางอีไบค์', 'ยาง16x2.125'],
  },
  {
    id: 'bg-81',
    name: 'ผ้าเบรกรถไฟฟ้า (คู่หน้า-หลัง)',
    partNo: 'BRK-EV-PAD',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 80,
    originalPrice: 130,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=ผ้าเบรก+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ผ้าเบรกรถไฟฟ้า', 'เบรกรถไฟฟ้า', 'ผ้าเบรกอีไบค์'],
  },
  {
    id: 'bg-82',
    name: 'กุญแจสวิตช์เปิด-ปิดรถไฟฟ้า (พร้อมสายไฟ)',
    partNo: 'KEY-EV-SWITCH',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 150,
    originalPrice: 230,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.4,
    affiliateUrl: 'https://biggo.co.th/s?q=กุญแจสวิตช์+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['กุญแจสวิตช์', 'สวิตช์กุญแจ', 'กุญแจรถไฟฟ้า'],
  },
  {
    id: 'bg-83',
    name: 'พอร์ตชาร์จรถไฟฟ้า (หัว XLR 3 ขา / DC round)',
    partNo: 'PORT-EV-XLR',
    compatibleModels: ['จักรยานไฟฟ้า (Universal EV)'],
    price: 200,
    originalPrice: 320,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=พอร์ตชาร์จ+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['พอร์ตชาร์จ', 'ที่เสียบชาร์จ', 'หัวชาร์จ'],
  },
  {
    id: 'bg-84',
    name: 'ฟิวส์เมน 30A + กล่องฟิวส์กันน้ำ (รถไฟฟ้า)',
    partNo: 'FUSE-EV-30A',
    compatibleModels: ['รถไฟฟ้า 36V-72V (Universal EV)'],
    price: 60,
    originalPrice: 110,
    merchant: 'Shopee TH (EV Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ฟิวส์+30A+รถไฟฟ้า',
    inStock: true,
    category: 'รถไฟฟ้า',
    tags: ['ฟิวส์เมน', 'ฟิวส์ขาด', 'กล่องฟิวส์'],
  },
  // ===== อะไหล่จักรยาน (โซ่/เบรก/เกียร์) =====
  {
    id: 'bg-60',
    name: 'โซ่จักรยาน 116 ข้อ (6/7/8 สปีด)',
    partNo: 'CHAIN-BIKE-116',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 120,
    originalPrice: 160,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=โซ่จักรยาน+116',
    inStock: true,
    category: 'จักรยาน',
    tags: ['โซ่จักรยาน', 'โซ่จักรยาน116', 'โซ่จักรยานขาด'],
  },
  {
    id: 'bg-61',
    name: 'ผ้าเบรกจักรยาน V-brake (คู่ซ้าย-ขวา)',
    partNo: 'BRAKE-BIKE-V',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 80,
    originalPrice: 120,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ผ้าเบรกจักรยาน+V-brake',
    inStock: true,
    category: 'จักรยาน',
    tags: ['ผ้าเบรกจักรยาน', 'เบรกจักรยาน', 'วีเบรก'],
  },
  {
    id: 'bg-62',
    name: 'สายเบรก+สายเกียร์จักรยาน (ชุดใน+ปลอกนอก)',
    partNo: 'CABLE-BIKE-SET',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 100,
    originalPrice: 140,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=สายเบรก+สายเกียร์+จักรยาน',
    inStock: true,
    category: 'จักรยาน',
    tags: ['สายเบรกจักรยาน', 'สายเกียร์จักรยาน', 'สายเกียร์'],
  },
  {
    id: 'bg-63',
    name: 'ตีนผีหลังจักรยาน 6/7 สปีด (RD)',
    partNo: 'RD-BIKE-7S',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 250,
    originalPrice: 320,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=ตีนผีหลัง+จักรยาน+7สปีด',
    inStock: true,
    category: 'จักรยาน',
    tags: ['ตีนผี', 'ตีนผีหลัง', 'เกียร์ไม่ขึ้น', 'RD'],
  },
  {
    id: 'bg-64',
    name: 'ชิฟเตอร์มือเกียร์จักรยาน 7 สปีด (ข้างขวา)',
    partNo: 'SHIFT-BIKE-7S',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 180,
    originalPrice: 240,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.5,
    affiliateUrl: 'https://biggo.co.th/s?q=ชิฟเตอร์+จักรยาน+7สปีด',
    inStock: true,
    category: 'จักรยาน',
    tags: ['ชิฟเตอร์', 'มือเกียร์', 'ชิพเตอร์'],
  },
  {
    id: 'bg-65',
    name: 'เฟืองหลังจักรยาน 7 สปีด (14-28T)',
    partNo: 'CASSETTE-BIKE-7S',
    compatibleModels: ['จักรยาน (Universal)'],
    price: 220,
    originalPrice: 290,
    merchant: 'Shopee TH (Bike Parts)',
    rating: 4.6,
    affiliateUrl: 'https://biggo.co.th/s?q=เฟืองหลัง+จักรยาน+7สปีด',
    inStock: true,
    category: 'จักรยาน',
    tags: ['เฟืองหลัง', 'เฟืองจักรยาน', 'เฟือง7'],
  },
];

export const MOTORCYCLE_PART_KEYWORDS: { [key: string]: string } = {
  'หัวเทียน': 'หัวเทียน',
  'spark plug': 'หัวเทียน',
  'ผ้าเบรก': 'ผ้าเบรก',
  'ผ้าเบรค': 'ผ้าเบรก',
  'brake pad': 'ผ้าเบรก',
  'จานเบรก': 'จานเบรก',
  'สายพาน': 'สายพาน',
  'belt': 'สายพาน',
  'ปั๊มติ๊ก': 'ปั๊มติ๊ก',
  'ปั๊มน้ำมัน': 'ปั๊มติ๊ก',
  'fuel pump': 'ปั๊มติ๊ก',
  'โซ่สเตอร์': 'ชุดโซ่สเตอร์',
  'ชุดโซ่': 'ชุดโซ่สเตอร์',
  'โซ่': 'ชุดโซ่สเตอร์',
  'สเตอร์': 'สเตอร์',
  'แบตเตอรี่': 'แบตเตอรี่',
  'battery': 'แบตเตอรี่',
  'แผ่นชาร์จ': 'แผ่นชาร์จ',
  'regulator': 'แผ่นชาร์จ',
  'ไส้กรอง': 'ไส้กรองอากาศ',
  'กรองอากาศ': 'ไส้กรองอากาศ',
  'air filter': 'ไส้กรองอากาศ',
  'กรองน้ำมันเครื่อง': 'กรองน้ำมันเครื่อง',
  'ลูกสูบ': 'ลูกสูบ',
  'แหวนลูกสูบ': 'แหวนลูกสูบ',
  'วาล์ว': 'วาล์ว',
  'valve': 'วาล์ว',
  'ซีลโช้ค': 'ซีลโช้คหน้า',
  'น้ำมันเครื่อง': 'น้ำมันเครื่อง',
  'engine oil': 'น้ำมันเครื่อง',
  'ยางนอก': 'ยางนอก',
  'ยางใน': 'ยางใน',
  'ยางมอเตอร์ไซค์': 'ยางนอก',
  'สายคันเร่ง': 'สายคันเร่ง',
  'สวิตช์กุญแจ': 'สวิตช์กุญแจ',
  'ฟิลเลอร์เกจ': 'ฟิลเลอร์เกจ',
  'เม็ดชาม': 'เม็ดชามคลัตช์',
  'ชุดชาม': 'ชุดชามหน้า',
  'ผ้าคลัตช์': 'ผ้าคลัตช์',
  'หลอดไฟ': 'หลอดไฟหน้า',
  'ไดสตาร์ท': 'ไดสตาร์ท',
  'รีเลย์สตาร์ท': 'รีเลย์สตาร์ท',
  'ประเก็น': 'ประเก็นฝาสูบ',
  'หัวฉีด': 'หัวฉีดน้ำมัน',
  'คอยล์': 'คอยล์จุดระเบิด',
  'ซีลข้างข้อ': 'ซีลข้างข้อ',
  'หรีดวาล์ว': 'หรีดวาล์ว',
  'แผ่นหรีด': 'หรีดวาล์ว',
  'ออโต้ลูป': 'น้ำมันออโต้ลูป',
  'ก้านสูบ': 'ก้านสูบ',
};

export const COMMON_BIKE_MODELS = [
  'Wave 110i', 'Wave 125i', 'Wave 100', 'Wave 125', 'Wave 110',
  'Click 125i', 'Click 150i', 'Click 160', 'PCX 150', 'PCX 160', 'PCX 125',
  'NMAX 155', 'Aerox 155', 'Scoopy i', 'Grand Filano', 'Fazzio',
  'Forza 350', 'XMAX 300', 'Dream Super Cub', 'Dream 125', 'MSX 125',
  'Finn', 'Spark 115i', 'Smash 115', 'เวฟ 110i', 'เวฟ 125i', 'คลิก 125i', 'พีซีเอ็กซ์',
  // ชื่อเล่นรถแม่บ้านเก่า (เวฟ100/ดรีม/ฟินน์/สแมช/ปลาวาฬ) — จับโมเดลจากเสียงช่างบ้านนอก
  'เวฟ100', 'เวฟ110', 'ดรีม100', 'ดรีม', 'ฟินน์', 'สแมช', 'สปาร์ค', 'เวฟ125', 'ปลาวาฬ',
  // รถ 2 จังหวะเก่า (Nova/Sonic/JR/Beat/Mate/Akira/Leo)
  'โนวา', 'เทน่า', 'แดช', 'โซนิค', 'บีท', 'JR120', 'เจอาร์', 'เทียร่า', 'เมท', 'ทัช',
  'อากีร่า', 'ลีโอ', 'Nova', 'Tena', 'Sonic', 'JR', 'Beat', 'Mate', 'Touch', 'Akira', 'Stinger', 'Leo', 'Tiara', 'LS125'];

const CONVERSATIONAL_STOPWORDS = [
  'สวัสดี', 'ครับ', 'ค่ะ', 'เด้อ', 'ลูกพี่', 'ช่างบอย', 'น้องซิ่ง', 'ช่าง', 'rcmb', 'racing', 'motorboy',
  'ช่วยดู', 'ช่วยหน่อย', 'อาการ', 'เป็นหยัง', 'สตาร์ทไม่ติด', 'บ่ติด', 'ไฟบ่มา',
  'ลูกค้าชื่อ', 'ลูกค้า', 'คุณ', 'ทะเบียน', 'ราคา', 'จักบาท', 'กี่บาท', 'หน่อย',
  'ด่วน', 'ขอ', 'เช็ค', 'มีเสียงดัง', 'เครื่องสะดุด', 'ควันขาว', 'น้ำมันรั่ว',
  'ฮั่ว', 'กินน้ำมัน', 'วาล์วยัน', 'รอบตก', 'ถามราคา', 'แนะนำหน่อย', 'แนะนำที'];

export const biggoService = {
  /**
   * Intelligently extract ONLY clean motorcycle part name and model from text
   * completely ignoring conversational noise, symptoms, and customer info.
   */
  cleanPartSearchQuery(rawQuery: string): string | null {
    if (!rawQuery) return null;
    const lower = rawQuery.toLowerCase().trim();

    // Reject pure conversational, temporal, or non-part questions immediately
    const isPureConversation = /(?:วันอะไร|วันที่|กี่โมง|เวลา|สวัสดี|สบายดี|กินข้าว|ฝนตก|อากาศ|ชื่ออะไร|เปิดร้าน|ปิดร้าน|ทำอะไร|ช่วยด้วย|ขอบคุณ|เป็นไง|ห้องน้ำ)/i.test(lower);

    // Dictionary first: translate shop slang while keeping model, brand, size, and voltage details.
    const marketSearchQuery = partMarketSearchQuery(rawQuery);

    // Prefer the longest recognized motorcycle term so a specific item is not reduced to a substring.
    const matchedPart = Object.entries(MOTORCYCLE_PART_KEYWORDS)
      .filter(([key]) => lower.includes(key.toLowerCase()))
      .sort((a, b) => b[0].length - a[0].length)[0];
    const standardizedPartName = matchedPart?.[1] || '';

    // Check if query contains an OEM or standard motorcycle part number pattern (e.g. 06455-KWB-601, B65-E7641-00, CPR8EA-9, JT-W110I-428)
    const partNoCandidate = rawQuery.match(/\b([A-Z0-9]{3,8}-[A-Z0-9]{3,8}(?:-[A-Z0-9]{2,4})?)\b/i);
    // A numeric range such as 6200-6304 is a bearing size, not an OEM part number.
    const partNoMatch = partNoCandidate && /[A-Z]/i.test(partNoCandidate[1]) && /\d/.test(partNoCandidate[1])
      ? partNoCandidate
      : null;
    const plugMatch = rawQuery.match(/\b(CPR[6-9]E[A-Z0-9\-]*(?:-\d+)?|CR[6-9]E[A-Z0-9\-]*(?:-\d+)?|C[6-7]HSA|D8EA|BP[5-8]ES)\b/i);

    // If it's a general question and has NO genuine part keyword or part number, reject 100%
    if (!standardizedPartName && !marketSearchQuery && !partNoMatch && !plugMatch) {
      // Check if it exactly matches any item in the popular catalog
      for (const item of POPULAR_PARTS_CATALOG) {
        if (lower.includes(item.name.toLowerCase()) || (item.partNo && lower.includes(item.partNo.toLowerCase()))) {
          return item.name;
        }
      }
      return null;
    }

    // If pure conversation phrase was present and only matched a coincidental substring without explicit part-seeking intent, reject
    if (isPureConversation
      && !/(?:ราคา|อะไหล่|หาของ|สั่งซื้อ|เบิก|ซื้อ|ขอราคา|เช็ค)/i.test(lower)
      && !marketSearchQuery) {
      return null;
    }

    // Exact OEM/plug codes outrank category translations; otherwise use the translated market term.
    if (partNoMatch) return partNoMatch[1].toUpperCase();
    if (plugMatch) return plugMatch[1].toUpperCase();
    if (marketSearchQuery) return marketSearchQuery;

    // Check if motorcycle model is mentioned
    let matchedModel = '';
    for (const model of COMMON_BIKE_MODELS) {
      if (lower.includes(model.toLowerCase())) {
        matchedModel = model;
        break;
      }
    }

    // Build strictly clean search term: "[Part Name] [Model]"
    if (standardizedPartName && matchedModel) {
      return `${standardizedPartName} ${matchedModel}`;
    }
    
    if (standardizedPartName) return standardizedPartName;

    return null;
  },

  /**
   * ค้นหาอะไหล่ในคลังร้าน (Dexie IndexedDB via db.ts) ก่อนเป็นอันดับแรก
   * ได้ราคาขายจริงของร้าน + รู้ว่ามีของพร้อมเบิกทันที ไม่ต้องสั่งข้างนอก
   */
  async searchShopInventory(query: string): Promise<BigGoPart[]> {
    try {
      if (!db) return [];
      const q = query.toLowerCase().trim();
      const keywords = q.split(/\s+/).filter((w) => w.length >= 2);
      if (keywords.length === 0) return [];
      const items = await db.inventory.toArray();
      const matched = items
        .filter((item) => {
          if (!item) return false;
          const hay = `${item.name || ''} ${item.partNo || ''} ${item.category || ''}`.toLowerCase();
          return keywords.every((w) => hay.includes(w));
        })
        .slice(0, 6);
      return matched.map((item) => ({
        id: `inv-${item.id}`,
        name: item.name,
        partNo: item.partNo,
        compatibleModels: [item.category || 'คลังร้านบอย อะไหล่ยนต์'],
        price: item.sellPrice,
        servicePrice: item.servicePrice,
        inventoryId: item.id,
        merchant: `คลังร้าน (เหลือ ${item.stock} ชิ้น)`,
        rating: 5.0,
            affiliateUrl: `https://biggo.co.th/s?q=${encodeURIComponent(item.name)}`,
        inStock: item.stock > 0,
        category: item.category,
        tags: [item.name, item.partNo],
      }));
    } catch {
      // DB ไม่พร้อม (เช่น SSR) — ข้ามไปใช้ catalog ตามปกติ
      return [];
    }
  },

  /**
   * Search BigGo Thailand for parts strictly using clean part names
   */
  async searchParts(query: string): Promise<BigGoPart[]> {
    if (!query) return [];

    // Clean and validate query first — MUST be a genuine motorcycle part or part number
    const cleanQuery = this.cleanPartSearchQuery(query);
    if (!cleanQuery || cleanQuery.length < 2) return [];

    // Check if query is still noisy (e.g. entire sentence)
    if (cleanQuery.length > 40 && CONVERSATIONAL_STOPWORDS.some(s => cleanQuery.toLowerCase().includes(s))) {
      return [];
    }

    const q = cleanQuery.toLowerCase().trim();

    try {
      // First try backend API proxy if available
      const res = await fetch(apiUrl(`/api/parts/biggo?q=${encodeURIComponent(cleanQuery)}`));
      if (res.ok) {
        const raw = await res.json();
        // เซิร์ฟเวอร์ตอบ { configured, query, items[] } (รูปเก่าที่เป็น [] ตรง ๆ ก็ยังรับได้)
        const data = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
        if (data.length > 0) {
          // เก็บ 3 ร้านถูกสุดลงแคช (fire-and-forget)
          void this.cacheOnlineResults(cleanQuery, data);
          return data;
        }
      }
    } catch (e) {
      // fallback to shop inventory, then client-side catalog search
    }

    // 0. คลังร้านก่อน (db.ts -> inventory) — ราคาจริง + มีของพร้อมเบิก
    try {
      const shopHits = await this.searchShopInventory(cleanQuery);
      if (shopHits.length > 0) {
        return shopHits;
      }
    } catch {
      // fall through to catalog
    }

    // Client-side fuzzy search matching against catalog using fuse.js
    const fuse = new Fuse(POPULAR_PARTS_CATALOG, {
      keys: ['name', 'partNo', 'compatibleModels', 'tags', 'category'],
      threshold: 0.35, // Adjust for fuzziness
      ignoreLocation: true,
      minMatchCharLength: 2,
    });

    const searchResults = fuse.search(q);
    
    if (searchResults.length > 0) {
      return searchResults.map(result => result.item);
    }

    // Check if at least one genuine part keyword or part number matches
    const hasPartKeyword = Object.keys(MOTORCYCLE_PART_KEYWORDS).some(k => q.includes(k.toLowerCase()));
    const isPartNumber = /^[A-Z0-9]{3,8}-[A-Z0-9]{3,8}/i.test(q) || /^(CPR|CR|BP|C7HSA|D8EA)/i.test(q);

    if (!hasPartKeyword && !isPartNumber) {
      // Strictly reject fake non-part queries
      return [];
    }

    // Generate dynamic BigGo direct link card with CLEAN part name
    const dynamicPart: BigGoPart = {
      id: `bg-dyn-${Date.now()}`,
      name: `อะไหล่ตรงรุ่น: ${cleanQuery} (แท้ศูนย์/เทียบแท้)`,
      compatibleModels: [cleanQuery],
      price: null,
      originalPrice: null,
      merchant: 'BigGo TH (ค้นหาราคาต่ำสุด Shopee / Lazada)',
      rating: 4.9,
        affiliateUrl: `https://biggo.co.th/s?q=${encodeURIComponent(cleanQuery)}`,
      inStock: true,
    };

    return [dynamicPart];
  },

  /**
   * Get direct BigGo Thailand search URL
   */
  getSearchUrl(query: string): string {
    const clean = this.cleanPartSearchQuery(query) || query;
    return `https://biggo.co.th/s?q=${encodeURIComponent(clean)}`;
  },

  /**
   * เก็บ 3 ร้านถูกสุดลง onlineCache (Dexie) — เรียกแบบ fire-and-forget หลังค้นเจอ
   */
  async cacheOnlineResults(query: string, results: BigGoPart[]): Promise<void> {
    try {
      if (!db || !query || results.length === 0) return;
      const priced = results
        .filter((r) => typeof r.price === 'number' && (r.price as number) > 0)
        .sort((a, b) => (a.price as number) - (b.price as number))
        .slice(0, 3);
      if (priced.length === 0) return;
      await db.onlineCache.put({
        query: query.toLowerCase().trim(),
        results: priced.map((r) => ({
          name: r.name,
          price: r.price as number,
          merchant: r.merchant,
          affiliateUrl: r.affiliateUrl,
        })),
        cheapestPrice: priced[0].price as number,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // แคชล้มเหลวไม่ควรพัง flow หลัก
    }
  },

  /**
   * ดึงราคาออนไลน์ที่แคชไว้ (อายุไม่เกิน maxAgeH ชั่วโมง, ค่าเริ่มต้น 24 ชม.)
   */
  async getCachedOnlinePrices(
    query: string,
    maxAgeH = 24,
  ): Promise<{ results: Array<{ name: string; price: number; merchant: string; affiliateUrl: string }>; cheapestPrice: number } | null> {
    try {
      if (!db || !query) return null;
      const row = await db.onlineCache.get(query.toLowerCase().trim());
      if (!row) return null;
      const ageH = (Date.now() - new Date(row.updatedAt).getTime()) / 3_600_000;
      if (ageH > maxAgeH) return null;
      return { results: row.results, cheapestPrice: row.cheapestPrice };
    } catch {
      return null;
    }
  },

  // ------------------------------------------------------------------
  // BigGo Open API (ใบรับรองทางการของร้าน) — ค้นหาด้วยรูปถ่าย + สถานะใบรับรอง
  // secret อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น; ฝั่งนี้เรียกผ่าน /api/parts/biggo/* ของร้านเอง
  // ------------------------------------------------------------------

  /** สถานะใบรับรอง + แคตตาล็อกในเครื่อง (เซิร์ฟเวอร์ตอบ { configured, query, items }) — แคช 5 นาที */
  async getMarketStatus(query = ''): Promise<{ configured: boolean; items: BigGoPart[] }> {
    const cacheKey = query.toLowerCase().trim();
    const hit = marketStatusCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.data;
    let out = { configured: false, items: [] as BigGoPart[] };
    try {
      const res = await fetch(apiUrl(`/api/parts/biggo?q=${encodeURIComponent(cacheKey)}`));
      if (res.ok) {
        const raw = await res.json();
        out = {
          configured: Boolean(raw?.configured),
          items: Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [],
        };
      }
    } catch {
      // เครือข่ายล่ม → ตอบค่าปลอดภัย ไม่เดาว่าตั้งใบรับรองแล้ว
    }
    marketStatusCache.set(cacheKey, { at: Date.now(), data: out });
    return out;
  },

  /**
   * ค้นราคาตลาดจากรูปถ่ายอะไหล่ (ถ่ายใบไหน เจอของจริงใบนั้น: รูป+ราคา+ร้าน)
   * ส่งรูปเป็น base64 ไปให้เซิร์ฟเวอร์ร้าน ซึ่งถือใบรับรอง BigGo เรียก API ทางการต่อ
   */
  async searchMarketByImage(
    base64Image: string,
    opts: { mime?: string; limit?: number } = {},
  ): Promise<{ ok: true; items: BigGoMarketPart[] } | { ok: false; reason: string; message: string }> {
    try {
      const res = await fetch(apiUrl('/api/parts/biggo/search'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64Image, mime: opts.mime || 'image/jpeg', limit: opts.limit || 24 }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        return {
          ok: false,
          reason: String(body?.reason || 'upstream'),
          message: String(body?.message || `ค้น BigGo ไม่ได้ (HTTP ${res.status})`),
        };
      }
      const items = Array.isArray(body.items) ? body.items : [];
      return { ok: true, items };
    } catch (err) {
      return { ok: false, reason: 'network', message: `ต่อเซิร์ฟเวอร์ร้านไม่ได้: ${String(err)}` };
    }
  },

  /**
   * ค้นราคาตลาดจากรูปที่แนบในแชท → จัดเป็น "กลุ่มตัวเลือก" (อะไหล่ 1 รายการ = ไม่เกิน 4 ร้าน)
   *
   * นี่คือทางเข้าของฟีเจอร์ "แสดงภาพอะไหล่จาก BigGo ในแชท" (มติลูกพี่ 2026-11-30):
   * ช่างถ่ายรูปลูกค้า/รูปอะไหล่ส่งเข้าแชท แล้วระบบเอารูปนั้นไปค้นร้านที่ขายของหน้าตาเดียวกัน
   * พร้อมรูป+ราคาจริงมาให้กดเลือกเข้าบิลทีละรายการ — ไม่ต้องเปิดเว็บเทียบราคาเอง
   *
   * กติกาความซื่อตรง: ใช้ไม่ได้เมื่อไหร่บอกเหตุผลตรง ๆ ผ่าน `note` (ห้ามเงียบหายไปเฉย ๆ
   * และห้ามเดาว่าร้านตั้งใบรับรอง BigGo ไว้แล้ว)
   */
  async searchMarketGroupsFromImage(
    imageDataUrl: string,
    opts: { limit?: number; timeoutMs?: number } = {},
  ): Promise<{ groups: BigGoPartOfferGroup[]; note?: string }> {
    const parsed = dataUrlToBase64(imageDataUrl);
    if (!parsed) return { groups: [] }; // ไม่ใช่รูป (เช่น data URL เพี้ยน) — ไม่ต้องฟ้องอะไรให้รกแชท

    let configured = false;
    try {
      const status = await this.getMarketStatus();
      configured = Boolean(status?.configured);
    } catch {
      configured = false;
    }
    if (!configured) {
      return {
        groups: [],
        note:
          'ค้นราคาตลาดจากรูปยังไม่ได้: ร้านยังไม่ได้ตั้งใบรับรอง BigGo Open API บนเซิร์ฟเวอร์ ' +
          '(ตั้งค่า → การเชื่อมต่อ → BigGo หรือรัน npm run cf:secret:biggo) — ตอนนี้ยังใช้ราคาจากคลังร้านและแคตตาล็อกในเครื่องได้เหมือนเดิม',
      };
    }

    const timeoutMs = opts.timeoutMs ?? 15000;
    let res:
      | { ok: true; items: BigGoMarketPart[] }
      | { ok: false; reason: string; message: string };
    try {
      // กันแชทค้าง: ถ้า BigGo/เน็ตร้านช้าเกินกำหนด ให้ตอบแชทไปตามปกติก่อน (รูปค่อยค้นใหม่ได้)
      res = await Promise.race([
        this.searchMarketByImage(parsed.base64, { mime: parsed.mime, limit: opts.limit ?? 24 }),
        new Promise<{ ok: false; reason: string; message: string }>((resolve) =>
          setTimeout(() => resolve({ ok: false, reason: 'timeout', message: `ค้นรูปเกิน ${Math.round(timeoutMs / 1000)} วินาที` }), timeoutMs),
        ),
      ]);
    } catch (err) {
      return { groups: [], note: `ค้นรูปผ่าน BigGo ไม่ได้: ${String(err)}` };
    }

    // tsconfig ของร้านปิด strictNullChecks → narrowing ด้วย truthiness ไม่ทำงาน
    // จึงเช็ก res.ok === false แล้ว cast เอง (ผลลัพธ์เหมือนกัน แต่อ่านง่ายและไม่พังตอนคอมไพล์)
    if (res.ok === false) {
      const failed = res as { ok: false; reason: string; message: string };
      const hint =
        failed.reason === 'not_configured'
          ? 'เซิร์ฟเวอร์ยังไม่มีใบรับรอง BigGo (รัน npm run cf:secret:biggo แล้ว deploy ใหม่)'
          : failed.reason === 'bad_image' || failed.reason === 'too_large'
            ? 'รูปใหญ่หรืออ่านไม่ได้ — ลองถ่ายใหม่ให้เห็นอะไหล่เต็มเฟรม'
            : failed.reason === 'timeout'
              ? 'เน็ตร้านหรือ BigGo ตอบช้า — ค้นใหม่ได้จากคลังภาพช่าง'
              : '';
      return { groups: [], note: `ค้นรูปผ่าน BigGo ไม่ได้: ${failed.message}${hint ? ` (${hint})` : ''}` };
    }

    const found = (res as { ok: true; items: BigGoMarketPart[] }).items;
    const cards = this.marketPartsToCards(Array.isArray(found) ? found : []);
    if (cards.length === 0) {
      return {
        groups: [],
        note: 'BigGo ไม่เจอร้านที่ขายอะไหล่หน้าตาแบบในรูป — ลองถ่ายให้เห็นตัวอะไหล่หรือเบอร์ชัด ๆ อีกครั้ง',
      };
    }
    const group = buildOfferGroup({
      id: `grp-image-${Date.now()}`,
      label: 'อะไหล่จากรูปที่ถ่าย',
      query: 'image:chat-attachment',
      parts: cards,
    });
    return { groups: group ? [group] : [] };
  },

  /** แปลงผลค้นจากรูป → การ์ด BigGoPart รูปแบบเดิมของแอป (แชท/บิลใช้ต่อได้ทันที) */
  marketPartsToCards(items: BigGoMarketPart[]): BigGoPart[] {
    return items.map((m, i) => ({
      id: `bg-mkt-${m.index || m.provider}-${m.id || i}`,
      name: m.title,
      compatibleModels: [m.store],
      price: m.price,
      originalPrice: m.originalPrice !== m.price ? m.originalPrice : null,
      merchant: m.store,
      rating: undefined,
      imageUrl: m.image,
      affiliateUrl: m.url,
      inStock: !m.isOffline,
      tags: m.discounts,
      category: 'ราคาตลาด (BigGo Open API)',
    }));
  },
};

// ------------------------------------------------------------------
// ตัวช่วยฝั่งเบราว์เซอร์: ย่อรูปถ่ายจากกล้อง/แกลเลอรี → JPEG base64 ไม่เกิน ~2 MB
// (เซิร์ฟเวอร์จำกัด 2 MB ต่อคำค้น — ย่อฝั่งนี้ก่อนส่ง ประหยัดทั้งเน็ตและโควตา)
// ------------------------------------------------------------------
export const MARKET_STATUS_CACHE_TTL_MS = 5 * 60_000;
const marketStatusCache = new Map<string, { at: number; data: { configured: boolean; items: BigGoPart[] } }>();

/** ผลค้นราคาตลาด 1 รายการ (ปรับเป็นภาษากลางจาก struct ของ BigGo แล้ว) */
export interface BigGoMarketPart {
  provider: string;
  id: string;
  index: string;
  title: string;
  price: number;
  originalPrice: number;
  currency: string;
  symbol: string;
  image: string;
  store: string;
  location: string;
  url: string;
  historyId: string;
  discounts: string[];
  isAd: boolean;
  isOffline: boolean;
}

/** File/Blob → JPEG base64 (ไม่มี data: prefix) ย่อด้านยาวสุดไม่เกิน maxDim px */
export async function fileToCompressedBase64(file: File | Blob, maxDim = 1024): Promise<{ base64: string; mime: string }> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    // เบราว์เซอร์ไม่มี createImageBitmap → อ่านดิบแล้วส่งไปเลย (เซิร์ฟเวอร์มีด่าน 2 MB กันอยู่)
    const buf = await file.arrayBuffer();
    let bin = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { base64: btoa(bin), mime: file.type || 'image/jpeg' };
  }
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { base64: '', mime: 'image/jpeg' };
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  return { base64: dataUrl.split(',')[1] || '', mime: 'image/jpeg' };
}
