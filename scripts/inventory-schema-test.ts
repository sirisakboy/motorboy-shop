import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = fs.readFileSync(join(root, 'migrations/0003_inventory_d1.sql'), 'utf8');
const operationGuardSql = fs.readFileSync(join(root, 'migrations/0007_inventory_operation_guard.sql'), 'utf8');
const idempotencySql = fs.readFileSync(join(root, 'migrations/0008_inventory_idempotency.sql'), 'utf8');
const upsertIdempotencySql = fs.readFileSync(join(root, 'migrations/0010_inventory_upsert_idempotency.sql'), 'utf8');
const changeFeedRowidSql = fs.readFileSync(join(root, 'migrations/0011_inventory_change_feed_rowid_index.sql'), 'utf8');
const fitmentSql = fs.readFileSync(join(root, 'migrations/0012_inventory_compatible_models.sql'), 'utf8');
const deactivateApi = fs.readFileSync(join(root, 'functions/api/inventory/items/[id].ts'), 'utf8');
const inventoryApi = fs.readFileSync(join(root, 'functions/api/inventory/items.ts'), 'utf8');

function assert(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

assert(/CREATE TABLE IF NOT EXISTS inventory_items/i.test(sql), 'inventory master table exists');
assert(/stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK \(stock_quantity >= 0\)/i.test(sql), 'stock cannot be negative');
assert(/cost_price INTEGER CHECK \(cost_price IS NULL OR cost_price >= 0\)/i.test(sql), 'unknown purchase cost can remain NULL');
assert(/image_key TEXT/i.test(sql) && !/imageDataUrl|data:image/i.test(sql), 'D1 stores an R2 key, not inline image data');
assert(/CREATE TABLE IF NOT EXISTS inventory_stock_movements/i.test(sql), 'immutable stock movement ledger exists');
assert(/idempotency_key TEXT NOT NULL UNIQUE/i.test(sql), 'movement requests are idempotent');
assert(/balance_after = balance_before \+ quantity_delta/i.test(sql), 'ledger balances reconcile with movement delta');
assert(/CREATE TABLE IF NOT EXISTS inventory_audit_log/i.test(sql), 'audit log exists');
assert(/actor_type IN \('owner', 'staff', 'ai_service', 'system'\)/i.test(sql), 'actor identity is recorded');
assert(/FOREIGN KEY \(item_id\) REFERENCES inventory_items\(id\) ON DELETE RESTRICT/i.test(sql), 'history cannot be orphaned by deleting items');
assert(!/^\s*INSERT\s+INTO\s+inventory_items/im.test(sql), 'migration does not invent or import stock quantities');
assert(/ADD COLUMN last_operation_id TEXT/i.test(operationGuardSql), 'item row records the operation that last changed its version');
assert(/WHERE id=\? AND version=\? AND last_operation_id=\?/i.test(inventoryApi), 'ledger and audit writes are guarded by the exact successful operation');

assert(/ADD COLUMN cost_source TEXT/i.test(operationGuardSql) && /ADD COLUMN cost_reference TEXT/i.test(operationGuardSql), 'purchase cost provenance is persisted');
assert(/costSource/.test(inventoryApi) && /costReference/.test(inventoryApi), 'API requires purchase cost source and reference');
assert(/costChanged/.test(inventoryApi) && /requestedCostReference === undefined/.test(inventoryApi), 'changed purchase cost requires new evidence');

assert(/CREATE TABLE IF NOT EXISTS inventory_operation_keys/i.test(idempotencySql), 'durable operation idempotency table exists');
assert(/idempotency_key TEXT PRIMARY KEY/i.test(idempotencySql), 'idempotency key is unique and durable');
assert(/operation IN \('upsert', 'deactivate'\)/i.test(upsertIdempotencySql), 'durable operation table supports upsert and deactivation');
assert(/INSERT INTO inventory_operation_keys[\s\S]*FROM inventory_operation_keys_v1/i.test(upsertIdempotencySql), 'migration preserves existing deactivation idempotency records');
assert(/DROP TABLE inventory_operation_keys_v1/i.test(upsertIdempotencySql), 'legacy operation-key table is replaced after copying its rows');
assert(/DROP INDEX IF EXISTS idx_inventory_audit_change_feed/i.test(changeFeedRowidSql) && /ON inventory_audit_log\(created_at ASC\)/i.test(changeFeedRowidSql), 'change-feed index uses timestamp with SQLite rowid as the stable implicit tie-breaker');
assert(/request_hash TEXT NOT NULL/i.test(idempotencySql) && /result_json TEXT/i.test(idempotencySql), 'request identity and original result are persisted');
assert(/INSERT OR IGNORE INTO inventory_operation_keys/i.test(deactivateApi), 'duplicate requests must claim the key before writing');
assert(/claim_token\s*=\s*\?/i.test(deactivateApi), 'only the request that claimed the key may mutate the item');
assert(/replayed: true/i.test(deactivateApi), 'same request retry returns the original successful result');
assert(/operation=CASE[\s\S]*ELSE 'invalid' END/i.test(deactivateApi), 'deactivation rolls back the item update if its audit result cannot be committed');
assert(/hashRequest/.test(inventoryApi) && /replayExisting/.test(inventoryApi), 'upsert retries verify request hash and return the original result');
assert(/operation=CASE[\s\S]*ELSE 'invalid' END/i.test(inventoryApi), 'upsert ledger and audit assertions roll back incomplete batches');
assert(/idempotencyKey/i.test(deactivateApi) && /KEY_PATTERN/.test(deactivateApi), 'deactivation requires a stable validated idempotency key');


assert(/ADD COLUMN compatible_models TEXT NOT NULL DEFAULT '\[\]'/i.test(fitmentSql), 'fitment metadata defaults to an empty list for legacy rows');
assert(/json_valid\(compatible_models\)/i.test(fitmentSql) && /json_type\(compatible_models\) = 'array'/i.test(fitmentSql), 'fitment metadata must be a valid JSON array');
assert(/compatible_models AS compatibleModels/i.test(fs.readFileSync(join(root, 'functions/api/inventory/index.ts'), 'utf8')), 'inventory snapshot returns fitment metadata');
assert(/compatible_models=\?/i.test(fs.readFileSync(join(root, 'functions/api/inventory/items.ts'), 'utf8')), 'inventory writes persist fitment metadata');

console.log('inventory schema contract: 34 passed, 0 failed');
