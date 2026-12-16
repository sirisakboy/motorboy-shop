/**
 * "น้องบอยออฟไลน์" — AI ออฟไลน์ประจำร้าน บอย อะไหล่ยนต์ (พูดภาษาอีสาน)
 *
 * ทำไมต้องมีตัวนี้: ตอนไม่มีอินเทอร์เน็ต / Gemini ใช้ไม่ได้ / AI คลาวด์ล่ม
 * ร้านต้อง "ยังได้คำตอบ" เสมอ — ตัวนี้รันในเครื่องล้วน (ทั้งฝั่ง Express, Pages Functions และเบราว์เซอร์)
 * ไม่เรียกเน็ตสักครั้ง จึงตอบได้แม้โลกภายนอกดับ และเป็นชั้นท้ายสุดของแคสเคด (ดู CASCADE_TIERS ใน aiModelCatalog)
 *
 * เอกลักษณ์: พูดภาษาอีสานเป็นกันเอง (เด้อ/เนาะ/ดอก/บ่/สิ/มื้อนี้/เบิ่ง) แต่ตัวเลขและขั้นตอนต้องแม่นเหมือนช่าง
 * และต้อง "ซื่อสัตย์": บอกเสมอว่ากำลังตอบแบบออฟไลน์ ราคาเป็นช่วงจากประวัติบิลร้าน ต้องยืนยันหน้างาน
 *
 * ไฟล์นี้ห้าม import อะไรอื่น และห้ามใช้ window/document (ใช้ร่วมกันได้ทั้ง Node/Workers/เบราว์เซอร์)
 */

export const OFFLINE_AI_ID = 'offline-isan';
/** ชื่อโมเดลอย่างเป็นทางการของ AI ออฟไลน์ร้าน (ตามมติเจ้าของร้าน) — ใช้ใน meta/health/status */
export const OFFLINE_AI_MODEL = 'Local-0.1';
export const OFFLINE_AI_LABEL = 'น้องบอยออฟไลน์ — AI ออฟไลน์ของร้าน (ภาษาอีสาน)';
const TAG = `[AI ออฟไลน์ร้าน · ภาษาอีสาน · ${OFFLINE_AI_MODEL}]`;
const HONEST_TAIL =
  '\n\n⚠️ อันนี้น้องตอบแบบออฟไลน์เด้อ (บ่ได้ต่ออินเทอร์เน็ต) ราคาเป็นช่วงจากประวัติบิลของร้าน ต้องถอดเบิ่งหน้างานจริงก่อนฟันธงเด้อครับ';

export interface OfflineAppointments {
  today?: number;
  overdue?: number;
  next7Days?: number;
  upcoming?: string[];
}

/**
 * ข้อมูล "การใช้แอป/ในเครื่องร้าน" สำหรับตอบแบบออฟไลน์ — ตัวเลขต้องมาจากเครื่องจริงเท่านั้น
 * (ฝั่งเบราว์เซอร์ส่งมาได้ ฝั่งเซิร์ฟเวอร์ไม่มีข้อมูลนี้จึงไม่ต้องส่ง → คำตอบจะไม่มโนตัวเลข)
 */
export interface OfflineInventoryItem {
  name: string;
  partNo?: string;
  category?: string;
  stock?: number;
  minThreshold?: number;
  /** Units actually deducted on local shop invoices during the configured window. */
  soldUnitsInWindow?: number;
  averageDailyDemand?: number;
  daysOfCover?: number | null;
  suggestedOrderQty?: number;
  isLowStock?: boolean;
}

export interface OfflineAppInfo {
  /** ความเร็วเสียงพูด (TTS rate) ที่ตั้งไว้ตอนนี้ */
  speechRate?: number;
  conciseVoice?: boolean;
  /** สถานะซิงค์/ข้อมูลในเครื่อง */
  sync?: {
    isOnline?: boolean;
    pendingCount?: number;
    syncedCount?: number;
    archivedCount?: number;
    snapshotCount?: number;
    conflictCount?: number;
    centralKnowledgeCount?: number;
  };
  /** คลังสินค้าในเครื่อง — `items` มาจาก local inventory เท่านั้น (ไม่ใช่ราคาตลาดออนไลน์) */
  inventory?: {
    totalItems?: number;
    lowStockCount?: number;
    items?: OfflineInventoryItem[];
    /** false หากเป็นเพียงตัวอย่างบางส่วนจาก context ที่ส่งให้เซิร์ฟเวอร์ */
    itemsComplete?: boolean;
    /** Window and evidence for local, invoice-based demand calculations. */
    salesWindowDays?: number;
    targetCoverageDays?: number;
    invoicesReviewed?: number;
    invoicesWithRecordedDeductions?: number;
    salesDataAvailable?: boolean;
    categoryDemand?: Array<{ category: string; soldUnits: number; itemCount: number }>;
  };
  /** คิวงานนัดหมาย (ใช้กับสาขาคิวงาน) */
}

export interface OfflineCtx {
  appointments?: OfflineAppointments | null;
  /**
   * คำขอนี้แนบรูป/เฟรมวิดีโอมาด้วย แต่ชั้นออฟไลน์อ่านภาพไม่ได้
   * → ตอบตรงๆ ในคำตอบ (และให้ UI ขึ้นเตือน/มาสคอตท่างอน) ห้ามทำเหมือนวิเคราะห์แล้ว
   */
  mediaAttached?: boolean;
  app?: OfflineAppInfo | null;
}

