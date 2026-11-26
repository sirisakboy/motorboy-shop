// GET /api/parts/biggo?q= — ค้นแคตตาล็อกอะไหล่ยอดนิยม (mirror กฎฝั่ง Express เป๊ะ)
// ถ้าโหลดแคตตาล็อกจากโค้ดแอปไม่ได้ (เช่นถูก tree-shake ใน bundle) → ตอบ [] ฝั่ง client จะค้นในเครื่องต่อเอง
// กฎเดิม: มีคำรบกวน/ไม่ใช่การหาอะไหล่จริง → [] ; ห้ามแต่งอะไหล่ราคา 0 หรือชื่อ "ค้นหาอะไหล่:" เด็ดขาด
import { json, type Handler } from '../../_shared';

export const onRequestGet: Handler = async ({ request }) => {
  const rawQuery = (new URL(request.url).searchParams.get('q') || '').trim();
  const query = rawQuery.toLowerCase();
  if (!query) return json([]);

  // เจตนา "ตรวจบิล/สรุปยอด" ไม่ใช่การหาอะไหล่
  if (/(ตรวจ|เช็ค|validate).*(บิล|ใบเสร็จ|ยอด)|(สรุปยอด|รวมยอด)/.test(query)) return json([]);

  const noiseWords = [
    'สวัสดี', 'ครับ', 'ค่ะ', 'ลูกพี่', 'ช่างบอย', 'เป็นหยัง', 'สตาร์ทไม่ติด', 'ช่วยดู', 'ลูกค้า', 'คุณ',
    'ราคา', 'เท่าไหร่', 'กี่บาท', 'แนะนำ', 'วิธี', 'ทำยังไง', 'ทำไม', 'คืออะไร', 'ขอบคุณ', 'โอเค',
  ];
  const hasNoise = noiseWords.some((w) => query.includes(w));
  if (hasNoise && query.length > 20) return json([]);
  if (noiseWords.includes(query)) return json([]);

  try {
    const mod: any = await import('../../../src/services/biggoService.ts');
    const catalog: any[] = Array.isArray(mod?.POPULAR_PARTS_CATALOG) ? mod.POPULAR_PARTS_CATALOG : [];
    const matched = catalog.filter((item) => {
      const matchName = String(item.name || '').toLowerCase().includes(query);
      const matchPartNo = String(item.partNo || '').toLowerCase().includes(query);
      const matchModel = (item.compatibleModels || []).some(
        (m: string) => String(m).toLowerCase().includes(query) || query.includes(String(m).toLowerCase())
      );
      return matchName || matchPartNo || matchModel;
    });
    return json(matched);
  } catch {
    return json([]);
  }
};
