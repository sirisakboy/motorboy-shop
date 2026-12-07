import { json, type Handler } from '../../_shared';
import { requireInventoryOwner, type InventoryEnv } from '../../_inventory-auth';

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 100;

/**
 * Authenticated incremental inventory change feed.
 * The cursor is an opaque timestamp|audit-id pair; clients should persist it
 * only after successfully applying every event in the returned page.
 */
export const onRequestGet: Handler = async ({ request, env }) => {
  const denied = await requireInventoryOwner(request, env as InventoryEnv);
  if (denied) return denied;

  const url = new URL(request.url);
  const checkpoint = url.searchParams.get('checkpoint') === '1';
  if (checkpoint) {
    try {
      const latest = await env.DB.prepare(
        'SELECT created_at AS createdAt, id FROM inventory_audit_log ORDER BY created_at DESC, id DESC LIMIT 1'
      ).first();
      return new Response(JSON.stringify({
        ok: true,
        events: [],
        nextCursor: latest?.createdAt && latest?.id ? `${latest.createdAt}|${latest.id}` : null,
        hasMore: false,
      }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, private' } });
    } catch {
      return json({ ok: false, error: 'ไม่สามารถอ่านจุดเริ่มต้น Change Feed ได้' }, 503);
    }
  }

  const rawCursor = url.searchParams.get('cursor') || '';
  const separator = rawCursor.indexOf('|');
  const cursorTime = separator >= 0 ? rawCursor.slice(0, separator) : '';
  const cursorId = separator >= 0 ? rawCursor.slice(separator + 1) : '';
  if (rawCursor && (separator < 1 || !Number.isFinite(Date.parse(cursorTime)) || !cursorId || cursorId.length > 80)) {
    return json({ ok: false, error: 'Change feed cursor ไม่ถูกต้อง' }, 400);
  }

  const requestedLimit = Number(url.searchParams.get('limit'));
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(MAX_LIMIT, Math.max(1, requestedLimit))
    : DEFAULT_LIMIT;

  try {
    const result = await env.DB.prepare(
      `SELECT id, item_id AS itemId, action, request_id AS requestId,
              before_json AS beforeJson, after_json AS afterJson, created_at AS createdAt
       FROM inventory_audit_log
       WHERE (? = '' OR created_at > ? OR (created_at = ? AND id > ?))
       ORDER BY created_at ASC, id ASC
       LIMIT ?`
    ).bind(cursorTime, cursorTime, cursorTime, cursorId, limit + 1).all();

    const rows = result.results || [];
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows[rows.length - 1] as { createdAt?: string; id?: string } | undefined;

    return new Response(JSON.stringify({
      ok: true,
      events: rows.map((row: any) => ({
        ...row,
        before: typeof row.beforeJson === 'string' ? safeJson(row.beforeJson) : null,
        after: typeof row.afterJson === 'string' ? safeJson(row.afterJson) : null,
      })),
      nextCursor: last?.createdAt && last?.id ? `${last.createdAt}|${last.id}` : rawCursor || null,
      hasMore,
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, private',
      },
    });
  } catch {
    return json({ ok: false, error: 'อ่านรายการเปลี่ยนแปลงจากคลาวด์ไม่สำเร็จ' }, 503);
  }
};

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
