// GET /api/parts/fiche/models — รุ่นรถทั้งหมดจากผังแท้ (แคช 1 ชม.)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, cacheGet, cacheSet } from '../../../_fiche';

export const onRequestGet: Handler = async () => {
  try {
    const key = 'fiche:models';
    const cached = cacheGet(key, 3_600_000);
    if (cached) return json(cached);
    const raw = await pssFetchText('Cart/GetWebModelList', { BrandId: '00001' });
    const list = JSON.parse(raw)
      .filter((m: any) => m && m.Value !== '00000')
      .map((m: any) => ({ id: String(m.Value), name: String(m.Text) }));
    const out = { models: list };
    cacheSet(key, out);
    return json(out);
  } catch {
    return json({ error: 'ดึงรุ่นรถจากผังแท้ไม่ได้ ลองใหม่จ้า' }, 502);
  }
};
