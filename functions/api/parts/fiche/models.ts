// GET /api/parts/fiche/models — รุ่นรถทั้งหมดจากผังแท้ (แคช 1 ชม.)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, pssParseArray, pssFailure, PssError, cacheGet, cacheSet } from '../../../_fiche';
import { decodeHtmlEntities } from '../../../../src/lib/htmlEntities';

export const onRequestGet: Handler = async () => {
  try {
    const key = 'fiche:models';
    const cached = cacheGet(key, 3_600_000);
    if (cached) return json(cached);
    const raw = await pssFetchText('Cart/GetWebModelList', { BrandId: '00001' });
    const upstreamModels = pssParseArray(raw, 'รายการรุ่นรถ');
    const candidates = upstreamModels.filter((m: any) => m && String(m.Value ?? '') !== '00000');
    const list = candidates
      .filter((m: any) => m.Value != null && String(m.Value).trim() && typeof m.Text === 'string' && m.Text.trim())
      .map((m: any) => ({ id: String(m.Value), name: decodeHtmlEntities(String(m.Text)).trim() }));
    if (candidates.length > 0 && list.length === 0) {
      throw new PssError('invalid_data', 'ต้นทางส่งรายการรุ่นรถมา แต่ไม่มีรหัส/ชื่อรุ่นที่อ่านได้');
    }
    if (list.length === 0) throw new PssError('empty_result', 'ต้นทางยังไม่มีรายการรุ่นรถให้เลือก');
    const out = { models: list };
    cacheSet(key, out);
    return json(out);
  } catch (err) {
    // บอกตรง ๆ ว่าพังแบบไหน (เน็ต/หมดเวลา/เขาบล็อก/โครงสร้างเปลี่ยน) ไม่ใช่ข้อความเดียวครอบจักรวาล
    return json(pssFailure(err, 'ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า'), 502);
  }
};
