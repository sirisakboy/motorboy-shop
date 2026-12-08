-- Pricing API audit trail. Append-only records for service-originated changes.
CREATE TABLE IF NOT EXISTS pricing_audit_log (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('policy', 'operating_cost')),
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create_draft', 'record_cost')),
  actor_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('ai_service', 'system')),
  source TEXT NOT NULL CHECK (source IN ('ai_server', 'shop_server', 'system')),
  request_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pricing_audit_entity
  ON pricing_audit_log(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pricing_audit_policy
  ON pricing_audit_log(policy_version_id, created_at DESC);
