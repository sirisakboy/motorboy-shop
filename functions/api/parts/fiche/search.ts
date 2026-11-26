// GET /api/parts/fiche/search?q= — ค้นอะไหล่แท้ตามชื่อ/เบอร์พาร์ท (มีราคาแท้) แคช 10 นาที
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssMoney, cacheGet, cacheSet } from '../../../_fiche';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams.get('q')?.trim().slice(0, 60) || '';
  if (!q) return json({ error: 'ระบุคำค้น (ชื่อหรือเบอร์พาร์ท)' }, 400);
  try {
    const key = `fiche:search:${q}`;
    const cached = cacheGet(key, 600_000);
    if (cached) return json(cached);
    const raw = await pssFetchText('Cart/GetPartList', { FilterPart: q });
    const items = (JSON.parse(raw) as any[])
      .filter((m) => m && m.PART_NO)
      .slice(0, 30)
      .map((m: any) => ({
        productId: String(m.PRODUCT_ID || ''),
        brandId: String(m.BRAND_ID || ''),
        partNo: String(m.PART_NO || ''),
        name: String(m.PART_NAME || ''),
        qty: Number(m.QTY_USE) || 1,
        price: pssMoney(m, ['PRO_PRICE', 'PRICE', 'PRICEX', 'PRICE5']),
        retailPrice: pssMoney(m, ['PRICE5', 'PRICE', 'PRO_PRICE']),
        status: String(m.PRO_STATUS || m.DISC_STATUS || ''),
      }));
    const out = { items };
    cacheSet(key, out);
    return json(out);
  } catch {
    return json({ error: 'ค้นผังแท้ไม่ได้ ลองใหม่จ้า' }, 502);
  }
};
