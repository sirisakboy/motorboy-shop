-- Durable idempotency records for inventory mutations that must survive client retries.
-- The claim token prevents a duplicate key from executing another request's write batch.
CREATE TABLE IF NOT EXISTS inventory_operation_keys (
  idempotency_key TEXT PRIMARY KEY,
  claim_token TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  item_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('deactivate')),
  result_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inventory_operation_keys_item
  ON inventory_operation_keys(item_id, created_at);
