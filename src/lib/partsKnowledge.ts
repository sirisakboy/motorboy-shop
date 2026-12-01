/**
 * คลังความรู้ชิ้นส่วนอะไหล่ (Parts Knowledge) — สมองกลาง "คำไหน = ชิ้นไหน" ของร้าน
 *
 * ทำไมต้องมี (มติลูกพี่ 2026-12-01 รอบแชท "ค้นหาอะไหล่ โซ่ราวลิ้น เวฟ 100s"):
 *   แชทตอบผิดเพราะ "ไม่รู้ว่าคำที่ช่างพูดหมายถึงชิ้นไหน" (โซ่ราวลิ้น = โซ่แคม กำหนดจังหวะวาล์ว
 *   แต่โดนตอบเป็นโซ่ขับ/โซ่สเตอร์ที่ส่งกำลังไปล้อ) และลูกพี่ชี้ทางแก้ที่ถูกต้องเองว่า
 *   "ไม่ต้องเพิ่ม AI search มั่ว ๆ และอย่าแก้พรอมต์ให้งงขึ้น — ในฟีเจอร์ผังอะไหล่แท้ที่มีอยู่แล้ว
 *   มีชื่อทางการ/รหัสชิ้นส่วนครบ แค่ให้ระบบไปอ่านตรงนั้น แล้วบันทึกความเข้าใจไว้เป็นฐานออฟไลน์"
 *
 * ลำดับแหล่งความรู้ (เชื่อถือมาก → น้อย):
 *   1) ผังอะไหล่แท้ (fiche/PSS) — ชื่อทางการ + รหัสชิ้นส่วน = จริงที่สุด (บันทึกตอนดูออนไลน์)
 *   2) สิ่งที่ออนไลน์เข้าใจแล้วถูกบันทึกไว้ (learned: online/user) — มี provenance กำกับเสมอ
 *   3) คลังศัพท์ช่างในไฟล์นี้ (curated) — คำปากตลาด ↔ ชื่อการค้า ↔ หน้าที่ชิ้นส่วน
 *
 * กติกาที่ล็อกไว้ (กันงานพังซ้ำ):
 *   - ไม่แก้ system prompt ให้ยาวขึ้นเพื่อ "สอน" โมเดล — ความรู้ต้องอยู่ในคลังที่ตรวจ/เทสต์ได้
 *   - ทุกคำตอบจากคลังต้องบอกแหล่ง (curated/fiche/online) ห้ามอ้างมั่วว่ารู้เอง
 *   - learned มีเพดาน + dedupe + วันเวลาที่บันทึก (กันบวมและกันคำตอบเก่าค้างเป็นความจริงตลอดกาล)
 *   - โมดูลนี้ pure ล้วน (ไม่ import อะไร) → เทสต์ออฟไลน์ได้ทั้งใน Node/Workers/เบราว์เซอร์
 */

// ---------------------------------------------------------------------------
// 1) คลังศัพท์ช่าง (curated) — เขียนจากความรู้ช่างจริง ไม่เดา
// ---------------------------------------------------------------------------
export interface PartTerm {
  id: string;
  /** ชื่อการค้า/ชื่อที่ช่างไทยเรียกกันทั่วไป */
  trade: string;
  /** ชื่อแนวแคตตาล็อก/ผังแท้ (ใช้ค้นภายนอกได้ผลกว่าคำปากตลาด) */
  official: string;
  /** คำเรียกปากตลาด/คำย่อ/คำที่ช่างพิมพ์ผิดบ่อย */
  synonyms: string[];
  /** ระบบในรถที่ชิ้นส่วนนี้อยู่ */
  system: string;
  /** หน้าที่จริง 1-2 ประโยค (สั้น ชัด ไม่คลุมเครือ) */
  role: string;
  /** ชิ้นที่คนสับสนบ่อย + เหตุผล (กันตอบผิดแบบเคสโซ่ราวลิ้น) */
  confuseWith?: { trade: string; why: string };
  /** คำค้นภายนอก (BigGo/ตลาดอะไหล่) ที่ให้ผลตรงที่สุด */
  searchTerms: string[];
}

