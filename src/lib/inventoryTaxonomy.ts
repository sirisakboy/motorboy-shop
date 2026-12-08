/**
 * Derived inventory groups for fast shop-floor filtering.
 * This never overwrites the stored category and never asserts vehicle fitment.
 */
export const INVENTORY_TAXONOMY = [
  { id: 'consumables', label: 'ของสิ้นเปลือง' },
  { id: 'wear', label: 'อะไหล่สึกหรอ' },
  { id: 'hard-parts', label: 'อะไหล่เครื่องยนต์/ชิ้นส่วนหลัก' },
  { id: 'other', label: 'อื่น ๆ' },
] as const;

export type InventoryTaxonomyId = typeof INVENTORY_TAXONOMY[number]['id'];

const TAXONOMY_PATTERNS: Record<InventoryTaxonomyId, RegExp> = {
  consumables: /น้ำมันเครื่อง|น้ำมันเบรก|น้ำมันเฟืองท้าย|น้ำยาหล่อเย็น|coolant|lubricant|หล่อลื่น|กรองอากาศ|กรองน้ำมัน|ไส้กรอง|หัวเทียน|ฟิวส์|หลอดไฟ|จาระบี/i,
  wear: /ผ้าเบรก|ผ้าเบรค|ยางนอก|ยางใน|ยางรถ|โซ่ขับ|โซ่สเตอร์|สเตอร์|สายพาน|คลัตช์|ลูกปืน|แบตเตอรี่|แบตแห้ง|โช้ค|ซีล|โอริง|จานเบรก/i,
  'hard-parts': /ลูกสูบ|แหวนลูกสูบ|เสื้อสูบ|ฝาสูบ|วาล์ว|วาวล์|เพลาลูกเบี้ยว|แคมชาฟ|ข้อเหวี่ยง|ก้านสูบ|ประเก็น|ปะเก็น|กระเดื่อง|เฟืองเกียร์|crankshaft|piston|cylinder|camshaft/i,
  other: /.*/,
};

export function classifyInventoryCategory(item: { name?: string; category?: string }): InventoryTaxonomyId {
  const source = `${item.category || ''} ${item.name || ''}`.trim();
  for (const id of ['consumables', 'wear', 'hard-parts'] as const) {
    if (TAXONOMY_PATTERNS[id].test(source)) return id;
  }
  return 'other';
}
