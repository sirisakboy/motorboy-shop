import { SuggestedToolItem } from '../types/job';
import { EV_SAFETY_RULES, findEvBikeSpec, isEvBikeQuery } from '../data/evBikeDatabase';

/**
 * Intelligent motorcycle repair tool suggestion engine.
 * Analyzes motorcycle model (AT scooter, moped, manual, E-Bike)
 * and symptom/job description to suggest exact tools with sizes and specs.
 */
export function getSuggestedTools(bikeModel: string = '', symptoms: string = ''): SuggestedToolItem[] {
  const modelLower = (bikeModel || '').toLowerCase();
  const symLower = (symptoms || '').toLowerCase();
  const tools: SuggestedToolItem[] = [];

  // Helper to add tool without duplicate names
  const addTool = (tool: SuggestedToolItem) => {
    if (!tools.some(t => t.name === tool.name && t.spec === tool.spec)) {
      tools.push(tool);
    }
  };

  const isScooterAT = 
    modelLower.includes('pcx') || 
    modelLower.includes('click') || 
    modelLower.includes('scoopy') || 
    modelLower.includes('nmax') || 
    modelLower.includes('aerox') || 
    modelLower.includes('filano') || 
    modelLower.includes('fazzio') || 
    modelLower.includes('forza') || 
    modelLower.includes('xmax') || 
    modelLower.includes('lead') || 
    modelLower.includes('giorno') || 
    modelLower.includes('สายพาน') || 
    symLower.includes('สายพาน') || 
    symLower.includes('cvt') || 
    symLower.includes('ชามหน้า') || 
    symLower.includes('เม็ด');

  const isMopedGear = 
    modelLower.includes('wave') || 
    modelLower.includes('dream') || 
    modelLower.includes('finn') || 
    modelLower.includes('smash') || 
    modelLower.includes('spark') || 
    symLower.includes('โซ่') || 
    symLower.includes('สเตอร์');

  // รถไฟฟ้า / จักรยานไฟฟ้า (E-Bike) — เดิมบล็อกนี้ประกาศไว้แต่ไม่เคยถูกใช้
  // ทำให้เคสรถไฟฟ้าได้คำแนะนำเครื่องมือเครื่องยนต์สันดาป (เช่น ฟิลเลอร์เกจตั้งวาล์ว) ซึ่งผิด
  const isEBike = isEvBikeQuery(`${bikeModel || ''} ${symptoms || ''}`);

  // คลาส EV ที่ตรงที่สุด (เช่น "จักรยานไฟฟ้า 350W ทั่วไป (ระบบ 48V)") — อาจเป็น null ถ้าข้อมูลไม่พอ
  const evSpec = isEBike ? findEvBikeSpec(`${bikeModel || ''} ${symptoms || ''}`) : null;

  // --- 0. Electric Bike / EV drivetrain (จักรยานไฟฟ้า 350W: มอเตอร์ดุม, คอนโทรลเลอร์, แบต, มือเร่ง) ---
  if (isEBike) {
    addTool({
      name: 'มัลติมิเตอร์ดิจิทัล (Digital Multimeter)',
      category: 'measuring',
      spec: 'วัด DCV ได้ถึง 200V ขึ้นไป + โหมดโอห์ม/ทดสอบไดโอด + สายวัดแบบเขี้ยว',
      importance: 'essential',
      tip: 'เครื่องมืออันดับ 1 ของงาน EV: วัดไฟเลี้ยงมือเร่ง 4.5-5.5V, สัญญาณมือเร่ง 0.8V (ปล่อย) → 3.5-4.2V (บิดสุด), ไฟเลี้ยงฮอลล์ ~5V, โอห์มสายเฟส 3 เส้น (0.1-1.0 โอห์ม และต้องไม่ลงกราวด์ตัวมอเตอร์)',
    });

    addTool({
      name: 'เครื่องวัดแรงดัน/ความจุแบตเตอรี่ (Battery Capacity Tester)',
      category: 'measuring',
      spec: evSpec && evSpec.id === 'ev-350w-36v' ? 'รองรับ 36V / กระแสโหลด 10-15A' : 'รองรับ 48V / กระแสโหลด 10-15A',
      importance: 'essential',
      tip: 'วัดแรงดัน "ขณะมีโหลด" เทียบตอนหยุดนิ่ง — ต่างกันเกิน 3-5V แปลว่าแบตเสื่อม/ขั้วหลวม ไม่ใช่คอนโทรลเลอร์เสีย และใช้จับเซลล์ไม่สมดุล (ลิเธียมต่างเกิน 0.3V = เริ่มมีปัญหา)',
    });

    addTool({
      name: 'ประแจปอนด์ (Torque Wrench)',
      category: 'measuring',
      spec: 'ช่วง 20-110 N.m พร้อมลูกบล็อกเบอร์ 15/17/19mm (น็อตแกนมอเตอร์มักเบอร์ 15 หรือ 17)',
      importance: 'essential',
      tip: evSpec
        ? `ขันน็อตแกนมอเตอร์ตามสเปก: ${(evSpec.torqueSpecs[0] || { value: '40-60 N.m' }).value} — ขันหลวมไปแกนจะหมุนในดรอปเอาท์และกินสายไฟ ขันแน่นไปเกลียวเสียหาย`
        : 'น็อตแกนมอเตอร์รุ่น 350W ทั่วไปใช้ 40-60 N.m — ขันหลวมไปแกนจะหมุนในดรอปเอาท์และกินสายไฟ',
    });

    addTool({
      name: 'แหวนกันหมุนแกนมอเตอร์ (Torque Washer / แหวนร่อง)',
      category: 'special',
      spec: 'ชุดสำหรับดุมล้อ 350W ตรวจว่าร่องยังไม่สึก/ไม่คด',
      importance: 'essential',
      tip: 'ต้องใส่ให้เข้าร่องสวิงอาร์มทั้งสองข้าง (ล้อหน้ายิ่งสำคัญ) — ถ้าลืมใส่หรือร่องสึก แกนมอเตอร์จะหมุนตามแล้วบิดสายเฟสจนขาด',
    });

    addTool({
      name: 'ชุดประแจบล็อก/แหวนเบอร์เล็ก + ไขควงแฉกหัวเล็ก',
      category: 'general',
      spec: 'เบอร์ 8, 10, 12, 13, 14, 15, 17mm + ไขควงแฉก PH1/PH2 + ประแจหกเหลี่ยม 2.5-6mm',
      importance: 'essential',
      tip: 'รถ EV ใช้น็อตเบอร์เล็กและหกเหลี่ยมเยอะ (ฝาครอบคอนโทรลเลอร์ จอ ปลั๊ก เบรก) — เตรียมหกเหลี่ยมให้ครบก่อนเริ่มงาน',
    });

    addTool({
      name: 'เครื่องมือฉนวนกันไฟฟ้า + ถุงมือฉนวน + แว่นตานิรภัย',
      category: 'safety',
      spec: 'ประแจ/ไขควงหุ้มฉนวน 1000V + ถอดแหวนและนาฬิกาโลหะออกก่อนทำงาน',
      importance: 'essential',
      tip: 'ทำงานกับขั้วแบตและคอนโทรลเลอร์ต้องมีฉนวน — ห้ามใช้เครื่องมือโลหะเปลือยพาดข้ามขั้วแบตเด็ดขาด (กระแสลัดวงจรสูงมาก เกิดประกายไฟและทำให้เครื่องมือเชื่อมติด)',
    });

    addTool({
      name: 'ที่ชาร์จทดสอบตรงสเปก + สายต่อขั้วแบตสำรอง',
      category: 'special',
      spec: evSpec && evSpec.id === 'ev-350w-36v' ? 'ลิเธียม 10S 42.0V / 2A หรือตะกั่ว 36V' : 'ลิเธียม 13S 54.6V / 2A หรือตะกั่ว 48V ~58.8V',
      importance: 'recommended',
      tip: 'ใช้วัดว่าปัญหาอยู่ที่ "ที่ชาร์จของลูกค้า" หรือ "แบต/พอร์ตชาร์จของรถ" — ต้องตรงชนิดแบตเสมอ ลิเธียมกับตะกั่วกรดใช้แทนกันไม่ได้',
    });

    addTool({
      name: 'สเปรย์ล้างหน้าสัมผัสไฟฟ้า (Contact Cleaner) + จารบีไดอิเล็กทริก',
      category: 'general',
      spec: 'ชนิดไม่ติดไฟ แห้งเร็ว ไม่ทิ้งคราบ + จารบีทาขั้วกันความชื้น',
      importance: 'essential',
      tip: 'ขั้วแบตและปลั๊กหลวมเป็นขี้เกลือคือสาเหตุ "วิ่งสะดุด/ตัดไฟเป็นช่วง" อันดับต้นๆ — ล้างแล้วทาจารบีกันชื้นทุกครั้งก่อนประกอบกลับ',
    });

    addTool({
      name: 'อุปกรณ์ถอดยาง + เครื่องถ่วงล้อ/ตรวจซี่ลวด',
      category: 'special',
      spec: 'ที่งัดยางไนลอน (ห้ามใช้โลหะกับขอบล้ออลูมิเนียม) + ประแจซี่ลวด + เกจวัดลม 30-40 psi',
      importance: 'recommended',
      tip: 'ล้อมอเตอร์หนักและแรงบิดสูง ซี่ลวดคลายเป็นประจำ — ตรวจทุกครั้งที่ถอดยาง และอย่าให้สายเฟสถูกที่งัดยางบาด',
    });

    addTool({
      name: 'สายวัดสัญญาณฮอลล์/ชุดทดสอบคอนโทรลเลอร์ (Controller Tester)',
      category: 'special',
      spec: 'ชุดทดสอบฮอลล์ 5 เส้น + ไฟ LED ตรวจเฟส (ถ้าร้านมี) หรือใช้มิเตอร์วัดแทน',
      importance: 'recommended',
      tip: 'หมุนล้อช้าๆ แล้ววัดสัญญาณฮอลล์แต่ละเส้น ต้องสลับ 0V↔5V ครบ 3 เส้น — เส้นใดค้าง = ฮอลล์เสีย (มักจากความร้อนหรือน้ำเข้า) ช่วยแยก "ฮอลล์เสีย" ออกจาก "คอนโทรลเลอร์เสีย" ได้ก่อนสั่งของแพง',
    });

  }

  // --- 1. CVT Transmission / Belt / Clutch / Rollers (ชุดข้าง ออโต้) ---
  if (!isEBike && 
    isScooterAT && (
      symLower.includes('สายพาน') ||
      symLower.includes('สั่น') ||
      symLower.includes('ออกตัวสั่น') ||
      symLower.includes('เม็ด') ||
      symLower.includes('ชาม') ||
      symLower.includes('ครัช') ||
      symLower.includes('คลัตช์') ||
      symLower.includes('cvt') ||
      symLower.includes('ดังห้องสายพาน') ||
      symLower.includes('เช็คระยะ') ||
      symLower.includes('บำรุงรักษา')
    )
  ) {
    tools.push({
      name: 'บล็อกกระแทกไร้สาย / บล็อกลม',
      category: 'general',
      spec: 'แกน 1/2 นิ้ว',
      importance: 'essential',
      tip: 'ใช้สำหรับถอดน็อตชามหน้าและชามคลัตช์หลังได้อย่างรวดเร็วโดยไม่ทำให้แกนข้อเหวี่ยงคด',
    });

    const isYamahaAT = modelLower.includes('nmax') || modelLower.includes('aerox') || modelLower.includes('filano') || modelLower.includes('xmax');
    tools.push({
      name: 'ลูกบล็อกขันชามหน้า-ชามหลัง',
      category: 'general',
      spec: isYamahaAT ? 'เบอร์ 17mm (หน้า), 24mm (หลัง)' : 'เบอร์ 17mm หรือ 19mm/22mm',
      importance: 'essential',
      tip: 'ตรวจเช็ครุ่นรถก่อนขัน: PCX/Click ใช้ 22mm ชามหน้า, 19mm ชามหลัง (หรือ 17mm ในรุ่น 110/125)',
    });

    tools.push({
      name: 'ตัวจับชามคลัตช์ / ตัวจับจานไฟ (Universal Clutch Holder)',
      category: 'special',
      spec: 'แบบขาก้ามปูคู่ปรับระยะได้',
      importance: 'essential',
      tip: 'จำเป็นอย่างยิ่งตอนใช้ประแจปอนด์ขันกวดกลับ ห้ามใช้ไขควงขัดครีบชามหน้าเด็ดขาดเพราะครีบจะหัก',
    });

    tools.push({
      name: 'ประแจขันน็อตคลัตช์ก้อนใหญ่',
      category: 'special',
      spec: 'เบอร์ 39mm / 41mm ชนิดบาง',
      importance: symLower.includes('สปริง') || symLower.includes('คลัตช์') || symLower.includes('ผ้าคลัตช์') ? 'essential' : 'recommended',
      tip: 'ใช้สำหรับถอดเปลี่ยนสปริงคลัตช์และผ้าคลัตช์ 3 ก้อน',
    });

    tools.push({
      name: 'เวอร์เนียร์คาลิปเปอร์ (Vernier Caliper)',
      category: 'measuring',
      spec: '0 - 150 mm (ละเอียด 0.02mm)',
      importance: 'recommended',
      tip: 'ใช้วัดความกว้างร่องสายพาน (Service Limit) และความหนาผ้าคลัตช์',
    });

    tools.push({
      name: 'สเปรย์ล้างเบรกและคลัตช์ (Brake & Parts Cleaner)',
      category: 'safety',
      spec: 'สูตรแห้งไว ไร้คราบน้ำมัน',
      importance: 'recommended',
      tip: 'ฉีดชะล้างฝุ่นผงคลัตช์และคราบจาระบีในห้องสายพานให้สะอาดสนิท',
    });
  }

  // --- 2. Valve Clearance / Engine Tappet (ตั้งวาล์ว / วาล์วยัน / เสียงวาล์วดัง) ---
  if (!isEBike && 
    symLower.includes('วาล์ว') ||
    symLower.includes('เสียงดังแกร๊ก') ||
    symLower.includes('เดินเบาดับ') ||
    symLower.includes('เร่งไม่ขึ้น') ||
    symLower.includes('เครื่องร้อนแล้วดับ') ||
    symLower.includes('กำลังอัดตก') ||
    symLower.includes('เช็คระยะ')
  ) {
    tools.push({
      name: 'ฟิลเลอร์เกจวัดระยะห่างวาล์ว (Feeler Gauge Set)',
      category: 'measuring',
      spec: 'ใบวัด 0.05 - 0.20 mm',
      importance: 'essential',
      tip: 'Honda Wave: ไอดี 0.10mm, ไอเสีย 0.10mm | PCX/Click: ไอดี 0.16mm, ไอเสีย 0.25mm',
    });

    tools.push({
      name: 'ประแจตั้งวาล์วหัวสี่เหลี่ยม + ประแจแหวนล็อก',
      category: 'special',
      spec: 'หัวสี่เหลี่ยม 3x3mm + ประแจแหวนเบอร์ 8 หรือ 9',
      importance: 'essential',
      tip: 'ใช้จับแกนตั้งวาล์วไม่ให้หมุนตามขณะขันล็อกน็อตตัวเมีย',
    });

    tools.push({
      name: 'ประแจตัวทีหรือลูกบล็อกหมุนข้อเหวี่ยงหาจุดมาร์ค TDC',
      category: 'general',
      spec: 'เบอร์ 14mm หรือ 17mm',
      importance: 'essential',
      tip: 'หมุนจานไฟทวนเข็มนาฬิกาให้มาร์คตัว T ตรงกับขีดบนแคร้งก์ในจังหวะอัดสุด',
    });

    tools.push({
      name: 'โอริงฝาครอบวาล์วสำรอง (O-Ring Replacement)',
      category: 'safety',
      spec: 'ทนความร้อนสูง',
      importance: 'recommended',
      tip: 'ตรวจเช็คโอริงเดิม หากบวมหรือแข็งกรอบควรเปลี่ยนใหม่ป้องกันน้ำมันซึม',
    });
  }

  // --- 3. Spark Plug & Ignition / No Start (หัวเทียน / สตาร์ทไม่ติด / ไฟไม่ออก) ---
  if (!isEBike && 
    symLower.includes('หัวเทียน') ||
    symLower.includes('สตาร์ทไม่ติด') ||
    symLower.includes('ไฟไม่ออก') ||
    symLower.includes('วอด') ||
    symLower.includes('สะดุด') ||
    symLower.includes('ไฟกระพริบ')
  ) {
    const isSmallPlug = modelLower.includes('pcx') || modelLower.includes('click') || modelLower.includes('nmax') || modelLower.includes('aerox');
    tools.push({
      name: 'บล็อกขันหัวเทียนชนิดบางพร้อมยางดึง (Spark Plug Socket)',
      category: 'special',
      spec: isSmallPlug ? 'เบอร์ 14mm ชนิดผนังบาง (PCX/Click/NMAX)' : 'เบอร์ 16mm (Wave/Scoopy/ทั่วไป)',
      importance: 'essential',
      tip: 'ควรใช้บล็อกที่มีแหวนยางหรือแม่เหล็กดูด เพื่อป้องกันกระเบื้องหัวเทียนแตก',
    });

    tools.push({
      name: 'ดิจิทัลมัลติมิเตอร์ (Digital Multimeter)',
      category: 'measuring',
      spec: 'Auto-range วัด DC Volt และ Ohm (ความต้านทาน)',
      importance: 'essential',
      tip: 'วัดแรงดันไฟแบตเตอรี่ (ต้อง >12.4V) และวัดความต้านทานคอยล์จุดระเบิด (Primary / Secondary Coil)',
    });

    tools.push({
      name: 'เกจตั้งระยะเขี้ยวหัวเทียน (Spark Plug Gap Gauge)',
      category: 'measuring',
      spec: 'ระยะมาตรฐาน 0.8 - 0.9 mm',
      importance: 'recommended',
      tip: 'ตรวจเช็คระยะเขี้ยวหัวเทียนใหม่ก่อนใส่ทุกครั้ง',
    });
  }

  // --- 4. Fuel Injection (PGM-FI), Fuel Pump, Throttle Body (หัวฉีด, ปั๊มติ๊ก, ลิ้นเร่ง) ---
  if (!isEBike && 
    symLower.includes('หัวฉีด') ||
    symLower.includes('ปั๊มติ๊ก') ||
    symLower.includes('แรงดันน้ำมัน') ||
    symLower.includes('ลิ้นเร่ง') ||
    symLower.includes('เรือนลิ้นเร่ง') ||
    symLower.includes('ไฟเครื่องโชว์') ||
    symLower.includes('โค้ด') ||
    symLower.includes('pgm-fi')
  ) {
    tools.push({
      name: 'เกจวัดแรงดันน้ำมันเชื้อเพลิง (Fuel Pressure Gauge)',
      category: 'measuring',
      spec: '0 - 6.0 bar พร้อมข้อต่อสวมเร็ว 6mm และ 8mm',
      importance: 'essential',
      tip: 'แรงดันปั๊มติ๊กปกติของ Honda PGM-FI ต้องคงที่ประมาณ 294 kPa (3.0 kgf/cm² หรือ 43 psi)',
    });

    tools.push({
      name: 'ปลั๊กตรวจเช็คและรีเซ็ตกล่อง DLC (SCS Service Connector)',
      category: 'special',
      spec: 'ขั้ว 4-Pin Honda DLC',
      importance: 'essential',
      tip: 'ใช้ช็อตสายสีน้ำเงิน/เขียว เพื่ออ่านโค้ดไฟกระพริบ MIL และรีเซ็ต TP Sensor / ECM',
    });

    tools.push({
      name: 'สเปรย์ล้างเรือนลิ้นเร่งสูตรปลอดภัยต่อเซนเซอร์ (Throttle Body Cleaner)',
      category: 'safety',
      spec: 'O2 & Catalytic Safe',
      importance: 'recommended',
      tip: 'ห้ามฉีดน้ำยาเข้าทางเซนเซอร์ MAP/TPS โดยตรง ให้ใช้ผ้าไมโครไฟเบอร์ชุบเช็ดคราบเขม่า',
    });

    tools.push({
      name: 'ประแจหัวท็อกซ์ดาว (Torx Bit/Key)',
      category: 'special',
      spec: 'T20 หรือ T25 แบบมีรูตรงกลาง (Tamper Proof)',
      importance: 'recommended',
      tip: 'สำหรับถอดน็อตยึดเซนเซอร์เรือนลิ้นเร่ง (TPS / IACV) ในบางรุ่น',
    });
  }

  // --- 5. Chain & Sprockets (โซ่-สเตอร์, สวิงอาร์ม) ---
  if (!isEBike && 
    isMopedGear ||
    symLower.includes('โซ่') ||
    symLower.includes('สเตอร์') ||
    symLower.includes('โซ่ตก') ||
    symLower.includes('โซ่หย่อน') ||
    symLower.includes('ลูกปืนล้อ')
  ) {
    tools.push({
      name: 'ตัวตัดและย้ำข้อต่อโซ่มอเตอร์ไซค์ (Chain Breaker Tool)',
      category: 'special',
      spec: 'รองรับเบอร์ 420, 428, 520',
      importance: 'essential',
      tip: 'หมุนแกนดันสลักโซ่ให้ตรงแกนข้อต่อ ป้องกันเข็มตอกคดงอ',
    });

    tools.push({
      name: 'ประแจแหวนข้างปากตายตั้งหางปลาโซ่',
      category: 'general',
      spec: 'เบอร์ 10, 12, 14, 19, 22 mm',
      importance: 'essential',
      tip: 'ตั้งระยะหย่อนโซ่ให้อยู่ที่ 20 - 30 mm ขณะรถตั้งขาตั้งคู่',
    });

    tools.push({
      name: 'ประแจปอนด์ขันน็อตแกนล้อหลังและน็อตสเตอร์',
      category: 'measuring',
      spec: '20 - 110 Nm',
      importance: 'recommended',
      tip: 'ขันน็อตเพลาล้อหลังตามสเปก 59 Nm (Wave) หรือ 88 Nm (รถสปอร์ต) เพื่อความปลอดภัยสูงสุด',
    });
  }

  // --- 6. Brake System (ผ้าเบรก, จานเบรก, ปั๊มบน/ล่าง, น้ำมันเบรก) ---
  if (
    symLower.includes('เบรก') ||
    symLower.includes('ก้านเบรก') ||
    symLower.includes('จานเบรก') ||
    symLower.includes('ปั๊มเบรก') ||
    symLower.includes('ผ้าเบรก') ||
    symLower.includes('ไล่ลม')
  ) {
    tools.push({
      name: 'ประแจหกเหลี่ยมขันสลักผ้าเบรก (Hex Key / Allen Bit)',
      category: 'general',
      spec: 'เบอร์ 5mm, 6mm, 8mm',
      importance: 'essential',
      tip: 'คลายสลักยึดผ้าเบรกก่อนถอดปั๊มเบรกออกจากขาจับ เพื่อความสะดวกในการออกแรง',
    });

    tools.push({
      name: 'ชุดสายยางใสและขวดไล่น้ำมันเบรก (Brake Bleeder Hose & Bottle)',
      category: 'special',
      spec: 'สายยางซิลิโคนทนน้ำมัน 5mm พร้อมประแจแหวนเบอร์ 8 หรือ 10',
      importance: 'essential',
      tip: 'ระวังอย่าให้น้ำมันเบรกหยดโดนสีตัวถังรถหรือพลาสติกเด็ดขาด ให้เตรียมน้ำเปล่าไว้ราดล้างทันที',
    });

    tools.push({
      name: 'คีมหรือเครื่องมือดันลูกสูบเบรกกลับ (Brake Piston Spreader)',
      category: 'special',
      spec: 'แบบเกลียวหมุนดันเรียบเสมอกัน',
      importance: 'recommended',
      tip: 'ทำความสะอาดคราบฝุ่นที่ลูกสูบเบรกก่อนดันกลับ ป้องกันซีลยางฉีกขาด',
    });
  }

  // --- 7. Engine Overhaul / Cylinder / Piston / Crankcase (ผ่าเครื่อง, คว้าน, ฟิตเครื่อง) ---
  if (!isEBike && 
    symLower.includes('ควันขาว') ||
    symLower.includes('ผ่าเครื่อง') ||
    symLower.includes('ฟิตเครื่อง') ||
    symLower.includes('ลูกสูบ') ||
    symLower.includes('แหวน') ||
    symLower.includes('เสื้อสูบ') ||
    symLower.includes('ก้านสูบ') ||
    symLower.includes('น้ำมันเครื่องแห้ง') ||
    symLower.includes('คว้าน')
  ) {
    tools.push({
      name: 'ประแจปอนด์ขันฝาสูบ (Precision Torque Wrench)',
      category: 'measuring',
      spec: '1/2 นิ้ว หรือ 3/8 นิ้ว (ช่วง 10 - 60 Nm)',
      importance: 'essential',
      tip: 'ขันน็อตเสาเสื้อสูบแบบทแยงไขว้ทีละสเต็ปตามสเปกคู่มือ ป้องกันฝาสูบโก่งและปะเก็นรั่ว',
    });

    tools.push({
      name: 'ตัวดูดจานไฟแม่เหล็ก (Magneto / Flywheel Puller)',
      category: 'special',
      spec: 'เกลียวกลับซ้าย/ขวา 27mm หรือ 28mm ตามรุ่น',
      importance: 'essential',
      tip: 'ห้ามใช้ค้อนตอกจานไฟเด็ดขาด เพราะจะทำให้ศูนย์เพลาข้อเหวี่ยงคดหรือแม่เหล็กแตก',
    });

    tools.push({
      name: 'คีมถอด-ใส่กิ๊บล็อกสลักลูกสูบ (Piston Pin Circlip Pliers)',
      category: 'special',
      spec: 'ปลายงอพิเศษกันสลิป',
      importance: 'essential',
      tip: 'ใช้ผ้าสะอาดอุดปากแคร้งก์ห้องข้อเหวี่ยงไว้ทุกครั้ง ป้องกันกิ๊บล็อกดีดหล่นเข้าไปในแคร้งก์',
    });

    tools.push({
      name: 'มีดขูดปะเก็นและแปรงทองเหลือง (Gasket Scraper)',
      category: 'general',
      spec: 'ใบมีดคาร์ไบด์หน้าเรียบ',
      importance: 'recommended',
      tip: 'ขูดคราบปะเก็นเดิมออกให้เรียบสนิทโดยไม่ให้ผิวหน้าประกบอลูมิเนียมเป็นรอยขีดลึก',
    });

    tools.push({
      name: 'ปลอกรัดสวมแหวนลูกสูบ (Piston Ring Compressor)',
      category: 'special',
      spec: 'สำหรับขนาดลูกสูบ 50 - 70 mm',
      importance: 'recommended',
      tip: 'จัดมุมปากแหวน 120 องศา และชโลมน้ำมันเครื่องที่ลูกสูบและกระบอกสูบก่อนดันเข้าเสื้อ',
    });
  }

  // --- 8. Front Fork & Suspension (โช้คหน้า, ซีลโช้ค, น้ำมันโช้ค) ---
  if (!isEBike && 
    symLower.includes('โช้ค') ||
    symLower.includes('ซีลโช้ค') ||
    symLower.includes('น้ำมันโช้ค') ||
    symLower.includes('กระแทก') ||
    symLower.includes('น้ำมันเยิ้ม')
  ) {
    tools.push({
      name: 'ประแจหกเหลี่ยมตัวยาวขันน็อตแกนโช้คก้นกระบอก',
      category: 'general',
      spec: 'เบอร์ 6mm หรือ 8mm ตัวยาว',
      importance: 'essential',
      tip: 'ใช้บล็อกกระแทกยิงน็อตใต้กระบอกโช้คขณะสปริงโช้คยังอยู่ในแกน จะช่วยจับไม่ให้แกนหมุนตาม',
    });

    tools.push({
      name: 'ตัวตอกซีลโช้คหน้า (Fork Seal Driver Tool)',
      category: 'special',
      spec: 'ปรับขนาดได้ 26 - 45 mm',
      importance: 'essential',
      tip: 'ตอกขอบซีลลงไปให้เสมอร่องกิ๊บล็อก ห้ามตอกโดนหน้าซีลด้านในเด็ดขาด',
    });

    tools.push({
      name: 'กระบอกตวงน้ำมันโช้คมีสเกลละเอียด (Graduated Measuring Cylinder)',
      category: 'measuring',
      spec: 'ขนาด 100 - 250 ml (ละเอียด 1 ml)',
      importance: 'essential',
      tip: 'ตวงปริมาณน้ำมันโช้คให้เท่ากันทั้งสองข้างอย่างแม่นยำตามสเปกโรงงาน (เช่น Wave 65cc, PCX 115cc)',
    });
  }

  // --- 9. Oil Change & Standard Service (ถ่ายน้ำมันเครื่อง / ไส้กรอง) ---
  if (!isEBike && 
    symLower.includes('น้ำมันเครื่อง') ||
    symLower.includes('ถ่ายน้ำมัน') ||
    symLower.includes('ไส้กรอง') ||
    symLower.includes('บำรุงรักษา') ||
    tools.length === 0
  ) {
    const isYamaha = modelLower.includes('yamaha') || modelLower.includes('filano') || modelLower.includes('nmax') || modelLower.includes('aerox');
    tools.push({
      name: 'ประแจแหวนหรือลูกบล็อกขันน็อตถ่ายน้ำมันเครื่อง',
      category: 'general',
      spec: isYamaha ? 'เบอร์ 17mm (Yamaha) หรือ 12mm' : 'เบอร์ 12mm (Honda)',
      importance: 'essential',
      tip: 'ห้ามใช้ประแจปากตายขันเพราะเหลี่ยมหัวน็อตอลูมิเนียมจะรูดได้ง่าย ขันกวดด้วยแรงพอตึงมือ (24 Nm)',
    });

    tools.push({
      name: 'ถาดรองน้ำมันเครื่องใช้แล้ว + กรวยเติมทรงยาว',
      category: 'safety',
      spec: 'ความจุอย่างน้อย 2 - 3 ลิตร ปากกรวยงอ',
      importance: 'essential',
      tip: 'ตรวจเช็คแหวนรองน็อตถ่าย (Crush Washer) หากแบนบี้ควรเปลี่ยนใหม่ป้องกันน้ำมันหยด',
    });
  }

  // --- 10. General Mechanical Hand Tools (ชุดเครื่องมือมือมาตรฐาน) ---
  addTool({
    name: 'ชุดประแจด้ามตัวที (T-Handle Sockets)',
    category: 'general',
    spec: 'เบอร์ 8, 10, 12, 14 mm',
    importance: 'essential',
    tip: 'เครื่องมือพื้นฐานอันดับ 1 ในการแกะชุดสีและถอดแคร้งก์เครื่องยนต์',
  });

  addTool({
    name: 'ไขควงตอกหัวแฉก (Impact Screwdriver)',
    category: 'general',
    spec: 'ดอก PH2 / PH3 ปลายชุบแข็ง',
    importance: 'recommended',
    tip: 'ใช้กับน็อตแฉกฝาครอบแคร้งก์หรือน็อตปั๊มน้ำมันเบรกที่ขันแน่นหรือขึ้นสนิม ป้องกันหัวแฉกรูด',
  });

  return tools;
}

