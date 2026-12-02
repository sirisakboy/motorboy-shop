// GET /api/parts/fiche/pages — หน้าผังทั้งหมดของรุ่น (ภาพย่อ + ชื่อหน้า)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssAbsUrl, pssFailure, PssError, cacheGet, cacheSet, elementsByClass, attr, firstBoldText, firstImgSrc } from '../../../_fiche';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams;
  const productID = q.get('productID') || q.get('productId') || '';
  const brandID = q.get('brandID') || q.get('brandId') || '';
  const modelID = q.get('modelID') || q.get('modelId') || '';
  const lineNo = q.get('lineNo') || q.get('ModelLineNo') || '';
  if (!modelID) {
    return json(
      {
        error: 'ระบุรุ่นรถ',
        reason: 'bad_input',
        hint: 'ส่ง modelID (และ productID/brandID ถ้ามี) มาเพื่อดึงหน้าผังทั้งหมดของรุ่นนั้น',
      },
      400
    );
  }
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
    // มี HTTP 200 แต่ไม่พบรายการหน้า — ยังสรุปไม่ได้ว่าไม่มีผังรุ่นนี้หรือ HTML ต้นทางเปลี่ยนรูปแบบ
    if (pages.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางไม่ส่งรายการหน้าผังที่อ่านได้ (ไม่พบ div.partpic; ต้องตรวจคำตอบจริงก่อนสรุปสาเหตุ)');
    }
    const out = { pages };
    cacheSet(key, out);
    return json(out);
  } catch (err) {
    return json(pssFailure(err, 'ดึงหน้าผังไม่ได้'), 502);
  }
};
