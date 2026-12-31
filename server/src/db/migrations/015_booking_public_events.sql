-- Public events hosted through room booking requests, admin-approved fee changes,
-- and idempotent once-only wallet refunds on cancellation.

-- 1. Optional public-event proposal fields on room_bookings
ALTER TABLE room_bookings
  ADD COLUMN IF NOT EXISTS is_public_event BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS event_title TEXT,
  ADD COLUMN IF NOT EXISTS event_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS event_fee_paise INTEGER NOT NULL DEFAULT 0
    CHECK (event_fee_paise >= 0 AND event_fee_paise <= 500000),
  ADD COLUMN IF NOT EXISTS event_capacity INTEGER,
  ADD COLUMN IF NOT EXISTS event_is_team BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS event_max_team_size INTEGER
    CHECK (event_max_team_size IS NULL OR (event_max_team_size >= 2 AND event_max_team_size <= 20)),
  ADD COLUMN IF NOT EXISTS published_event_id UUID REFERENCES events(id) ON DELETE SET NULL;

-- 2. Admin-approved fee change requests on published events (never alters past payments)
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS pending_fee_paise INTEGER
    CHECK (pending_fee_paise IS NULL OR (pending_fee_paise >= 0 AND pending_fee_paise <= 500000)),
  ADD COLUMN IF NOT EXISTS pending_fee_requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_fee_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_fee_note TEXT NOT NULL DEFAULT '';

-- 3. Refund tracking on registrations (strictly once per paid registration)
ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS fee_paid_paise INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refund_ledger_id UUID REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_registrations_refund_ledger
  ON registrations (refund_ledger_id)
  WHERE refund_ledger_id IS NOT NULL;

-- Widen payment_status CHECK constraint to allow 'refunded'
DO $$
DECLARE
  chk_name TEXT;
BEGIN
  SELECT conname INTO chk_name
  FROM pg_constraint
  WHERE conrelid = 'registrations'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%payment_status%';
  IF chk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE registrations DROP CONSTRAINT %I', chk_name);
  END IF;
END $$;

ALTER TABLE registrations
  ADD CONSTRAINT chk_registrations_payment_status
  CHECK (payment_status IN ('not_required', 'unpaid', 'paid', 'refunded'));
