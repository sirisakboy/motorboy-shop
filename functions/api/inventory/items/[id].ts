import { clip, json, readJson, type Handler } from '../../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../../_inventory-auth';

/** Soft-deactivate an item. Physical deletion is forbidden because ledger/audit rows reference it. */
export const onRequestDelete: Handler = async ({ request, env, params }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const id = clip(params?.id, 80).trim();
  if (!id) return json({ ok: false, error: 'ไม่พบรหัสสินค้า' }, 400);

  const body = await readJson(request);
  const expectedVersion = body?.expectedVersion;
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    return json({ ok: false, error: 'ต้องระบุ expectedVersion ก่อนปิดใช้งานสินค้า' }, 400);
  }

  const operationId = crypto.randomUUID();
  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    const current = await env.DB.prepare(
      'SELECT id, version, is_active AS isActive FROM inventory_items WHERE id = ?'
    ).bind(id).first();
    if (!current || !current.isActive) {
      return json({ ok: false, error: 'ไม่พบสินค้าที่เปิดใช้งานอยู่' }, 404);
    }
    if (Number(current.version) !== expectedVersion) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขจากอุปกรณ์อื่นแล้ว กรุณาโหลดใหม่', conflict: true }, 409);
    }

    const version = expectedVersion + 1;
    const before = await env.DB.prepare('SELECT * FROM inventory_items WHERE id = ?').bind(id).first();
    const statements = [
      env.DB.prepare(
        `UPDATE inventory_items
         SET is_active=0, deleted_at=?, version=?, updated_at=?, last_operation_id=?
         WHERE id=? AND version=? AND is_active=1`
      ).bind(now, version, now, operationId, id, expectedVersion),
      env.DB.prepare(
        `INSERT INTO inventory_audit_log
         (id,item_id,action,actor_id,actor_type,source,request_id,before_json,after_json,created_at)
         SELECT ?,?,'deactivate','shop_owner','owner','shop_web',?,?,?,?
         WHERE EXISTS (
           SELECT 1 FROM inventory_items
           WHERE id=? AND version=? AND last_operation_id=? AND is_active=0
         )`
      ).bind(crypto.randomUUID(), id, requestId, before ? JSON.stringify(before) : null,
        JSON.stringify({ id, isActive: false, version, updatedAt: now }), now, id, version, operationId),
    ];
    const results = await env.DB.batch(statements);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขพร้อมกัน กรุณาโหลดใหม่', conflict: true }, 409);
    }
    if (Number(results?.[1]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ไม่สามารถยืนยัน Audit ของการปิดใช้งานได้', conflict: true }, 409);
    }
    return json({ ok: true, id, isActive: false, version, updatedAt: now });
  } catch {
    return json({ ok: false, error: 'ปิดใช้งานสินค้าไม่สำเร็จ' }, 503);
  }
};
