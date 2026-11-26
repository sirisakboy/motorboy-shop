// GET /api/cloud-sync/pull — ดึงสถานะซิงค์ + เคสอาการ + รุ่นรถ จาก D1 (mirror ฝั่ง Express)
import { json, clientIp, rateLimit, safeParse, type Handler } from '../../_shared';

export const onRequestGet: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `syncpull:${clientIp(request)}`, 120, 60_000))) {
    return json({ ok: false, error: 'ดึงข้อมูลถี่เกินไป ลองใหม่สักครู่จ้า' }, 429);
  }

  const state = (await env.DB.prepare('SELECT * FROM sync_state WHERE id = ?').bind('main').first()) || {
    revision: 1,
    sync_hash: '',
    updated_at: new Date(0).toISOString(),
    part_edits: '{}',
    bike_models: '[]',
  };

  // semantics เดียวกับฝั่ง Express: ถ้าเครื่องแจ้งว่าเห็นถึง revision นี้แล้ว (และไม่ได้ force) → ตอบสั้นๆ unchanged
  const url = new URL(request.url);
  const sinceRev = Number(url.searchParams.get('sinceRev') || 0);
  const force = url.searchParams.get('force') === '1';
  if (!force && sinceRev > 0 && sinceRev >= Number(state.revision)) {
    return json({ ok: true, unchanged: true, revision: Number(state.revision), syncHash: String(state.sync_hash || '') });
  }

  const casesRows = await env.DB.prepare(
    'SELECT payload FROM symptom_cases ORDER BY updated_at DESC LIMIT 300'
  ).all();
  const symptomCases = (casesRows?.results || []).map((r: any) => safeParse(r.payload, null)).filter(Boolean);

  return json({
    ok: true,
    revision: Number(state.revision) || 1,
    syncHash: String(state.sync_hash || ''),
    updatedAt: String(state.updated_at || new Date(0).toISOString()),
    partEdits: safeParse(state.part_edits, {}),
    symptomCases,
    bikeModels: safeParse(state.bike_models, []),
    // คงคีย์ไว้ให้ client รุ่นเก่าไม่พัง แต่ไม่ส่งข้อมูลลูกค้าออกจาก endpoint ที่ไม่มี auth (เหมือนฝั่ง Express)
    pendingItems: [],
    customers: [],
  });
};
