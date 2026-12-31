-- Estimated wait time in minutes (0..120, optional) on food stall menu items
ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS estimated_wait_min INTEGER
    CHECK (estimated_wait_min IS NULL OR (estimated_wait_min >= 0 AND estimated_wait_min <= 120)),
  ADD COLUMN IF NOT EXISTS wait_updated_at TIMESTAMPTZ;
