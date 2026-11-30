// GET /api/parts/fiche/diagram — ผังระเบิด 1 หน้า: ภาพ base64 + รายการพาร์ท + พิกัดจิ้ม (เหมือนฝั่ง Express)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssParseJson, pssFailure, PssError, cacheGet, cacheSet, findTags, attr, elementById } from '../../../_fiche';

export const onRequestGet: Handler = async ({ request }) => {
  const q = new URL(request.url).searchParams;
  const productID = q.get('productID') || q.get('productId') || '';
  const brandID = q.get('brandID') || q.get('brandId') || '';
  const modelID = q.get('modelID') || q.get('modelId') || '';
  const pageNo = q.get('pageNo') || q.get('PageNo') || '';
  if (!modelID || !pageNo) {
    return json(
      {
        error: 'ระบุรุ่นรถและเลขหน้า',
        reason: 'bad_input',
        hint: 'ต้องส่ง modelID + pageNo (ดูเลขหน้าได้จาก /api/parts/fiche/pages)',
      },
      400
    );
  }
  try {
    const key = `fiche:diagram:${productID}:${brandID}:${modelID}:${pageNo}`;
    // ภาพเป็น base64 ใหญ่ (หลาย MB) — แคชสั้น 5 นาทีกัน RAM isolate บวม
    const cached = cacheGet(key, 300_000);
    if (cached) return json(cached);

    const [html, listRaw] = await Promise.all([
      pssFetchText('Cart/FilePartPic', { productID, brandID, modelID, PageNo: pageNo }, 'POST'),
      pssFetchText('Cart/GetPartPicList', { productID, brandID, modelID, pageNo }, 'GET'),
    ]);

    const imgTag = elementById(html, 'partImage');
    const imgSrc = attr(imgTag, 'src');
    // ภาพผังแท้มาเป็น data URL (มีจุลภาคคั่น base64) — ถ้าไม่ใช่แปลว่าต้นทางเปลี่ยนโครงสร้างหน้า
    if (!imgSrc.includes(',')) throw new PssError('bad_html', 'ไม่พบภาพผังในหน้านี้ (ต้นทางอาจเปลี่ยนโครงสร้าง)');

    const partsList = pssParseJson(listRaw, 'รายการพาร์ทในผัง') as any[];
    const parts = partsList
      .filter((m) => m && m.PART_NO)
      .map((m: any) => ({
        marker: String(m.PICTURE_ID ?? ''),
        partNo: String(m.PART_NO || ''),
        name: String(m.PART_NAME || ''),
        qty: Number(m.QTY_USE) || 1,
      }));
    const byMarker = new Map(parts.map((p: any) => [p.marker, p]));

    const regions: any[] = [];
    for (const areaTag of findTags(html, 'area')) {
      const marker = attr(areaTag, 'data-region');
      const part = byMarker.get(marker);
      if (!part) continue;
      const nums = attr(areaTag, 'coords')
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => !Number.isNaN(n));
      if (nums.length < 4) continue;
      regions.push({ marker, partNo: part.partNo, x1: nums[0], y1: nums[1], x2: nums[2], y2: nums[3] });
    }

    const out = {
      title: attr(elementById(html, 'ImageName'), 'value') || 'ผังอะไหล่แท้',
      imageDataUrl: imgSrc,
      parts,
      regions,
    };
    cacheSet(key, out);
    return json(out);
  } catch (err) {
    return json(pssFailure(err, 'เปิดผังหน้านี้ไม่ได้'), 502);
  }
};
