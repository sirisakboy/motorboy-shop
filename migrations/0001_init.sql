-- MotorBoy Shop — base D1 schema (Cloudflare แผนฟรี)
-- เก็บสถานะซิงค์ + เคสอาการ + โควต้า + rate limit; shared inventory ถูกเพิ่มใน 0013_cloud_inventory_sync.sql
-- ข้อมูลลูกค้า/บิลและรูปอะไหล่ยังอยู่เฉพาะเครื่อง (Dexie/localStorage) — inventory fields sync ผ่าน D1 หลัง PIN

CREATE TABLE IF NOT EXISTS sync_state (
  id TEXT PRIMARY KEY,                        -- 'main' เสมอ (แถวเดียว)
  revision INTEGER NOT NULL DEFAULT 1,        -- monotonic revision กันซิงค์วนลูป
  sync_hash TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  part_edits TEXT NOT NULL DEFAULT '{}',      -- JSON: partId -> {stock, updatedAt, ...} (LWW)
  bike_models TEXT NOT NULL DEFAULT '[]'      -- JSON array ของรุ่นรถที่เจอจริง (สูงสุด 2000)
);

CREATE TABLE IF NOT EXISTS symptom_cases (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,                      -- JSON ทั้งเคส (รูปถูกย่อฝั่ง client แล้ว, เกิน ~1.8MB จะถูกข้าม)
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cases_updated ON symptom_cases (updated_at DESC);

CREATE TABLE IF NOT EXISTS quota_usage (
  day TEXT PRIMARY KEY,                       -- YYYY-MM-DD ตามเวลาไทย
  chat INTEGER NOT NULL DEFAULT 0,
  transcribe INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate_hits (
  bucket TEXT PRIMARY KEY,                    -- เช่น 'chat:<ip>', 'sync:<ip>'
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL                   -- epoch ms — พ้นเวลานี้เริ่มนับใหม่
);

INSERT OR IGNORE INTO sync_state (id, revision, sync_hash, updated_at)
VALUES ('main', 1, '', '1970-01-01T00:00:00.000Z');