/** ประวัติบิลจริงของร้าน (ตัวเลขนี้อ้างอิงได้จากชุดเทสต์ bill-logic) —ใช้ออฟไลน์ได้โดยไม่ต้อง import src/data */
const BILL_CASES: Array<{ keys: string[]; baht: number; note: string }> = [
  { keys: ['ไฟติดแต่บิดไม่ไป', 'ไฟติดแต่ไม่วิ่ง', 'บิดไม่ไป'], baht: 150, note: 'แนวตรวจ: สวิตช์ตัดไฟเบรก/มือเร่ง/คอนโทรลเลอร์' },
  { keys: ['วิ่งสะดุด', 'สะดุด', 'กระตุก'], baht: 340, note: 'แนวตรวจ: ระบบไฟ-จุดระเบิด/ท่อน้ำมันอุดตัน' },
  { keys: ['ชาร์จไม่เข้า', 'ชาร์จบ่เข้า'], baht: 4400, note: 'แนวตรวจ: ที่ชาร์จ/พอร์ต/BMS (งานรถไฟฟ้า)' },
  { keys: ['มือเร่งค้าง', 'รถพุ่งเอง'], baht: 280, note: 'อันตรายสุด: ตัดไฟทันที ห้ามขี่ทดสอบเด้อ' },
  { keys: ['bms'], baht: 6550, note: 'เปลี่ยน BMS ลิเธียมพร้อมตรวจเซลล์' },
  { keys: ['ลูกปืนดุม', 'มอเตอร์ดุม'], baht: 2420, note: 'มอเตอร์ดุม+ลูกปืน (งานรถไฟฟ้า)' },
  { keys: ['แรงตก', 'กำลังตก', 'ขึ้นเนินบ่ไหว'], baht: 3600, note: 'แนวตรวจ: เซลล์แบตเสื่อม/คอนโทรลเลอร์จำกัดกระแส' },
  { keys: ['เบรกไม่อยู่', 'เบรกบ่อยู่'], baht: 75, note: 'ผ้าเบรก/ปรับตั้งเบรก (เคส Wave 110i เคยจบที่ราคานี้)' },
];

const GENERAL_HINTS: Array<{ keys: string[]; tip: string }> = [
  {
    keys: ['ควันขาว', 'สตาร์ทยาก', 'สตาร์ทบ่ติด'],
    tip: 'ควันขาว+สตาร์ทยาก: แนวแรกเบิ่งหัวเทียนกับกรองอากาศก่อน เด้อ ถ้ายางตีนวาล์ว/แหวนลูกสูบสึกสิมีอาการกินน้ำมันเครื่องนำ — ถอดหัวเทียนเบิ่งเขม่าคือไวที่สุด',
  },
  {
    keys: ['เบรกดัง', 'เสียงเบรก'],
    tip: 'เบรกดัง: ส่วนใหญ่ผ้าเบรกหมดหรือจานเป็นร่อง — เบิ่งความหนาผ้าเบรกก่อน จานเป็นร่องลึกค่อยว่ากัน เด้อ',
  },
  {
    keys: ['โซ่', 'สเตอร์'],
    tip: 'โซ่ stretch/สเตอร์สึก: ดูดฟันสเตอร์ถ้าแหลมคือต้องเปลี่ยนชุดโซ่-สเตอร์ พร้อมตั้งความตึงตามสเปกรุ่น เด้อ',
  },
  {
    keys: ['แบตเตอรี่', 'แบตเสื่อม', 'สตาร์ทตอนเช้า'],
    tip: 'แบตเสื่อม: วัดแรงดันตอนเช้าต้อง ≥12.4V และตอนสตาร์ทห้ามตกต่ำกว่า 9.6V — ต่ำกว่านั้นคือแบตจบเด้อ อย่าฝืนชาร์จซ้ำๆ',
  },
];

const MEDIA_WARN =
  '\n⚠️ น้องเบิ่งรูป/เฟรมวิดีโอที่แนบมาบ่ได้เด้อ (Gemini Vision บ่พร้อม) — ข้างล่างนี้เป็นแนวตรวจจากข้อความที่เว้ามาอย่างเดียว ต้องเบิ่งของจริงหน้างานประกอบเด้อครับ';

function norm(s: string): string {
  return (s || '').toLowerCase().replace(/\s+/g, '');
}

function evIsan(): string {
  return `งานรถไฟฟ้าเด้อลูกพี่ น้องตอบจากคู่มือ EV ในระบบให้ก่อน (ออฟไลน์กะแม่นเด้อ)
ลำดับวินิจฉัยมาตรฐาน 350W (ไล่จากของถูกไปของแพง):
  1) สวิตช์ตัดไฟเบรกค้าง — ดึง-ปล่อยมือเบรกฟังเสียงคลิก หรือถอดปลั๊กสวิตช์ทดสอบชั่วคราว (ต้นเหตุอันดับ 1 ของ "ไฟติดแต่ไม่วิ่ง")
  2) มือเร่ง — วัดไฟเลี้ยง 4.5-5.5V สัญญาณ 0.8V (ปล่อย) → 3.5-4.2V (บิดสุด)
  3) ฮอลล์เซนเซอร์ — ไฟเลี้ยง ~5V หมุนล้อช้าๆ สัญญาณต้องสลับ 0V/5V ครบ 3 เส้น
  4) สายเฟส 3 เส้น — โอห์มต่ำใกล้เคียงกัน (0.1-1.0 โอห์ม) ห้ามลงกราวด์ตัวมอเตอร์
  5) ขั้วแบต/ปลั๊ก/ฟิวส์เมน — ขี้เกลือ/หลวม วัดแรงดัน "ขณะมีโหลด" (ตกเกิน 3-5V = แบตเสื่อมหรือขั้วหลวม)
  6) คอนโทรลเลอร์ 48V 350W — สงสัยท้ายสุด เพราะแพงและต้องแมตช์แรงดัน/กระแส/ชนิดฮอลล์
ค่ามาตรฐานไว้เทียบตอนวัด:
  • แบตเต็ม: ลิเธียม 48V (13S) = 54.6V · ลิเธียม 36V (10S) = 42.0V · ตะกั่ว 48V = 52-55V
  • ที่ชาร์จ: ลิเธียม 13S = 54.6V/2A · ตะกั่ว 48V ≈ 58.8V (bulk) — ห้ามใช้ข้ามชนิดแบตเด้อ
  • น็อตแกนมอเตอร์ 40-60 N.m · คาลิปเปอร์ 20-25 N.m · จานเบรก 10-12 N.m · ยาง 14x2.125/16x2.125 ลม 30-40 psi
ความปลอดภัย: ถอดปลั๊กแบตหลัก รอ 1-2 นาทีก่อนแตะสายไฟ · ห้ามให้สายเฟสแตะกันตอนแบตต่อ (MOSFET พังทันที) · แบตบวม/ร้อน/มีกลิ่น ห้ามชาร์จห้ามผ่า เด้อครับ
น้องยังไม่ฟันธงว่าเสียอะไรเด้อ — ต้องวัดด้วยมิเตอร์ก่อนเสมอ · กด "คู่มือซ่อมจักรยานไฟฟ้า" ที่แถบข้างเพื่อดูค่ามาตรฐาน/ตารางเช็คระยะ/ความปลอดภัยครบทุกหัวข้อเด้อ`;
}

