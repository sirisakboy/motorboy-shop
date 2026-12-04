import { json, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

export const onRequestGet: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const url = new URL(request.url);
  const cursor = url.searchParams.get('cursor') || '';
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
  try {
    const rows = await env.DB.prepare(
      `SELECT id, name, part_no AS partNo, category, stock_quantity AS stock,
              min_threshold AS minThreshold, cost_price AS costPrice,
              sell_price AS sellPrice, currency, location, supplier,
              version, is_active AS isActive, created_at AS createdAt,
              updated_at AS updatedAt
       FROM inventory_items
       WHERE is_active = 1 AND (? = '' OR updated_at < ?)
       ORDER BY updated_at DESC, id LIMIT ?`
    ).bind(cursor, cursor, limit + 1).all();
    const items = rows.results || [];
    const hasMore = items.length > limit;
    if (hasMore) items.pop();
    return json({
      ok: true,
      items: items.map((row: any) => ({
        ...row,
        stock: Number(row.stock),
        minThreshold: Number(row.minThreshold),
        costPrice: row.costPrice === null ? null : Number(row.costPrice),
        sellPrice: Number(row.sellPrice),
        version: Number(row.version),
        isActive: Boolean(row.isActive),
      })),
      nextCursor: hasMore ? String(items[items.length - 1]?.updatedAt || '') : null,
    });
  } catch {
    return json({ ok: false, error: 'อ่านสตอกกลางไม่สำเร็จ' }, 503);
  }
};
