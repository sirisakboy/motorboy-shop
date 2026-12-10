// GET /api/parts/fiche/diagram — ผังระเบิด 1 หน้า: ภาพ base64 + รายการพาร์ท + พิกัดจิ้ม (เหมือนฝั่ง Express)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssParseArray, pssFailure, PssError, cacheGet, cacheSet, findTags, attr, elementById } from '../../../_fiche';
import { decodeHtmlEntities } from '../../../../src/lib/htmlEntities';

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
    // ภาพผังต้องเป็น data:image URL ที่ browser แสดงได้; ตรวจแยกการไม่มี element จาก src ที่รูปแบบผิด
    if (!imgSrc) throw new PssError('bad_html', 'ไม่พบภาพผังในหน้าที่ได้รับ');
    if (!/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(imgSrc)) {
      throw new PssError('invalid_data', 'พบ src ภาพผัง แต่ไม่ใช่ data:image URL ที่ระบบแสดงได้');
    }

    const partsList = pssParseArray(listRaw, 'รายการพาร์ทในผัง');
    if (partsList.length === 0) throw new PssError('empty_result', 'ต้นทางไม่มีรายการชิ้นส่วนสำหรับหน้าผังนี้');
    const partRows = partsList.filter((m) =>
      m && typeof m === 'object' && String(m.PART_NO ?? '').trim() && String(m.PICTURE_ID ?? '').trim()
    );
    if (partRows.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางส่งรายการพาร์ทมาแต่ไม่มีเบอร์และหมายเลขจุดเลือกที่อ่านได้');
    }
    const parts = partRows
      .map((m: any) => {
        const qty = Number(m.QTY_USE);
        return {
          marker: String(m.PICTURE_ID ?? '').trim(),
          partNo: String(m.PART_NO ?? '').trim(),
          name: decodeHtmlEntities(String(m.PART_NAME || '')),
          qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
        };
      });
    const byMarker = new Map(parts.map((p: any) => [p.marker, p]));

    const regions: any[] = [];
    for (const areaTag of findTags(html, 'area')) {
      const marker = attr(areaTag, 'data-region');
      const part = byMarker.get(marker);
      if (!part) continue;
      const coordTokens = attr(areaTag, 'coords').split(',').map((n) => n.trim());
      if (coordTokens.length < 4 || !coordTokens.slice(0, 4).every((n) => /^-?\d+$/.test(n))) continue;
      const nums = coordTokens.slice(0, 4).map(Number);
      regions.push({ marker, partNo: part.partNo, x1: nums[0], y1: nums[1], x2: nums[2], y2: nums[3] });
    }
    if (regions.length === 0) {
      throw new PssError('invalid_data', 'มีภาพและรายการพาร์ท แต่ไม่พบพิกัดจิ้มที่เชื่อมกับเบอร์อะไหล่');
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
