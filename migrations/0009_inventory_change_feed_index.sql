-- Efficient ordered reads for authenticated inventory change-feed polling.
-- Audit rows remain append-only; this index does not rewrite existing inventory data.
CREATE INDEX IF NOT EXISTS idx_inventory_audit_change_feed
  ON inventory_audit_log(created_at ASC, id ASC);
