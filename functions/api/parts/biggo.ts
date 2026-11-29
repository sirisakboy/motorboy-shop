// GET /api/parts/biggo?q= — ค้นแคตตาล็อกอะไหล่ยอดนิยมในเครื่อง (mirror กฎฝั่ง Express เป๊ะ)
// ตอบ { configured, query, items[] } — configured = ร้านตั้งใบรับรอง BigGo Open API ไว้แล้ว (env Secret)
// ถ้าโหลดแคตตาล็อกจากโค้ดแอปไม่ได้ (เช่นถูก tree-shake ใน bundle) → items: [] ฝั่ง client จะค้นในเครื่องต่อเอง
// กฎเดิม: มีคำรบกวน/ไม่ใช่การหาอะไหล่จริง → items: [] ; ห้ามแต่งอะไหล่ราคา 0 หรือชื่อ "ค้นหาอะไหล่:" เด็ดขาด
import { json, type Handler } from '../../_shared';
import { biggoConfigured } from '../../../src/lib/biggoOpenApi';

export const onRequestGet: Handler = async ({ request, env }) => {
  const rawQuery = (new URL(request.url).searchParams.get('q') || '').trim();
  const query = rawQuery.toLowerCase();
  const configured = biggoConfigured({
    clientId: String(env?.BIGGO_CLIENT_ID || ''),
    clientSecret: String(env?.BIGGO_CLIENT_SECRET || ''),
  });
  const reply = (items: any[]) => json({ configured, query, items });
  if (!query) return reply([]);

  // เจตนา "ตรวจบิล/สรุปยอด" ไม่ใช่การหาอะไหล่
  if (/(ตรวจ|เช็ค|validate).*(บิล|ใบเสร็จ|ยอด)|(สรุปยอด|รวมยอด)/.test(query)) return reply([]);

  const noiseWords = [
    'สวัสดี', 'ครับ', 'ค่ะ', 'ลูกพี่', 'ช่างบอย', 'เป็นหยัง', 'สตาร์ทไม่ติด', 'ช่วยดู', 'ลูกค้า', 'คุณ',
    'ราคา', 'เท่าไหร่', 'กี่บาท', 'แนะนำ', 'วิธี', 'ทำยังไง', 'ทำไม', 'คืออะไร', 'ขอบคุณ', 'โอเค',
  ];
  const hasNoise = noiseWords.some((w) => query.includes(w));
  if (hasNoise && query.length > 20) return reply([]);
  if (noiseWords.includes(query)) return reply([]);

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
    return reply(matched);
  } catch {
    return reply([]);
  }
};
