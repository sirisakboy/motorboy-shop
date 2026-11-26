// GET /api/parts/fiche/pages — หน้าผังทั้งหมดของรุ่น (ภาพย่อ + ชื่อหน้า)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssAbsUrl, cacheGet, cacheSet, elementsByClass, attr, firstBoldText, firstImgSrc } from '../../../_fiche';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams;
  const productID = q.get('productID') || q.get('productId') || '';
  const brandID = q.get('brandID') || q.get('brandId') || '';
  const modelID = q.get('modelID') || q.get('modelId') || '';
  const lineNo = q.get('lineNo') || q.get('ModelLineNo') || '';
  if (!modelID) return json({ error: 'ระบุรุ่นรถ' }, 400);
  try {
    const key = `fiche:pages:${productID}:${brandID}:${modelID}:${lineNo}`;
    const cached = cacheGet(key, 600_000);
    if (cached) return json(cached);
    const body = await pssFetchText(
      'Cart/GetPartPicturesForModel',
      { productID, brandID, modelID, ModelLineNo: lineNo },
      'POST'
    );
    const pages: any[] = [];
    for (const el of elementsByClass(body, 'partpic')) {
      const pageNo = parseInt(attr(el.open, 'data-picpageno') || '0', 10) || 0;
      if (pageNo <= 0) continue;
      pages.push({
        pageNo,
        pageId: attr(el.open, 'data-picpageid'),
        name: firstBoldText(el.inner) || 'Picture',
        thumb: pssAbsUrl(firstImgSrc(el.inner)),
      });
    }
    const out = { pages };
    cacheSet(key, out);
    return json(out);
  } catch {
    return json({ error: 'ดึงหน้าผังไม่ได้' }, 502);
  }
};
