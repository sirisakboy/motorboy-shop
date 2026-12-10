import type { InventoryMutationOperation, InventoryStockMode } from '../types/chat';

const STOCK_UNITS = '(?:ชิ้น|อัน|กระป๋อง|ขวด|ชุด|ลูก|เส้น|คู่|แผ่น|กล่อง|แพ็ค|แพ็ก|ตัว|เม็ด|ลิตร|ถุง)?';
const INVENTORY_COMMAND_CLAUSE_SPLIT = /(?:[;\n]+|\s+(?:และ|กับ)\s+)/;

function parseStockClause(clause: string, inheritedMode?: InventoryStockMode): InventoryMutationOperation | null {
  const verbMatch = clause.trim().match(/^(ตัดสต็อก|เบิกอะไหล่|เบิก|ลดสต็อก|เพิ่มสต็อก|เติมสต็อก|รับเข้า|ตั้งสต็อก|กำหนดสต็อก)\s+([\s\S]+)$/i);
  let mode = inheritedMode;
  let body = clause.trim();
  if (verbMatch) {
    const verb = verbMatch[1];
    body = verbMatch[2].trim();
    mode = /^(?:เพิ่มสต็อก|เติมสต็อก|รับเข้า)$/i.test(verb)
      ? 'add'
      : /^(?:ตั้งสต็อก|กำหนดสต็อก)$/i.test(verb)
        ? 'set'
        : 'deduct';
  }
  if (!mode) return null;

  const stockMatch = body.match(new RegExp(`^(.+?)\\s+([+-]?)(\\d+)\\s*(${STOCK_UNITS})$`, 'i'));
  if (!stockMatch) return null;
  const partName = stockMatch[1].trim();
  const sign = stockMatch[2];
  const quantity = Number(stockMatch[3]);
  const unit = stockMatch[4]?.trim();
  if (!partName || !Number.isSafeInteger(quantity) || quantity < 0 || quantity > 999_999) return null;
  if (sign && mode === 'set') return null;
  const stockMode = sign === '+' ? 'add' : sign === '-' ? 'deduct' : mode;
  if (stockMode !== 'set' && quantity < 1) return null;
  return { partName, stockMode, quantity, unit: unit || undefined };
}

function parseInventoryUpdateClause(clause: string, inheritedStockMode?: InventoryStockMode): InventoryMutationOperation | null {
  const isExplicitMetadataCommand = /^(?:เปลี่ยน|ตั้ง|กำหนด|ปรับ)\s*(?:หมวดหมู่|หมวด|ราคาขายหน้าร้าน|ราคาขาย|ราคาหน้าร้าน|ราคาพร้อมบริการ|ราคาพร้อมติดตั้ง|ราคาติดตั้ง|ราคาบริการ)|^(?:ใช้|ตั้ง)\s*(?:ราคามาตรฐาน|ราคาตารางร้าน)/i.test(clause.trim());
  const stockOperation = parseStockClause(clause, isExplicitMetadataCommand ? undefined : inheritedStockMode);
  if (stockOperation) return stockOperation;

  const categoryMatch = clause.trim().match(/^(?:เปลี่ยน|ตั้ง|กำหนด|ปรับ)\s*(?:หมวดหมู่|หมวด)\s*(?:ของ\s*)?(.+?)\s*(?:เป็น|=)\s*(.{1,80})$/i);
  if (categoryMatch) {
    const partName = categoryMatch[1].trim();
    const category = categoryMatch[2].trim();
    if (partName && category) return { partName, category };
  }

  const pricePatterns: Array<{ field: 'sellPrice' | 'servicePrice'; pattern: RegExp }> = [
    {
      field: 'servicePrice',
      pattern: /^(?:ตั้ง|เปลี่ยน|ปรับ)\s*(?:ราคาพร้อมบริการ|ราคาพร้อมติดตั้ง|ราคาติดตั้ง|ราคาบริการ)\s*(?:ของ\s*)?(.+?)\s*(?:เป็น|=)\s*฿?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:บาท)?$/i,
    },
    {
      field: 'sellPrice',
      pattern: /^(?:ตั้ง|เปลี่ยน|ปรับ)\s*(?:ราคาขายหน้าร้าน|ราคาขาย|ราคาหน้าร้าน)\s*(?:ของ\s*)?(.+?)\s*(?:เป็น|=)\s*฿?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:บาท)?$/i,
    },
  ];
  for (const { field, pattern } of pricePatterns) {
    const priceMatch = clause.trim().match(pattern);
    if (!priceMatch) continue;
    const partName = priceMatch[1].trim();
    const price = Number(priceMatch[2].replace(/,/g, ''));
    if (partName && Number.isFinite(price) && price >= 0 && price <= 10_000_000) {
      return { partName, [field]: price };
    }
  }

  const catalogMatch = clause.trim().match(/^(?:ใช้|ตั้ง)\s*(?:ราคามาตรฐาน|ราคาตารางร้าน)\s*(?:ของ\s*)?(.+)$/i);
  if (catalogMatch?.[1].trim()) return { partName: catalogMatch[1].trim(), autoPrice: 'catalog' };
  return null;
}

/** Parse only explicit offline shop edits; ambiguous/free-form requests remain for the AI answer. */
export function parseOfflineInventoryUpdate(text: string): InventoryMutationOperation[] | null {
  const clauses = String(text || '').trim().split(INVENTORY_COMMAND_CLAUSE_SPLIT).map((clause) => clause.trim()).filter(Boolean);
  if (!clauses.length || clauses.length > 20) return null;

  const firstStockVerb = clauses[0].match(/^(ตัดสต็อก|เบิกอะไหล่|เบิก|ลดสต็อก|เพิ่มสต็อก|เติมสต็อก|รับเข้า|ตั้งสต็อก|กำหนดสต็อก)\s+/i)?.[1];
  const inheritedStockMode: InventoryStockMode | undefined = firstStockVerb
    ? /^(?:เพิ่มสต็อก|เติมสต็อก|รับเข้า)$/i.test(firstStockVerb)
      ? 'add'
      : /^(?:ตั้งสต็อก|กำหนดสต็อก)$/i.test(firstStockVerb)
        ? 'set'
        : 'deduct'
    : undefined;
  const operations = clauses.map((clause) => parseInventoryUpdateClause(clause, inheritedStockMode));
  if (operations.some((operation) => !operation)) return null;
  return operations as InventoryMutationOperation[];
}
