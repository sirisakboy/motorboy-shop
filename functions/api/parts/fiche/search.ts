// GET /api/parts/fiche/search?q= — ค้นอะไหล่แท้ตามชื่อ/เบอร์พาร์ท (มีราคาแท้) แคช 10 นาที
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssParseArray, pssFailure, PssError, pssMoney, cacheGet, cacheSet } from '../../../_fiche';
import { decodeHtmlEntities } from '../../../../src/lib/htmlEntities';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams.get('q')?.trim().slice(0, 60) || '';
  if (!q) {
    return json(
      {
        error: 'ระบุคำค้น (ชื่อหรือเบอร์พาร์ท)',
        reason: 'bad_input',
        hint: 'พิมพ์ชื่ออะไหล่หรือเบอร์พาร์ทในช่องค้น แล้วระบบจะดึงราคาแท้จากผังให้',
      },
      400
    );
  }
  try {
    const key = `fiche:search:${q}`;
    const cached = cacheGet(key, 600_000);
    if (cached) return json(cached);
    const raw = await pssFetchText('Cart/GetPartList', { FilterPart: q });
    const parsed = pssParseArray(raw, 'ผลค้นอะไหล่แท้');
    if (parsed.length === 0) throw new PssError('empty_result', 'ค้นคำนี้แล้วต้นทางไม่มีรายการให้');
    const partRows = parsed.filter((m) => m && typeof m === 'object' && String(m.PART_NO ?? '').trim());
    if (partRows.length === 0) throw new PssError('invalid_data', 'ต้นทางส่งผลค้นมาแต่ไม่มีเบอร์พาร์ทที่อ่านได้');
    const items = partRows
      .slice(0, 30)
      .map((m: any) => ({
        productId: String(m.PRODUCT_ID || ''),
        brandId: String(m.BRAND_ID || ''),
        partNo: String(m.PART_NO ?? '').trim(),
        name: decodeHtmlEntities(String(m.PART_NAME || '')),
        qty: Number.isFinite(Number(m.QTY_USE)) && Number(m.QTY_USE) > 0 ? Number(m.QTY_USE) : 1,
        price: pssMoney(m, ['PRO_PRICE', 'PRICE', 'PRICEX', 'PRICE5']),
        retailPrice: pssMoney(m, ['PRICE5', 'PRICE', 'PRO_PRICE']),
        status: String(m.PRO_STATUS || m.DISC_STATUS || ''),
      }));
    const out = { items };
    cacheSet(key, out);
    return json(out);
  } catch (err) {
    return json(pssFailure(err, 'ค้นผังแท้ไม่ได้ ลองใหม่จ้า'), 502);
  }
};