/** สาขา "การใช้แอป/ข้อมูลในเครื่อง" — พอร์ตจาก fallback ฝั่งเบราว์เซอร์เดิมมาเป็นภาษาอีสาน */
function inventoryDemandIsan(msg: string, inventory: NonNullable<OfflineAppInfo['inventory']>): string | null {
  const demandIntent = /(?:ขายดี|ยอดขาย|ยอดใช้|ใช้ไป|ตัดไป|อัตราใช้|ความต้องการ|คาดการณ์|พยากรณ์|ควรสั่ง|ต้องสั่ง|ควรซื้อ|ต้องเติม|ควรเติม|สั่งเพิ่มอะไร|สั่งซื้ออะไร|ของที่ควรสั่ง|วางแผนสั่ง|วางแผนสต็อก|วางแผนรับของ|สต็อกอะไร|ควรสต็อก|สต็อกหมวดไหน|หมวดไหน|หมุนไว|หมุนเร็ว|วันพอ|พออีก|กี่วัน|เพียงพอ)/.test(msg);
  if (!demandIntent) return null;

  const items = Array.isArray(inventory.items)
    ? inventory.items.filter((item) => item && typeof item.name === 'string' && item.name.trim())
    : [];
  const windowDays = typeof inventory.salesWindowDays === 'number' && Number.isFinite(inventory.salesWindowDays) && inventory.salesWindowDays > 0
    ? Math.floor(inventory.salesWindowDays)
    : 30;
  const targetDays = typeof inventory.targetCoverageDays === 'number' && Number.isFinite(inventory.targetCoverageDays) && inventory.targetCoverageDays > 0
    ? Math.floor(inventory.targetCoverageDays)
    : 14;
  const totalItems = typeof inventory.totalItems === 'number' && Number.isFinite(inventory.totalItems) && inventory.totalItems >= 0
    ? inventory.totalItems
    : items.length;
  const lowItems = items.filter((item) => {
    const stock = typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : null;
    const threshold = typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : 5;
    return stock !== null && stock <= threshold;
  });
  const reportedLowCount = typeof inventory.lowStockCount === 'number' && Number.isFinite(inventory.lowStockCount) && inventory.lowStockCount >= 0
    ? inventory.lowStockCount
    : lowItems.length;

  if (inventory.salesDataAvailable !== true) {
    const lowSummary = reportedLowCount > 0
      ? `\nจากยอดคลังที่เห็น ${totalItems} รายการ มี ${reportedLowCount} รายการถึง/ต่ำกว่าเกณฑ์ขั้นต่ำที่ตั้งไว้`
      : '';
    const lowNames = lowItems.length > 0
      ? `\nรายการที่เห็นว่าเข้าเกณฑ์:\n${lowItems.slice(0, 8).map((item) => {
          const stock = typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : '?';
          const threshold = typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : 5;
          return `• ${item.name}: เหลือ ${stock} (ขั้นต่ำ ${threshold})`;
        }).join('\n')}`
      : '';
    const salesEvidenceNote = inventory.salesDataAvailable === false
      ? `ยังตรวจประวัติบิลในเครื่องช่วง ${windowDays} วันแล้ว แต่ไม่พบรายการตัดสต็อกที่จับคู่ได้`
      : 'บริบทที่น้องเห็นยังไม่มีประวัติบิล/ยอดตัดสต็อกให้ตรวจ';
    return `น้องมีข้อมูลคลังในเครื่อง ${totalItems} รายการเด้อ แต่${salesEvidenceNote} จึงยังจัดอันดับยอดใช้หรือคำนวณจำนวนซื้อจากความต้องการจริงบ่ได้ — นี่บ่ได้แปลว่าไม่มีความต้องการขาย${lowSummary}${lowNames}\n\nนี่เป็นการวิเคราะห์ตามกฎจากข้อมูลร้าน ไม่ใช่โมเดลสร้างคำตอบเอง; บันทึกบิล/การตัดสต็อกให้ครบก่อน แล้วค่อยให้บอทประเมินยอดใช้เด้อ`;
  }

  if (items.length === 0) {
    return `พบประวัติบิลที่มีการตัดสต็อกใน ${windowDays} วัน แต่คำขอนี้บ่มีรายชื่ออะไหล่ครบพอให้จับคู่เด้อ เปิดคลังในเครื่องหรือส่งรายการเต็มให้น้องก่อน`;
  }

  if (/(?:หมวด|ประเภท)/.test(msg)) {
    const groups = new Map<string, { soldUnits: number; itemCount: number }>();
    for (const item of items) {
      const sold = typeof item.soldUnitsInWindow === 'number' && Number.isFinite(item.soldUnitsInWindow) ? Math.max(0, item.soldUnitsInWindow) : 0;
      if (sold <= 0) continue;
      const category = typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'ไม่ระบุหมวด';
      const current = groups.get(category) || { soldUnits: 0, itemCount: 0 };
      current.soldUnits += sold;
      current.itemCount += 1;
      groups.set(category, current);
    }
    const ranked = Array.from(groups.entries()).sort((a, b) => b[1].soldUnits - a[1].soldUnits);
    if (ranked.length === 0) return `มีประวัติบิลใน ${windowDays} วัน แต่บ่พบยอดตัดที่จับคู่กับหมวดอะไหล่ในคลังได้เด้อ`;
    return `หมวดที่มียอดตัดจากบิลจริงสูงสุดใน ${windowDays} วัน (เรียงตามจำนวนหน่วยที่บันทึกได้) เด้อ:\n${ranked.slice(0, 6).map(([category, data], index) => ` ${index + 1}. ${category}: ${data.soldUnits} หน่วย จาก ${data.itemCount} รายการ`).join('\n')}\n\nข้อมูลนี้คือยอดตัดสต็อกจากบิลในเครื่องร้าน บ่ใช่ยอดตลาดทั้งหมด และบ่ได้รู้ฤดูกาล/ระยะเวลาส่ง/ขั้นต่ำสั่งซื้อเด้อ`;
  }

  const isOrderQuestion = /(?:ควรสั่ง|ควรซื้อ|สั่งซื้อ|ซื้อเพิ่ม|สั่งเพิ่ม|เติม|สต็อก|ความต้องการ|วางแผน|คาดการณ์|พยากรณ์)/.test(msg);
  const fromSales = items
    .filter((item) => (typeof item.soldUnitsInWindow === 'number' && item.soldUnitsInWindow > 0))
    .sort((a, b) => (Number(b.soldUnitsInWindow) || 0) - (Number(a.soldUnitsInWindow) || 0));
  const recommendations = items
    .filter((item) => item.isLowStock === true || (Number(item.suggestedOrderQty) || 0) > 0)
    .sort((a, b) => {
      if (a.stock === 0 && b.stock !== 0) return -1;
      if (b.stock === 0 && a.stock !== 0) return 1;
      if (a.isLowStock !== b.isLowStock) return a.isLowStock ? -1 : 1;
      const aCover = typeof a.daysOfCover === 'number' ? a.daysOfCover : Number.POSITIVE_INFINITY;
      const bCover = typeof b.daysOfCover === 'number' ? b.daysOfCover : Number.POSITIVE_INFINITY;
      return aCover - bCover || (Number(b.suggestedOrderQty) || 0) - (Number(a.suggestedOrderQty) || 0);
    });

  if (isOrderQuestion && recommendations.length > 0) {
    const lines = recommendations.slice(0, 10).map((item) => {
      const sold = Math.max(0, Math.floor(Number(item.soldUnitsInWindow) || 0));
      const stock = typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : 0;
      const threshold = typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : 5;
      const cover = typeof item.daysOfCover === 'number' && Number.isFinite(item.daysOfCover)
        ? `${item.daysOfCover.toLocaleString('th-TH', { maximumFractionDigits: 1 })} วัน`
        : 'ยังคำนวณวันพอไม่ได้';
      const orderQty = Math.max(0, Math.floor(Number(item.suggestedOrderQty) || 0));
      const reason = orderQty > 0
        ? `แนะนำพิจารณาเติม ${orderQty} หน่วย เพื่อให้ถึงเป้า ${targetDays} วัน (หรือขั้นต่ำ ${threshold} หน่วย)`
        : `เหลือ ${stock} หน่วย (ขั้นต่ำ ${threshold}) — ถึงเกณฑ์ให้ตรวจนับ/พิจารณาสั่ง`;
      return `• ${item.name}${item.partNo ? ` [${item.partNo}]` : ''}: ใช้ ${sold} หน่วย/${windowDays} วัน, เหลือ ${stock}, พอประมาณ ${cover}; ${reason}`;
    });
    const more = recommendations.length > 10 ? `\n• ยังมีอีก ${recommendations.length - 10} รายการในรายงานคลัง` : '';
    return `วิเคราะห์จากบิลที่บันทึกการตัดสต็อกในเครื่อง ${windowDays} วันเด้อ (มี ${inventory.invoicesWithRecordedDeductions ?? 0} บิลที่จับคู่รายการได้):\n${lines.join('\n')}${more}\n\nสูตรตรวจสอบได้: อัตราใช้เฉลี่ย = หน่วยที่ตัดจริง ÷ ${windowDays}; เป้าสต็อก = ค่าสูงสุดระหว่างขั้นต่ำกับยอดเฉลี่ย × ${targetDays} วัน; จำนวนเติม = เป้าสต็อก − ของคงเหลือ (ไม่ติดลบ)\nข้อจำกัด: ไม่รวมสินค้าที่ยังไม่ได้ผูกกับคลัง/บิลที่ไม่มี deductedParts และยังไม่รู้ระยะเวลาซัพพลายเออร์, MOQ, ฤดูกาล หรือสต็อกหลายสาขา — ตรวจรายงานก่อนสั่งจริงเด้อ`;
  }

  if (fromSales.length > 0) {
    const ranked = fromSales.slice(0, 8).map((item, index) => {
      const sold = Math.max(0, Math.floor(Number(item.soldUnitsInWindow) || 0));
      return ` ${index + 1}. ${item.name}${item.partNo ? ` [${item.partNo}]` : ''}: ${sold} หน่วย/${windowDays} วัน`;
    });
    return `รายการที่มียอดตัดจากบิลจริงสูงสุดใน ${windowDays} วันเด้อ:\n${ranked.join('\n')}\nข้อมูลนี้สะท้อนเฉพาะบิลและอะไหล่ที่จับคู่กับคลังในเครื่องร้าน บ่ใช่ยอดขายตลาดทั้งหมด`;
  }
  return `มีบิลในช่วง ${windowDays} วัน แต่ยังไม่มีรายการตัดสต็อกที่ใช้คำนวณจำนวนเติมได้เด้อ`;
}