export const PART_TERMS: PartTerm[] = [
  {
    id: 'timing-chain',
    trade: 'โซ่ราวลิ้น',
    official: 'โซ่ราวลิ้น (TIMING CHAIN / CHAIN CAM)',
    synonyms: ['โซ่แคม', 'โซ่ไทม์มิ่ง', 'โซ่ลูกเบี้ยว', 'โซ่ราว', 'โซ่แคมชาฟ', 'chain cam', 'timing chain'],
    system: 'ฝาสูบ / ชุดเพลาลูกเบี้ยว',
    role: 'ถ่ายกำลังจากเพลาข้อเหวี่ยงขึ้นไปหมุนเพลาลูกเบี้ยว เพื่อกำหนดจังหวะเปิด-ปิดวาล์วให้ตรงกับจังหวะลูกสูบ',
    confuseWith: {
      trade: 'โซ่ขับ / โซ่สเตอร์',
      why: 'โซ่ขับส่งกำลังจากเครื่องยนต์ไปล้อหลัง (อยู่ภายนอกแคร้ง) คนละชิ้น คนละอาการเสียกับโซ่ราวลิ้นที่อยู่ในฝาสูบ',
    },
    searchTerms: ['โซ่ราวลิ้น', 'โซ่แคม', 'timing chain', 'chain cam'],
  },
  {
    id: 'drive-chain',
    trade: 'โซ่ขับ (โซ่สเตอร์)',
    official: 'โซ่ส่งกำลัง (DRIVE CHAIN)',
    synonyms: ['โซ่สเตอร์', 'โซ่', 'โซ่มอเตอร์ไซค์', 'โซ่ขับ', 'drive chain', 'โซ่428', 'โซ่420'],
    system: 'ระบบส่งกำลังท้าย',
    role: 'ส่งกำลังจากสเตอร์หน้า (เพลาเกียร์) ไปสเตอร์หลังเพื่อหมุนล้อหลัง',
    confuseWith: {
      trade: 'โซ่ราวลิ้น',
      why: 'โซ่ราวลิ้นอยู่ในฝาสูบทำหน้าที่ตั้งจังหวะวาล์ว ไม่ใช่ตัวที่หย่อนแล้วต้องปรับตั้งความตึงแบบโซ่ขับ',
    },
    searchTerms: ['โซ่มอเตอร์ไซค์', 'โซ่ขับ', 'drive chain', 'โซ่ 428'],
  },
  {
    id: 'sprocket',
    trade: 'สเตอร์ (เฟืองโซ่)',
    official: 'เฟืองโซ่หน้า-หลัง (SPROCKET)',
    synonyms: ['เฟือง', 'สเตอร์หน้า', 'สเตอร์หลัง', 'เฟืองหน้า', 'เฟืองหลัง', 'sprocket'],
    system: 'ระบบส่งกำลังท้าย',
    role: 'เฟืองที่ขบกับโซ่ขับ เพื่อแปลงรอบ/แรงบิดจากเกียร์ไปยังล้อหลัง',
    searchTerms: ['สเตอร์', 'เฟืองโซ่', 'sprocket'],
  },
  {
    id: 'spark-plug',
    trade: 'หัวเทียน',
    official: 'หัวเทียน (SPARK PLUG)',
    synonyms: ['หัวเตียน', 'plug', 'spark plug'],
    system: 'จุดระเบิด',
    role: 'จุดประกายไฟเผาไหม้ส่วนผสมในกระบอกสูบ',
    searchTerms: ['หัวเทียน', 'spark plug'],
  },
  {
    id: 'ignition-coil',
    trade: 'คอยล์จุดระเบิด',
    official: 'คอยล์จุดระเบิด (IGNITION COIL)',
    synonyms: ['คอยล์', 'คอยล์ไฟ', 'coil'],
    system: 'จุดระเบิด',
    role: 'แปลงแรงดันไฟต่ำจากกล่อง CDI/ECU เป็นแรงดันสูงส่งไปหัวเทียน',
    searchTerms: ['คอยล์จุดระเบิด', 'ignition coil'],
  },
  {
    id: 'stator',
    trade: 'ไดชาร์จ (ขดลวดสเตเตอร์)',
    official: 'ขดลวดสเตเตอร์ (STATOR / GENERATOR COIL)',
    synonyms: ['ได', 'ไดชาร์จ', 'ขดลวดไฟ', 'สเตเตอร์', 'stator'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'สร้างกระแสไฟสลับจากแม่เหล็กโรเตอร์ เพื่อเลี้ยงระบบและประจุแบต',
    confuseWith: {
      trade: 'ชุดชาร์จ (เร็กกูเลเตอร์)',
      why: 'ไดชาร์จ=ตัวผลิตไฟ ส่วนชุดชาร์จ=ตัวแปลง/คุมแรงดันไฟ — เสียคนละแบบ วัดคนละอย่าง',
    },
    searchTerms: ['ขดลวดสเตเตอร์', 'ไดชาร์จ', 'stator'],
  },
  {
    id: 'regulator',
    trade: 'ชุดชาร์จ (เร็กกูเลเตอร์)',
    official: 'เร็กกูเลเตอร์/เรกติไฟเออร์ (REGULATOR RECTIFIER)',
    synonyms: ['เร็ก', 'เรกูเลเตอร์', 'ชุดชาร์จ', 'rectifier', 'regulator'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'แปลงไฟสลับจากสเตเตอร์เป็นไฟตรง และคุมแรงดันไฟประจุแบตไม่ให้เกิน',
    searchTerms: ['เร็กกูเลเตอร์', 'ชุดชาร์จ', 'rectifier'],
  },
  {
    id: 'battery',
    trade: 'แบตเตอรี่',
    official: 'แบตเตอรี่ (BATTERY)',
    synonyms: ['แบต', 'battery', 'แบตแห้ง', 'แบตน้ำ'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'เก็บไฟเลี้ยงสตาร์ตและระบบไฟฟ้าตอนเครื่องดับ/รอบต่ำ',
    searchTerms: ['แบตเตอรี่มอเตอร์ไซค์', 'battery'],
  },
  {
    id: 'brake-pad',
    trade: 'ผ้าเบรก',
    official: 'ผ้าเบรก (BRAKE PAD / BRAKE SHOE)',
    synonyms: ['ผ้าเบรค', 'ผ้าดิสก์', 'ผ้าเบรกหน้า', 'ผ้าเบรกหลัง', 'brake pad'],
    system: 'เบรก',
    role: 'เสียดสีกับจานเบรก/ดุมเบรกเพื่อลดความเร็ว',
    searchTerms: ['ผ้าเบรก', 'brake pad'],
  },
  {
    id: 'brake-disc',
    trade: 'จานเบรก',
    official: 'จานเบรก (BRAKE DISC)',
    synonyms: ['ดิสก์เบรก', 'จานดิสก์', 'disc brake'],
    system: 'เบรก',
    role: 'จานเหล็กที่ผ้าเบรกหนีบเพื่อหยุดล้อ',
    searchTerms: ['จานเบรก', 'ดิสก์เบรก', 'brake disc'],
  },
  {
    id: 'fork',
    trade: 'โช้คอัพหน้า',
    official: 'ชุดโช้คอัพหน้า (FRONT FORK)',
    synonyms: ['โช้ค', 'โช๊ค', 'โช้คหน้า', 'fork'],
    system: 'ช่วงล่าง',
    role: 'รองรับแรงกระแทกล้อหน้าและคุมการยุบ-ยืด',
    searchTerms: ['โช้คอัพหน้า', 'front fork'],
  },
  {
    id: 'rear-shock',
    trade: 'โช้คอัพหลัง',
    official: 'โช้คอัพหลัง (REAR CUSHION)',
    synonyms: ['โช้คหลัง', 'สปริงหลัง', 'rear shock'],
    system: 'ช่วงล่าง',
    role: 'รองรับแรงกระแทกล้อหลัง/สวิงอาร์ม',
    searchTerms: ['โช้คอัพหลัง', 'rear shock'],
  },
  {
    id: 'piston',
    trade: 'ลูกสูบ + แหวน',
    official: 'ชุดลูกสูบ/แหวนลูกสูบ (PISTON / RING)',
    synonyms: ['ลูกสูบ', 'แหวน', 'แหวนลูกสูบ', 'piston'],
    system: 'เครื่องยนต์ล่าง',
    role: 'รับแรงระเบิดpushลูกสูบลงหมุนเพลาข้อเหวี่ยง แหวนทำหน้าที่กวาดน้ำมัน/กันกำลังอัดรั่ว',
    searchTerms: ['ลูกสูบ', 'แหวนลูกสูบ', 'piston'],
  },
  {
    id: 'clutch',
    trade: 'ชุดคลัตช์',
    official: 'ชุดคลัตช์ (CLUTCH SET)',
    synonyms: ['คลัตช์', 'ครัตช์', 'ผ้าคลัตช์', 'clutch'],
    system: 'ส่งกำลัง',
    role: 'ตัด/ต่อกำลังจากข้อเหวี่ยงเข้าเกียร์',
    searchTerms: ['ชุดคลัตช์', 'ผ้าคลัตช์', 'clutch set'],
  },
  {
    id: 'air-filter',
    trade: 'ไส้กรองอากาศ',
    official: 'ไส้กรองอากาศ (AIR FILTER)',
    synonyms: ['กรองอากาศ', 'ไส้กรอง', 'air filter'],
    system: 'ไอดี',
    role: 'กรองฝุ่นก่อนอากาศเข้าห้องเผาไหม้',
    searchTerms: ['ไส้กรองอากาศ', 'air filter'],
  },
  {
    id: 'oil-filter',
    trade: 'ไส้กรองน้ำมันเครื่อง',
    official: 'ตะแกรง/ไส้กรองน้ำมันเครื่อง (OIL FILTER)',
    synonyms: ['กรองเครื่อง', 'ตะแกรงกรอง', 'oil filter'],
    system: 'หล่อลื่น',
    role: 'กรองเขม่า/เศษโลหะในน้ำมันเครื่อง',
    searchTerms: ['ไส้กรองน้ำมันเครื่อง', 'oil filter'],
  },
  {
    id: 'valve',
    trade: 'วาล์ว (ระยะวาล์ว)',
    official: 'วาล์วไอดี-ไอเสีย (VALVE)',
    synonyms: ['วาวล์', 'ระยะวาล์ว', 'ตั้งวาล์ว', 'valve'],
    system: 'ฝาสูบ',
    role: 'ประตูเปิด-ปิดไอดีเข้า/ไอเสียออกตามจังหวะแคม',
    searchTerms: ['วาล์ว', 'valve'],
  },
  {
    id: 'camshaft',
    trade: 'เพลาลูกเบี้ยว',
    official: 'เพลาลูกเบี้ยว (CAMSHAFT)',
    synonyms: ['แคมชาฟ', 'แคม', 'camshaft', 'เพลาลูกเบี้ยว'],
    system: 'ฝาสูบ',
    role: 'ลูกเบี้ยวบนเพลา กดวาล์วเปิด-ปิดตามจังหวะที่โซ่ราวลิ้นพาหมุน',
    searchTerms: ['เพลาลูกเบี้ยว', 'camshaft'],
  },
  {
    id: 'crankshaft',
    trade: 'เพลาข้อเหวี่ยง',
    official: 'เพลาข้อเหวี่ยง (CRANKSHAFT)',
    synonyms: ['ข้อเหวี่ยง', 'เพลาข้อ', 'crankshaft', 'ก้านสูบ'],
    system: 'เครื่องยนต์ล่าง',
    role: 'แปลงการเคลื่อนที่ขึ้น-ลงของลูกสูบเป็นแรงหมุน',
    searchTerms: ['เพลาข้อเหวี่ยง', 'crankshaft'],
  },
  {
    id: 'head-gasket',
    trade: 'ประเก็นฝาสูบ',
    official: 'ประเก็นฝาสูบ (HEAD GASKET)',
    synonyms: ['ประเก็น', 'ปะเก็น', 'gasket'],
    system: 'ฝาสูบ',
    role: 'ซีลระหว่างฝาสูบกับเสื้อสูบ กันกำลังอัด/น้ำมันรั่ว',
    searchTerms: ['ประเก็นฝาสูบ', 'head gasket'],
  },
  {
    id: 'cvt-belt',
    trade: 'สายพานขับ (CVT)',
    official: 'สายพานขับ (V-BELT)',
    synonyms: ['สายพาน', 'belt', 'v-belt', 'สายพาน cvt'],
    system: 'ส่งกำลัง CVT (สกูตเตอร์)',
    role: 'ส่งกำลังจากพูลเลย์หน้าไปพูลเลย์หลังในรถสกูตเตอร์',
    confuseWith: {
      trade: 'โซ่ขับ',
      why: 'รถสกูตเตอร์ใช้สายพาน CVT ไม่มีโซ่ขับ — ค้นคำว่าโซ่ในรถออโต้จะได้ของผิดรุ่น',
    },
    searchTerms: ['สายพานขับ', 'v-belt'],
  },
  {
    id: 'cvt-weight',
    trade: 'เม็ดตุ้มถ่วง (ลูกกลิ้ง CVT)',
    official: 'ชุดลูกกลิ้งถ่วงน้ำหนัก (ROLLER WEIGHT)',
    synonyms: ['เม็ดถ่วง', 'ตุ้มถ่วง', 'ลูกกลิ้ง', 'roller'],
    system: 'ส่งกำลัง CVT',
    role: 'ถ่วงให้พูลเลย์หน้าหุบ-กางตามรอบเครื่อง',
    searchTerms: ['เม็ดตุ้มถ่วง', 'ลูกกลิ้ง cvt'],
  },
  {
    id: 'wheel-bearing',
    trade: 'ลูกปืนล้อ',
    official: 'ตลับลูกปืนล้อ (WHEEL BEARING)',
    synonyms: ['ลูกปืน', 'แบร์ริ่ง', 'bearing'],
    system: 'ล้อ/ช่วงล่าง',
    role: 'รองรับการหมุนของดุมล้อให้ลื่นและนิ่ง',
    searchTerms: ['ลูกปืนล้อ', 'wheel bearing'],
  },
  {
    id: 'tire',
    trade: 'ยางนอก/ยางใน',
    official: 'ยางล้อ (TIRE / TUBE)',
    synonyms: ['ยาง', 'ยางนอก', 'ยางใน', 'tire', 'tube'],
    system: 'ล้อ',
    role: 'สัมผัสพื้นถนน ดูดซับแรงกระแทก และรับน้ำหนักรถ',
    searchTerms: ['ยางมอเตอร์ไซค์', 'tire'],
  },
  {
    id: 'fuse',
    trade: 'ฟิวส์',
    official: 'ฟิวส์ (FUSE)',
    synonyms: ['ฟิว', 'fuse'],
    system: 'ไฟฟ้า',
    role: 'ตัดวงจรเมื่อกระแสเกินกัน wiring/อุปกรณ์ไหม้',
    searchTerms: ['ฟิวส์', 'fuse'],
  },
  {
    id: 'relay',
    trade: 'รีเลย์',
    official: 'รีเลย์ (RELAY)',
    synonyms: ['รีเลย์สตาร์ท', 'relay'],
    system: 'ไฟฟ้า',
    role: 'สวิตช์แม่เหล็กไฟฟ้า รับสัญญาณไฟกระแสต่ำไปตัดต่อวงจรกระแสสูง (เช่น วงจรมอเตอร์สตาร์ต)',
    searchTerms: ['รีเลย์', 'relay'],
  },
];

// ---------------------------------------------------------------------------
// 2) จับคู่คำที่ช่างพิมพ์/พูด → ชิ้นส่วนจริง
// ---------------------------------------------------------------------------
// คำที่ไม่ช่วยระบุว่า "ชิ้นไหน" (คำกริยา/คำสุภาพ/คำชี้) — ใช้ \b ไม่ได้เพราะภาษาไทยไม่มี word boundary
// จึงแบ่งเป็น (ก) คำที่ยกทิ้งได้ทั้งคำ และ (ข) คำนำหน้าที่ตัดได้ปลอดภัย (ยาวพอและไม่ไปเฉือนคำอื่น เช่น "เพลาข้อเหวี่ยง"/"ดุมล้อ")
const FILLER_TOKENS = ['ค้นหา','ค้น','หา','ขอ','เช็ก','เช็ค','ดู','ราคา','เท่าไหร่','เท่าไร','หน่อย','ครับ','ค่ะ','จ้า','เด้อ','นะ','ซิ','ที','อะไหล่','ของ','ตัว','อัน','มี','ไหม','มั้ย','คือ','อะไร','เปลี่ยน','ใส่','ใช้'];
const FILLER_PREFIXES = ['ค้นหาอะไหล่','ค้นหา','ค้น','เช็ค','เช็ก','เท่าไหร่','เท่าไร','อยาก','ต้องการ','ช่วย','หน่อย'];

/** ตัดคำสุภาพ/คำกริยา/คำฟุ่มเฟือยที่รบกวนการจับคู่ออก คงคำชิ้นส่วนไว้ครบ แล้ว lower-case */
export function normalizePartText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((token) => {
      let t = token;
      for (const pre of FILLER_PREFIXES) {
        if (t.startsWith(pre) && t.length - pre.length >= 2) { t = t.slice(pre.length); break; }
      }
      return FILLER_TOKENS.includes(t) ? '' : t;
    })
    .filter(Boolean)
    .join(' ');
}

export interface PartLookupHit {
  term: PartTerm;
  /** คำที่ตรงจนจับคู่ได้ (ใช้โชว์ว่า "ได้ยินคำไหน") */
  matched: string;
  score: number;
}

/** ค้นคลังศัพท์ช่าง: คำปากตลาด/คำย่อ/อังกฤษ → ชิ้นส่วนที่ใช่ */
export function lookupPartTerm(query: string): PartLookupHit | null {
  const q = normalizePartText(query);
  if (!q) return null;
  let best: PartLookupHit | null = null;
  for (const term of PART_TERMS) {
    const cands: Array<[string, number]> = [
      [term.trade, 90],
      ...term.synonyms.map((s): [string, number] => [s, 85]),
      ...term.searchTerms.map((s): [string, number] => [s, 80]),
    ];
    for (const [raw, base] of cands) {
      const c = normalizePartText(raw);
      // คำสั้นกำกวม (เช่น "โซ่" เฉย ๆ) ห้ามยึดคำตอบทั้งประโยค — เคสจริงที่ทำให้ตอบผิดชิ้น
      if (!c || c.length < 4) continue;
      let score = 0;
      if (q === c) score = base + 10;
      // จับได้ทั้งสองทาง: ผู้ใช้พิมพ์คำเต็ม/พิมพ์แค่บางส่วนของชื่อ (เช่น "ราวลิ้น")
      // แต่คำสั้นกว่า 4 ตัวอักษร (เช่น "โซ่" เฉย ๆ) ห้ามจับแบบบางส่วน — กำกวมเกินกว่าจะฟันว่าเป็นชิ้นไหน
      else if (q.includes(c) || (q.length >= 4 && c.includes(q))) score = base - Math.abs(q.length - c.length);
      if (score > 0 && (!best || score > best.score)) {
        best = { term, matched: raw, score };
      }
    }
  }
  return best && best.score > 40 ? best : null;
}

/** คำค้นหลักที่ควรส่งเข้าระบบค้นอะไหล่ภายนอก (คำการค้า/แคตตาล็อก ไม่ใช่ประโยคบอกเล่า) */
export function primarySearchTerm(query: string): string {
  const hit = lookupPartTerm(query);
  return hit ? hit.term.searchTerms[0] || hit.term.trade : '';
}

/** ชุดคำค้นทั้งหมดที่ควรลอง (เรียงจากความตรงที่สุด) — ใช้ทั้งค้นภายนอกและสอนช่าง */
export function searchTermsForPart(query: string): string[] {
  const hit = lookupPartTerm(query);
  if (!hit) return [];
  const out: string[] = [];
  for (const s of [hit.term.trade, ...hit.term.searchTerms, ...hit.term.synonyms]) {
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3) ชั้น "ความเข้าใจที่บันทึกไว้" (learned) — ฐานรากของโหมดออฟไลน์
//    แหล่ง: fiche (ผังแท้) > user (ช่างสอนเอง) > online (AI ชั้นเชื่อถือได้ตอบไว้)
// ---------------------------------------------------------------------------
export type LearnedSource = 'fiche' | 'user' | 'online';

export interface LearnedPart {
  /** คำค้นเดิมที่เจอ (normalized) */
  q: string;
  /** ชื่อ/รหัสชิ้นส่วนที่ระบบเรียนมา (เช่น ชื่อทางการจากผังแท้ + รหัส) */
  names: string[];
  source: LearnedSource;
  ts: number;
}

export interface KnowledgeStore {
  get(): string | null;
  set(v: string): void;
}

export const LEARNED_PARTS_KEY = 'motorboy:learned_parts_v1';
export const LEARNED_PARTS_MAX = 120;

/** storage เริ่มต้น = localStorage ของเครื่องร้าน (มี guard สำหรับ Node/Workers) */
export function defaultKnowledgeStore(key: string = LEARNED_PARTS_KEY): KnowledgeStore {
  return {
    get() {
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    },
    set(v: string) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, v);
      } catch {
        /* เครื่องปิด storage ก็แค่ไม่จำ — ห้ามพังทั้งแชท */
      }
    },
  };
}

