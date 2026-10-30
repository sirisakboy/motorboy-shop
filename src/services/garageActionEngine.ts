import { createAutoBill, toInvoiceLineItems, OWN_PARTS_WARRANTY, type BillMode } from './autoBillService';
import { GarageAction, GarageActionType } from '../types';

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

/**
 * Clean up text by removing raw garage_action code blocks
 * and parsing the JSON action payload.
 */
export function parseActionFromText(rawText: string): ParseResult {
  if (!rawText) return { cleanText: '', action: null };

  // 1. Look specifically for ```garage_action ... ```
  const codeBlockRegex = /```(?:garage_action)\s*([\s\S]*?)\s*```/;
  const match = rawText.match(codeBlockRegex);

  if (match) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && parsed.action && VALID_GARAGE_ACTIONS.has(parsed.action)) {
        const cleanText = rawText.replace(match[0], '').trim();
        return {
          cleanText,
          action: {
            id: `act-${Date.now()}`,
            type: parsed.action as GarageActionType,
            title: parsed.title || getActionDefaultTitle(parsed.action),
            status: 'pending_confirmation',
            summary: parsed.summary,
            data: parsed.data || {},
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        };
      }
    } catch {
      // Ignore parse failure
    }
  }

  // 2. Look for <!--GARAGE_ACTION:{...}-->
  const commentRegex = /<!--GARAGE_ACTION:([\s\S]*?)-->/;
  const commentMatch = rawText.match(commentRegex);
  if (commentMatch) {
    try {
      const parsed = JSON.parse(commentMatch[1]);
      if (parsed && parsed.action && VALID_GARAGE_ACTIONS.has(parsed.action)) {
        const cleanText = rawText.replace(commentMatch[0], '').trim();
        return {
          cleanText,
          action: {
            id: `act-${Date.now()}`,
            type: parsed.action as GarageActionType,
            title: parsed.title || getActionDefaultTitle(parsed.action),
            status: 'pending_confirmation',
            summary: parsed.summary,
            data: parsed.data || {},
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        };
      }
    } catch {
      // Ignore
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

/**
 * Detect direct user voice/text commands that ask AI to manage/execute shop actions immediately.
 * Returns action with status 'pending_confirmation' for user review.
 */
export function detectDirectCommand(text: string): GarageAction | null {
  if (!text) return null;

  // Clean up any markdown bold bullet template wrappers if present e.g. `- **รับรถ**: สั่ง "..."`
  let cleaned = text.trim();
  if (/^[-*\[\]\s]*\*\*[^*]+\*\*[:\s]*(?:สั่ง\s*)?"?/.test(cleaned)) {
    cleaned = cleaned.replace(/^[-*\[\]\s]*\*\*[^*]+\*\*[:\s]*(?:สั่ง\s*)?"?/, '');
  }
  const trimmed = cleaned.replace(/[\*"]+$/, '').trim() || text.trim();
  const lower = trimmed.toLowerCase();

  // กฎเหล็ก: ถ้าเป็นคำถาม, ปรึกษาอาการ, บริบทผังอะไหล่, หรือถามสเปกช่าง (ตั้งวาล์ว, ขันปอนด์, ทอร์ค) ห้ามสร้าง Action Card เด็ดขาด!
  // ยกเว้นถ้าขึ้นต้นด้วยคำสั่งระบบร้านชัดเจน เช่น รับรถ, ออกบิล, เปิดบิล, ทำใบเสนอราคา, ตัดสต็อก, บันทึกลูกค้า, ซิงค์, สแกนสต็อก
  const isShopVerbPrefix = /^(?:รับรถ|เปิดเคส|เปิดงานซ่อม|ออกบิล|เปิดบิล|ทำใบเสนอราคา|คิดเงิน|ตัดสต็อก|เบิกอะไหล่|เบิก|ลดสต็อก|เพิ่มสต็อก|รับเข้า|สแกนสต็อก|เช็คของใกล้หมด|เช็คสต็อกต่ำ|สั่งของเพิ่มสต็อก|เปลี่ยนสถานะ|อัปเดตสถานะ|ปรับสถานะ|บันทึกลูกค้า|เพิ่มลูกค้า|ซิงค์)/.test(trimmed);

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

  // 2. Scan low stock - ต้องเป็นคำสั่งชัดเจน
  if (
    /^(?:สแกนสต็อก|เช็คของใกล้หมด|เช็คสต็อกต่ำ|สแกนของใกล้หมด|สั่งของเพิ่มสต็อก)/i.test(trimmed) ||
    lower === 'สต็อกต่ำ' ||
    lower === 'อะไหล่ใกล้หมด'
  ) {
    return {
      id: `act-${Date.now()}`,
      type: 'scan_low_stock',
      title: 'สแกนสต็อกอะไหล่ที่ต้องสั่งเพิ่ม',
      status: 'pending_confirmation',
      summary: 'สแกนคลังสินค้าพบอะไหล่ที่สต็อกเหลือน้อยกว่าเกณฑ์ปลอดภัย',
      data: {},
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

  // 4. Stock deduction / addition command: ต้องขึ้นต้นด้วยกริยาเบิก/ตัดสต็อก
  const stockMatch = trimmed.match(/^(?:ตัดสต็อก|เบิกอะไหล่|เบิก|ลดสต็อก|เพิ่มสต็อก|รับเข้า)\s+([^\d]+?)\s*(\d+)\s*(?:ชิ้น|อัน|กระป๋อง|ขวด|ชุด|ลูก)?$/i);
  if (stockMatch) {
    const isAdd = trimmed.includes('เพิ่มสต็อก') || trimmed.includes('รับเข้า');
    const partName = stockMatch[1].trim();
    const qty = parseInt(stockMatch[2], 10) || 1;

    return {
      id: `act-${Date.now()}`,
      type: 'update_stock',
      title: isAdd ? `เพิ่มสต็อก: ${partName} (+${qty})` : `ตัดสต็อก: ${partName} (-${qty})`,
      status: 'pending_confirmation',
      summary: `${isAdd ? 'รับอะไหล่เข้าคลัง' : 'เบิกตัดสต็อกอะไหล่'} ${partName} จำนวน ${qty} รายการ`,
      data: {
        partName,
        operation: isAdd ? 'add' : 'deduct',
        quantity: qty,
      },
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
