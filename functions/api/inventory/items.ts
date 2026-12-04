import { clip, json, readJson, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

const safeInt = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const money = (value: unknown): value is number => safeInt(value, 0) && value <= 2_000_000_000;

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const body = await readJson(request);
  const id = clip(body.id, 80) || crypto.randomUUID();
  const name = clip(body.name, 200).trim();
  const partNo = clip(body.partNo, 80).trim();
  const category = clip(body.category, 120).trim();
  const costPrice = body.costPrice === null || body.costPrice === undefined ? null : body.costPrice;
  const sellPrice = body.sellPrice;
  const minThreshold = body.minThreshold ?? 0;
  const location = clip(body.location, 120) || null;
  const supplier = clip(body.supplier, 160) || null;
  const now = new Date().toISOString();
  if (!name || !money(sellPrice) || !safeInt(minThreshold) ||
      (costPrice !== null && !money(costPrice)) ||
      (costPrice === null && Number(body.stockDelta || 0) > 0) ||
      (costPrice !== null && sellPrice < costPrice)) {
    return json({ ok: false, error: costPrice === null
      ? 'ต้องระบุต้นทุนจริงก่อนรับสินค้าเข้าสตอก'
      : 'ราคาขายต้องไม่น้อยกว่าต้นทุน และข้อมูลจำนวน/ราคาต้องถูกต้อง' }, 400);
  }
  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  try {
    const existing = await env.DB.prepare('SELECT id, version FROM inventory_items WHERE id = ?').bind(id).first();
    if (existing && Number(body.expectedVersion) !== Number(existing.version)) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขจากอุปกรณ์อื่นแล้ว กรุณาโหลดข้อมูลล่าสุด', conflict: true }, 409);
    }
    if (!existing && body.expectedVersion !== undefined) {
      return json({ ok: false, error: 'ไม่พบสินค้าเดิมสำหรับการแก้ไข', conflict: true }, 409);
    }
    const version = existing ? Number(existing.version) + 1 : 1;
    const before = existing ? await env.DB.prepare('SELECT * FROM inventory_items WHERE id = ?').bind(id).first() : null;
    const stock = existing ? Number(before.stock_quantity) : 0;
    const stockDelta = body.stockDelta === undefined ? 0 : body.stockDelta;
    if (!Number.isSafeInteger(stockDelta) || stock + stockDelta < 0) {
      return json({ ok: false, error: 'จำนวนสตอกไม่ถูกต้องหรือไม่เพียงพอ' }, 400);
    }
    const afterStock = stock + stockDelta;
    if (afterStock > 2_000_000_000) return json({ ok: false, error: 'จำนวนสตอกเกินขอบเขต' }, 400);
    const movementId = crypto.randomUUID();
    const idempotencyKey = clip(body.idempotencyKey, 120) || requestId;
    const statements = [
      existing
        ? env.DB.prepare(
            `UPDATE inventory_items SET name=?, part_no=?, category=?, min_threshold=?,
             cost_price=?, sell_price=?, location=?, supplier=?, stock_quantity=?,
             version=?, updated_at=? WHERE id=? AND version=?`
          ).bind(name, partNo, category, minThreshold, costPrice, sellPrice, location, supplier, afterStock, version, now, id, Number(existing.version))
        : env.DB.prepare(
            `INSERT INTO inventory_items
             (id,name,part_no,category,stock_quantity,min_threshold,cost_price,sell_price,currency,
              location,supplier,version,is_active,created_at,updated_at)
             VALUES (?,?,?,?,?,?,?,?, 'THB', ?, ?, 1, 1, ?, ?)`
          ).bind(id,name,partNo,category,afterStock,minThreshold,costPrice,sellPrice,location,supplier,now,now),
    ];
    if (stockDelta !== 0) {
      statements.push(env.DB.prepare(
        `INSERT INTO inventory_stock_movements
         (id,item_id,movement_type,quantity_delta,balance_before,balance_after,idempotency_key,
          actor_id,actor_type,source,note,created_at)
         SELECT ?,?,?,?,?,?,?,'shop_owner','owner','shop_web',?,?
         WHERE EXISTS (SELECT 1 FROM inventory_items WHERE id = ? AND version = ?)`
      ).bind(movementId,id,stockDelta > 0 ? 'receipt' : 'adjustment',stockDelta,stock,afterStock,idempotencyKey,clip(body.stockNote,300),now,id,version));
    }
    statements.push(env.DB.prepare(
      `INSERT INTO inventory_audit_log
       (id,item_id,action,actor_id,actor_type,source,request_id,before_json,after_json,created_at)
       SELECT ?,?,?, 'shop_owner','owner','shop_web',?,?,?,?
       WHERE EXISTS (SELECT 1 FROM inventory_items WHERE id = ? AND version = ?)`
    ).bind(crypto.randomUUID(),id,existing ? 'update' : 'create',requestId,before ? JSON.stringify(before) : null,
      JSON.stringify({ id,name,partNo,category,stock:afterStock,minThreshold,costPrice,sellPrice,location,supplier,version }),now,id,version));
    const results = await env.DB.batch(statements);
    if (existing && Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ข้อมูลสินค้าถูกแก้ไขพร้อมกันจากอุปกรณ์อื่น กรุณาโหลดใหม่', conflict: true }, 409);
    }
    if (stockDelta !== 0 && Number(results?.[1]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: 'ไม่สามารถบันทึกประวัติรับ/จ่ายสตอกได้', conflict: true }, 409);
    }
    return json({ ok: true, id, version, stock: afterStock, updatedAt: now }, existing ? 200 : 201);
  } catch (error: any) {
    const message = String(error?.message || '');
    if (message.includes('UNIQUE')) return json({ ok: false, error: 'รหัสอะไหล่ซ้ำกับสินค้าอื่น' }, 409);
    return json({ ok: false, error: 'บันทึกสินค้าไม่สำเร็จ' }, 503);
  }
};
