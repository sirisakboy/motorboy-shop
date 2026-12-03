// GET /api/catalog/prices
// Read-only price catalog API. No customer, stock, or purchase-cost data is exposed.
import { json, clientIp, rateLimit, type Handler } from '../../_shared';

const TYPES = new Set(['part', 'service', 'labor']);

function boundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export const onRequestGet: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `catalog:prices:${clientIp(request)}`, 120, 60_000))) {
    return json({ ok: false, error: 'คำขอถี่เกินไป ลองใหม่สักครู่' }, 429);
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  const rawType = (url.searchParams.get('type') || '').trim().toLowerCase();
  const category = (url.searchParams.get('category') || '').trim().slice(0, 100);
  if (rawType && !TYPES.has(rawType)) {
    return json({ ok: false, error: 'type ต้องเป็น part, service หรือ labor' }, 400);
  }

  const limit = boundedInt(url.searchParams.get('limit'), 50, 1, 100);
  const offset = boundedInt(url.searchParams.get('offset'), 0, 0, 10000);
  const where = ['is_active = 1'];
  const args: unknown[] = [];

  if (rawType) {
    where.push('item_type = ?');
    args.push(rawType);
  }
  if (category) {
    where.push('category = ?');
    args.push(category);
  }
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    where.push("(item_name LIKE ? ESCAPE '\\\\' OR variant LIKE ? ESCAPE '\\\\' OR category LIKE ? ESCAPE '\\\\')");
    args.push(pattern, pattern, pattern);
  }

  const whereSql = where.join(' AND ');
  try {
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM catalog_price_items WHERE ${whereSql}`
    ).bind(...args).first();
    const result = await env.DB.prepare(
      `SELECT id, category, item_name AS name, variant, item_type AS type,
              price_min AS priceMin, price_max AS priceMax, price_basis AS priceBasis,
              currency, updated_at AS updatedAt
       FROM catalog_price_items
       WHERE ${whereSql}
       ORDER BY category COLLATE NOCASE, item_name COLLATE NOCASE, variant COLLATE NOCASE, id
       LIMIT ? OFFSET ?`
    ).bind(...args, limit, offset).all();

    const items = Array.isArray(result?.results) ? result.results : [];
    const total = Number(countRow?.total) || 0;
    return json({
      ok: true,
      items,
      pagination: { total, limit, offset, hasMore: offset + items.length < total },
      filters: { q, type: rawType || null, category: category || null },
    });
  } catch {
    return json({ ok: false, error: 'อ่านรายการราคาไม่สำเร็จ กรุณาลองใหม่' }, 503);
  }
};
