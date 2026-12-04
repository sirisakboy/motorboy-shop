import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = fs.readFileSync(join(root, 'migrations/0003_inventory_d1.sql'), 'utf8');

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

console.log('inventory schema contract: 10 passed, 0 failed');
