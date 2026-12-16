import { createAutoBill, toInvoiceLineItems, OWN_PARTS_WARRANTY, type BillMode } from './autoBillService';
import { GarageAction, GarageActionType, type InventoryMutationOperation, type InventoryStockMode } from '../types';
import { parseOfflineInventoryUpdate } from './inventoryCommandParser';

/** รายการบิล 1 บรรทัด — ต้องเป็น object เสมอ (ห้ามส่ง string) */
export interface InvoiceLineItem {
  name: string;
  price: number;
  quantity: number;
  cost: number;
  type: 'part' | 'labor';
  note?: string;
  partNo?: string;
}

export interface ParseResult {
  cleanText: string;
  action: GarageAction | null;
}

export const VALID_GARAGE_ACTIONS = new Set<string>([
  'create_job',
  'create_invoice',
  'update_stock',
  'add_customer',
  'update_job_status',
  'schedule_calendar',
  'sync_store',
  'scan_low_stock',
  'open_tool',
]);

export const VALID_OPEN_TOOLS = new Set<string>([
  'valve_specs',
  'valve',
  'parts_diagram',
  'diagram',
  'fiche',
  'wiring',
  'sound_analyzer',
  'sound',
  'part_inspector',
  'inspector',
  'inventory',
  'stock',
  'customers',
  'customer',
  'history',
  'invoice',
  'bill',
  'notebook',
  'voice_call',
  'call',
  'hands_free',
  'drive',
  'backup',
  'tool_maintenance',
  'ai_memory',
  'memory',
  'calendar',
  'appointment',
  // คู่มือซ่อมจักรยานไฟฟ้า/รถไฟฟ้า (E-Bike 350W)
  'ev_manual',
  'ev',
  'ebike',
  'electric_bike',
  'schedule',
]);

