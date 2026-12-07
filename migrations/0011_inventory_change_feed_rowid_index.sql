-- Use SQLite rowid as the stable insertion-order tie-breaker for audit events
-- that share the same millisecond timestamp. Secondary indexes carry rowid as
-- their implicit final key, so indexing created_at supports this ordered scan.
DROP INDEX IF EXISTS idx_inventory_audit_change_feed;
CREATE INDEX IF NOT EXISTS idx_inventory_audit_change_feed
  ON inventory_audit_log(created_at ASC);
