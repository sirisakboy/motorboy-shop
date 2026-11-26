// POST /api/cloud-sync/push — merge ข้อมูลร้านขึ้น D1 (mirror semantics ของ Express เป๊ะ:
// LWW ตาม updatedAt, monotonic revision, เคสสูงสุด 300, รุ่นรถสูงสุด 2000, ไม่เก็บ pendingItems/customers)
import { json, readJson, clientIp, rateLimit, safeParse, type Handler } from '../../_shared';

export const onRequestPost: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `sync:${clientIp(request)}`, 60, 60_000))) {
    return json({ ok: false, error: 'คำขอซิงค์ถี่เกินไป (60 ครั้ง/นาที) ลองใหม่สักครู่จ้า' }, 429);
  }

  const body = await readJson(request);
  const now = new Date().toISOString();

  const state = (await env.DB.prepare('SELECT * FROM sync_state WHERE id = ?').bind('main').first()) || {
    revision: 1,
    sync_hash: '',
    part_edits: '{}',
    bike_models: '[]',
  };
  const partEdits: Record<string, any> = safeParse(state.part_edits, {});
  let bikeModels: any[] = safeParse(state.bike_models, []);
  let dirty = false;

  // 1) partEdits — ตัวใหม่กว่าชนะ (LWW) ไม่มีทางย้อนกลับไปค่าเก่า
  if (body.partEdits && typeof body.partEdits === 'object') {
    for (const [partId, incomingEdit] of Object.entries<any>(body.partEdits)) {
      if (!incomingEdit) continue;
      const existing = partEdits[partId];
      const existingTime = existing?.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
      const incomingTime = incomingEdit?.updatedAt ? Date.parse(incomingEdit.updatedAt) || Date.now() : Date.now();
      if (!existing || incomingTime >= existingTime) {
        partEdits[partId] = { ...existing, ...incomingEdit, updatedAt: incomingEdit.updatedAt || now };
        dirty = true;
      }
    }
  }

  // 2) symptomCases — merge ราย id ในตาราง D1 (LWW) แล้วตัดเหลือ 300 เคสล่าสุด
  if (Array.isArray(body.symptomCases) && body.symptomCases.length > 0) {
    const writes = [];
    for (const incoming of body.symptomCases) {
      const id = typeof incoming?.id === 'string' ? incoming.id.slice(0, 200) : '';
      if (!id) continue;
      const existing = await env.DB.prepare('SELECT payload, updated_at FROM symptom_cases WHERE id = ?').bind(id).first();
      const existingTime = existing?.updated_at ? Date.parse(existing.updated_at) || 0 : 0;
      const incomingTime = incoming?.updatedAt ? Date.parse(incoming.updatedAt) || Date.now() : Date.now();
      if (existing && incomingTime < existingTime) continue;
      const merged = { ...safeParse(existing?.payload, {}), ...incoming, updatedAt: incoming.updatedAt || now };
      const payloadStr = JSON.stringify(merged);
      // แถว D1 จำกัด ~2MB — เคสที่มีรูปใหญ่มากจะถูกข้าม (ฝั่ง client ย่อรูปอยู่แล้ว ส่วนใหญ่ไม่เกิน)
      if (payloadStr.length > 1_800_000) continue;
      writes.push(
        env.DB.prepare(
          'INSERT INTO symptom_cases (id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
        ).bind(id, payloadStr, String(merged.updatedAt))
      );
      dirty = true;
    }
    if (writes.length > 0) await env.DB.batch(writes);
    await env.DB.prepare(
      'DELETE FROM symptom_cases WHERE id NOT IN (SELECT id FROM symptom_cases ORDER BY updated_at DESC LIMIT 300)'
    ).run();
  }

  // 3) bikeModels — รวมตามชื่อ (lowercase) ตัวที่เจอครั้งแรกชนะ ตัดเพดาน 2000
  if (Array.isArray(body.bikeModels) && body.bikeModels.length > 0) {
    const map = new Map<string, any>();
    for (const m of bikeModels) {
      if (m?.name) map.set(String(m.name).toLowerCase(), m);
    }
    for (const incoming of body.bikeModels) {
      if (!incoming?.name) continue;
      const key = String(incoming.name).toLowerCase();
      if (!map.has(key)) {
        map.set(key, { ...incoming, updatedAt: incoming.updatedAt || now });
        dirty = true;
      }
    }
    bikeModels = Array.from(map.values()).slice(0, 2000);
  }

  // 4) pendingItems / customers: จงใจ "ไม่เก็บ" บนคลาวด์ (เหมือนฝั่ง Express)
  //    endpoint นี้ไม่มีล็อกอิน — ข้อมูลชื่อ/เบอร์ลูกค้าต้องอยู่ในเครื่องร้านเท่านั้น

  const revision = Math.max((Number(state.revision) || 1) + 1, Number(body.revision) || 1);
  const syncHash = String(body.syncHash || '');

  await env.DB.prepare(
    'UPDATE sync_state SET revision = ?, sync_hash = ?, updated_at = ?, part_edits = ?, bike_models = ? WHERE id = ?'
  )
    .bind(revision, syncHash, now, JSON.stringify(partEdits), JSON.stringify(bikeModels), 'main')
    .run();

  return json({ ok: true, unchanged: !dirty && syncHash === String(state.sync_hash || ''), revision, syncHash, updatedAt: now });
};