function inventoryLookupIsan(msg: string, app: OfflineAppInfo | null | undefined): string | null {
  const inventory = app?.inventory;
  if (!inventory) return null;

  const demandAnswer = inventoryDemandIsan(msg, inventory);
  if (demandAnswer) return demandAnswer;

  const lowStockIntent = /(?:ใกล้หมด|สต็อกต่ำ|ของหมด|เหลือน้อย|ต้องสั่ง|ต่ำกว่าเกณฑ์)/.test(msg);
  if (/(?:ราคา|กี่บาท)/.test(msg)) return null;

  const items = Array.isArray(inventory.items)
    ? Array.from(new Map(inventory.items
        .filter((item) => item && typeof item.name === 'string' && item.name.trim())
        .map((item) => [norm(item.partNo || item.name), item])).values())
    : [];
  const totalItems = typeof inventory.totalItems === 'number' && Number.isFinite(inventory.totalItems) && inventory.totalItems >= 0
    ? inventory.totalItems
    : undefined;
  const lowStockCount = typeof inventory.lowStockCount === 'number' && Number.isFinite(inventory.lowStockCount) && inventory.lowStockCount >= 0
    ? inventory.lowStockCount
    : undefined;
  const lookup = msg.replace(
    /(?:คลังอะไหล่|คลังสินค้า|สต็อก|สตอค|คลัง|อะไหล่|สินค้า|ของ|เหลือ|คงเหลือ|ยัง|อยู่|มี|จำนวน|เท่าไหร่|เท่าไร|กี่|ขวด|กระป๋อง|ชิ้น|อัน|ชุด|ลูก|เส้น|คู่|แผ่น|กล่อง|แพ็ค|ตัว|ไหม|มั้ย|หรือเปล่า|หรือไม่|ใกล้หมด|สต็อกต่ำ|ของหมด|เหลือน้อย|ต้องสั่ง|ต่ำกว่าเกณฑ์|รายการ|ทั้งหมด|อะไร|บ้าง|หน่อย|ช่วย|เช็ค|เช็ก|ตรวจสอบ|ดู|บอก|ในร้าน|ในคลัง|ร้าน|ครับ|ค่ะ|เด้อ|ที)/g,
    '',
  );
  const listIntent = /(?:รายการ(?:สต็อก|อะไหล่)|อะไหล่ในคลัง|ของในคลัง|คลังมี(?:อะไร|รายการ)|มีอะไรในคลัง|อะไหล่มีอะไร|สต็อกทั้งหมด|สตอคทั้งหมด)/.test(msg);
  const stockIntent = /(?:สต็อก|สตอค|คลัง|เหลือ|คงเหลือ|มี(?:อยู่|ไหม|มั้ย|กี่)|เช็ค|เช็ก|ตรวจสอบ|จำนวน|ใกล้หมด)/.test(msg);
  const inventoryWord = /(?:สต็อก|สตอค|คลัง|อะไหล่|สินค้า)/.test(msg);
  const itemMention = lookup.length >= 2 && items.some((item) => {
    const name = norm(item.name);
    const partNo = norm(item.partNo || '');
    return name.includes(lookup) || lookup.includes(name) || (partNo && partNo.includes(lookup));
  });
  const inventoryIntent = lowStockIntent || listIntent || inventoryWord || (stockIntent && itemMention);
  if (!inventoryIntent) return null;
  // "เปิดคลังอะไหล่" is an app command, not a request to look up an item named "เปิด".
  if (/^(?:เปิด|open|show)/.test(msg) && !lowStockIntent && !listIntent) return null;
  const exactMatches = lookup.length >= 2
    ? items.filter((item) => norm(item.name) === lookup || norm(item.partNo || '') === lookup)
    : [];
  const matches = exactMatches.length > 0
    ? exactMatches
    : lookup.length >= 2
      ? items.filter((item) => {
          const name = norm(item.name);
          const partNo = norm(item.partNo || '');
          return name.includes(lookup) || lookup.includes(name) || (partNo && partNo.includes(lookup));
        })
      : [];

  const stockValue = (item: OfflineInventoryItem): number | null => {
    return typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : null;
  };
  const thresholdValue = (item: OfflineInventoryItem): number => {
    return typeof item.minThreshold === 'number' && Number.isFinite(item.minThreshold) ? item.minThreshold : 5;
  };
  const itemLine = (item: OfflineInventoryItem): string => {
    const stock = stockValue(item);
    const threshold = thresholdValue(item);
    const status = stock === null ? 'ยังไม่มีจำนวนคงเหลือที่อ่านได้' : `เหลือ ${stock} หน่วยในระบบ${stock <= threshold ? ` (ใกล้หมด — เกณฑ์ขั้นต่ำ ${threshold})` : ` (เกณฑ์ขั้นต่ำ ${threshold})`}`;
    return `• ${item.name}${item.partNo ? ` [${item.partNo}]` : ''}: ${status}`;
  };

  if (matches.length === 1 && stockIntent) {
    return `ข้อมูลคลังในเครื่องร้านเด้อ:\n${itemLine(matches[0])}\nตัวเลขนี้อ่านจากสต็อกที่บันทึกไว้ในเครื่อง บ่ได้เชื่อมคลาวด์`;
  }
  if (matches.length > 1 && stockIntent) {
    return `คำค้นนี้ตรงกับอะไหล่หลายรายการเด้อลูกพี่ อย่าเพิ่งเลือกตัดสต็อกผิดตัวเด้อ:\n${matches.slice(0, 8).map(itemLine).join('\n')}\nระบุชื่อเต็มหรือเบอร์อะไหล่ (Part No.) อีกนิด น้องสิหาให้ตรงรายการ`;
  }

  if (lowStockIntent) {
    const lowItems = items.filter((item) => {
      const stock = stockValue(item);
      return stock !== null && stock <= thresholdValue(item);
    });
    if (lowItems.length === 0) {
      if (inventory.itemsComplete === false && lowStockCount !== undefined && lowStockCount > 0) {
        return `ข้อมูลคลังที่ส่งมาเห็นว่ามีของใกล้หมด ${lowStockCount} รายการ แต่รายชื่อที่แนบมายังไม่ครบเด้อ — กดเปิดคลังอะไหล่เพื่อดูรายการเต็มได้เลย`;
      }
      if (inventory.itemsComplete === false && items.length === 0 && lowStockCount === undefined) {
        return `ตอนนี้คำขอนี้บ่มีรายชื่อหรือยอดสรุปสต็อกที่อ่านได้เด้อ น้องยังยืนยันจำนวนของใกล้หมดบ่ได้ — เปิดคลังอะไหล่บนเครื่องเพื่อดูข้อมูลจริงได้เลย`;
      }
      return `จากคลังในเครื่องร้าน ${inventory.itemsComplete === false ? 'ในรายการที่ตรวจได้' : ''} ยังบ่พบอะไหล่ต่ำกว่าเกณฑ์เด้อ (เกณฑ์ตั้งอยู่ในข้อมูลของแต่ละรายการ)`;
    }
    const countLabel = lowStockCount !== undefined
      ? `${lowStockCount} รายการ`
      : inventory.itemsComplete === false
        ? `อย่างน้อย ${lowItems.length} รายการในข้อมูลที่เห็น`
        : `${lowItems.length} รายการ`;
    const partialNote = inventory.itemsComplete === false
      ? '\n• รายชื่อที่แนบมาเป็นเพียงบางส่วน — เปิดคลังอะไหล่เพื่อดูรายการเต็ม'
      : lowItems.length > 12
        ? '\n• แสดง 12 รายการแรก — เปิดคลังอะไหล่เพื่อดูทั้งหมด'
        : '';
    return `อะไหล่ใกล้หมดจากคลังในเครื่อง ${countLabel} เด้อ:\n${lowItems.slice(0, 12).map(itemLine).join('\n')}${partialNote}`;
  }

  if (listIntent) {
    if (items.length === 0) {
      if (inventory.itemsComplete === false && totalItems === undefined) {
        return `น้องเห็นเพียงบริบทสต็อกบางส่วน แต่ไม่มีรายชื่อหรือยอดรวมที่อ่านได้เด้อ กดเปิดคลังอะไหล่เพื่อดู/ค้นรายการจริงได้เลย`;
      }
      return inventory.itemsComplete === false
        ? `น้องเห็นข้อมูลสรุปคลัง ${totalItems} รายการ แต่ไม่มีรายชื่ออะไหล่ครบในคำขอนี้เด้อ กดเปิดคลังอะไหล่เพื่อดู/ค้นรายการจริงได้เลย`
        : `คลังอะไหล่ในเครื่องยังบ่มีรายการที่บันทึกไว้เด้อ`;
    }
    const shown = items.slice(0, 12);
    const totalLabel = totalItems !== undefined
      ? `${totalItems} รายการ`
      : inventory.itemsComplete === false
        ? 'บางส่วน'
        : `${items.length} รายการ`;
    return `รายการอะไหล่จากคลังในเครื่อง ${totalLabel} (แสดง ${shown.length} รายการแรก) เด้อ:\n${shown.map(itemLine).join('\n')}${(inventory.itemsComplete === false || items.length > shown.length) ? '\n• รายการที่แสดงอาจเป็นเพียงบางส่วน — เปิดคลังอะไหล่เพื่อดูทั้งหมด' : ''}`;
  }

  if (stockIntent && lookup.length >= 2) {
    return inventory.itemsComplete === false
      ? `ในรายการสต็อกที่น้องเห็นตอนนี้ยังบ่พบ "${lookup}" เด้อ (ข้อมูลที่ส่งมาเป็นเพียงบางส่วน) — เปิดคลังอะไหล่เพื่อค้นทั้งคลัง หรือระบุ Part No. ได้เลย`
      : `ในคลังเครื่องนี้ยังบ่พบอะไหล่ชื่อ "${lookup}" เด้อลูกพี่ — ลองเช็คชื่อสะกดหรือเบอร์อะไหล่ในคลังอีกที`;
  }

  return null;
}

