/**
 * Marketplace search vocabulary for shop parts.
 *
 * This is a query translator only: a translated term is not proof of fitment,
 * stock, or an exact OEM match. Keep model/year/size/voltage/part-number details
 * from the caller, and let the mechanic confirm compatibility from the listing.
 */
import { SHOP_PRICE_LIST, type ShopPriceEntry } from '../services/shopPriceList';
import { lookupPartTerm, searchTermsForPart } from './partsKnowledge';

export interface PartSearchDictionaryEntry {
  id: string;
  /** Search phrase preferred for Thai marketplace listings. */
  primary: string;
  /** Common shop slang, misspellings, English trade terms, and seed names. */
  aliases: readonly string[];
  /** Alternate wording for retry/manual links; never used to claim a product was found. */
  alternatives?: readonly string[];
}

/** Long/specific aliases win over broad aliases (e.g. e-bike battery before battery). */
export const PART_SEARCH_DICTIONARY: readonly PartSearchDictionaryEntry[] = [
  { id: 'timing-chain', primary: 'โซ่ราวลิ้น timing chain', aliases: ['โซ่ราวลิ้น', 'โซ่ไทม์มิ่ง', 'โซ่แคม', 'timing chain', 'chain cam'] },
  { id: 'motorcycle-chain-set', primary: 'ชุดโซ่สเตอร์มอเตอร์ไซค์', aliases: ['ชุดโซ่สเตอร์', 'โซ่สเตอร์', 'โซ่ขับ', 'drive chain'], alternatives: ['motorcycle chain and sprocket kit'] },
  { id: 'motorcycle-chain-basic', primary: 'โซ่มอเตอร์ไซค์ แบบธรรมดา', aliases: ['โซ่ธรรมดา'] },
  { id: 'motorcycle-chain-premium', primary: 'โซ่มอเตอร์ไซค์ อย่างดี', aliases: ['โซ่อย่างดี'] },
  { id: 'bicycle-chain', primary: 'โซ่จักรยาน bicycle chain', aliases: ['โซ่จักรยาน', 'bicycle chain'] },
  { id: 'front-sprocket-basic', primary: 'สเตอร์หน้ามอเตอร์ไซค์ แบบธรรมดา front sprocket', aliases: ['สเตอร์หน้าธรรมดา'] },
  { id: 'front-sprocket-premium', primary: 'สเตอร์หน้ามอเตอร์ไซค์ อย่างดี front sprocket', aliases: ['สเตอร์หน้าอย่างดี'] },
  { id: 'front-sprocket', primary: 'สเตอร์หน้ามอเตอร์ไซค์ front sprocket', aliases: ['สเตอร์หน้า', 'front sprocket'] },
  { id: 'rear-sprocket-basic', primary: 'สเตอร์หลังมอเตอร์ไซค์ แบบธรรมดา rear sprocket', aliases: ['สเตอร์หลังธรรมดา'] },
  { id: 'rear-sprocket-premium', primary: 'สเตอร์หลังมอเตอร์ไซค์ อย่างดี rear sprocket', aliases: ['สเตอร์หลังอย่างดี'] },
  { id: 'rear-sprocket', primary: 'สเตอร์หลังมอเตอร์ไซค์ rear sprocket', aliases: ['สเตอร์หลัง', 'rear sprocket'] },
  { id: 'spark-plug', primary: 'หัวเทียน spark plug', aliases: ['หัวเทียน', 'หัวเตียน', 'spark plug'] },
  { id: 'motorcycle-brake-pad', primary: 'ผ้าเบรกมอเตอร์ไซค์ brake pad', aliases: ['ผ้าเบรกดรัมเล็ก', 'ผ้าเบรกดรัมใหญ่', 'ผ้าเบรก (ดั้ม) เล็ก', 'ผ้าเบรก (ดั้ม) ใหญ่', 'ผ้าเบรกหน้า', 'ผ้าเบรกหลัง', 'ผ้าเบรกมอเตอร์ไซค์', 'brake pad'] },
  { id: 'bicycle-brake-pad', primary: 'ผ้าเบรกจักรยาน bicycle brake pad', aliases: ['ผ้าเบรกจักรยาน', 'ผ้าเบรคจักรยาน', 'bicycle brake pad'] },
  { id: 'ebike-brake-pad', primary: 'ผ้าเบรกจักรยานไฟฟ้า e-bike brake pad', aliases: ['ผ้าเบรกอีไบค์', 'ผ้าเบรคอีไบค์', 'e-bike brake pad'] },
  { id: 'two-stroke-oil', primary: 'น้ำมันออโต้ลูป 2T', aliases: ['น้ำมันเครื่อง 2T', 'น้ำมัน 2T', 'น้ำมัน2T', 'ออโต้ลูป', '2t oil'], alternatives: ['motorcycle 2-stroke oil'] },
  { id: 'engine-oil', primary: 'น้ำมันเครื่องมอเตอร์ไซค์ 4T', aliases: ['น้ำมันเครื่อง', 'engine oil', 'motorcycle engine oil'] },
  { id: 'final-drive-oil', primary: 'น้ำมันเฟืองท้าย น้ำมันเกียร์มอเตอร์ไซค์', aliases: ['น้ำมันเฟืองท้าย', 'น้ำมันเกียร์', 'final drive oil', 'gear oil'], alternatives: ['scooter final drive oil'] },
  { id: 'coolant', primary: 'น้ำยาหล่อเย็น น้ำยาหม้อน้ำมอเตอร์ไซค์', aliases: ['น้ำยาหม้อน้ำ', 'น้ำยาหล่อเย็น', 'coolant', 'motorcycle coolant'] },
  { id: 'brake-fluid', primary: 'น้ำมันเบรก DOT4 มอเตอร์ไซค์', aliases: ['น้ำมันเบรก', 'น้ำเบรก', 'เบรกเฉย', 'brake fluid', 'dot 4', 'dot4'] },
  { id: 'brake-cable-front-rear', primary: 'สายเบรกมอเตอร์ไซค์ brake cable หน้า หลัง', aliases: ['ด้ายเบรกหน้า/หลัก', 'ด้ายเบรกหน้า/หลัง', 'สายเบรกหน้า/หลัง'] },
  { id: 'brake-cable', primary: 'สายเบรกมอเตอร์ไซค์ brake cable', aliases: ['สายเบรก', 'ด้ายเบรก', 'brake cable'] },
  { id: 'turn-signal-bulb', primary: 'หลอดไฟเลี้ยว ไฟท้ายมอเตอร์ไซค์', aliases: ['หลอดไฟเลี้ยว', 'หลอดไฟเลี้ยย', 'ไฟเลี้ยว', 'ไฟท้าย', 'ไฟหลัง', 'turn signal bulb', 'tail light bulb'] },
  { id: 'headlight-assembly', primary: 'ชุดไฟหน้า โคมไฟหน้ามอเตอร์ไซค์', aliases: ['แผงไฟหน้า', 'ฮีดไลท์', 'headlight assembly', 'headlamp assembly'] },
  { id: 'headlight-bulb', primary: 'หลอดไฟหน้ามอเตอร์ไซค์ headlight bulb', aliases: ['หลอดไฟหน้า', 'headlight bulb'] },
  { id: 'motorcycle-mirror-film', primary: 'ฟิล์มกันฝ้ากันน้ำติดกระจกมองข้างมอเตอร์ไซค์ motorcycle anti-fog mirror film', aliases: ['ฟิล์มกระจกมอเตอร์ไซค์', 'ฟิล์มกระจก', 'ฟิล์มมอเตอร์ไซค์ mirror film'], alternatives: ['motorcycle mirror rain film', 'anti fog mirror film motorcycle'] },
  { id: 'motorcycle-battery', primary: 'แบตเตอรี่มอเตอร์ไซค์ motorcycle battery', aliases: ['แบตเตอรี่มอเตอร์ไซค์', 'แบตมอเตอร์ไซค์'] },
  { id: 'motorcycle-outer-tire', primary: 'ยางนอกมอเตอร์ไซค์ motorcycle tire', aliases: ['ยางนอกขอบ', 'ยางนอกมอเตอร์ไซค์', 'ยางนอก', 'motorcycle tire', 'motorbike tire', 'motorcycle tyre', 'motorbike tyre'] },
  { id: 'motorcycle-inner-tube', primary: 'ยางในมอเตอร์ไซค์ motorcycle inner tube', aliases: ['ยางในขอบ', 'ยางในมอเตอร์ไซค์', 'ยางใน', 'motorcycle inner tube', 'motorbike inner tube', 'motorcycle tube', 'motorbike tube', 'inner tube motorcycle', 'tube motorcycle'] },
  { id: 'ebike-inner-tube', primary: 'ยางในจักรยานไฟฟ้า e-bike inner tube', aliases: ['ยางในอีไบค์', 'ยางในจักรยานไฟฟ้า', 'ยางใน e-bike', 'ยางใน', 'e-bike inner tube', 'electric bike inner tube', 'electric bicycle inner tube', 'e-bike tube', 'electric bike tube', 'electric bicycle tube', 'inner tube ebike', 'tube ebike'] },
  { id: 'ebike-tire', primary: 'ยางนอกจักรยานไฟฟ้า e-bike tire', aliases: ['ยางนอกอีไบค์', 'ยางนอก e-bike', 'ยางนอกจักรยานไฟฟ้า', 'ยางนอก', 'ยางจักรยานไฟฟ้า', 'e-bike tire', 'electric bike tire', 'electric bicycle tire'] },
  { id: 'clutch-set', primary: 'ชุดคลัตช์มอเตอร์ไซค์ clutch set', aliases: ['คลัชจับ', 'คลัตช์', 'คลัช', 'clutch set', 'clutch assembly'] },
  { id: 'fuse', primary: 'ฟิวส์มอเตอร์ไซค์ fuse', aliases: ['สายฟูเซอร์', 'ฟูเซอร์', 'ฟิวส์', 'fuse'] },
  { id: 'air-filter', primary: 'ไส้กรองอากาศมอเตอร์ไซค์ air filter', aliases: ['กรองอากาศ', 'ไส้กรองอากาศ', 'air filter'] },
  { id: 'carburetor', primary: 'คาร์บูเรเตอร์มอเตอร์ไซค์ carburetor', aliases: ['ชุดคาร์บู', 'คาร์บู', 'carburetor', 'carburettor'] },
  { id: 'ebike-ignition-switch', primary: 'กุญแจสวิตช์จักรยานไฟฟ้า e-bike ignition switch', aliases: ['กุญแจสวิตช์เปิด-ปิด', 'กุญแจสวิตช์จักรยานไฟฟ้า', 'กุญแจสวิตช์ e-bike'] },
  { id: 'ignition-switch', primary: 'สวิตช์กุญแจมอเตอร์ไซค์ ignition switch', aliases: ['คีย์มอเตอร์ไซค์', 'คีย์รถ', 'กุญแจสวิตช์', 'สวิตช์กุญแจ', 'ignition switch'] },
  { id: 'motorcycle-battery-lithium', primary: 'แบตเตอรี่ลิเธียม e-bike', aliases: ['แบตเตอรี่ลิเธียม', 'แบตลิเธียม', 'lithium battery', 'lithium-ion battery'] },
  { id: 'motorcycle-battery-lead-acid', primary: 'แบตเตอรี่ตะกั่ว จักรยานไฟฟ้า', aliases: ['แบตเตอรี่ตะกั่ว', 'แบตตะกั่ว', 'lead acid battery', 'lead-acid battery'] },
  { id: 'bicycle-inner-tube', primary: 'ยางในจักรยาน bicycle inner tube', aliases: ['ยางในจักรยาน', 'จักรยานยางใน', 'ยางใน', 'bicycle inner tube', 'inner tube bicycle', 'bike inner tube', 'bicycle tube', 'bike tube', 'tube bicycle'] },
  { id: 'bicycle-outer-tire', primary: 'ยางนอกจักรยาน bicycle tire', aliases: ['ยางนอกจักรยาน', 'จักรยานยางนอก', 'ยางนอก', 'bicycle tire', 'bike tire', 'bicycle tyre', 'bike tyre'] },
  { id: 'bicycle-gear-cable', primary: 'สายเกียร์จักรยาน bicycle gear cable', aliases: ['สายเกียร์จักรยาน', 'สายเกียร์', 'bicycle gear cable', 'shift cable bicycle'] },
  { id: 'bicycle-spoke', primary: 'ซี่ลวดจักรยาน bicycle spokes', aliases: ['ซี่ลวดจักรยาน', 'ซี่ลวด', 'bicycle spokes', 'spokes bicycle'] },
  { id: 'bicycle-saddle', primary: 'เบาะจักรยาน bicycle saddle', aliases: ['เบาะจักรยาน', 'เบาะปั่น', 'bicycle saddle', 'bike saddle'] },
  { id: 'bicycle-pedals', primary: 'บันไดจักรยาน bicycle pedals', aliases: ['แป้นถีบ', 'บันไดจักรยาน', 'จักรยานแป้นถีบ', 'bicycle pedals', 'bike pedals'] },
  { id: 'disc-rotor', primary: 'จานดิสก์เบรก disc rotor', aliases: ['ดิสก์เบรก', 'จานดิสก์', 'disc rotor', 'disc brake rotor'] },
  { id: 'wheel-bearing', primary: 'ลูกปืนล้อ wheel bearing', aliases: ['ลูกปืนล้อ', 'แบริ่งล้อ', 'เซร์นิมล้อ', 'bearing wheel', 'wheel bearing'] },
  { id: 'bicycle-chainring', primary: 'จานหน้า chainring จักรยาน', aliases: ['chainring', 'คัทเปล', 'สายช่วง'], alternatives: ['bicycle chainring'] },
  { id: 'bicycle-cog', primary: 'เฟืองหลังจักรยาน cog freewheel', aliases: ['cog', 'มาวอน', 'เชื่อก', 'bicycle cog', 'freewheel bicycle'] },
  { id: 'bicycle-chain-lube', primary: 'น้ำมันหล่อลื่นโซ่จักรยาน chain lube', aliases: ['chain lube', 'น้ำมันโซ่จักรยาน', 'สายโซ่/เทป'] },
  { id: 'bicycle-fender', primary: 'บังโคลนจักรยาน bicycle fender', aliases: ['fender', 'ฟีเซอร์', 'บังโคลนจักรยาน', 'mudguard bicycle'] },
  { id: 'bicycle-steerer', primary: 'แกนคอจักรยาน steerer tube', aliases: ['steerer', 'หัวขจร', 'โฟล์ด', 'steerer tube'] },
  { id: 'bicycle-derailleur', primary: 'ตีนผีจักรยาน rear derailleur', aliases: ['derailleur', 'verailleur', 'ดู๊กซ์เซอร์', 'ตีนผี', 'rear derailleur'] },
  { id: 'tire-lever', primary: 'ที่งัดยาง tire lever จักรยาน', aliases: ['tire lever', 'bicycle tire lever', 'bike tire lever', 'หนีฟัน', 'เครื่องมือแทงยาง', 'ที่งัดยาง'] },
  { id: 'ebike-tire-lever', primary: 'ที่งัดยาง tire lever จักรยานไฟฟ้า e-bike', aliases: ['กระแสยางอีไบค์', 'ที่งัดยางอีไบค์', 'ebike tire lever', 'electric bike tire lever', 'electric bicycle tire lever'] },
  { id: 'bicycle-led-light', primary: 'ไฟจักรยาน LED bicycle light', aliases: ['ไฟจักรยาน led', 'ไฟจักรยาน', 'bicycle led light', 'bike light', 'led'], alternatives: ['ไฟ LED จักรยาน'] },
  { id: 'front-hub-motor', primary: 'มอเตอร์ฮับล้อหน้าจักรยานไฟฟ้า front hub motor', aliases: ['มอเตอร์หน้า 250w', 'มอเตอร์หน้า', 'hub front', 'front hub motor'] },
  { id: 'hub-motor', primary: 'มอเตอร์ฮับจักรยานไฟฟ้า hub motor', aliases: ['มอเตอร์ฮับล้อหลัง', 'มอเตอร์ฮับ', 'hub motor', 'rear hub motor'] },
  { id: 'ebike-controller', primary: 'กล่องคอนโทรลเลอร์จักรยานไฟฟ้า e-bike controller', aliases: ['กล่องคอนโทรลเลอร์', 'คอนโทรลเลอร์', 'controller', 'e-bike controller'] },
  { id: 'ebike-charger', primary: 'ที่ชาร์จแบตเตอรี่จักรยานไฟฟ้า e-bike charger', aliases: ['ที่ชาร์จแบตเตอรี่', 'ที่ชาร์จแบต', 'charger e-bike', 'e-bike charger'] },
  { id: 'ebike-charger-adapter', primary: 'อะแดปเตอร์สายชาร์จจักรยานไฟฟ้า e-bike charger adapter', aliases: ['อะแดปเตอร์สายชาร์จ', 'อะแดปเตอร์', 'สายชาร์จมากซ์', 'charger adapter e-bike'] },
  { id: 'ebike-throttle', primary: 'มือเร่งคันเร่งจักรยานไฟฟ้า e-bike throttle', aliases: ['มือเร่ง', 'คันเร่งอีไบค์', 'คันเร่งจักรยานไฟฟ้า', 'e-bike throttle', 'throttle ebike'] },
  { id: 'ebike-display', primary: 'จอแสดงผลมิเตอร์จักรยานไฟฟ้า e-bike display', aliases: ['จอแสดงผล', 'จอมิเตอร์ดิจิทัล', 'มิเตอร์จักรยานไฟฟ้า', 'มิเตอร์', 'e-bike display', 'ebike display'] },
  { id: 'ebike-light-switch', primary: 'สวิตช์ไฟหน้าไฟหลังจักรยานไฟฟ้า e-bike light switch', aliases: ['สวิตช์ไฟหน้า/หลัง', 'ปุ่มเปิด/ปิดไฟไกล', 'e-bike light switch'] },
  { id: 'ebike-charging-port', primary: 'พอร์ตชาร์จจักรยานไฟฟ้า charging port e-bike', aliases: ['พอร์ตชาร์จ', 'ที่เสียบชาร์จ', 'charging port ebike', 'e-bike charging port'] },
  { id: 'ebike-speed-sensor', primary: 'เซนเซอร์ความเร็วจักรยานไฟฟ้า e-bike speed sensor', aliases: ['เซนเซอร์ความเร็ว', 'speed sensor ebike', 'e-bike speed sensor'] },
  { id: 'ebike-kickstand', primary: 'ขาตั้งจักรยานไฟฟ้า e-bike kickstand', aliases: ['มิจาน/โคมป์ยึ๊ก', 'kickstand ebike', 'e-bike kickstand', 'kickstand'] },
  { id: 'ebike-speed-magnet', primary: 'แม่เหล็กเซนเซอร์ความเร็วจักรยานไฟฟ้า', aliases: ['แม่เหล็กเซนเซอร์มาวอน', 'แม่เหล็กเซนเซอร์', 'speed sensor magnet', 'sensor magnet ebike'] },
  { id: 'ebike-brake-cutoff', primary: 'สวิตช์ตัดไฟเบรกจักรยานไฟฟ้า e-bike brake lever cut-off switch', aliases: ['สวิตช์ตัดไฟเบรก', 'เบรกตัดไฟ', 'brake cut-off', 'brake cutoff switch'], alternatives: ['electric bicycle brake cut-off sensor', 'e-bike power-off brake sensor'] },
  { id: 'ebike-hall-sensor', primary: 'ฮอลล์เซนเซอร์มอเตอร์จักรยานไฟฟ้า hall sensor', aliases: ['ฮอลล์เซนเซอร์มอเตอร์', 'ฮอลล์เซนเซอร์', 'hall sensor', 'hall sensor ebike'] },
  { id: 'ebike-main-fuse', primary: 'ฟิวส์เมนจักรยานไฟฟ้า e-bike main fuse', aliases: ['ฟิวส์เมน', 'กล่องฟิวส์', 'main fuse ebike', 'e-bike main fuse'] },
  { id: 'waterproof-connector', primary: 'คอนเนกเตอร์ปลั๊กกันน้ำ XT60 waterproof connector', aliases: ['คอนเนกเตอร์', 'ปลั๊กกันน้ำ', 'หัวจั๊ก', 'xt60', 'waterproof connector'] },
  { id: 'dc-dc-converter', primary: 'DC-DC converter 48V to 12V e-bike', aliases: ['DC-DC Converter 48V ลง 12V', 'dc-dc converter', 'dc dc converter', 'แปลงไฟ 12v'] },
  { id: 'bms', primary: 'BMS lithium battery protection board e-bike', aliases: ['bms 48v', 'bms', 'บอร์ดป้องกันแบต', 'บอร์ดแบตลิเธียม', 'battery management system'] },
  { id: 'ebike-hub-bearing', primary: 'ลูกปืนดุมมอเตอร์จักรยานไฟฟ้า hub motor bearing', aliases: ['ลูกปืนดุมมอเตอร์', 'ลูกปืนมอเตอร์', 'hub motor bearing'] },
  { id: 'torque-washer', primary: 'แหวนกันหมุนแกนมอเตอร์ torque washer', aliases: ['แหวนกันหมุนแกนมอเตอร์', 'torque washer'] },
  { id: 'motor-phase-hall-cable', primary: 'สายเฟสมอเตอร์ สายฮอลล์ e-bike motor phase hall cable', aliases: ['ชุดสายเฟสมอเตอร์', 'สายเฟสมอเตอร์', 'สายฮอลล์', 'motor phase wire', 'hall sensor cable'] },
  { id: 'contact-cleaner', primary: 'สเปรย์ล้างหน้าสัมผัสไฟฟ้า contact cleaner จาระบีขั้วแบต', aliases: ['สเปรย์ล้างหน้าสัมผัสไฟฟ้า', 'contact cleaner', 'จารบีทาขั้ว', 'จาระบีขั้วแบต'] },
] as const;

