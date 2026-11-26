// GET /api/parts/fiche/variants?modelId= — รุ่นย่อย/ปี ของโมเดล (เช่น Wave110i แยกปี)
import { json, type Handler } from '../../../_shared';
import { pssFetchText, cacheGet, cacheSet, elementsByClass, attr, firstBoldText } from '../../../_fiche';

export const onRequestGet: Handler = async ({ request }) => {
  const modelId = new URL(request.url).searchParams.get('modelId') || '';
  if (!modelId) return json({ error: 'ระบุรุ่นรถ' }, 400);
  try {
    const key = `fiche:variants:${modelId}`;
    const cached = cacheGet(key, 3_600_000);
    if (cached) return json(cached);
    const body = await pssFetchText('Cart/ChangeModel', { BrandId: '00001', ModelId: modelId });
    const variants: any[] = [];
    for (const el of elementsByClass(body, 'zoom-model')) {
      const mid = attr(el.open, 'data-pssmodel');
      if (!mid) continue;
      variants.push({
        productId: attr(el.open, 'data-pssproduct'),
        brandId: attr(el.open, 'data-pssbrand'),
        modelId: mid,
        lineNo: attr(el.open, 'data-detaillineno'),
        name: attr(el.open, 'data-modelname'),
        year: firstBoldText(el.inner).replace(/[^0-9]/g, ''),
      });
    }
    const out = { variants };
    cacheSet(key, out);
    return json(out);
  } catch {
    return json({ error: 'ดึงรุ่นย่อยไม่ได้' }, 502);
  }
};