function appUsageIsan(msg: string, app: OfflineAppInfo): string | null {
  if (/(ตั้งค่าเสียง|เสียงตอบ|พูดช้า|พูดเร็ว|ความเร็วเสียง|tts)/.test(msg)) {
    const rate = typeof app.speechRate === 'number' ? app.speechRate : 1;
    return `ตั้งค่าเสียงตอบได้ทันทีเด้อลูกพี่ (ออฟไลน์กะเฮ็ดได้):
  1. กดเมนู **ตั้งค่า** → แท็บ **เสียงและภาษา**
  2. ปรับ "ความเร็วเสียงพูด (TTS Rate)" เป็น 1.15x (กระชับไว) หรือ 1.35x (เร่งด่วน) — ตอนนี้ตั้งไว้ ${rate}x เด้อ
  3. เปิดสวิตช์ "สรุปสั้นตอนอ่านเสียง" ให้น้องนำด้วยใจความสำคัญ 1-2 ประโยคแรก${app.conciseVoice ? ' (ตอนนี้ออนอยู่)' : ''}`;
  }
  if (/(ภาษาอีสาน|ไทยกลาง|ต่างกันยังไง|ต่างกันอีหยัง|สำเนียง)/.test(msg)) {
    return `โหมดภาษาในแอปมี 3 แบบเด้อ:
  • **ภาษาอีสาน:** น้องตอบสำเนียงช่างอีสานเป็นกันเอง (เด้อครับลูกพี่/เบิ่งให้) แต่รหัสอะไหล่กับหน่วยสเปก N.m/mm ยังตรงรุ่น 100%
  • **ภาษาไทยกลาง:** สุภาพ อ่านง่าย เหมาะตอนเปิดจอให้ลูกค้าเบิ่งนำ
  • **อัตโนมัติ (แนะนำ):** สลับตามสำเนียงที่ช่างพิมพ์หรือเว้ามา
  เปลี่ยนได้ที่เมนู ตั้งค่า → แท็บ เสียงและภาษา เด้อ`;
  }
  if (app.sync && /(sync|ซิงค์|คลาวด์|dexie|indexeddb|ข้อมูลชนกัน|ออฟไลน์)/.test(msg)) {
    const s = app.sync;
    const networkStatus = s.isOnline === false ? 'ออฟไลน์ (ข้อมูลใหม่ยังอยู่ใน IndexedDB เครื่องนี้)' : s.isOnline === true ? 'ออนไลน์' : 'ไม่ทราบ';
    const cloudNote = s.isOnline === false
      ? 'ตอนออฟไลน์ รายการที่รอซิงค์ยังไม่ได้ส่งขึ้น Cloud Sync — รอให้เน็ตกลับมาก่อนเด้อ'
      : 'สถานะออนไลน์อย่างเดียวบ่ได้ยืนยันว่าซิงค์สำเร็จ — ตรวจผลล่าสุดในหน้าซิงค์เด้อ';
    return `สถานะข้อมูลในเครื่องร้านตอนนี้เด้อ:
  • เครือข่าย: ${networkStatus}
  • คิวส่งขึ้นคลาวด์: รอซิงค์ ${s.pendingCount ?? 0} รายการ · สถานะซิงค์แล้ว ${s.syncedCount ?? 0} รายการ · ประวัติเก่าที่เก็บ ${s.archivedCount ?? 0} รายการ
  • กันเขียนทับ: Snapshot ย้อนกลับ ${s.snapshotCount ?? 0} จุด · บันทึกข้อมูลชนกัน ${s.conflictCount ?? 0} รายการ
  • ความรู้กลางไร้ชื่อร้าน: ${s.centralKnowledgeCount ?? 0} หมวดหมู่
  ข้อมูลหลักยังอยู่ในเครื่องร้านเด้อ ${cloudNote}`;
  }
  if (app.inventory && /(เปิดใหม่|สต็อกอะไร|หมวดไหน|ควรสต็อก|วางแผนรับของ|ความต้องการ|ยอดขาย|ยอดใช้)/.test(msg)) {
    const inv = app.inventory;
    const totalLabel = typeof inv.totalItems === 'number' && Number.isFinite(inv.totalItems) && inv.totalItems >= 0
      ? `${inv.totalItems} รายการ`
      : 'ไม่ทราบยอดรวม';
    const lowStockLabel = typeof inv.lowStockCount === 'number' && Number.isFinite(inv.lowStockCount) && inv.lowStockCount >= 0
      ? `${inv.lowStockCount} รายการ`
      : 'ไม่ทราบจำนวน';
    return `น้องยังบ่มีข้อมูลบิลที่จับคู่กับคลังพอจะบอกหมวดขายดีเด้อ (คลังในเครื่อง ${totalLabel}, ถึงเกณฑ์ขั้นต่ำ ${lowStockLabel}) — อย่าเพิ่งยึดรายการอะไหล่ทั่วไปว่าเป็นยอดขายของร้าน\nให้บันทึกบิลและตัดสต็อกจริงก่อน แล้วค่อยคำนวณยอดใช้เฉลี่ย/จำนวนเติมจากข้อมูลในเครื่องได้เด้อ`;
  }
  return null;
}

