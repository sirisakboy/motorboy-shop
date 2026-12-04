-- MotorBoy Shop: authoritative inventory records and immutable stock ledger.
-- No stock rows are seeded here. Existing local inventory must be reconciled before import.
-- Unknown purchase costs remain NULL; image bytes stay out of D1 (store R2 object keys only).

CREATE TABLE IF NOT EXISTS inventory_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  part_no TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  min_threshold INTEGER NOT NULL DEFAULT 0 CHECK (min_threshold >= 0),
  cost_price INTEGER CHECK (cost_price IS NULL OR cost_price >= 0),
  sell_price INTEGER NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
  currency TEXT NOT NULL DEFAULT 'THB' CHECK (currency = 'THB'),
  location TEXT,
  supplier TEXT,
  image_key TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_part_no_active
  ON inventory_items(part_no) WHERE part_no <> '' AND is_active = 1;
CREATE INDEX IF NOT EXISTS idx_inventory_category_active
  ON inventory_items(category, is_active);
CREATE INDEX IF NOT EXISTS idx_inventory_name
  ON inventory_items(name);
CREATE INDEX IF NOT EXISTS idx_inventory_updated
  ON inventory_items(updated_at DESC);

CREATE TABLE IF NOT EXISTS inventory_stock_movements (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('receipt', 'issue', 'adjustment', 'sale', 'repair', 'return', 'reversal')
  ),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
  balance_after INTEGER NOT NULL CHECK (
    balance_after >= 0 AND balance_after = balance_before + quantity_delta
  ),
  reference_type TEXT,
  reference_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('owner', 'staff', 'ai_service', 'system')),
  source TEXT NOT NULL CHECK (source IN ('shop_web', 'ai_server', 'migration', 'system')),
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_item_time
  ON inventory_stock_movements(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_reference
  ON inventory_stock_movements(reference_type, reference_id);

CREATE TABLE IF NOT EXISTS inventory_audit_log (
  id TEXT PRIMARY KEY,
  item_id TEXT,
  action TEXT NOT NULL CHECK (
    action IN ('create', 'update', 'deactivate', 'reactivate', 'stock_movement')
  ),
  actor_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('owner', 'staff', 'ai_service', 'system')),
  source TEXT NOT NULL CHECK (source IN ('shop_web', 'ai_server', 'migration', 'system')),
  request_id TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inventory_audit_item_time
  ON inventory_audit_log(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_audit_actor_time
  ON inventory_audit_log(actor_id, created_at DESC);