function toPositiveFinite(v: unknown, fallback = 0): number {
  const n = typeof v === 'string' ? parseFloat(v) : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Strictly validate and normalize an action payload from AI or command parser.
 * All actions MUST begin with status 'pending_confirmation' so the user confirms manually.
 */
export function validateAndNormalizeAction(parsed: any): GarageAction | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const actionType = typeof parsed.action === 'string' ? parsed.action.trim() : typeof parsed.type === 'string' ? parsed.type.trim() : '';
  if (!VALID_GARAGE_ACTIONS.has(actionType)) return null;

  const rawData = parsed.data && typeof parsed.data === 'object' ? { ...parsed.data } : {};

  if (actionType === 'open_tool') {
    const tool = typeof rawData.tool === 'string' ? rawData.tool.trim().toLowerCase() : '';
    if (!tool || !VALID_OPEN_TOOLS.has(tool)) return null;
    rawData.tool = tool;
  }

  if (actionType === 'update_stock') {
    const normalizeOperation = (raw: any): InventoryMutationOperation | null => {
      if (!raw || typeof raw !== 'object') return null;
      const partName = typeof raw.partName === 'string' ? raw.partName.trim().slice(0, 120) : '';
      if (!partName) return null;

      const modeValue = raw.stockMode ?? raw.operation;
      const stockMode = modeValue === 'add' || modeValue === 'deduct' || modeValue === 'set'
        ? modeValue as InventoryStockMode
        : undefined;
      if (modeValue !== undefined && !stockMode) return null;

      const parseFiniteNumber = (value: unknown): number | null => {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value !== 'string' || !value.trim()) return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
      };

      let quantity: number | undefined;
      if (stockMode) {
        const parsedQuantity = parseFiniteNumber(raw.quantity);
        if (parsedQuantity === null || parsedQuantity < 0 || parsedQuantity > 999_999) return null;
        quantity = Math.floor(parsedQuantity);
        if (stockMode !== 'set' && quantity < 1) return null;
      } else if (raw.quantity !== undefined) {
        return null;
      }

      const readPrice = (value: unknown): number | undefined | null => {
        if (value === undefined) return undefined;
        const parsed = parseFiniteNumber(value);
        return parsed !== null && parsed >= 0 && parsed <= 10_000_000 ? parsed : null;
      };
      const sellPrice = readPrice(raw.sellPrice);
      const servicePrice = readPrice(raw.servicePrice);
      if (sellPrice === null || servicePrice === null) return null;

      const category = typeof raw.category === 'string' ? raw.category.trim().slice(0, 80) : undefined;
      if (raw.category !== undefined && (!category || typeof raw.category !== 'string')) return null;
      const autoPrice = raw.autoPrice === 'catalog'
        ? 'catalog'
        : raw.autoPrice === 'fill_missing' || raw.autoPrice === true
          ? 'fill_missing'
          : undefined;
      if (raw.autoPrice !== undefined && !autoPrice) return null;
      const hasMutation = Boolean(stockMode || category || sellPrice !== undefined || servicePrice !== undefined || autoPrice);
      if (!hasMutation) return null;

      if (raw.createIfMissing !== undefined && typeof raw.createIfMissing !== 'boolean') return null;
      const unit = typeof raw.unit === 'string' ? raw.unit.trim().slice(0, 16) : undefined;
      return {
        partName,
        stockMode,
        quantity,
        unit: unit || undefined,
        category: category || undefined,
        sellPrice,
        servicePrice,
        autoPrice,
        createIfMissing: raw.createIfMissing === true || (raw.createIfMissing !== false && stockMode === 'add'),
      };
    };

    if (rawData.operations !== undefined) {
      if (!Array.isArray(rawData.operations) || rawData.operations.length < 1 || rawData.operations.length > 20) return null;
      const operations = rawData.operations.map(normalizeOperation);
      if (operations.some((operation) => !operation)) return null;
      rawData.operations = operations;
      delete rawData.partName;
      delete rawData.operation;
      delete rawData.quantity;
    } else {
      const partName = typeof rawData.partName === 'string' ? rawData.partName.trim() : '';
      if (!partName || partName.length > 120) return null;
      // Keep the legacy single-item schema compatible with older model responses and saved cards.
      const legacyMode = rawData.stockMode ?? rawData.operation
        ?? (rawData.category !== undefined || rawData.sellPrice !== undefined || rawData.servicePrice !== undefined || rawData.autoPrice !== undefined ? undefined : 'deduct');
      const operation = normalizeOperation({ ...rawData, partName, stockMode: legacyMode });
      if (!operation) return null;
      rawData.partName = operation.partName;
      if (operation.stockMode) rawData.operation = operation.stockMode;
      else delete rawData.operation;
      if (operation.quantity !== undefined) rawData.quantity = operation.quantity;
      else delete rawData.quantity;
      if (operation.category !== undefined) rawData.category = operation.category;
      if (operation.sellPrice !== undefined) rawData.sellPrice = operation.sellPrice;
      if (operation.servicePrice !== undefined) rawData.servicePrice = operation.servicePrice;
      if (operation.autoPrice !== undefined) rawData.autoPrice = operation.autoPrice;
      if (operation.unit !== undefined) rawData.unit = operation.unit;
      if (operation.createIfMissing) rawData.createIfMissing = true;
    }
  }

  if (actionType === 'create_invoice') {
    if (Array.isArray(rawData.lineItems)) {
      rawData.lineItems = rawData.lineItems
        .filter((it: any) => it && typeof it === 'object' && typeof it.name === 'string' && it.name.trim().length > 0)
        .map((it: any) => ({
          name: String(it.name).trim().slice(0, 120),
          price: toPositiveFinite(it.price, 0),
          quantity: Math.max(1, Math.min(99, Math.floor(toPositiveFinite(it.quantity, 1) || 1))),
          cost: toPositiveFinite(it.cost, 0),
          type: it.type === 'labor' ? 'labor' : 'part',
          note: typeof it.note === 'string' ? it.note.slice(0, 120) : undefined,
          partNo: typeof it.partNo === 'string' ? it.partNo.slice(0, 40) : undefined,
        }));
    }
    if (rawData.laborFee !== undefined) rawData.laborFee = toPositiveFinite(rawData.laborFee, 0);
    if (rawData.partsTotal !== undefined) rawData.partsTotal = toPositiveFinite(rawData.partsTotal, 0);
    if (rawData.totalAmount !== undefined) rawData.totalAmount = toPositiveFinite(rawData.totalAmount, 0);
  }

  if (actionType === 'schedule_calendar') {
    // คิวงานของร้าน: ตรวจรูปแบบวัน/เวลาให้สะอาดก่อนเติมฟอร์ม (AI เสนอผิดรูปแบบจะได้ไม่พัง)
    // เก็บเป็น YYYY-MM-DD และ HH:mm ตามเวลาไทย — ถ้าแปลไม่ออกให้ทิ้งค่า ฟอร์มจะ default เป็นวันนี้
    const dateText = String(rawData.date || '').trim();
    const dm = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    rawData.date = dm ? dateText : '';
    const timeText = String(rawData.time || '').trim();
    const tm = timeText.match(/^(\d{1,2}):(\d{2})/);
    rawData.time = tm
      ? `${String(Math.min(23, Number(tm[1]))).padStart(2, '0')}:${String(Math.min(59, Number(tm[2]))).padStart(2, '0')}`
      : '';
    for (const key of ['customerName', 'phone', 'licensePlate', 'bikeModel', 'note']) {
      if (typeof rawData[key] === 'string') {
        const cap = key === 'note' ? 300 : key === 'bikeModel' ? 120 : 60;
        rawData[key] = rawData[key].trim().slice(0, cap) || undefined;
      } else if (rawData[key] !== undefined) {
        rawData[key] = undefined;
      }
    }
    const validKinds = new Set(['drop_off', 'pick_up', 'service', 'follow_up', 'warranty', 'other']);
    rawData.kind = validKinds.has(String(rawData.kind)) ? String(rawData.kind) : 'drop_off';
  }

  if (actionType === 'update_job_status') {
    const validStatuses = new Set(['pending', 'repairing', 'waiting_for_parts', 'completed']);
    if (!validStatuses.has(rawData.status)) {
      rawData.status = 'repairing';
    }
  }

  return {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: actionType as GarageActionType,
    title: (typeof parsed.title === 'string' && parsed.title.trim()) ? parsed.title.trim().slice(0, 140) : getActionDefaultTitle(actionType),
    status: 'pending_confirmation',
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 320) : undefined,
    data: rawData,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    validated: true,
  };
}