/** หัวข้อที่คลังออฟไลน์ตอบได้ — ใช้บอกแผนก AI ว่าคำตอบนี้ "อิงของจริง" หรือแค่คำแนะนำทั่วไป */
export type OfflineTopic = 'appointments' | 'ev' | 'bill-price' | 'hint' | 'datetime' | 'app-usage' | 'greeting' | 'parts-knowledge' | 'none';

/**
 * หัวข้อที่ "อิงของจริง" (ข้อมูลในเครื่องร้านหรือคู่มือที่เขียนไว้ใน repo) — ไม่ใช่การเดา
 * แผนก AI ใช้ธงนี้ตัดสินใจว่าควรยอมให้เครื่องตอบเลย หรือควรยกให้โมเดลคลาวด์ตอบต่อ
 *   appointments = คิวงานจริงจากปฏิทินในเครื่อง · bill-price = ช่วงราคาจากบิลจริงของร้าน
 *   ev = คู่มือ EV 350W (ลำดับวินิจฉัย + ค่ามาตรฐาน) · datetime = นาฬิกาเครื่อง
 *   app-usage = สถานะซิงค์/สต็อก/การตั้งค่าจริงในเครื่อง
 *   parts-knowledge = คลังศัพท์ชิ้นส่วน/ความเข้าใจที่บันทึกไว้ (curated + ผังแท้ + ที่ออนไลน์สอนไว้)
 *     — ความรู้ถูก "ฉีดเข้า" ทางพารามิเตอร์ เพราะไฟล์นี้ห้ามมี import (ล็อกไว้ในเทสต์ cf)
 * ที่เหลือ (hint/greeting/none) เป็นคำแนะนำทั่วไป → ไม่นับว่าอิงของจริง
 */