export function loadLearnedParts(store: KnowledgeStore): LearnedPart[] {
  try {
    const raw = store.get();
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x: any) => x && typeof x.q === 'string' && Array.isArray(x.names)).slice(0, LEARNED_PARTS_MAX);
  } catch {
    return [];
  }
}

function saveLearnedParts(store: KnowledgeStore, list: LearnedPart[]): void {
  store.set(JSON.stringify(list.slice(0, LEARNED_PARTS_MAX)));
}

/**
 * บันทึกความเข้าใจใหม่ (dedupe ด้วยคำค้น, รวมชื่อที่ไม่ซ้ำ, เก่าเกินเพดานหลุดออก)
 * คืนรายการหลังบันทึกเพื่อใช้เทสต์/แสดงผลได้
 */
export function rememberPartNames(
  store: KnowledgeStore,
  query: string,
  names: string[],
  source: LearnedSource,
  now: number = Date.now(),
): LearnedPart[] {
  const q = normalizePartText(query);
  const clean = names.map((n) => String(n || '').trim()).filter(Boolean);
  if (!q || !clean.length) return loadLearnedParts(store);
  const list = loadLearnedParts(store);
  const found = list.find((x) => x.q === q);
  if (found) {
    for (const n of clean) if (!found.names.includes(n)) found.names.push(n);
    found.names = found.names.slice(0, 12);
    found.source = source;
    found.ts = now;
  } else {
    list.unshift({ q, names: clean.slice(0, 12), source, ts: now });
  }
  const trimmed = list.slice(0, LEARNED_PARTS_MAX);
  saveLearnedParts(store, trimmed);
  return trimmed;
}

