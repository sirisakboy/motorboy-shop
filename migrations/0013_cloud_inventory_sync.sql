-- Shared shop inventory for Cloud Sync. Images remain device-local; each row is
-- independently versioned so concurrent device updates do not replace the full list.
CREATE TABLE IF NOT EXISTS cloud_inventory_items (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_cloud_inventory_updated ON cloud_inventory_items (updated_at DESC);

-- Enforce the shared row caps in the database as well as in the API preflight.
-- These guards also cover simultaneous pushes that both passed the API's count check.
CREATE TRIGGER IF NOT EXISTS cloud_inventory_active_insert_limit
BEFORE INSERT ON cloud_inventory_items
WHEN NOT EXISTS (SELECT 1 FROM cloud_inventory_items WHERE id = NEW.id)
  AND NEW.is_deleted = 0
  AND (SELECT COUNT(*) FROM cloud_inventory_items WHERE is_deleted = 0) >= 5000
BEGIN
  SELECT RAISE(ABORT, 'CLOUD_INVENTORY_ACTIVE_CAP');
END;

CREATE TRIGGER IF NOT EXISTS cloud_inventory_tombstone_insert_limit
BEFORE INSERT ON cloud_inventory_items
WHEN NOT EXISTS (SELECT 1 FROM cloud_inventory_items WHERE id = NEW.id)
  AND NEW.is_deleted = 1
  AND (SELECT COUNT(*) FROM cloud_inventory_items WHERE is_deleted = 1) >= 100000
BEGIN
  SELECT RAISE(ABORT, 'CLOUD_INVENTORY_TOMBSTONE_CAP');
END;

CREATE TRIGGER IF NOT EXISTS cloud_inventory_active_restore_limit
BEFORE UPDATE ON cloud_inventory_items
WHEN OLD.is_deleted = 1
  AND NEW.is_deleted = 0
  AND (SELECT COUNT(*) FROM cloud_inventory_items WHERE is_deleted = 0) >= 5000
BEGIN
  SELECT RAISE(ABORT, 'CLOUD_INVENTORY_ACTIVE_CAP');
END;

CREATE TRIGGER IF NOT EXISTS cloud_inventory_tombstone_delete_limit
BEFORE UPDATE ON cloud_inventory_items
WHEN OLD.is_deleted = 0
  AND NEW.is_deleted = 1
  AND (SELECT COUNT(*) FROM cloud_inventory_items WHERE is_deleted = 1) >= 100000
BEGIN
  SELECT RAISE(ABORT, 'CLOUD_INVENTORY_TOMBSTONE_CAP');
END;
