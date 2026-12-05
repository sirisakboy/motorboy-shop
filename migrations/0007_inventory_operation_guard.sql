-- Tie each item version to the exact request that performed the update.
-- This prevents a concurrent writer from satisfying a stale operation's ledger/audit guard.
ALTER TABLE inventory_items ADD COLUMN last_operation_id TEXT;
ALTER TABLE inventory_items ADD COLUMN cost_source TEXT
  CHECK (cost_source IS NULL OR cost_source IN ('purchase_invoice', 'supplier_receipt', 'owner_confirmed'));
ALTER TABLE inventory_items ADD COLUMN cost_reference TEXT;
