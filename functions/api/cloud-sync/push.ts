// POST /api/cloud-sync/push — merge shared shop data into D1 (owner PIN required).
// Inventory rows are independently versioned; customer records and pending bills remain local-only.
import { authorizeShopInventoryPin, json, readJson, clientIp, rateLimit, safeParse, type Handler } from '../../_shared';
import {
  fieldSymptomSyncRecords,
  isFieldSymptomTombstone,
  normalizeFieldSymptomSyncRecords,
  toCloudFieldSymptomRecord,
} from '../../../src/services/fieldSymptomService';
import {
  MAX_CLOUD_INVENTORY_ITEMS,
  MAX_CLOUD_INVENTORY_TOMBSTONES,
  mergeCloudInventory,
  normalizeCloudInventoryItem,
  normalizeInventoryTombstone,
} from '../../../src/lib/inventorySync';

const INVENTORY_BATCH_SIZE = 100;

export const onRequestPost: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `sync:${clientIp(request)}`, 60, 60_000))) {
    return json({ ok: false, error: 'คำขอซิงค์ถี่เกินไป (60 ครั้ง/นาที) ลองใหม่สักครู่จ้า' }, 429);
  }
  const pinError = await authorizeShopInventoryPin(env, request);
  if (pinError) return pinError;

  const body = await readJson(request);
  if (body.inventoryItems !== undefined && !Array.isArray(body.inventoryItems)) {
    return json({ ok: false, error: 'inventoryItems must be an array.' }, 400);
  }
  if (body.inventoryTombstones !== undefined && !Array.isArray(body.inventoryTombstones)) {
    return json({ ok: false, error: 'inventoryTombstones must be an array.' }, 400);
  }
  if ((body.inventoryItems?.length || 0) > MAX_CLOUD_INVENTORY_ITEMS) {
    return json({ ok: false, error: `คลังอะไหล่เกินขีดจำกัด ${MAX_CLOUD_INVENTORY_ITEMS} รายการ` }, 413);
  }
  if ((body.inventoryTombstones?.length || 0) > MAX_CLOUD_INVENTORY_TOMBSTONES) {
    return json({ ok: false, error: 'รายการลบในคลังอะไหล่มากเกินไป กรุณาซิงค์อุปกรณ์ที่ใช้งานเป็นประจำ' }, 413);
  }

  const now = new Date().toISOString();
  let normalizedIncomingInventory: ReturnType<typeof mergeCloudInventory> | null = null;
  if (Array.isArray(body.inventoryItems) || Array.isArray(body.inventoryTombstones)) {
    normalizedIncomingInventory = mergeCloudInventory(
      [],
      [],
      Array.isArray(body.inventoryItems) ? body.inventoryItems : [],
      Array.isArray(body.inventoryTombstones) ? body.inventoryTombstones : [],
      now,
    );
    const storedRows = await env.DB.prepare(
      'SELECT id, payload, updated_at, is_deleted FROM cloud_inventory_items'
    ).all();
    const rows = storedRows?.results || [];
    const currentItems = rows
      .filter((row: any) => Number(row.is_deleted) !== 1)
      .map((row: any) => normalizeCloudInventoryItem(safeParse(row.payload, {}), String(row.updated_at || '')))
      .filter((item: ReturnType<typeof normalizeCloudInventoryItem>): item is NonNullable<typeof item> => Boolean(item));
    const currentTombstones = rows
      .filter((row: any) => Number(row.is_deleted) === 1)
      .map((row: any) => normalizeInventoryTombstone({ id: row.id, deletedAt: row.updated_at }))
      .filter((item: ReturnType<typeof normalizeInventoryTombstone>): item is NonNullable<typeof item> => Boolean(item));
    const projected = mergeCloudInventory(
      currentItems,
      currentTombstones,
      normalizedIncomingInventory.items,
      normalizedIncomingInventory.tombstones,
      now,
    );
    if (projected.items.length > MAX_CLOUD_INVENTORY_ITEMS) {
      return json({ ok: false, error: `คลังอะไหล่รวมเกินขีดจำกัด ${MAX_CLOUD_INVENTORY_ITEMS} รายการ` }, 413);
    }
    if (projected.tombstones.length > MAX_CLOUD_INVENTORY_TOMBSTONES) {
      return json({ ok: false, error: 'รายการลบในคลังอะไหล่มากเกินไป กรุณาซิงค์อุปกรณ์ที่ใช้งานเป็นประจำ' }, 413);
    }
  }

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

  // 2) symptom library — strip customer identity; exact old starter samples become deletion tombstones.
  if (Array.isArray(body.symptomCases)) {
    const incomingCases = fieldSymptomSyncRecords(
      normalizeFieldSymptomSyncRecords(body.symptomCases)
    ).map(toCloudFieldSymptomRecord);
    const writes = [];
    for (const incoming of incomingCases) {
      const id = typeof incoming?.id === 'string' ? incoming.id.slice(0, 200) : '';
      if (!id) continue;
      const existing = await env.DB.prepare('SELECT payload, updated_at FROM symptom_cases WHERE id = ?').bind(id).first();
      const existingPayload = safeParse(existing?.payload, {});
      const existingTime = existing?.updated_at ? Date.parse(existing.updated_at) || 0 : 0;
      const incomingTime = incoming?.updatedAt ? Date.parse(incoming.updatedAt) || Date.now() : Date.now();
      const incomingTombstone = isFieldSymptomTombstone(incoming) ? incoming : null;
      const incomingDeleted = Boolean(incomingTombstone);
      const existingDeleted = typeof (existingPayload as any)?.deletedAt === 'string';
      if (existing && (
        incomingTime < existingTime ||
        (incomingTime === existingTime && (!incomingDeleted || existingDeleted))
      )) continue;
      const merged = incomingTombstone
        ? { id: incomingTombstone.id, deletedAt: incomingTombstone.deletedAt, updatedAt: incomingTombstone.updatedAt || now }
        : { ...existingPayload, ...incoming, updatedAt: incoming.updatedAt || now };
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

  // 4) Inventory — upsert each item/deletion independently by timestamp. Deletions win ties;
  // for same-time item edits, the lexicographically greater normalized JSON wins on every device.
  let inventoryChanged = false;
  if (normalizedIncomingInventory) {
    const normalized = normalizedIncomingInventory;
    const inventoryWrites = [
      ...normalized.items.map((item) => ({
        id: item.id,
        payload: JSON.stringify({
          id: item.id,
          name: item.name,
          partNo: item.partNo,
          category: item.category,
          stock: item.stock,
          minThreshold: item.minThreshold,
          costPrice: item.costPrice,
          costPriceKnown: item.costPriceKnown === true,
          ...(item.costSource ? { costSource: item.costSource } : {}),
          ...(item.costReference ? { costReference: item.costReference } : {}),
          compatibleModels: item.compatibleModels || [],
          sellPrice: item.sellPrice,
          ...(item.servicePrice !== undefined ? { servicePrice: item.servicePrice } : {}),
          ...(item.location ? { location: item.location } : {}),
          ...(item.supplier ? { supplier: item.supplier } : {}),
          updatedAt: item.updatedAt || now,
        }),
        updatedAt: item.updatedAt || now,
        isDeleted: 0,
      })),
      ...normalized.tombstones.map((tombstone) => ({
        id: tombstone.id,
        payload: '{}',
        updatedAt: tombstone.deletedAt,
        isDeleted: 1,
      })),
    ];

    const statements = inventoryWrites.map((record) => env.DB.prepare(
      `INSERT INTO cloud_inventory_items (id, payload, updated_at, is_deleted)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at,
         is_deleted = excluded.is_deleted
       WHERE excluded.updated_at > cloud_inventory_items.updated_at
          OR (excluded.updated_at = cloud_inventory_items.updated_at AND (
            excluded.is_deleted > cloud_inventory_items.is_deleted
            OR (excluded.is_deleted = cloud_inventory_items.is_deleted AND excluded.payload > cloud_inventory_items.payload)
          ))`
    ).bind(record.id, record.payload, record.updatedAt, record.isDeleted));

    for (let offset = 0; offset < statements.length; offset += INVENTORY_BATCH_SIZE) {
      let batchResult: any[];
      try {
        batchResult = await env.DB.batch(statements.slice(offset, offset + INVENTORY_BATCH_SIZE));
      } catch (error: any) {
        const message = String(error?.message || error);
        if (message.includes('CLOUD_INVENTORY_ACTIVE_CAP')) {
          return json({ ok: false, error: `คลังอะไหล่รวมเกินขีดจำกัด ${MAX_CLOUD_INVENTORY_ITEMS} รายการ` }, 413);
        }
        if (message.includes('CLOUD_INVENTORY_TOMBSTONE_CAP')) {
          return json({ ok: false, error: 'รายการลบในคลังอะไหล่มากเกินไป กรุณาซิงค์อุปกรณ์ที่ใช้งานเป็นประจำ' }, 413);
        }
        throw error;
      }
      // D1 returns meta.changes per statement. If a compatible runtime omits metadata,
      // conservatively advance revision; retries remain idempotent at the row level.
      if (!Array.isArray(batchResult) || batchResult.some((result: any) => result?.meta?.changes === undefined || Number(result.meta.changes) > 0)) {
        inventoryChanged = true;
      }
    }
    dirty = dirty || inventoryChanged;
  }

  // 5) Customer records and pending bills deliberately remain local-only.
  const syncHash = String(body.syncHash || '');
  const unchanged = !dirty && syncHash === String(state.sync_hash || '');
  const revision = unchanged
    ? Number(state.revision) || 1
    : Math.max((Number(state.revision) || 1) + 1, Number(body.revision) || 1);

  if (!unchanged) {
    await env.DB.prepare(
      'UPDATE sync_state SET revision = ?, sync_hash = ?, updated_at = ?, part_edits = ?, bike_models = ? WHERE id = ?'
    )
      .bind(revision, syncHash || String(state.sync_hash || ''), now, JSON.stringify(partEdits), JSON.stringify(bikeModels), 'main')
      .run();
  }

  return json({
    ok: true,
    unchanged,
    revision,
    syncHash: syncHash || String(state.sync_hash || ''),
    updatedAt: unchanged ? String(state.updated_at || now) : now,
    inventoryChanged,
  });
};