/**
 * ข้อควรระวังความปลอดภัยของงาน (ตอนนี้มีของงานรถไฟฟ้า/EV)
 * ใช้คู่กับ getSuggestedTools ในหน้าต่างสร้างเคสและประวัติลูกค้า
 */
export function getJobPrecautions(bikeModel: string = '', symptoms: string = ''): string[] {
  const all = `${bikeModel || ''} ${symptoms || ''}`;
  if (!isEvBikeQuery(all)) return [];
  const spec = findEvBikeSpec(all);
  const axleTorque = spec ? (spec.torqueSpecs[0] || { value: '40-60 N.m' }).value : '40-60 N.m';
  return [
    spec ? `งานรถไฟฟ้า: ${spec.className}` : 'งานรถไฟฟ้า (ระบุแรงดันระบบและชนิดแบตเตอรี่ก่อนเริ่มงานเสมอ)',
    EV_SAFETY_RULES[0],
    EV_SAFETY_RULES[1],
    EV_SAFETY_RULES[2],
    EV_SAFETY_RULES[3],
    EV_SAFETY_RULES[4],
    EV_SAFETY_RULES[5],
    EV_SAFETY_RULES[6],
    `หลังซ่อมต้องทดสอบก่อนส่งรถ: บิดแล้วปล่อยรถหยุดทันที · บีบเบรกแล้วมอเตอร์ตัด · น็อตแกนล้อขัน ${axleTorque} และมีแหวนกันหมุนครบ`,
    'รถไฟฟ้าไม่มีวาล์ว/หัวเทียน/น้ำมันเครื่อง/สายพาน CVT — อย่าเตรียมเครื่องมือเครื่องยนต์สันดาปมาเกะกะงาน',
  ];
}

/**
 * Summarize all tools needed for a collection of repair jobs for batch preparation.
 */
export function summarizeBatchTools(jobs: Array<{ bikeModel?: string; symptoms?: string; title?: string }>): {
  totalTools: number;
  essentialTools: SuggestedToolItem[];
  specialTools: SuggestedToolItem[];
  measuringTools: SuggestedToolItem[];
  generalTools: SuggestedToolItem[];
} {
  const map = new Map<string, SuggestedToolItem>();

  jobs.forEach(job => {
    const model = job.bikeModel || '';
    const sym = `${job.symptoms || ''} ${job.title || ''}`;
    const tools = getSuggestedTools(model, sym);
    tools.forEach(t => {
      const key = `${t.name}-${t.spec || ''}`;
      if (!map.has(key)) {
        map.set(key, { ...t });
      }
    });
  });

  const all = Array.from(map.values());
  return {
    totalTools: all.length,
    essentialTools: all.filter(t => t.importance === 'essential'),
    specialTools: all.filter(t => t.category === 'special'),
    measuringTools: all.filter(t => t.category === 'measuring'),
    generalTools: all.filter(t => t.category === 'general'),
  };
}
