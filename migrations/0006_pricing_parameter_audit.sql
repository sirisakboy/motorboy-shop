-- Extend the append-only pricing audit vocabulary for parameter writes.
ALTER TABLE pricing_audit_log RENAME TO pricing_audit_log_v1;
CREATE TABLE pricing_audit_log (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('policy', 'operating_cost', 'parameter')),
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create_draft', 'record_cost', 'record_parameter')),
  actor_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('ai_service', 'system')),
  source TEXT NOT NULL CHECK (source IN ('ai_server', 'shop_server', 'system')),
  request_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_version_id) REFERENCES pricing_policy_versions(id) ON DELETE RESTRICT
);
INSERT INTO pricing_audit_log
  (id, policy_version_id, entity_type, entity_id, action, actor_id, actor_type, source, request_id, before_json, after_json, created_at)
SELECT id, policy_version_id, entity_type, entity_id, action, actor_id, actor_type, source, request_id, before_json, after_json, created_at
FROM pricing_audit_log_v1;
DROP TABLE pricing_audit_log_v1;
CREATE INDEX IF NOT EXISTS idx_pricing_audit_entity
  ON pricing_audit_log(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pricing_audit_policy
  ON pricing_audit_log(policy_version_id, created_at DESC);