const QUERY_NOISE = [
  'ช่วยค้นหา', 'ช่วยดู', 'ค้นหาอะไหล่', 'หาอะไหล่', 'อะไหล่', 'ราคา', 'ขอราคา', 'เท่าไหร่',
  'กี่บาท', 'ช่วยหน่อย', 'หน่อย', 'ครับ', 'ค่ะ', 'เด้อ', 'ลูกพี่', 'ช่างบอย', 'ซื้อ', 'สั่งซื้อ',
];
const NON_SEARCH_UNITS = ['ชุด', 'เส้น', 'ตัว', 'ชิ้น', 'อัน', 'ลูก', 'คู่', 'ขวด', 'ก้อน', 'ตลับ'];
const VEHICLE_CONTEXT: Record<ShopPriceEntry['vehicleType'], string> = {
  motorcycle: 'มอเตอร์ไซค์',
  bicycle: 'จักรยาน',
  ebike: 'จักรยานไฟฟ้า e-bike',
};

const normalize = (value: string): string => String(value || '').toLocaleLowerCase()
  .normalize('NFKC')
  .replace(/[\s\-_.(),/\\+\[\]{}:;]+/g, '');

const CONTEXTUAL_TIRE_ENTRIES: Record<string, ShopPriceEntry['vehicleType']> = {
  'motorcycle-outer-tire': 'motorcycle',
  'motorcycle-inner-tube': 'motorcycle',
  'bicycle-outer-tire': 'bicycle',
  'bicycle-inner-tube': 'bicycle',
  'ebike-tire': 'ebike',
  'ebike-inner-tube': 'ebike',
};
const MOTORCYCLE_MODEL_HINTS = [
  'wave', 'click', 'pcx', 'nmax', 'aerox', 'scoopy', 'forza', 'xmax', 'msx', 'dream', 'super cub',
  'finn', 'spark 115', 'smash 115', 'nova', 'sonic', 'jr120', 'akira', 'stinger', 'ls125',
  'เวฟ', 'คลิก', 'พีซีเอ็กซ์', 'ดรีม', 'ฟินน์', 'สปาร์ค', 'สแมช', 'โนวา', 'โซนิค', 'อากีร่า',
];

