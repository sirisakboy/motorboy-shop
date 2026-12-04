-- MotorBoy Shop: reusable, versioned pricing and operating-cost foundation.
-- All money in this module is stored as integer satang. No guessed costs are seeded.
-- Country references and shop-observed bills are separate sources with effective dates.

ALTER TABLE inventory_items ADD COLUMN cost_price_satang INTEGER
  CHECK (cost_price_satang IS NULL OR cost_price_satang >= 0);
ALTER TABLE inventory_items ADD COLUMN sell_price_satang INTEGER
  CHECK (sell_price_satang IS NULL OR sell_price_satang >= 0);

CREATE TABLE IF NOT EXISTS pricing_policy_versions (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL DEFAULT 'TH' CHECK (country_code = 'TH'),
  province_code TEXT,
  district_code TEXT,
  profile_name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'THB' CHECK (currency = 'THB'),
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  source_summary TEXT NOT NULL DEFAULT '',
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pricing_policy_active_scope
  ON pricing_policy_versions(country_code, COALESCE(province_code, ''), COALESCE(district_code, ''))
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS pricing_parameters (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT NOT NULL,
  parameter_key TEXT NOT NULL,
  value_scaled INTEGER NOT NULL,
  value_scale INTEGER NOT NULL DEFAULT 1 CHECK (value_scale > 0),
  unit TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('national', 'province', 'district', 'shop')),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('official', 'shop_bill', 'shop_measurement', 'user_input', 'estimate')),
  source_name TEXT NOT NULL,
  source_url TEXT,
  observed_at TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  confidence TEXT NOT NULL CHECK (confidence IN ('verified', 'provisional', 'estimate')),
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  UNIQUE(policy_version_id, parameter_key, scope)
);
CREATE INDEX IF NOT EXISTS idx_pricing_parameters_key_date
  ON pricing_parameters(parameter_key, effective_from DESC);

CREATE TABLE IF NOT EXISTS shop_operating_costs (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT NOT NULL,
  cost_key TEXT NOT NULL CHECK (cost_key IN (
    'electricity', 'water', 'transport', 'rent', 'internet', 'phone',
    'tools_depreciation', 'tools_maintenance', 'consumables',
    'insurance', 'accounting', 'bank_fees', 'other'
  )),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  amount_satang INTEGER NOT NULL CHECK (amount_satang >= 0),
  usage_quantity_milli INTEGER CHECK (usage_quantity_milli IS NULL OR usage_quantity_milli >= 0),
  usage_unit TEXT,
  allocation_basis TEXT NOT NULL CHECK (allocation_basis IN (
    'billable_minutes', 'machine_kwh', 'distance', 'job_count', 'direct_job', 'revenue_share', 'manual'
  )),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('shop_bill', 'shop_measurement', 'user_input', 'estimate')),
  source_reference TEXT,
  verified_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS idx_shop_cost_period
  ON shop_operating_costs(cost_key, period_start DESC);

CREATE TABLE IF NOT EXISTS pricing_labor_rates (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT NOT NULL,
  labor_code TEXT NOT NULL,
  labor_name TEXT NOT NULL,
  loaded_hourly_cost_satang INTEGER NOT NULL CHECK (loaded_hourly_cost_satang >= 0),
  minimum_charge_satang INTEGER NOT NULL DEFAULT 0 CHECK (minimum_charge_satang >= 0),
  minimum_billable_minutes INTEGER NOT NULL DEFAULT 0 CHECK (minimum_billable_minutes >= 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('official_reference', 'shop_actual', 'owner_target', 'estimate')),
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  UNIQUE(policy_version_id, labor_code)
);

CREATE TABLE IF NOT EXISTS pricing_price_book (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('part', 'labor', 'service', 'package')),
  item_ref_id TEXT,
  item_name TEXT NOT NULL,
  cost_basis_satang INTEGER CHECK (cost_basis_satang IS NULL OR cost_basis_satang >= 0),
  allocated_overhead_satang INTEGER NOT NULL DEFAULT 0 CHECK (allocated_overhead_satang >= 0),
  target_margin_bps INTEGER NOT NULL DEFAULT 0 CHECK (target_margin_bps BETWEEN 0 AND 9999),
  sell_price_satang INTEGER CHECK (sell_price_satang IS NULL OR sell_price_satang >= 0),
  price_status TEXT NOT NULL CHECK (price_status IN ('draft', 'verified', 'needs_review', 'inactive')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  calculation_snapshot_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE INDEX IF NOT EXISTS idx_price_book_item
  ON pricing_price_book(item_type, item_ref_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS pricing_calculation_snapshots (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT,
  engine_version TEXT NOT NULL,
  calculation_type TEXT NOT NULL CHECK (calculation_type IN (
    'part_price', 'labor_price', 'service_price', 'travel_cost', 'overhead_allocation', 'invoice'
  )),
  inputs_json TEXT NOT NULL,
  outputs_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pricing_snapshots_time
  ON pricing_calculation_snapshots(created_at DESC);