/**
 * Clean up text by removing raw garage_action code blocks
 * and parsing/validating the JSON action payload.
 */
export function parseActionFromText(rawText: string): ParseResult {
  if (!rawText) return { cleanText: '', action: null };

  // 1. Look specifically for ```garage_action ... ```
  const codeBlockRegex = /```(?:garage_action)\s*([\s\S]*?)\s*```/;
  const match = rawText.match(codeBlockRegex);

  if (match) {
    const cleanText = rawText.replace(match[0], '').trim();
    try {
      const parsed = JSON.parse(match[1]);
      const action = validateAndNormalizeAction(parsed);
      return { cleanText, action };
    } catch {
      return { cleanText, action: null };
    }
  }

  // 2. Look for <!--GARAGE_ACTION:{...}-->
  const commentRegex = /<!--GARAGE_ACTION:([\s\S]*?)-->/;
  const commentMatch = rawText.match(commentRegex);
  if (commentMatch) {
    const cleanText = rawText.replace(commentMatch[0], '').trim();
    try {
      const parsed = JSON.parse(commentMatch[1]);
      const action = validateAndNormalizeAction(parsed);
      return { cleanText, action };
    } catch {
      return { cleanText, action: null };
    }
  }

  return { cleanText: rawText, action: null };
}

function getActionDefaultTitle(actionType: string): string {
  switch (actionType) {
    case 'create_job':
      return 'เปิดเคสรับรถเข้าซ่อม';
    case 'create_invoice':
      return 'ออกบิลคิดเงิน & ใบเสนอราคา';
    case 'update_stock':
      return 'ปรับปรุงสต็อกอะไหล่';
    case 'add_customer':
      return 'บันทึกข้อมูลลูกค้าใหม่';
    case 'update_job_status':
      return 'อัปเดตสถานะงานซ่อม';
    case 'schedule_calendar':
      return 'นัดหมายงานซ่อมในปฏิทินร้าน';
    case 'sync_store':
      return 'สั่งซิงค์ข้อมูลร้านทั้งหมด';
    case 'scan_low_stock':
      return 'สแกนอะไหล่ใกล้หมด & รายการสั่งซื้อ';
    case 'open_tool':
      return 'เปิดเครื่องมือในระบบ';
    default:
      return 'จัดการระบบร้าน';
  }
}