function inferVehicleContext(query: string): ShopPriceEntry['vehicleType'] | null {
  if (/(?:จักรยานไฟฟ้า|รถไฟฟ้า|\be[\s-]?bike\b|\belectric[\s-]+(?:bike|bicycle)\b)/i.test(query)) return 'ebike';
  if (/(?:มอเตอร์ไซค์|รถจักรยานยนต์|motorcycle|motorbike)/i.test(query)) return 'motorcycle';
  if (/(?:จักรยาน|bicycle)/i.test(query)) return 'bicycle';
  const normalizedQuery = normalize(query);
  if (MOTORCYCLE_MODEL_HINTS.some((model) => normalizedQuery.includes(normalize(model)))) return 'motorcycle';
  if (/\bbike\b/i.test(query)) return 'bicycle';
  return null;
}

function uniqueTerms(values: string[], max = 5): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const term = value.replace(/\s+/g, ' ').trim();
    const key = normalize(term);
    if (!term || key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= max) break;
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripQueryNoise(value: string): string {
  let out = value;
  for (const word of QUERY_NOISE) out = out.replace(new RegExp(escapeRegExp(word), 'gi'), ' ');
  for (const unit of NON_SEARCH_UNITS) out = out.replaceAll(unit, ' ');
  out = out.replace(/\bSHOP-[A-Z]\d+\b/gi, ' ');
  return out.replace(/[()[\]{}|,;:/\\]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function qualifiersAfterAliases(query: string, aliases: readonly string[]): string {
  let remainder = query;
  for (const alias of [...aliases].sort((a, b) => normalize(b).length - normalize(a).length)) {
    const pattern = alias.trim().split(/\s+/).map(escapeRegExp).join('\\s*');
    if (pattern) remainder = remainder.replace(new RegExp(pattern, 'gi'), ' ');
  }
  return stripQueryNoise(remainder);
}

function qualifiersAfterAlias(query: string, alias: string): string {
  return qualifiersAfterAliases(query, [alias]);
}

interface TranslationHit {
  entry: PartSearchDictionaryEntry;
  alias: string;
  aliasLength: number;
}

function findDictionaryHit(query: string, minAliasLength = 3): TranslationHit | null {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return null;
  const hits: TranslationHit[] = [];
  for (const entry of PART_SEARCH_DICTIONARY) {
    for (const alias of entry.aliases) {
      const aliasLength = normalize(alias).length;
      if (aliasLength < minAliasLength || !normalizedQuery.includes(normalize(alias))) continue;
      hits.push({ entry, alias, aliasLength });
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.aliasLength - a.aliasLength);
  const bestLength = hits[0].aliasLength;
  const bestHits = hits.filter((hit) => hit.aliasLength === bestLength);
  const bestEntries = new Set(bestHits.map((hit) => hit.entry.id));
  // Equal-length aliases that point to different parts are ambiguous unless vehicle context resolves them.
  if (bestEntries.size > 1) {
    const vehicleContext = inferVehicleContext(query);
    if (!vehicleContext) return null;
    const contextualHits = bestHits.filter((hit) => CONTEXTUAL_TIRE_ENTRIES[hit.entry.id] === vehicleContext);
    const contextualEntries = new Set(contextualHits.map((hit) => hit.entry.id));
    if (contextualEntries.size !== 1) return null;
    return contextualHits[0];
  }
  return bestHits[0];
}

function appendMissingQualifiers(phrase: string, qualifiers: string): string {
  const tokens = qualifiers.split(/\s+/).filter(Boolean);
  let known = normalize(phrase);
  const remaining: string[] = [];
  for (const token of tokens) {
    const key = normalize(token);
    const coveredByLongerThaiToken = key.length >= 2 && !/\d/.test(key) && tokens.some((other) => {
      const otherKey = normalize(other);
      return otherKey.length > key.length && !/\d/.test(otherKey) && otherKey.includes(key);
    });
    if (!key || known.includes(key) || coveredByLongerThaiToken) continue;
    remaining.push(token);
    known += key;
  }
  return [phrase, ...remaining].filter(Boolean).join(' ');
}

function translatedTerms(query: string, minAliasLength = 3): string[] {
  const hit = findDictionaryHit(query, minAliasLength);
  if (!hit) return [];
  const qualifiers = qualifiersAfterAliases(query, hit.entry.aliases);
  const vehicleContext = inferVehicleContext(query);
  const phrases = [hit.entry.primary, ...(hit.entry.alternatives || [])]
    .map((phrase) => {
      const translated = appendMissingQualifiers(phrase, qualifiers);
      return vehicleContext ? appendVehicleContext(translated, vehicleContext) : translated;
    });
  return uniqueTerms(phrases);
}

function exactShopPart(query: string): ShopPriceEntry | null {
  const normalizedQuery = normalize(query);
  if (normalizedQuery.length < 7) return null;
  let best: ShopPriceEntry | null = null;
  let bestNameLength = 0;
  for (const entry of SHOP_PRICE_LIST) {
    if (entry.kind !== 'part') continue;
    const name = normalize(entry.name);
    if (!name || name.length < 7) continue;
    const withUnit = entry.unit ? normalize(`${entry.name} ${entry.unit}`) : name;
    const exactNameMatch = normalizedQuery === name || normalizedQuery === withUnit || normalizedQuery.includes(name);
    const withoutGenericUnits = normalize(stripQueryNoise(entry.name));
    const cleanedQueryMatch = withoutGenericUnits.length >= 7 && normalize(stripQueryNoise(query)).includes(withoutGenericUnits);
    if (!exactNameMatch && !cleanedQueryMatch) continue;
    if (name.length > bestNameLength) {
      best = entry;
      bestNameLength = name.length;
    }
  }
  return best;
}

function extractProductSpecs(value: string): string[] {
  const rimSizes = (value.match(/ขอบ\s*\d{2}(?:\/\d{2})?/gi) || [])
    .map((spec) => `${spec.match(/\d{2}(?:\/\d{2})?/)?.[0] || ''} นิ้ว`)
    .filter(Boolean);
  const specs = [
    ...(value.match(/\b\d{1,2}W-\d{1,3}\b/gi) || []),
    ...(value.match(/\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*(?:\s*-\s*\d+(?:\.\d+)?)?\s*(?:V|W|Ah|A|L|T|S|mm|มม\.?|cm|ซม\.?|PCS|rpm|inches?|นิ้ว|[\"])/gi) || []),
    ...(value.match(/\b\d{1,3}(?:\.\d+)?(?:\/\d{1,3}(?:\.\d+)?)?-\d{2}\b/g) || []),
    ...(value.match(/\b\d{4}(?:\/\d{4})+\b/g) || []),
    ...(value.match(/\b\d+(?:\.\d+)?\s?(?:x|×)\s?\d+(?:\.\d+)?\b/gi) || []),
    ...rimSizes,
    ...(value.match(/\b(?:DOT\s?4|XT60)\b/gi) || []),
    ...(value.match(/\b(?:Honda|Yamaha|Wave|Click|PCX|NMAX|Aerox|Scoopy|Forza|XMAX|MSX)(?:\s?[\w-]+)?\b/gi) || []),
    ...(value.match(/(?:ฮอนด้า|ยามาฮ่า|ปตท\.?|คาสตอล|คาสตรอล|หน้า|หลัง|เล็ก|ใหญ่|ธรรมดา|อย่างดี|หนา|ซีลกันน้ำ|กันน้ำ|แท้)/gi) || []),
    ...(value.match(/\d+\s*(?:ตัว|ชิ้น|pcs|ก้อน|ขา|pins?)/gi) || []),
    ...(value.match(/\b[A-Z0-9]{3,8}-[A-Z0-9]{3,8}(?:-[A-Z0-9]{2,4})?\b/gi) || []),
  ];
  return [...new Map(specs.map((spec) => [normalize(spec), spec.trim()])).values()];
}

function seedPartSearchTerms(query: string, entry: ShopPriceEntry): string[] {
  const directHit = findDictionaryHit(query);
  if (directHit && directHit.aliasLength >= 4) {
    const specs = extractProductSpecs(query);
    const qualifiers = qualifiersAfterAliases(query, directHit.entry.aliases);
    const terms = [directHit.entry.primary, ...(directHit.entry.alternatives || [])]
      .map((term) => appendVehicleContext(
        appendMissingQualifiers(term, [...specs, qualifiers, ...(entry.unit === 'ข้าง' ? ['ต่อข้าง'] : [])].filter(Boolean).join(' ')),
        entry.vehicleType,
      ));
    return uniqueTerms(terms);
  }

  // Use the shop's existing keyword dictionary to translate noisy/OCR-style seed names.
  for (const keyword of entry.keywords) {
    const fromKeyword = translatedTerms(keyword, 2);
    if (fromKeyword.length) {
      const specs = extractProductSpecs(query);
      const queryHit = findDictionaryHit(query, 2);
      const qualifiers = queryHit ? qualifiersAfterAliases(query, queryHit.entry.aliases) : '';
      return uniqueTerms(fromKeyword.map((term) => appendVehicleContext(
        appendMissingQualifiers(term, [...specs, qualifiers].filter(Boolean).join(' ')),
        entry.vehicleType,
      )));
    }
  }

  // The stock name itself is still a useful live-market query even when no translation exists.
  return [`${entry.name}${entry.category ? ` ${entry.category}` : ''} ${VEHICLE_CONTEXT[entry.vehicleType]}`.replace(/\s+/g, ' ').trim()];
}

function appendVehicleContext(term: string, vehicleType: ShopPriceEntry['vehicleType']): string {
  const normalizedTerm = normalize(term);
  const hasContext = vehicleType === 'motorcycle'
    ? normalizedTerm.includes('มอเตอร์ไซค์') || normalizedTerm.includes('motorcycle')
    : vehicleType === 'bicycle'
      ? normalizedTerm.includes('จักรยาน') || normalizedTerm.includes('bicycle') || normalizedTerm.includes('bike')
      : normalizedTerm.includes('จักรยานไฟฟ้า') || normalizedTerm.includes('e-bike') || normalizedTerm.includes('ebike');
  if (hasContext) return term;
  return `${term} ${VEHICLE_CONTEXT[vehicleType]}`.trim();
}

type TireTubeKind = 'tire' | 'tube';
const TIRE_TUBE_ENTRY_IDS: Record<ShopPriceEntry['vehicleType'], Record<TireTubeKind, string>> = {
  motorcycle: { tire: 'motorcycle-outer-tire', tube: 'motorcycle-inner-tube' },
  bicycle: { tire: 'bicycle-outer-tire', tube: 'bicycle-inner-tube' },
  ebike: { tire: 'ebike-tire', tube: 'ebike-inner-tube' },
};

function tireTubeKinds(query: string): TireTubeKind[] {
  const hasTire = /(?:ยางนอก|\b(?:tires?|tyres?)\b)/i.test(query);
  const hasTube = /(?:ยางใน|\b(?:inner[\s-]*tubes?|tubes?)\b)/i.test(query);
  return [...(hasTire ? ['tire' as const] : []), ...(hasTube ? ['tube' as const] : [])];
}

function cleanAmbiguousTireTubeQuery(query: string): string {
  let cleaned = query;
  for (const word of QUERY_NOISE) cleaned = cleaned.replace(new RegExp(escapeRegExp(word), 'gi'), ' ');
  for (const unit of NON_SEARCH_UNITS) cleaned = cleaned.replaceAll(unit, ' ');
  // Keep slashes and hyphens intact because they are common tire-size separators.
  return cleaned.replace(/[()[\]{}|,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function tireTubeQualifiers(query: string): string {
  let remainder = cleanAmbiguousTireTubeQuery(query);
  return remainder
    .replace(/\b(?:electric[\s-]+(?:bike|bicycle)|e[\s-]?bike|motorcycles?|motorbikes?|bicycles?|bikes?)\b/gi, ' ')
    .replace(/\b(?:outer[\s-]*)?(?:tires?|tyres?)\b/gi, ' ')
    .replace(/\b(?:inner[\s-]*)?tubes?\b/gi, ' ')
    .replace(/จักรยานไฟฟ้า|รถไฟฟ้า|รถจักรยานยนต์|มอเตอร์ไซค์|จักรยาน|ยางนอก|ยางใน/g, ' ')
    .replace(/\b(?:and|or)\b/gi, ' ')
    .replace(/[()[\]{}|,;:&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contextualTireTubeQueries(query: string, max: number): string[] | null {
  const kinds = tireTubeKinds(query);
  if (!kinds.length) return null;

  // Keep specific tools such as "tire lever" and "steerer tube" on their own dictionary entries.
  const existingHit = findDictionaryHit(query);
  if (existingHit && !CONTEXTUAL_TIRE_ENTRIES[existingHit.entry.id]) return null;

  const vehicleContext = inferVehicleContext(query);
  if (!vehicleContext) {
    const unambiguousRaw = cleanAmbiguousTireTubeQuery(query);
    return unambiguousRaw ? uniqueTerms([unambiguousRaw], max) : [];
  }

  const qualifiers = tireTubeQualifiers(query);
  const terms = kinds.flatMap((kind) => {
    const entryId = TIRE_TUBE_ENTRY_IDS[vehicleContext][kind];
    const entry = PART_SEARCH_DICTIONARY.find((candidate) => candidate.id === entryId);
    if (!entry) return [];
    const translated = appendMissingQualifiers(entry.primary, qualifiers);
    return [appendVehicleContext(translated, vehicleContext)];
  });
  return uniqueTerms(terms, max);
}

/**
 * Return prioritized Thai/English market-query candidates. The first candidate is
 * suitable for BigGo's text-search URL; later candidates can be used for retries.
 */
export function partMarketSearchQueries(query: string, max = 5): string[] {
  const raw = String(query || '').trim();
  if (!raw) return [];

  const seedEntry = exactShopPart(raw);
  if (seedEntry) return uniqueTerms(seedPartSearchTerms(raw, seedEntry), max);

  const tireTubeTerms = contextualTireTubeQueries(raw, max);
  if (tireTubeTerms !== null) return tireTubeTerms;

  const translated = translatedTerms(raw);
  if (translated.length) return uniqueTerms(translated, max);

  const known = searchTermsForPart(raw);
  if (known.length) {
    const hit = lookupPartTerm(raw);
    const qualifiers = hit ? qualifiersAfterAlias(raw, hit.matched) : '';
    const vehicleContext = inferVehicleContext(raw);
    return uniqueTerms(known.map((term) => {
      const translated = [term, qualifiers].filter(Boolean).join(' ');
      return vehicleContext ? appendVehicleContext(translated, vehicleContext) : translated;
    }), max);
  }
  return [];
}

/** Convenience for call sites that need one safe, prioritized query. */
export function partMarketSearchQuery(query: string): string | null {
  return partMarketSearchQueries(query, 1)[0] || null;
}

/** Exact/near-exact match against the app's built-in parts seed, not the user's localStorage inventory. */
export function isShopPriceListPart(query: string): boolean {
  return exactShopPart(query) !== null;
}