export const OFFLINE_GROUNDED_TOPICS: OfflineTopic[] = ['appointments', 'bill-price', 'ev', 'datetime', 'app-usage', 'parts-knowledge'];

function composeOfflineIsan(
  message: string,
  ctx?: OfflineCtx,
  knowledgeText?: string | null,
): { text: string; realShopData: boolean; topic: OfflineTopic } {
  // Voice modes prepend the active repair context; strip that known prefix so a stock question
  // still matches the item name instead of the bike/customer metadata.
  const question = String(message || '').replace(/^\s*\[(?:รถที่กำลังซ่อมหน้าร้าน|ช่างกำลังซ่อมหน้าร้าน):[^\]]*\]\s*/i, '');
  const msg = norm(question);

  // คำถามสต็อกต้องยึดจำนวนในคลังร้านก่อนคลังศัพท์ชิ้นส่วนหรือคำแนะนำทั่วไป
  const inventoryAnswer = inventoryLookupIsan(msg, ctx?.app);
  if (inventoryAnswer) return { realShopData: true, topic: 'app-usage', text: inventoryAnswer };

  // คลังความรู้ชิ้นส่วนตอบได้ = ตอบเลย (อิงของจริงในเครื่อง ไม่เผาโควต้าคลาวด์)
  if (knowledgeText) {
    return { realShopData: true, topic: 'parts-knowledge', text: knowledgeText };
  }

  if (/(คิว|นัด|นัดหมาย|จอง)/.test(msg) && ctx?.appointments) {
    const a = ctx.appointments;
    const today = Number(a.today) || 0;
    const overdue = Number(a.overdue) || 0;
    const next7 = Number(a.next7Days) || 0;
    const list = Array.isArray(a.upcoming) ? a.upcoming.slice(0, 5) : [];
    if (today === 0 && overdue === 0 && next7 === 0 && list.length === 0) {
      return {
        realShopData: true,
        topic: 'appointments',
        text: 'ตอนนี้ยังบ่มีคิวงานนัดไว้เด้อลูกพี่ อยากนัดลูกค้ากด "ปฏิทินนัดหมายงานซ่อม" ในแถบข้าง หรือเว้าได๋ว่า "นัดคุณ... มื้อใด เวลาใด" เดี๋ยวน้องจดให้ (คิวเก็บในเครื่องร้าน บ่ขึ้นคลาวด์เด้อ)',
      };
    }
    let body = `คิวงานในเครื่องร้านตอนนี้: มื้อนี้ ${today} คิว, เลยนัด ${overdue} คิว, 7 วันข้างหน้า ${next7} คิวเด้อครับ`;
    if (list.length) body += `\nนัดใกล้สุด:\n${list.map((l) => `• ${String(l).slice(0, 200)}`).join('\n')}`;
    if (overdue > 0) body += '\nมีงานเลยนัดอยู่ รีบโทรหาลูกค้าก่อนเด้อลูกพี่';
    return { realShopData: true, topic: 'appointments', text: body };
  }

  if (/(จักรยานไฟฟ้า|รถไฟฟ้า|อีไบค์|ebike|e-bike|มอเตอร์ดุม|ฮับมอเตอร์|คอนโทรลเลอร์|bms|มือเร่ง|ฮอลล์|ชาร์จไม่เข้า|ชาร์จบ่เข้า)/.test(msg)) {
    let body = evIsan();
    const hit = BILL_CASES.find((c) => c.keys.some((k) => msg.includes(norm(k))));
    if (hit) body += `\n\nแนวราคาจากบิลจริงของร้าน: ประมาณ ${hit.baht} บาท (${hit.note})`;
    return { realShopData: false, topic: 'ev', text: `${body}${HONEST_TAIL}` };
  }

  const bill = BILL_CASES.find((c) => c.keys.some((k) => msg.includes(norm(k))));
  if (bill) {
    return {
      realShopData: false,
      topic: 'bill-price',
      text: `อาการแนวนี้ร้านเฮาเคยปิดบิลประมาณ ${bill.baht} บาทเด้อลูกพี่\n${bill.note}\nลำดับช่างที่แนะนำ: เบิ่งของถูก/ง่ายก่อนเสมอ (สวิตช์-ปลั๊ก-ฟิวส์-สาย) ค่อยขยับไปตัวแพง (คอนโทรลเลอร์/มอเตอร์/BMS) — วัดด้วยมิเตอร์ก่อนฟันธงเด้อ${HONEST_TAIL}`,
    };
  }

  const hint = GENERAL_HINTS.find((h) => h.keys.some((k) => msg.includes(norm(k))));
  if (hint) return { realShopData: false, topic: 'hint', text: `${hint.tip}${HONEST_TAIL}` };

  if (/(วันอะไร|วันที่|วันนี้วัน|กี่โมง|เวลาเท่าไหร่|เดือนอะไร|ปีอะไร)/.test(msg)) {
    const d = new Intl.DateTimeFormat('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Bangkok' }).format(new Date());
    const t = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date());
    return { realShopData: true, topic: 'datetime', text: `มื้อนี้วัน${d} เวลา ${t} น. เด้อลูกพี่ (นาฬิกาเครื่องร้านเอง บ่ต้องต่อเน็ตดอก)` };
  }

  if (/(สวัสดี|หวัดดี|ว่าไง|เป็นไง|สบายดี|hello|hi)/.test(msg)) {
    return {
      realShopData: false,
      topic: 'greeting',
      text: 'สวัสดีเด้อลูกพี่! น้องบอยออฟไลน์ประจำการอยู่เด้อ — ตอนนี้ Gemini/เน็ตบ่สะดวก น้องสิช่วยจากความรู้ในเครื่องร้านไปก่อน มีหยังเว้ามาได้เลยเด้อ แชทใช้ Gemini ผ่าน server key แล้วสำรองด้วย Local-0.1 เด้อ',
    };
  }

  // คำถามแนว "ใช้แอปยังไง/ข้อมูลในเครื่อง" — ตอบได้ต่อเมื่อเครื่องส่งข้อมูลจริงมาให้ (ห้ามมโนตัวเลข)
  const appUsage = ctx?.app ? appUsageIsan(msg, ctx.app) : null;
  if (appUsage) return { realShopData: true, topic: 'app-usage', text: appUsage };

  return {
    realShopData: false,
    topic: 'none',
    text: `น้องบอยออฟไลน์เด้อลูกพี่ ตอนนี้เน็ต/AI คลาวด์บ่พร้อม น้องยังบ่มีคำตอบแม่นๆ สำหรับข้อนี้ในคลังออฟไลน์ แต่น้องช่วยได้แนวนี้เด้อ:
  • ถามอาการรถ+แนวราคา: เว้าอาการมาตรงๆ เช่น "ไฟติดแต่บิดไม่ไป" / "ชาร์จบ่เข้า" / "เบรกบ่อยู่"
  • งานรถไฟฟ้า/จักรยานไฟฟ้า: น้องมีคู่มือ EV ครบ (ลำดับวินิจฉัย สเปก 350W ความปลอดภัย)
  • คิวงานนัดหมาย: ถามว่า "มื้อนี้มีกี่คิว" ได้เลย (ข้อมูลจริงจากเครื่องร้าน)
  • เครื่องมือออฟไลน์ในแอป: ตารางวาล์ว / ผังสายไฟ / คู่มือ EV / สมุดโน๊ตเสียง — เปิดจากแถบข้างได้ทันทีเด้อ
  • แชทใช้ Gemini ผ่านคีย์ฝั่งเซิร์ฟเวอร์เมื่อพร้อม แล้วสำรองด้วย Local-0.1
  • Speech-to-text สำหรับ Notebook และ Android ใช้ Cloudflare Workers AI Whisper เมื่อ binding พร้อม; ถ้าไม่พร้อมให้พิมพ์เอง และไม่วิเคราะห์เสียงเครื่องยนต์
พอเน็ตและ Gemini กลับมาพร้อม ค่อยถามซ้ำได้เด้อครับ`,
  };
}