const DIRECT_OPEN_TOOL_TARGETS: Array<{ tool: string; title: string; aliases: string[] }> = [
  { tool: 'inventory', title: 'คลังอะไหล่', aliases: ['คลังอะไหล่', 'คลังสินค้า', 'คลังสต็อก', 'สต็อกอะไหล่', 'คลัง', 'สต็อก', 'สตอค', 'inventory', 'stock'] },
  { tool: 'customers', title: 'ฐานข้อมูลลูกค้า', aliases: ['ฐานข้อมูลลูกค้า', 'รายชื่อลูกค้า', 'ลูกค้า', 'customers', 'customer'] },
  { tool: 'history', title: 'ประวัติงานซ่อม', aliases: ['ประวัติงานซ่อม', 'ประวัติซ่อม', 'ประวัติงาน', 'ประวัติ', 'history'] },
  { tool: 'calendar', title: 'ปฏิทินนัดหมาย', aliases: ['ปฏิทินนัดหมาย', 'ปฏิทิน', 'นัดหมาย', 'คิวงาน', 'calendar', 'appointment'] },
  { tool: 'invoice', title: 'ระบบบิล', aliases: ['หน้าบิล', 'ระบบบิล', 'ใบเสนอราคา', 'บิล', 'invoice', 'bill'] },
  { tool: 'valve_specs', title: 'ตารางสเปกวาล์ว', aliases: ['ตารางสเปกวาล์ว', 'ตารางวาล์ว', 'สเปกวาล์ว', 'ตั้งวาล์ว', 'วาล์ว', 'valve specs', 'valve'] },
  { tool: 'wiring', title: 'ผังวงจรไฟฟ้า', aliases: ['ผังสายไฟ', 'แผนผังสายไฟ', 'วงจรไฟฟ้า', 'สายไฟ', 'wiring diagram', 'wiring'] },
  { tool: 'parts_diagram', title: 'ผังอะไหล่', aliases: ['ผังระเบิดอะไหล่', 'ไดอะแกรมอะไหล่', 'ผังอะไหล่', 'parts diagram', 'fiche', 'ผัง', 'diagram'] },
  { tool: 'ev_manual', title: 'คู่มือซ่อมรถไฟฟ้า', aliases: ['คู่มือซ่อมจักรยานไฟฟ้า', 'คู่มือจักรยานไฟฟ้า', 'คู่มือรถไฟฟ้า', 'คู่มืออีไบค์', 'คู่มือ ev', 'ev manual', 'ebike', 'ev'] },
  { tool: 'sound_analyzer', title: 'เครื่องมือบันทึก/ฟังเสียงเครื่องยนต์', aliases: ['เครื่องมือบันทึกเสียงเครื่องยนต์', 'บันทึกเสียงเครื่องยนต์', 'ฟังเสียงเครื่องยนต์', 'อธิบายเสียงเครื่องยนต์', 'sound analyzer', 'sound'] },
  { tool: 'part_inspector', title: 'เครื่องมือตรวจอะไหล่', aliases: ['สแกนตรวจสภาพอะไหล่', 'กล้องตรวจอะไหล่', 'ตรวจสภาพอะไหล่', 'ตรวจอะไหล่', 'part inspector', 'inspector'] },
  { tool: 'notebook', title: 'สมุดจดงาน', aliases: ['สมุดโน้ตเสียง', 'สมุดโน๊ตเสียง', 'สมุดโน้ต', 'สมุดโน๊ต', 'สมุดจดงาน', 'สมุดจด', 'โน้ต', 'โน๊ต', 'notebook'] },
  { tool: 'voice_call', title: 'ระบบโทรสายด่วน', aliases: ['ระบบโทรสายด่วน', 'โทรสายด่วน', 'สายด่วน', 'โทร', 'voice call', 'call'] },
  { tool: 'hands_free', title: 'โหมดมือเลอะ', aliases: ['โหมดมือเลอะ', 'แฮนด์ฟรี', 'hands free', 'hands-free'] },
  { tool: 'backup', title: 'สำรองข้อมูลในเครื่อง', aliases: ['สำรองข้อมูล', 'ข้อมูลสำรอง', 'สแนปช็อต', 'backup', 'drive'] },
  { tool: 'tool_maintenance', title: 'คู่มือบำรุงรักษาเครื่องมือ', aliases: ['บำรุงรักษาเครื่องมือ', 'ดูแลเครื่องมือช่าง', 'เครื่องมือช่าง', 'tool maintenance'] },
  { tool: 'ai_memory', title: 'คลังความจำ AI', aliases: ['คลังความจำ ai', 'คลังความจำ', 'ความจำ ai', 'ai memory', 'memory'] },
];

export function createPendingOpenToolAction(tool: string, summary: string): GarageAction | null {
  const normalizedTool = typeof tool === 'string' ? tool.trim().toLowerCase() : '';
  if (!normalizedTool || !VALID_OPEN_TOOLS.has(normalizedTool)) return null;
  return validateAndNormalizeAction({
    type: 'open_tool',
    title: `เปิดเครื่องมือ: ${normalizedTool}`,
    summary,
    data: { tool: normalizedTool },
  });
}