/** บันทึกชื่อทางการ+รหัสจากผังอะไหล่แท้ (แหล่งเชื่อถือสูงสุด) */
export function rememberFicheItems(
  store: KnowledgeStore,
  query: string,
  items: Array<{ name: string; partNo?: string }>,
  now: number = Date.now(),
): LearnedPart[] {
  const names = items
    .map((it) => (it.partNo ? `${String(it.name || '').trim()} (${it.partNo})` : String(it.name || '').trim()))
    .filter(Boolean);
  return rememberPartNames(store, query, names, 'fiche', now);
}

/** ค้นชั้น learned: คำค้นตรงกัน หรือคำค้นอยู่ในคำที่เคยเรียน */
export function lookupLearnedPart(store: KnowledgeStore, query: string): LearnedPart | null {
  const q = normalizePartText(query);
  if (!q) return null;
  const list = loadLearnedParts(store);
  return list.find((x) => x.q === q || q.includes(x.q) || x.q.includes(q)) || null;
}

// ---------------------------------------------------------------------------
// 4) คำตอบอิงคลังความรู้ (ให้โหมดออฟไลน์/แชทตอบแบบ "รู้จักชิ้นส่วนจริง")
// ---------------------------------------------------------------------------
const SOURCE_LABEL: Record<LearnedSource, string> = {
  fiche: 'ผังอะไหล่แท้ที่บันทึกไว้',
  user: 'ช่างสอนไว้',
  online: 'ความเข้าใจออนไลน์ที่บันทึกไว้',
};

