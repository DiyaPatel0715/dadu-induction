-- Link paid event registrations to coupon wallet payments (prevents double-charging a registration)
ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (payment_status IN ('not_required', 'unpaid', 'paid')),
  ADD COLUMN IF NOT EXISTS paid_ledger_id UUID REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_registrations_paid_ledger
  ON registrations (paid_ledger_id)
  WHERE paid_ledger_id IS NOT NULL;

-- Backfill existing paid-event registrations that have not been paid yet
UPDATE registrations r
SET payment_status = 'unpaid'
FROM events e
WHERE e.id = r.event_id
  AND e.wallet_mode <> 'free'
  AND r.payment_status = 'not_required';
