import { clip, json, readJson, type Handler } from '../../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../../_inventory-auth';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,120}$/;

async function requestHash(value: { id: string; operation: 'deactivate'; expectedVersion: number }): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Soft-deactivate an item with durable retry-safe idempotency. Physical deletion is forbidden. */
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
  const idempotencyKey = clip(body?.idempotencyKey || request.headers.get('x-request-id'), 120).trim();
  if (!KEY_PATTERN.test(idempotencyKey)) {
    return json({ ok: false, error: 'ต้องระบุ idempotencyKey ที่คงเดิมเมื่อส่งคำขอซ้ำ' }, 400);
  }

  const operationId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const now = new Date().toISOString();
  const hash = await requestHash({ id, operation: 'deactivate', expectedVersion });

  try {
    const current = await env.DB.prepare(
      'SELECT id, version, is_active AS isActive FROM inventory_items WHERE id = ?'
    ).bind(id).first();
    const before = await env.DB.prepare('SELECT * FROM inventory_items WHERE id = ?').bind(id).first();
    const version = expectedVersion + 1;
    const resultBody = { ok: true, id, isActive: false, version, updatedAt: now };
    const resultJson = JSON.stringify(resultBody);

    const statements = [
      env.DB.prepare(
        `INSERT OR IGNORE INTO inventory_operation_keys
         (idempotency_key,claim_token,request_hash,item_id,operation,result_json,created_at)
         VALUES (?,?,?,?,'deactivate',NULL,?)`
      ).bind(idempotencyKey, operationId, hash, id, now),
      env.DB.prepare(
        `UPDATE inventory_items
         SET is_active=0, deleted_at=?, version=?, updated_at=?, last_operation_id=?
         WHERE id=? AND version=? AND is_active=1
           AND EXISTS (
             SELECT 1 FROM inventory_operation_keys
             WHERE idempotency_key=? AND claim_token=? AND request_hash=?
               AND item_id=? AND operation='deactivate'
           )`
      ).bind(now, version, now, operationId, id, expectedVersion, idempotencyKey, operationId, hash, id),
      env.DB.prepare(
        `INSERT INTO inventory_audit_log
         (id,item_id,action,actor_id,actor_type,source,request_id,before_json,after_json,created_at)
         SELECT ?,?,'deactivate','shop_owner','owner','shop_web',?,?,?,?
         WHERE EXISTS (
           SELECT 1 FROM inventory_items
           WHERE id=? AND version=? AND last_operation_id=? AND is_active=0
         )`
      ).bind(auditId, id, idempotencyKey, before ? JSON.stringify(before) : null, JSON.stringify(resultBody), now, id, version, operationId),
      env.DB.prepare(
        `UPDATE inventory_operation_keys
         SET result_json=?,
             operation=CASE
               WHEN EXISTS (SELECT 1 FROM inventory_audit_log WHERE id=?)
               THEN operation ELSE 'invalid' END
         WHERE idempotency_key=? AND claim_token=? AND request_hash=?`
      ).bind(resultJson, auditId, idempotencyKey, operationId, hash),
      env.DB.prepare(
        `DELETE FROM inventory_operation_keys
         WHERE idempotency_key=? AND claim_token=? AND result_json IS NULL`
      ).bind(idempotencyKey, operationId),
    ];

    const results = await env.DB.batch(statements);
    if (Number(results?.[0]?.meta?.changes || 0) === 0) {
      const prior = await env.DB.prepare(
        `SELECT request_hash AS requestHash,item_id AS itemId,operation,result_json AS resultJson
         FROM inventory_operation_keys WHERE idempotency_key=?`
      ).bind(idempotencyKey).first();
      if (!prior || prior.requestHash !== hash || prior.itemId !== id || prior.operation !== 'deactivate') {
        return json({ ok: false, error: 'idempotencyKey นี้ถูกใช้กับคำขออื่นแล้ว', conflict: true, duplicate: true }, 409);
      }
      if (typeof prior.resultJson !== 'string') {
        return json({ ok: false, error: 'คำขอเดิมยังไม่สามารถยืนยันผลได้ กรุณาตรวจสอบข้อมูลล่าสุด', conflict: true }, 409);
      }
      try {
        return json({ ...(JSON.parse(prior.resultJson) as Record<string, unknown>), replayed: true });
      } catch {
        return json({ ok: false, error: 'ข้อมูลผลลัพธ์คำขอเดิมไม่ถูกต้อง', conflict: true }, 409);
      }
    }

    if (Number(results?.[1]?.meta?.changes || 0) !== 1) {
      const inactive = !current || !current.isActive;
      return json({
        ok: false,
        error: inactive ? 'ไม่พบสินค้าที่เปิดใช้งานอยู่' : 'ข้อมูลสินค้าถูกแก้ไขพร้อมกัน กรุณาโหลดใหม่',
        conflict: !inactive,
      }, inactive ? 404 : 409);
    }
    if (Number(results?.[2]?.meta?.changes || 0) !== 1 || Number(results?.[3]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ไม่สามารถยืนยัน Audit หรือผลลัพธ์ของการปิดใช้งานได้', conflict: true }, 503);
    }
    return json(resultBody);
  } catch (error) {
    const message = String((error as { message?: string })?.message || '');
    if (message.includes('CHECK constraint failed: operation')) {
      return json({ ok: false, error: 'ไม่สามารถยืนยัน Audit และผลลัพธ์การปิดใช้งานแบบครบชุดได้ — ไม่มีการยืนยันรายการ กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    return json({ ok: false, error: 'ปิดใช้งานสินค้าไม่สำเร็จ' }, 503);
  }
};
