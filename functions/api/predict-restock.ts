// GET /api/predict-restock — คาดการณ์ของที่ควรสั่งเพิ่ม จากข้อมูลจริงใน D1
// (อะไหล่สต็อกเหลือน้อยจาก partEdits + อะไหล่ที่ใช้บ่อยจากเคสอาการที่ซิงค์ขึ้นมา)
// ไม่มีข้อมูล = ตอบตรงๆ ว่าไม่มี (503) ไม่แต่งตัวเลขปลอม เหมือนนโยบายฝั่ง Express
import { json, clientIp, rateLimit, safeParse, type Handler } from '../_shared';

export const onRequestGet: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `restock:${clientIp(request)}`, 30, 60_000))) {
    return json({ error: 'เรียกถี่เกินไป ลองใหม่ใน 1 นาทีจ้า' }, 429);
  }

  const state = await env.DB.prepare('SELECT part_edits FROM sync_state WHERE id = ?').bind('main').first();
  const partEdits: Record<string, any> = safeParse(state?.part_edits, {});

  const casesRows = await env.DB.prepare('SELECT payload FROM symptom_cases ORDER BY updated_at DESC LIMIT 300').all();
  const usageCount: Record<string, number> = {};
  for (const row of casesRows?.results || []) {
    const c = safeParse(row.payload, null);
    if (!c) continue;
    const names: string[] = [];
    if (typeof c.partUsed === 'string' && c.partUsed.trim()) names.push(c.partUsed.trim());
    if (Array.isArray(c.parts)) {
      for (const p of c.parts) {
        if (typeof p === 'string' && p.trim()) names.push(p.trim());
        else if (p && typeof p.name === 'string' && p.name.trim()) names.push(p.name.trim());
      }
    }
    for (const n of names) usageCount[n] = (usageCount[n] || 0) + 1;
  }

  const suggestions: any[] = [];

  // 1) สต็อกเหลือน้อย/หมด จากค่าที่เครื่องร้านซิงค์ขึ้นมา
  for (const [partId, edit] of Object.entries(partEdits)) {
    const stock = Number(edit?.stock);
    const min = Number(edit?.minThreshold ?? 5);
    if (!Number.isFinite(stock)) continue;
    if (stock <= min) {
      suggestions.push({
        partNo: partId,
        name: typeof edit?.name === 'string' ? edit.name : partId,
        stock,
        minThreshold: min,
        suggestedQty: Math.max(2, min * 2 - stock),
        reason: stock <= 0 ? 'ของหมดสต็อกแล้ว' : `สต็อกเหลือ ${stock} ต่ำกว่าจุดสั่งซื้อ (${min})`,
        priority: stock <= 0 ? 'high' : 'medium',
      });
    }
  }

  // 2) อะไหล่ที่ใช้บ่อยในเคสซ่อม 300 เคสล่าสุด
  const topUsed = Object.entries(usageCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [name, count] of topUsed) {
    if (suggestions.some((s) => s.name === name)) continue;
    suggestions.push({
      name,
      usedInRecentCases: count,
      suggestedQty: Math.min(10, Math.max(2, count)),
      reason: `ใช้ไปแล้ว ${count} เคสจากประวัติซ่อมล่าสุด — ควรมีติดร้าน`,
      priority: count >= 3 ? 'medium' : 'low',
    });
  }

  if (suggestions.length === 0) {
    return json({
      suggestions: [],
      isFallback: true,
      note: 'ยังไม่มีข้อมูลในคลาวด์ (D1) — ให้เครื่องร้านกดซิงค์ขึ้นมาก่อน แล้วค่อยขอคาดการณ์ใหม่ หรือเช็คสต็อกจริงหน้าร้านจ้า',
    }, 503);
  }

  suggestions.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1));
  return json({ suggestions: suggestions.slice(0, 30), source: 'cloudflare-d1', generatedAt: new Date().toISOString() });
};
