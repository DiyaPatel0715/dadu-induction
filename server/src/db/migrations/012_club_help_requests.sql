-- Convert Help Desk requests to club/department-only with type of help, needed_at, and accept/decline(reason)/done statuses

-- 1. Remove old attendee/visitor test requests
DELETE FROM help_requests WHERE is_inter_department = FALSE;

-- 2. Add new fields for club/department help requests
ALTER TABLE help_requests
  ADD COLUMN IF NOT EXISTS help_type TEXT NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS needed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS response_note TEXT NOT NULL DEFAULT '';

-- 3. Drop old status CHECK constraint if present and migrate statuses cleanly
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE t.relname = 'help_requests' AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%status%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE help_requests DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

UPDATE help_requests SET status = 'accepted' WHERE status = 'acknowledged';
UPDATE help_requests SET status = 'done' WHERE status = 'resolved';

ALTER TABLE help_requests
  ADD CONSTRAINT help_requests_status_check
  CHECK (status IN ('open', 'accepted', 'declined', 'done'));
