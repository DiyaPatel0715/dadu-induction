-- Allow deactivating rooms and adding new rooms with no spot on the map

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE venues
  ALTER COLUMN svg_group_id DROP NOT NULL;
