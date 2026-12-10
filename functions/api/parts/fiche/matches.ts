// GET /api/parts/fiche/matches — ผังของพาร์ทนี้อยู่รุ่น/หน้าไหนบ้าง
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssParseArray, pssFailure, cacheGet, cacheSet } from '../../../_fiche';
import { decodeHtmlEntities } from '../../../../src/lib/htmlEntities';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams;
  const productID = q.get('productID') || q.get('productId') || '';
  const brandID = q.get('brandID') || q.get('brandId') || '';
  const partNo = q.get('partNo') || '';
  if (!partNo) {
    return json(
      {
        error: 'ระบุเบอร์พาร์ท',
        reason: 'bad_input',
        hint: 'ส่งเบอร์พาร์ท (partNo) มากับคำขอ เพื่อดูว่าเบอร์นี้อยู่ในผังรุ่นไหนบ้าง',
      },
      400
    );
  }
  try {
    const key = `fiche:matches:${productID}:${brandID}:${partNo}`;
    const cached = cacheGet(key, 600_000);
    if (cached) return json(cached);
    const raw = await pssFetchText('PartInfo/GetImageListFromPartNo', {
      productID: String(productID),
      brandID: String(brandID),
      modelID: '',
      partNo: String(partNo),
    });
    const matches = pssParseArray(raw, 'ผังของเบอร์พาร์ท')
      .filter((m: any) =>
        m && String(m.ImageType ?? '').trim() !== '' && Number(m.ImageType) === 0
        && Number.isFinite(Number(m.PAGE_NO)) && Number(m.PAGE_NO) > 0 && String(m.MODEL_ID ?? '').trim()
      )
      .map((m: any) => ({
        productId: String(m.PRODUCT_ID || ''),
        brandId: String(m.BRAND_ID || ''),
        modelId: String(m.MODEL_ID || ''),
        lineNo: String(m.MODEL_LINE_NO || ''),
        modelName: decodeHtmlEntities(String(m.MODEL_MARKET_NAME || '')),
        year: String(m.MODEL_YEAR || ''),
        pageId: String(m.PAGE_ID || ''),
        pageNo: Number(m.PAGE_NO) || 0,
        pageName: [m.DESC1, m.DESC2].filter((d: any) => typeof d === 'string' && d).join(' / '),
      }));
    const out = { matches };
    cacheSet(key, out);
    return json(out);
  } catch (err) {
    return json(pssFailure(err, 'หาผังของพาร์ทนี้ไม่ได้'), 502);
  }
};