function detectOpenToolCommand(text: string): { tool: string; title: string } | null {
  const match = text.trim().match(/^(?:(?:ขอ|ช่วย)\s*)?(?:เปิด|open|show)\s*(.+?)[.!?。]*$/i);
  if (!match) return null;

  const target = match[1]
    .replace(/(?:\s*(?:ให้หน่อย|หน่อย|ที|ด้วย|ได้ไหม|ได้มั้ย|ได้หรือไม่|ครับ|ค่ะ|จ้า|เด้อ|please))+$/i, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const compactTarget = target.replace(/\s+/g, '');
  const command = DIRECT_OPEN_TOOL_TARGETS.find((entry) =>
    entry.aliases.some((alias) => alias.replace(/\s+/g, '').toLowerCase() === compactTarget),
  );
  return command && VALID_OPEN_TOOLS.has(command.tool) ? { tool: command.tool, title: command.title } : null;
}

/**
 * Detect direct user voice/text commands that ask AI to manage/execute shop actions immediately.
 * Returns action with status 'pending_confirmation' for user review.
 */
export function detectDirectCommand(text: string): GarageAction | null {
  if (!text) return null;
  // The new-case wizard already saved these jobs; this longer prompt asks for diagnosis, not a second intake.
  if (/(?:กรุณาช่วยดำเนินการอย่างเป็นระบบ|วิเคราะห์สาเหตุหลักที่เป็นไปได้|แนบ action card)/i.test(text)) return null;

  // Clean up any markdown bold bullet template wrappers if present e.g. `- **รับรถ**: สั่ง "..."`
  let cleaned = text.trim();
  if (/^[-*\[\]\s]*\*\*[^*]+\*\*[:\s]*(?:สั่ง\s*)?"?/.test(cleaned)) {
    cleaned = cleaned.replace(/^[-*\[\]\s]*\*\*[^*]+\*\*[:\s]*(?:สั่ง\s*)?"?/, '');
  }
  const trimmed = cleaned.replace(/[\*"]+$/, '').trim() || text.trim();
  const lower = trimmed.toLowerCase();

  const openTool = detectOpenToolCommand(trimmed);
  if (openTool) {
    return {
      id: `act-${Date.now()}`,
      type: 'open_tool',
      title: `เปิด${openTool.title}`,
      status: 'pending_confirmation',
      summary: `เปิด${openTool.title}ในแอปหลังจากลูกพี่ยืนยัน (เครื่องมือนี้ใช้ข้อมูลในเครื่องได้เด้อ)`,
      data: { tool: openTool.tool },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // กฎเหล็ก: ถ้าเป็นคำถาม, ปรึกษาอาการ, บริบทผังอะไหล่, หรือถามสเปกช่าง (ตั้งวาล์ว, ขันปอนด์, ทอร์ค) ห้ามสร้าง Action Card เด็ดขาด!
  // ยกเว้นถ้าขึ้นต้นด้วยคำสั่งระบบร้านชัดเจน เช่น รับรถ, ออกบิล, เปิดบิล, ทำใบเสนอราคา, ตัดสต็อก, บันทึกลูกค้า, ซิงค์, สแกนสต็อก
  const isInventoryReviewPrefix = /^(?:(?:ช่วย|รบกวน)\s*)?(?:(?:วิเคราะห์|ประเมิน|วางแผน).{0,40}(?:สต็อก|สตอค|คลัง|ยอดขาย|ยอดใช้|ความต้องการ|ของใกล้หมด|สั่งซื้อ)|(?:ตรวจ|เช็ค|เช็ก|สแกน).{0,40}(?:สต็อก|สตอค|คลัง|ยอดใช้|ของใกล้หมด|ของหมด))/i.test(trimmed);
  const isShopVerbPrefix = /^(?:รับรถ|เปิดเคส|เปิดงานซ่อม|ออกบิล|เปิดบิล|ทำใบเสนอราคา|คิดเงิน|ตัดสต็อก|เบิกอะไหล่|เบิก|ลดสต็อก|เพิ่มสต็อก|เติมสต็อก|รับเข้า|ตั้งสต็อก|กำหนดสต็อก|เปลี่ยนหมวดหมู่|ตั้งหมวดหมู่|กำหนดหมวดหมู่|ปรับหมวดหมู่|เปลี่ยนหมวด|ตั้งหมวด|ปรับหมวด|ตั้งราคาขาย|เปลี่ยนราคาขาย|ปรับราคาขาย|ตั้งราคาพร้อม|เปลี่ยนราคาพร้อม|ปรับราคาพร้อม|ตั้งราคาติดตั้ง|ตั้งราคาหน้าร้าน|เปลี่ยนราคาหน้าร้าน|ปรับราคาหน้าร้าน|ใช้ราคามาตรฐาน|ตั้งราคามาตรฐาน|สแกนสต็อก|เช็คของใกล้หมด|เช็คสต็อกต่ำ|สั่งของเพิ่มสต็อก|เปลี่ยนสถานะ|อัปเดตสถานะ|ปรับสถานะ|บันทึกลูกค้า|เพิ่มลูกค้า|ซิงค์)/.test(trimmed) || isInventoryReviewPrefix;

  if (
    /(\?|ช่วย|ไหม|มั้ย|ยังไง|เท่าไหร่|อะไร|ทำไม|รบกวน|สอบถาม|วิธี|ขั้นตอน|สเปก|บริบท|ผัง|วาล์ว|ทอร์ค|ปอนด์|แรงขัน|ขัน|คู่มือ|ตาราง|ฟิลเลอร์)/i.test(trimmed) &&
    !isShopVerbPrefix
  ) {
    return null;
  }

  // 1. Sync store command (รวม "ซิงค์ข้อมูลร้านทั้งหมด" จากปุ่มลัด)
  if (
    lower === 'ซิงค์' ||
    lower === 'ซิงค์ข้อมูล' ||
    lower === 'ซิงค์ร้าน' ||
    lower === 'ซิงค์ข้อมูลร้าน' ||
    lower === 'ซิงค์ข้อมูลร้านทั้งหมด' ||
    lower.includes('ซิงข้อมูลด้วยบัญชี') ||
    lower === 'sync'
  ) {
    return {
      id: `act-${Date.now()}`,
      type: 'sync_store',
      title: 'สั่งซิงค์ข้อมูลร้านทั้งหมด',
      status: 'pending_confirmation',
      summary: 'ซิงค์ข้อมูลงานซ่อม ลูกค้า และสต็อกอะไหล่ผูกกับบัญชีร้านค้า',
      data: {},
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 2. Inventory review — threshold scan plus explainable local invoice-demand arithmetic.
  // A confirmation card opens the report; it never edits stock or submits purchase orders.
  if (
    /^(?:สแกนสต็อก|เช็คของใกล้หมด|เช็คสต็อกต่ำ|สแกนของใกล้หมด|สั่งของเพิ่มสต็อก)/i.test(trimmed) ||
    isInventoryReviewPrefix ||
    lower === 'สต็อกต่ำ' ||
    lower === 'อะไหล่ใกล้หมด'
  ) {
    return {
      id: `act-${Date.now()}`,
      type: 'scan_low_stock',
      title: 'วิเคราะห์ความต้องการและตรวจสต็อกอะไหล่',
      status: 'pending_confirmation',
      summary: 'เทียบสต็อกกับเกณฑ์ขั้นต่ำและยอดตัดจากบิลจริงตามช่วงที่ตั้งไว้ — เป็นรายงานแนะนำเท่านั้น ไม่มีการแก้สต็อกหรือสั่งซื้ออัตโนมัติ',
      data: { includeDemandAnalysis: true },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 3. Update job status - ต้องเป็นคำสั่งเปลี่ยนสถานะโดยตรง (ไม่ใช่ประโยค "กำลังซ่อม Wave 110i อยู่...")
  if (
    /^(?:เปลี่ยนสถานะ|อัปเดตสถานะ|ปรับสถานะ)/i.test(trimmed) ||
    /^(?:ซ่อมเสร็จแล้ว|ส่งมอบรถแล้ว|รออะไหล่แล้ว)$/i.test(trimmed)
  ) {
    let targetStatus: 'pending' | 'repairing' | 'waiting_for_parts' | 'completed' = 'repairing';
    let statusLabel = 'กำลังซ่อม';

    if (lower.includes('เสร็จ') || lower.includes('เรียบร้อย') || lower.includes('ส่งมอบ')) {
      targetStatus = 'completed';
      statusLabel = 'ซ่อมเสร็จแล้ว (พร้อมส่งมอบ)';
    } else if (lower.includes('รออะไหล่') || lower.includes('สั่งอะไหล่')) {
      targetStatus = 'waiting_for_parts';
      statusLabel = 'รออะไหล่';
    } else if (lower.includes('กำลังซ่อม') || lower.includes('เริ่มซ่อม')) {
      targetStatus = 'repairing';
      statusLabel = 'กำลังดำเนินการซ่อม';
    }

    return {
      id: `act-${Date.now()}`,
      type: 'update_job_status',
      title: 'ปรับเปลี่ยนสถานะงานซ่อม',
      status: 'pending_confirmation',
      summary: `เปลี่ยนสถานะเป็น "${statusLabel}"`,
      data: { status: targetStatus, statusLabel },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 4. Explicit inventory edits: batch stock, category, selling price and service price.
  // Every parsed operation still becomes a pending-confirmation card; nothing runs in the offline parser.
  const inventoryOperations = parseOfflineInventoryUpdate(trimmed);
  if (inventoryOperations?.length) {
    const singleStockOperation = inventoryOperations.length === 1
      && inventoryOperations[0].stockMode
      && inventoryOperations[0].quantity !== undefined
      && inventoryOperations[0].category === undefined
      && inventoryOperations[0].sellPrice === undefined
      && inventoryOperations[0].servicePrice === undefined
      && inventoryOperations[0].autoPrice === undefined;
    const operationSummary = inventoryOperations.map((operation) => {
      const stock = operation.stockMode === 'add'
        ? `เพิ่ม ${operation.quantity}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
        : operation.stockMode === 'deduct'
          ? `ตัด ${operation.quantity}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
          : operation.stockMode === 'set'
            ? `ตั้งคงเหลือ ${operation.quantity}${operation.unit ? ` ${operation.unit}` : ' ชิ้น'}`
            : '';
      return [
        operation.partName,
        stock,
        operation.category && `หมวด ${operation.category}`,
        operation.sellPrice !== undefined && `ขาย ฿${operation.sellPrice.toLocaleString()}`,
        operation.servicePrice !== undefined && `พร้อมบริการ ฿${operation.servicePrice.toLocaleString()}`,
        operation.autoPrice && 'ราคาจากตารางร้าน',
      ].filter(Boolean).join(' · ');
    });
    const actionData = singleStockOperation
      ? {
          partName: inventoryOperations[0].partName,
          operation: inventoryOperations[0].stockMode,
          quantity: inventoryOperations[0].quantity,
          unit: inventoryOperations[0].unit,
        }
      : { operations: inventoryOperations };
    return {
      id: `act-${Date.now()}`,
      type: 'update_stock',
      title: `ปรับข้อมูลคลัง ${inventoryOperations.length} รายการ`,
      status: 'pending_confirmation',
      summary: `ตรวจรายการก่อนยืนยัน: ${operationSummary.slice(0, 4).join(' | ')}${operationSummary.length > 4 ? ` และอีก ${operationSummary.length - 4} รายการ` : ''}`.slice(0, 320),
      data: actionData,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 5. Open new case / Job intake command:
  if (/^(?:รับรถ|เปิดเคส|เปิดงานซ่อม)(?:\s|$)/i.test(trimmed)) {
    const content = trimmed.replace(/^(?:รับรถ|เปิดเคส|เปิดงานซ่อม)\s*/i, '');
    let bikeModel = 'รถจักรยานยนต์หน้าร้าน';
    let customerName = 'ลูกค้าทั่วไป';
    let licensePlate = '';
    let symptoms = 'ตรวจเช็คตามระยะและอาการทั่วไป';

    const parts = content.split(/[\s,]+/);
    if (parts.length > 0) bikeModel = parts[0] + (parts[1] && !parts[1].includes('คุณ') && !parts[1].includes('ทะเบียน') ? ' ' + parts[1] : '');
    
    const custMatch = content.match(/(?:คุณ|ลูกค้า)\s*([^\s,]+)/);
    if (custMatch) customerName = custMatch[1];

    const plateMatch = content.match(/(?:ทะเบียน|ป้าย)\s*([^\s,]+(?:\s*[^\s,]+)?)/);
    if (plateMatch) licensePlate = plateMatch[1];

    const symMatch = content.match(/(?:อาการ|ปัญหา)\s*(.+)/);
    if (symMatch) symptoms = symMatch[1].trim();
    else if (content.includes('ไม่ติด') || content.includes('ดัง') || content.includes('รั่ว') || content.includes('ดับ')) {
      symptoms = content;
    }

    return {
      id: `act-${Date.now()}`,
      type: 'create_job',
      title: `เปิดเคสรับรถ: ${bikeModel}`,
      status: 'pending_confirmation',
      summary: `บันทึกรับรถ ${bikeModel} คุณ ${customerName} เข้าระบบร้าน`,
      data: {
        bikeModel,
        customerName,
        licensePlate,
        symptoms,
        status: 'repairing',
      },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 6. Direct quick bill / invoice — ต้องเป็นการสั่งทำบิลชัดเจน
  const isInvoiceOrder =
    /^(?:ออกบิล|เปิดบิล|ทำใบเสนอราคา)(?:\s|$)/i.test(trimmed) ||
    (/^คิดเงิน(?:\s|$)/i.test(trimmed) && /(?:บาท|ชิ้น|ค่าแรง|คุณ|ลูกค้า)/.test(trimmed) && !/(?:เท่าไหร่|ยังไง|ดีไหม|ไหม|มั้ย)/.test(trimmed));

  if (isInvoiceOrder) {
    const content = trimmed.replace(/^(?:ออกบิล|เปิดบิล|คิดเงิน|ทำใบเสนอราคา)\s*/i, '');

    let customerName = 'ลูกค้าหน้าร้าน';
    const custMatch = content.match(/(?:คุณ|ลูกค้า)\s*([^\s,]+)/);
    if (custMatch) customerName = custMatch[1];

    // โหมดราคา: ลูกค้านำอะไหล่มาเอง -> อะไหล่ 0฿ + เรทนำมาเอง (ยาง 60/โซ่ 50/อื่น +20%) + ประกันเฉพาะงานติดตั้ง
    // ตัวอย่าง: "ออกบิล คุณสมชาย เปลี่ยนโซ่สเตอร์ ลูกค้านำอะไหล่มาเอง"
    const billMode: BillMode = /(นำอะไหล่มาเอง|เอาอะไหล่มาเอง|มีของมา|ของลูกค้า|ลูกค้ามีของ|หิ้วอะไหล่มา|ของมาเอง|หิ้วของมา)/.test(content)
      ? 'own-parts'
      : 'shop';

    // สำรองแบบเดิม: มีแต่ตัวเลขลอยๆ ไม่มีชื่ออะไหล่ ("ออกบิล คุณวิชัย 140 60")
    let draft = createAutoBill(content, 'motorcycle', customerName, '', billMode);
    if (draft.items.length === 0) {
      const numbers = content.match(/\d+/g)?.map((n) => parseInt(n, 10)) || [];
      if (numbers.length > 0) {
        draft = {
          ...draft,
          items: [{ name: 'ค่าอะไหล่', unitPrice: numbers[0], kind: 'part', qty: 1, note: 'ยอดรวมที่ช่างแจ้ง', source: 'rule' }],
          partsTotal: numbers[0],
          grandTotal: numbers[0],
        };
      }
    }
    const lineItems: InvoiceLineItem[] = toInvoiceLineItems(draft);

    const itemLabels = lineItems.map((l) =>
      l.type === 'labor' ? `${l.name} ฿${l.price.toLocaleString()}` : `${l.name} x${l.quantity} ฿${(l.price * l.quantity).toLocaleString()}`
    );
    const modeLabel = billMode === 'own-parts' ? '🛍️ โหมดลูกค้านำอะไหล่มาเอง (เรทนำมาเอง) | ' : '';
    return {
      id: `act-${Date.now()}`,
      type: 'create_invoice',
      title: draft.packageName ? `ออกบิล${draft.packageName}` : `ออกบิลคิดเงิน: คุณ ${customerName}`,
      status: 'pending_confirmation',
      summary: lineItems.length > 0
        ? `${modeLabel}${draft.packageName ? `แพ็คเกจ: ${draft.packageName} — ` : ''}แยกแล้ว: ${itemLabels.join(' • ')} | รวม ฿${draft.grandTotal.toLocaleString()}${draft.priceRange ? ` (${draft.priceRange})` : ''}${draft.warranty ? ` (${draft.warranty})` : ''}`
        : `เปิดบิลให้คุณ ${customerName} (ยังไม่ระบุรายการ — กดยืนยันแล้วเพิ่มในบิลได้)`,
      data: {
        customerName,
        laborFee: draft.laborTotal,
        partsTotal: draft.partsTotal,
        totalAmount: draft.grandTotal,
        lineItems,
        billNo: draft.billNo,
        billMode,
        packageName: draft.packageName,
        warranty: draft.warranty || (billMode === 'own-parts' ? OWN_PARTS_WARRANTY : undefined),
        toolsToPrepare: draft.toolsToPrepare,
        symptoms: content.slice(0, 200),
      },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  // 7. Add customer command
  if (trimmed.startsWith('บันทึกลูกค้า') || trimmed.startsWith('เพิ่มลูกค้า')) {
    const content = trimmed.replace(/^(?:บันทึกลูกค้า|เพิ่มลูกค้า)\s*/i, '');
    let name = 'ลูกค้าใหม่';
    let phone = '';
    let licensePlate = '';
    let bikeModel = 'Honda Wave';

    const nameMatch = content.match(/(?:คุณ|ชื่อ)\s*([^\s,]+)/) || content.match(/^([^\s,]+)/);
    if (nameMatch) name = nameMatch[1];

    const phoneMatch = content.match(/(?:เบอร์|โทร|0\d{8,9})\s*(\d{9,10})?/);
    if (phoneMatch) phone = phoneMatch[1] || phoneMatch[0];

    const plateMatch = content.match(/(?:ทะเบียน|ป้าย)\s*([^\s,]+(?:\s*[^\s,]+)?)/);
    if (plateMatch) licensePlate = plateMatch[1];

    return {
      id: `act-${Date.now()}`,
      type: 'add_customer',
      title: `บันทึกข้อมูลลูกค้า: คุณ ${name}`,
      status: 'pending_confirmation',
      summary: `เพิ่มข้อมูลลูกค้าคุณ ${name} เบอร์ ${phone || '-'} ทะเบียน ${licensePlate || '-'}`,
      data: { name, phone, licensePlate, bikeModel },
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }

  return null;
}

/**
 * Build a safely-escaped, validated action marker for Local-0.1's direct-command fallback.
 * The consuming chat UI still parses the marker into a pending-confirmation action card;
 * this helper never executes a shop mutation or opens a tool.
 */
export function detectOfflineActionCard(text: string): { action: GarageAction; marker: string } | null {
  const commandText = String(text || '')
    .replace(/^\s*\[(?:รถที่กำลังซ่อมหน้าร้าน|ช่างกำลังซ่อมหน้าร้าน):[^\]]*\]\s*/i, '')
    .trim();
  const detected = detectDirectCommand(commandText);
  if (!detected) return null;
  const action = validateAndNormalizeAction(detected);
  if (!action) return null;

  const payload = JSON.stringify({
    type: action.type,
    title: action.title,
    summary: action.summary,
    data: action.data,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/--/g, '\\u002d\\u002d');

  return { action, marker: `<!--GARAGE_ACTION:${payload}-->` };
}