/**
 * "ลองถามเครื่องก่อน" สำหรับแผนกรู้เรื่องร้าน (ดู src/lib/aiDepartments.ts)
 *
 * ต่างจาก answerOfflineIsan ตรงที่ "คืนธงบอกด้วยว่าคำตอบมาจากข้อมูลจริงของร้านหรือเปล่า"
 * (`realShopData`) — เพราะแผนกนั้นตั้งใจให้ Local-0.1 ตอบก่อนคลาวด์ แต่ถ้าเครื่องไม่มีข้อมูลจริง
 * (ได้แค่คำแนะนำทั่วไป/คำทักทาย) ระบบต้อง "ยกให้ Gemini ตอบต่อ" ไม่ใช่ดันทุรังตอบมั่ว
 * ธงนี้มาจากตรรกะเดียวกันกับที่ใช้ตัดสินใจเตือนเรื่องสื่อแนบ จึงไม่มีการเดาเพิ่ม
 */
export function offlineIsanProbe(
  message: string,
  ctx?: OfflineCtx,
  knowledgeText?: string | null,
): { text: string; realShopData: boolean; topic: OfflineTopic; grounded: boolean } {
  const out = composeOfflineIsan(message, ctx, knowledgeText);
  const warn = ctx?.mediaAttached && !out.realShopData ? MEDIA_WARN : '';
  return {
    text: `${TAG}${warn}\n${out.text}`,
    realShopData: out.realShopData,
    topic: out.topic,
    // "อิงของจริง" = ข้อมูลในเครื่องร้านหรือคู่มือ EV ที่เขียนไว้ใน repo (ไม่ใช่คำแนะนำทั่วไป)
    grounded: OFFLINE_GROUNDED_TOPICS.includes(out.topic),
  };
}

/**
 * ตอบแบบออฟไลน์เป็นภาษาอีสาน — การันตีได้ข้อความเสมอ (ชั้นท้ายสุดของแคสเคด ห้ามล้ม)
 * รันได้ทุกที่: Express, Pages Functions และในเบราว์เซอร์ (ตอนเครื่องไม่มีเน็ตจริง)
 */
export function answerOfflineIsan(message: string, ctx?: OfflineCtx, knowledgeText?: string | null): string {
  const { text, realShopData } = composeOfflineIsan(message, ctx, knowledgeText);
  // แนบสื่อมาแต่อ่านไม่ได้ → บอกตรงๆ ทุกคำตอบ (ยกเว้นคำตอบที่เป็นข้อมูลจริงในเครื่อง เช่น คิวงาน/วันเวลา
  // เพราะไม่ได้เดาจากไฟล์แนบอยู่แล้ว เดี๋ยวช่างจะงงว่าเตือนทำไม)
  const warn = ctx?.mediaAttached && !realShopData ? MEDIA_WARN : '';
  return `${TAG}${warn}\n${text}`;
}
