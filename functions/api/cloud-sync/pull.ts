// GET /api/cloud-sync/pull — ดึงข้อมูลกลางและคลังอะไหล่จาก D1 (ต้องยืนยัน PIN เจ้าของร้าน)
import { authorizeShopInventoryPin, json, clientIp, rateLimit, safeParse, type Handler } from '../../_shared';
import { normalizeCloudInventoryItem, normalizeInventoryTombstone } from '../../../src/lib/inventorySync';
import {
  fieldSymptomSyncRecords,
  normalizeFieldSymptomSyncRecords,
  toCloudFieldSymptomRecord,
} from '../../../src/services/fieldSymptomService';

export const onRequestGet: Handler = async ({ request, env }) => {
  if (!(await rateLimit(env, `syncpull:${clientIp(request)}`, 120, 60_000))) {
    return json({ ok: false, error: 'ดึงข้อมูลถี่เกินไป ลองใหม่สักครู่จ้า' }, 429);
  }
  const pinError = await authorizeShopInventoryPin(env, request);
  if (pinError) return pinError;

  const state = (await env.DB.prepare('SELECT * FROM sync_state WHERE id = ?').bind('main').first()) || {
    revision: 1,
    sync_hash: '',
    updated_at: new Date(0).toISOString(),
    part_edits: '{}',
    bike_models: '[]',
  };

  // semantics เดียวกับฝั่ง Express: ถ้าเครื่องแจ้งว่าเห็นถึง revision นี้แล้ว (และไม่ได้ force) → ตอบสั้นๆ unchanged
  const url = new URL(request.url);
  const sinceRev = Number(url.searchParams.get('sinceRev') || 0);
  const force = url.searchParams.get('force') === '1';
  const includeInventory = url.searchParams.get('inventory') === '1';
  if (!force && !includeInventory && sinceRev > 0 && sinceRev >= Number(state.revision)) {
    return json({ ok: true, unchanged: true, revision: Number(state.revision), syncHash: String(state.sync_hash || '') });
  }

  const casesRows = await env.DB.prepare(
    'SELECT payload FROM symptom_cases ORDER BY updated_at DESC LIMIT 300'
  ).all();
  const rawSymptomCases = (casesRows?.results || [])
    .map((row: any) => safeParse(row.payload, null))
    .filter(Boolean);
  const symptomCases = fieldSymptomSyncRecords(
    normalizeFieldSymptomSyncRecords(rawSymptomCases)
  ).map(toCloudFieldSymptomRecord);
  const inventoryRows = await env.DB.prepare(
    'SELECT id, payload, updated_at, is_deleted FROM cloud_inventory_items ORDER BY updated_at DESC'
  ).all();
  const inventoryItems = (inventoryRows?.results || [])
    .filter((row: any) => Number(row.is_deleted) !== 1)
    .map((row: any) => normalizeCloudInventoryItem(safeParse(row.payload, {}), String(row.updated_at || '')))
    .filter(Boolean);
  const inventoryTombstones = (inventoryRows?.results || [])
    .filter((row: any) => Number(row.is_deleted) === 1)
    .map((row: any) => normalizeInventoryTombstone({ id: row.id, deletedAt: row.updated_at }))
    .filter(Boolean);

  return json({
    ok: true,
    revision: Number(state.revision) || 1,
    syncHash: String(state.sync_hash || ''),
    updatedAt: String(state.updated_at || new Date(0).toISOString()),
    partEdits: safeParse(state.part_edits, {}),
    symptomCases,
    bikeModels: safeParse(state.bike_models, []),
    inventoryItems,
    inventoryTombstones,
    // คงคีย์ไว้ให้ client รุ่นเก่าไม่พัง แต่ข้อมูลลูกค้า/บิลยังเป็น local-only
    pendingItems: [],
    customers: [],
  });
};
