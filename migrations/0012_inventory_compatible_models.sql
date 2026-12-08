-- Store technician-confirmed vehicle fitment labels for safe inventory model search.
-- Existing items remain unassigned until a technician confirms compatible models.
ALTER TABLE inventory_items
  ADD COLUMN compatible_models TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(compatible_models) AND json_type(compatible_models) = 'array');
