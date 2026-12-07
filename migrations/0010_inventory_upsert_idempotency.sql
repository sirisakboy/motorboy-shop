-- Extend durable inventory idempotency to upsert writes as well as deactivation.
-- Preserve completed deactivation keys so retries across deployments remain safe.
ALTER TABLE inventory_operation_keys RENAME TO inventory_operation_keys_v1;

CREATE TABLE inventory_operation_keys (
  idempotency_key TEXT PRIMARY KEY,
  claim_token TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  item_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upsert', 'deactivate')),
  result_json TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO inventory_operation_keys
  (idempotency_key,claim_token,request_hash,item_id,operation,result_json,created_at)
SELECT idempotency_key,claim_token,request_hash,item_id,operation,result_json,created_at
FROM inventory_operation_keys_v1;

DROP TABLE inventory_operation_keys_v1;

CREATE INDEX IF NOT EXISTS idx_inventory_operation_keys_item
  ON inventory_operation_keys(item_id, created_at);
