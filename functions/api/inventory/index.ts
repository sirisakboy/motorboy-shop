import { json, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

export const onRequestGet: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;
  const url = new URL(request.url);
  const rawCursor = url.searchParams.get('cursor') || '';
  const [cursorTime = '', cursorId = ''] = rawCursor.split('|', 2);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
  try {
    const rows = await env.DB.prepare(
      `SELECT id, name, part_no AS partNo, category, stock_quantity AS stock,
              min_threshold AS minThreshold, cost_price AS costPrice,
              cost_source AS costSource, cost_reference AS costReference,
              sell_price AS sellPrice, currency, location, supplier,
              compatible_models AS compatibleModels, version, is_active AS isActive, created_at AS createdAt,
              updated_at AS updatedAt
       FROM inventory_items
       WHERE is_active = 1
         AND (? = '' OR updated_at < ? OR (updated_at = ? AND id > ?))
       ORDER BY updated_at DESC, id LIMIT ?`
    ).bind(cursorTime, cursorTime, cursorTime, cursorId, limit + 1).all();
    const items = rows.results || [];
    const hasMore = items.length > limit;
    if (hasMore) items.pop();
    const mapped = items.map((row: any) => ({
      ...row,
      compatibleModels: (() => { try { const value = JSON.parse(row.compatibleModels || '[]'); return Array.isArray(value) ? value.filter((entry: unknown) => typeof entry === 'string').slice(0, 30) : []; } catch { return []; } })(),
      stock: Number(row.stock),
      minThreshold: Number(row.minThreshold),
      costPrice: row.costPrice === null ? null : Number(row.costPrice),
      sellPrice: Number(row.sellPrice),
      version: Number(row.version),
      isActive: Boolean(row.isActive),
    }));
    const last = items[items.length - 1] as any;
    return json({
      ok: true,
      items: mapped,
      nextCursor: hasMore && last ? `${last.updatedAt}|${last.id}` : null,
    });
  } catch {
    return json({ ok: false, error: 'อ่านสตอกกลางไม่สำเร็จ' }, 503);
  }
};