/**
 * กรอง "ประโยคคำสั่ง/เปิดจอ" ออกจาก "ประโยคถาม/ค้นเรื่องชิ้นส่วน"
 *
 * ทำไมต้องมี: คลังความรู้ที่แย่งตอบทุกประโยคที่มีคำชิ้นส่วนปน = พังกว่าเดิม
 * (เคสจริงในเทสต์: "เปิดตารางวาล์วให้หน่อย" เป็นคำสั่งเปิดจอตารางวาล์ว ต้องไปทางเครื่องมือ/AI
 * ไม่ใช่โดนคลังความรู้คว้ามาตอบ) → คำสั่งต้องเดินทางเดิมเสมอ คำถาม/คำค้นเท่านั้นที่ใช้อิงความรู้
 */
const ACTIONISH_RE = /(เปิด|ปิด|สร้าง|เพิ่ม|ลบ|แก้ไข|ซิงค์|บันทึก|ทวน|พอแล้ว|วางสาย|ตั้ง|ตาราง|เลื่อน|กด|ไปที่|กลับ)/;
const ASKISH_RE = /(คือ|คืออะไร|หมายถึง|อะไร|ใช่ไหม|ใช่มั้ย|ไหม|มั้ย|แปล|ค้น|หา|เบิก|ราคา|เท่าไหร่|เท่าไร|ซื้อ|สั่ง|มีของ|เปลี่ยน|ใส่|ใช้|อาการ|ดัง|สึก|หย่อน|รั่ว|หล่อ|ตัน|ร้อน|สั่น|กระตุก)/;

