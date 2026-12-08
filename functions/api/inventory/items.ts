import { clip, json, readJson, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

const safeInt = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const money = (value: unknown): value is number => safeInt(value, 0) && value <= 2_000_000_000;
const COST_SOURCES = ['purchase_invoice', 'supplier_receipt', 'owner_confirmed'] as const;

type WriteResult = { ok: true; id: string; version: number; stock: number; updatedAt: string; replayed?: boolean };

async function hashRequest(value: Record<string, unknown>): Promise<string> {
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validKey(value: string): boolean {
  return /^[A-Za-z0-9._:-]{8,120}$/.test(value);
}

async function replayExisting(env: InventoryEnv, key: string, hash: string, id: string): Promise<Response | null> {
  const prior = await env.DB.prepare(
    `SELECT request_hash AS requestHash,item_id AS itemId,operation,result_json AS resultJson
     FROM inventory_operation_keys WHERE idempotency_key=?`
  ).bind(key).first() as { requestHash?: string; itemId?: string; operation?: string; resultJson?: string | null } | null;
  if (!prior) return null;
  if (prior.requestHash !== hash || prior.itemId !== id || prior.operation !== 'upsert') {
    return json({ ok: false, error: 'idempotencyKey นี้ถูกใช้กับข้อมูลหรือรายการอื่นแล้ว', conflict: true, duplicate: true }, 409);
  }
  if (typeof prior.resultJson !== 'string') {
    return json({ ok: false, error: 'คำขอเดิมยังไม่สามารถยืนยันผลได้ กรุณาตรวจสอบข้อมูลล่าสุด', conflict: true }, 409);
  }
  try {
    return json({ ...(JSON.parse(prior.resultJson) as WriteResult), replayed: true });
  } catch {
    return json({ ok: false, error: 'ข้อมูลผลลัพธ์คำขอเดิมไม่ถูกต้อง', conflict: true }, 409);
  }
}

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const parsed = await readJson(request);
  const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const id = clip(body.id, 80).trim();
  const name = clip(body.name, 200).trim();
  const partNo = clip(body.partNo, 80).trim();
  const category = clip(body.category, 120).trim();
  const requestedCostPrice = body.costPrice;
  const requestedCostSource = body.costSource;
  const requestedCostReference = body.costReference;
  const sellPrice = body.sellPrice;
  const minThreshold = body.minThreshold ?? 0;
  const location = clip(body.location, 120) || null;
  const supplier = clip(body.supplier, 160) || null;
  const requestedCompatibleModels = body.compatibleModels;
  if (requestedCompatibleModels !== undefined &&
      (!Array.isArray(requestedCompatibleModels) || requestedCompatibleModels.length > 30 ||
       requestedCompatibleModels.some((value: unknown) => typeof value !== 'string' || value.trim().length > 80))) {
    return json({ ok: false, error: 'รุ่นรถที่รองรับต้องเป็นรายการข้อความไม่เกิน 30 รุ่น และแต่ละชื่อไม่เกิน 80 ตัวอักษร' }, 400);
  }
  const stockDelta = body.stockDelta === undefined ? 0 : body.stockDelta;
  const idempotencyKey = clip(body.idempotencyKey, 120).trim();
  const stockNote = clip(body.stockNote, 300);
  const expectedVersion = body.expectedVersion === undefined ? null : body.expectedVersion;

  if (!id) return json({ ok: false, error: 'ต้องระบุรหัสสินค้าที่คงเดิมเมื่อส่งคำขอซ้ำ' }, 400);
  if (!name || !money(sellPrice) || !safeInt(minThreshold) ||
      (requestedCostPrice !== null && requestedCostPrice !== undefined && !money(requestedCostPrice)) ||
      typeof stockDelta !== 'number' || !Number.isSafeInteger(stockDelta)) {
    return json({ ok: false, error: 'ข้อมูลชื่อสินค้า จำนวน หรือราคาต้องถูกต้อง' }, 400);
  }
  if (!validKey(idempotencyKey)) {
    return json({ ok: false, error: 'ทุกการแก้ไขต้องมี idempotencyKey ที่คงเดิมเมื่อส่งคำขอซ้ำ' }, 400);
  }
  if (expectedVersion !== null && (!safeInt(expectedVersion, 1))) {
    return json({ ok: false, error: 'expectedVersion ไม่ถูกต้อง' }, 400);
  }

  // Keep audit identity stable across retries; the body key is the canonical operation ID.
  const requestId = idempotencyKey;
  const operationId = crypto.randomUUID();
  const requestHash = await hashRequest({
    id, expectedVersion, name, partNo, category, sellPrice, minThreshold,
    costPrice: requestedCostPrice === undefined ? '__preserve__' : requestedCostPrice,
    costSource: requestedCostSource === undefined ? '__preserve__' : requestedCostSource,
    costReference: requestedCostReference === undefined ? '__preserve__' : requestedCostReference,
    compatibleModels: requestedCompatibleModels === undefined ? '__preserve__' : requestedCompatibleModels,
    location, supplier, stockDelta, stockNote,
  });
  const inventoryEnv = env as InventoryEnv;

  try {
    const replay = await replayExisting(inventoryEnv, idempotencyKey, requestHash, id);
    if (replay) return replay;

    const existing = await env.DB.prepare(
      'SELECT id, version, is_active AS isActive, cost_price AS costPrice, cost_source AS costSource, cost_reference AS costReference, compatible_models AS compatibleModels FROM inventory_items WHERE id = ?'
    ).bind(id).first();
    if (existing && existing.isActive === 0) {
      return json({ ok: false, error: 'สินค้านี้ถูกปิดใช้งานแล้ว ไม่อนุญาตให้แก้ไขผ่านรายการปกติ', conflict: true }, 409);
    }
    if (existing && Number(expectedVersion) !== Number(existing.version)) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขจากอุปกรณ์อื่นแล้ว กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    if (!existing && expectedVersion !== null) {
      return json({ ok: false, error: 'ไม่พบสินค้าเดิมสำหรับการแก้ไข', conflict: true }, 409);
    }
    if (existing && existing.costPrice !== null && requestedCostPrice === null) {
      return json({ ok: false, error: 'ไม่อนุญาตให้ลบต้นทุนซื้อจริงที่ยืนยันแล้วผ่านการแก้ไขทั่วไป' }, 400);
    }

    const currentCost = existing?.costPrice === null || existing?.costPrice === undefined
      ? null : Number(existing.costPrice);
    const costPrice = requestedCostPrice === undefined ? currentCost : requestedCostPrice;
    const costSource = requestedCostSource === undefined ? (existing?.costSource ?? null) : requestedCostSource;
    const costReference = requestedCostReference === undefined
      ? (existing?.costReference ?? null) : clip(requestedCostReference, 160).trim() || null;
    const costChanged = costPrice !== null && (currentCost === null || costPrice !== currentCost);
    const compatibleModels = requestedCompatibleModels === undefined
      ? (() => { try { const value = JSON.parse(String(existing?.compatibleModels || '[]')); return Array.isArray(value) ? value.filter((entry: unknown) => typeof entry === 'string').slice(0, 30) : []; } catch { return []; } })()
      : [...new Set(requestedCompatibleModels.map((value: string) => value.trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 30);

    if (costPrice === null) {
      if (costSource !== null || costReference !== null) {
        return json({ ok: false, error: 'ข้อมูลแหล่งที่มาต้นทุนต้องสอดคล้องกับสถานะต้นทุน' }, 400);
      }
    } else {
      if (typeof costSource !== 'string' || !COST_SOURCES.includes(costSource as typeof COST_SOURCES[number]) || !costReference) {
        return json({ ok: false, error: 'ต้นทุนต้องมีแหล่งที่มาและเลขอ้างอิงเอกสารหรือบันทึกยืนยัน' }, 400);
      }
      if (costChanged && (requestedCostSource === undefined || requestedCostReference === undefined)) {
        return json({ ok: false, error: 'เมื่อตั้งหรือเปลี่ยนต้นทุน ต้องระบุแหล่งที่มาและเลขอ้างอิงใหม่' }, 400);
      }
      if (sellPrice < costPrice) return json({ ok: false, error: 'ราคาขายต้องไม่น้อยกว่าต้นทุนจริง' }, 400);
    }
    if (costPrice === null && stockDelta > 0) {
      return json({ ok: false, error: 'ต้องระบุต้นทุนจริงพร้อมหลักฐานก่อนรับสินค้าเข้าสตอก' }, 400);
    }

    const before = existing ? await env.DB.prepare('SELECT * FROM inventory_items WHERE id = ?').bind(id).first() : null;
    const stock = existing ? Number(before?.stock_quantity) : 0;
    if (!Number.isSafeInteger(stock) || stock < 0 || stock + stockDelta < 0) {
      return json({ ok: false, error: 'จำนวนสตอกไม่ถูกต้องหรือไม่เพียงพอ' }, 400);
    }
    const afterStock = stock + stockDelta;
    if (afterStock > 2_000_000_000) return json({ ok: false, error: 'จำนวนสตอกเกินขอบเขต' }, 400);

    const version = existing ? Number(existing.version) + 1 : 1;
    const now = new Date().toISOString();
    const resultBody: WriteResult = { ok: true, id, version, stock: afterStock, updatedAt: now };
    const resultJson = JSON.stringify(resultBody);
    const movementId = crypto.randomUUID();
    const auditId = crypto.randomUUID();
    const statements = [
      env.DB.prepare(
        `INSERT OR IGNORE INTO inventory_operation_keys
         (idempotency_key,claim_token,request_hash,item_id,operation,result_json,created_at)
         VALUES (?,?,?,?,'upsert',NULL,?)`
      ).bind(idempotencyKey, operationId, requestHash, id, now),
      existing
        ? env.DB.prepare(
            `UPDATE inventory_items SET name=?, part_no=?, category=?, min_threshold=?,
             cost_price=?, cost_source=?, cost_reference=?, sell_price=?, location=?, supplier=?, compatible_models=?, stock_quantity=?,
             version=?, updated_at=?, last_operation_id=? WHERE id=? AND version=? AND is_active=1
             AND EXISTS (SELECT 1 FROM inventory_operation_keys WHERE idempotency_key=? AND claim_token=? AND request_hash=? AND operation='upsert')`
          ).bind(name, partNo, category, minThreshold, costPrice, costSource, costReference, sellPrice,
            location, supplier, JSON.stringify(compatibleModels), afterStock, version, now, operationId, id, Number(existing.version),
            idempotencyKey, operationId, requestHash)
        : env.DB.prepare(
            `INSERT INTO inventory_items
             (id,name,part_no,category,stock_quantity,min_threshold,cost_price,cost_source,cost_reference,
              sell_price,currency,location,supplier,compatible_models,version,is_active,created_at,updated_at,last_operation_id)
             SELECT ?,?,?,?,?,?,?,?,?,?, 'THB', ?, ?, ?, 1, 1, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM inventory_items WHERE id=?)
               AND EXISTS (SELECT 1 FROM inventory_operation_keys WHERE idempotency_key=? AND claim_token=? AND request_hash=? AND operation='upsert')`
          ).bind(id,name,partNo,category,afterStock,minThreshold,costPrice,costSource,costReference,
            sellPrice,location,supplier,JSON.stringify(compatibleModels),now,now,operationId,id,idempotencyKey,operationId,requestHash),
    ];

    if (stockDelta !== 0) {
      statements.push(env.DB.prepare(
        `INSERT INTO inventory_stock_movements
         (id,item_id,movement_type,quantity_delta,balance_before,balance_after,idempotency_key,
          actor_id,actor_type,source,note,created_at)
         SELECT ?,?,?,?,?,?,?,'shop_owner','owner','shop_web',?,?
         WHERE EXISTS (SELECT 1 FROM inventory_items WHERE id=? AND version=? AND last_operation_id=?)
           AND EXISTS (SELECT 1 FROM inventory_operation_keys WHERE idempotency_key=? AND claim_token=? AND request_hash=?)`
      ).bind(movementId,id,stockDelta > 0 ? 'receipt' : 'adjustment',stockDelta,stock,afterStock,
        idempotencyKey,stockNote,now,id,version,operationId,idempotencyKey,operationId,requestHash));
    }

    statements.push(env.DB.prepare(
      `INSERT INTO inventory_audit_log
       (id,item_id,action,actor_id,actor_type,source,request_id,before_json,after_json,created_at)
       SELECT ?,?,?, 'shop_owner','owner','shop_web',?,?,?,?
       WHERE EXISTS (SELECT 1 FROM inventory_items WHERE id=? AND version=? AND last_operation_id=?)
         AND EXISTS (SELECT 1 FROM inventory_operation_keys WHERE idempotency_key=? AND claim_token=? AND request_hash=?)`
    ).bind(auditId,id,existing ? 'update' : 'create',requestId,
      before ? JSON.stringify(before) : null,
      JSON.stringify({ id,name,partNo,category,stock:afterStock,minThreshold,costPrice,costSource,costReference,sellPrice,location,supplier,compatibleModels,version }),
      now,id,version,operationId,idempotencyKey,operationId,requestHash));

    statements.push(env.DB.prepare(
      `UPDATE inventory_operation_keys
       SET result_json=?,
           operation=CASE
             WHEN EXISTS (SELECT 1 FROM inventory_audit_log WHERE id=? AND item_id=?)
               AND (? = 0 OR EXISTS (
                 SELECT 1 FROM inventory_stock_movements
                 WHERE id=? AND item_id=? AND idempotency_key=?
               ))
             THEN operation ELSE 'invalid' END
       WHERE idempotency_key=? AND claim_token=? AND request_hash=?`
    ).bind(resultJson,auditId,id,stockDelta, movementId,id,idempotencyKey,
      idempotencyKey,operationId,requestHash));

    const results = await env.DB.batch(statements);
    if (Number(results?.[0]?.meta?.changes || 0) === 0) {
      const replayAfterRace = await replayExisting(inventoryEnv, idempotencyKey, requestHash, id);
      return replayAfterRace || json({ ok: false, error: 'คำขอซ้ำยังไม่สามารถยืนยันผลได้ กรุณาตรวจสอบคลังกลาง', conflict: true }, 409);
    }

    const itemIndex = 1;
    const movementIndex = stockDelta !== 0 ? 2 : -1;
    const auditIndex = statements.length - 2;
    const resultIndex = statements.length - 1;
    const itemChanged = Number(results?.[itemIndex]?.meta?.changes || 0) === 1;
    const movementChanged = movementIndex < 0 || Number(results?.[movementIndex]?.meta?.changes || 0) === 1;
    const auditChanged = Number(results?.[auditIndex]?.meta?.changes || 0) === 1;
    const resultChanged = Number(results?.[resultIndex]?.meta?.changes || 0) === 1;
    if (!itemChanged || !movementChanged || !auditChanged || !resultChanged) {
      await env.DB.prepare(
        'DELETE FROM inventory_operation_keys WHERE idempotency_key=? AND claim_token=? AND result_json IS NULL'
      ).bind(idempotencyKey, operationId).run();
      if (existing && !itemChanged) {
        return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขพร้อมกันจากอุปกรณ์อื่น กรุณาโหลดใหม่', conflict: true }, 409);
      }
      if (!existing && !itemChanged) {
        return json({ ok: false, error: 'รหัสสินค้าอาจถูกสร้างจากอุปกรณ์อื่นแล้ว กรุณาโหลดใหม่', conflict: true }, 409);
      }
      return json({ ok: false, error: 'ไม่สามารถยืนยันรายการสตอกหรือประวัติ Audit ได้ กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    return json(resultBody, existing ? 200 : 201);
  } catch (error: any) {
    const message = String(error?.message || '');
    if (message.includes('CHECK constraint failed: operation')) {
      try {
        const latest = await env.DB.prepare(
          'SELECT id, version FROM inventory_items WHERE id = ?'
        ).bind(id).first() as { id?: string; version?: number } | null;
        if ((expectedVersion === null && latest) ||
            (expectedVersion !== null && latest && Number(latest.version) !== expectedVersion)) {
          return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขพร้อมกันจากอุปกรณ์อื่น กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
        }
      } catch {
        // Fall through to a retry-safe service error when the latest row cannot be verified.
      }
      return json({ ok: false, error: 'ไม่สามารถยืนยันรายการสตอกหรือประวัติ Audit แบบครบชุดได้ กรุณาตรวจสอบคลังกลางก่อนส่งซ้ำ', conflict: true }, 409);
    }
    if (message.includes('inventory_stock_movements.idempotency_key')) {
      return json({ ok: false, error: 'รายการสตอกนี้ถูกบันทึกแล้วด้วย operation อื่น กรุณาตรวจสอบประวัติก่อนดำเนินการ', conflict: true, duplicate: true }, 409);
    }
    if (message.includes('UNIQUE')) return json({ ok: false, error: 'รหัสอะไหล่ซ้ำกับสินค้าอื่น', conflict: true }, 409);
    return json({ ok: false, error: 'บันทึกสินค้าไม่สำเร็จ' }, 503);
  }
};
