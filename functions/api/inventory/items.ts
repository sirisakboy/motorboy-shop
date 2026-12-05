import { clip, json, readJson, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

const safeInt = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const money = (value: unknown): value is number => safeInt(value, 0) && value <= 2_000_000_000;
const COST_SOURCES = ['purchase_invoice', 'supplier_receipt', 'owner_confirmed'] as const;

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const parsed = await readJson(request);
  const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const id = clip(body.id, 80) || crypto.randomUUID();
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
  const stockDelta = body.stockDelta === undefined ? 0 : body.stockDelta;
  const idempotencyKey = clip(body.idempotencyKey, 120);
  const now = new Date().toISOString();

  if (!name || !money(sellPrice) || !safeInt(minThreshold) ||
      (requestedCostPrice !== null && requestedCostPrice !== undefined && !money(requestedCostPrice)) ||
      typeof stockDelta !== 'number' || !Number.isSafeInteger(stockDelta)) {
    return json({ ok: false, error: 'ข้อมูลชื่อสินค้า จำนวน หรือราคาต้องถูกต้อง' }, 400);
  }
  if (stockDelta !== 0 && !idempotencyKey) {
    return json({ ok: false, error: 'รายการรับ/จ่ายสตอกต้องมี idempotencyKey ที่คงเดิมเมื่อส่งซ้ำ' }, 400);
  }

  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  const operationId = crypto.randomUUID();
  try {
    const existing = await env.DB.prepare(
      'SELECT id, version, cost_price AS costPrice, cost_source AS costSource, cost_reference AS costReference FROM inventory_items WHERE id = ?'
    ).bind(id).first();
    if (existing && Number(body.expectedVersion) !== Number(existing.version)) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขจากอุปกรณ์อื่นแล้ว กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    if (!existing && body.expectedVersion !== undefined) {
      return json({ ok: false, error: 'ไม่พบสินค้าเดิมสำหรับการแก้ไข', conflict: true }, 409);
    }
    if (existing && existing.costPrice !== null && requestedCostPrice === null) {
      return json({ ok: false, error: 'ไม่อนุญาตให้ลบต้นทุนซื้อจริงที่ยืนยันแล้วผ่านการแก้ไขทั่วไป' }, 400);
    }

    const currentCost = existing?.costPrice === null || existing?.costPrice === undefined
      ? null
      : Number(existing.costPrice);
    const costPrice = requestedCostPrice === undefined ? currentCost : requestedCostPrice;
    const costSource = requestedCostSource === undefined
      ? (existing?.costSource ?? null)
      : requestedCostSource;
    const costReference = requestedCostReference === undefined
      ? (existing?.costReference ?? null)
      : clip(requestedCostReference, 160).trim() || null;
    const costChanged = costPrice !== null && (currentCost === null || costPrice !== currentCost);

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
      if (sellPrice < costPrice) {
        return json({ ok: false, error: 'ราคาขายต้องไม่น้อยกว่าต้นทุนจริง' }, 400);
      }
    }
    if (costPrice === null && stockDelta > 0) {
      return json({ ok: false, error: 'ต้องระบุต้นทุนจริงพร้อมหลักฐานก่อนรับสินค้าเข้าสตอก' }, 400);
    }

    const version = existing ? Number(existing.version) + 1 : 1;
    const before = existing ? await env.DB.prepare('SELECT * FROM inventory_items WHERE id = ?').bind(id).first() : null;
    const stock = existing ? Number(before?.stock_quantity) : 0;
    if (!Number.isSafeInteger(stock) || stock < 0 || stock + stockDelta < 0) {
      return json({ ok: false, error: 'จำนวนสตอกไม่ถูกต้องหรือไม่เพียงพอ' }, 400);
    }
    const afterStock = stock + stockDelta;
    if (afterStock > 2_000_000_000) return json({ ok: false, error: 'จำนวนสตอกเกินขอบเขต' }, 400);

    const movementId = crypto.randomUUID();
    const statements = [
      existing
        ? env.DB.prepare(
            `UPDATE inventory_items SET name=?, part_no=?, category=?, min_threshold=?,
             cost_price=?, cost_source=?, cost_reference=?, sell_price=?, location=?, supplier=?, stock_quantity=?,
             version=?, updated_at=?, last_operation_id=? WHERE id=? AND version=?`
          ).bind(name, partNo, category, minThreshold, costPrice, costSource, costReference, sellPrice,
            location, supplier, afterStock, version, now, operationId, id, Number(existing.version))
        : env.DB.prepare(
            `INSERT INTO inventory_items
             (id,name,part_no,category,stock_quantity,min_threshold,cost_price,cost_source,cost_reference,
              sell_price,currency,location,supplier,version,is_active,created_at,updated_at,last_operation_id)
             VALUES (?,?,?,?,?,?,?,?,?,?, 'THB', ?, ?, 1, 1, ?, ?, ?)`
          ).bind(id,name,partNo,category,afterStock,minThreshold,costPrice,costSource,costReference,
            sellPrice,location,supplier,now,now,operationId),
    ];

    if (stockDelta !== 0) {
      statements.push(env.DB.prepare(
        `INSERT INTO inventory_stock_movements
         (id,item_id,movement_type,quantity_delta,balance_before,balance_after,idempotency_key,
          actor_id,actor_type,source,note,created_at)
         SELECT ?,?,?,?,?,?,?,'shop_owner','owner','shop_web',?,?
         WHERE EXISTS (
           SELECT 1 FROM inventory_items
           WHERE id = ? AND version = ? AND last_operation_id = ?
         )`
      ).bind(movementId,id,stockDelta > 0 ? 'receipt' : 'adjustment',stockDelta,stock,afterStock,
        idempotencyKey,clip(body.stockNote,300),now,id,version,operationId));
    }

    statements.push(env.DB.prepare(
      `INSERT INTO inventory_audit_log
       (id,item_id,action,actor_id,actor_type,source,request_id,before_json,after_json,created_at)
       SELECT ?,?,?, 'shop_owner','owner','shop_web',?,?,?,?
       WHERE EXISTS (
         SELECT 1 FROM inventory_items
         WHERE id = ? AND version = ? AND last_operation_id = ?
       )`
    ).bind(crypto.randomUUID(),id,existing ? 'update' : 'create',requestId,
      before ? JSON.stringify(before) : null,
      JSON.stringify({ id,name,partNo,category,stock:afterStock,minThreshold,costPrice,costSource,costReference,sellPrice,location,supplier,version }),
      now,id,version,operationId));

    const results = await env.DB.batch(statements);
    if (existing && Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขพร้อมกันจากอุปกรณ์อื่น กรุณาโหลดใหม่', conflict: true }, 409);
    }
    const movementIndex = stockDelta !== 0 ? 1 : -1;
    if (movementIndex >= 0 && Number(results?.[movementIndex]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'รายการสตอกไม่ผ่านการยืนยัน Operation กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    const auditIndex = results.length - 1;
    if (Number(results?.[auditIndex]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ไม่สามารถยืนยันประวัติ Audit ของรายการนี้ได้', conflict: true }, 409);
    }
    return json({ ok: true, id, version, stock: afterStock, updatedAt: now }, existing ? 200 : 201);
  } catch (error: any) {
    const message = String(error?.message || '');
    if (message.includes('inventory_stock_movements.idempotency_key')) {
      return json({ ok: false, error: 'รายการนี้ถูกส่งและบันทึกแล้ว กรุณาโหลดสตอกล่าสุด', conflict: true, duplicate: true }, 409);
    }
    if (message.includes('UNIQUE')) return json({ ok: false, error: 'รหัสอะไหล่ซ้ำกับสินค้าอื่น' }, 409);
    return json({ ok: false, error: 'บันทึกสินค้าไม่สำเร็จ' }, 503);
  }
};