export function isPartsQuestion(query: string): boolean {
  const raw = String(query || '').trim();
  if (!raw) return false;
  if (ACTIONISH_RE.test(raw)) return false;
  return ASKISH_RE.test(raw) || raw.length <= 24;
}

/**
 * สร้างคำตอบจากคลังความรู้ (curated ก่อน → learned) ถ้าไม่รู้จัก/ไม่ใช่คำถามชิ้นส่วนคืน null
 * เพื่อให้ชั้นอื่น (AI/ออฟไลน์เดิม/คำสั่งระบบ) ตอบต่อแบบไม่แย่งงานกัน
 */
export function groundedPartsAnswer(
  query: string,
  opts: { store?: KnowledgeStore; dialect?: 'isan' | 'central' } = {},
): string | null {
  if (!isPartsQuestion(query)) return null;
  const store = opts.store || defaultKnowledgeStore();
  const isan = opts.dialect === 'isan';
  const hit = lookupPartTerm(query);
  if (hit) {
    const t = hit.term;
    const lines = [
      isan ? `น้องมีข้อมูลชิ้นส่วนจริงเด้อ: "${t.trade}" (คำช่างมักเรียก: ${t.synonyms.slice(0, 3).join(' / ')})` : `มีข้อมูลชิ้นส่วนนี้ครับ: "${t.trade}" (คำที่ช่างมักเรียก: ${t.synonyms.slice(0, 3).join(' / ')})`,
      `อยู่ระบบ: ${t.system}`,
      `หน้าที่: ${t.role}`,
    ];
    if (t.confuseWith) lines.push(`ระวังสับสนกับ "${t.confuseWith.trade}" — ${t.confuseWith.why}`);
    lines.push(`คำค้นอะไหล่ที่ได้ผล: ${searchTermsForPart(query).slice(0, 4).join(', ')}`);
    lines.push(isan ? '(อ้างอิงคลังศัพท์ช่างในเครื่อง บ่ได้เดาเด้อ)' : '(อ้างอิงคลังศัพท์ช่างในเครื่อง ไม่ได้เดา)');
    return lines.join('\n');
  }
  const learned = lookupLearnedPart(store, query);
  if (learned && learned.names.length) {
    return [
      isan ? `คำนี้เคยค้นไว้แล้วเด้อ หมายถึง:` : `คำนี้เคยถูกค้น/บันทึกไว้แล้ว หมายถึง:`,
      ...learned.names.slice(0, 6).map((n) => `• ${n}`),
      isan ? `(แหล่ง: ${SOURCE_LABEL[learned.source]} — บันทึกไว้ใช้ตอนออฟไลน์เด้อ)` : `(แหล่ง: ${SOURCE_LABEL[learned.source]} — บันทึกไว้ใช้ตอนออฟไลน์)`,
    ].join('\n');
  }
  return null;
}
