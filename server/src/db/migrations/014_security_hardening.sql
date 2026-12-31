-- Security hardening migration:
-- 1. Encrypted pass storage (zero plaintext usable pass tokens in DB)
-- 2. Expiring guest invitations & pass expiry backfill
-- 3. Mock payment intents (PENDING -> SUCCESS | FAILED)
-- 4. Append-only protection on audit_logs & TRUNCATE protection on wallet_ledger

ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS pass_token_enc TEXT;

ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS pass_token_enc TEXT,
  ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '14 days');

-- Ensure seeded demo guest stays valid through the fest dates (22–24 Jan 2027)
UPDATE guests
SET invite_expires_at = GREATEST(invite_expires_at, '2027-02-01T00:00:00+05:30'::timestamptz);

-- Backfill expires_at on existing event_pass & guest_pass rows to their event/session end time
UPDATE qr_tokens q
SET expires_at = COALESCE(
  (SELECT s.ends_at FROM registrations r JOIN event_sessions s ON s.id = r.session_id WHERE r.id = q.subject_id),
  (SELECT MAX(s.ends_at) FROM registrations r JOIN event_sessions s ON s.event_id = r.event_id WHERE r.id = q.subject_id),
  '2027-01-25T23:59:59+05:30'::timestamptz
)
WHERE q.purpose = 'event_pass' AND q.expires_at IS NULL;

UPDATE qr_tokens q
SET expires_at = COALESCE(
  (SELECT MAX(s.ends_at) FROM guests g JOIN event_sessions s ON s.event_id = g.assigned_event_id WHERE g.id = q.subject_id),
  '2027-01-25T23:59:59+05:30'::timestamptz
)
WHERE q.purpose = 'guest_pass' AND q.expires_at IS NULL;

-- Mock payment intents for top-ups: PENDING -> SUCCESS or FAILED
CREATE TABLE IF NOT EXISTS mock_payment_intents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paise    INTEGER NOT NULL CHECK (amount_paise > 0),
  status          TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  ledger_id       UUID REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  note            TEXT NOT NULL DEFAULT '',
  failure_reason  TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mock_payment_intents_user
  ON mock_payment_intents(user_id, created_at DESC);

-- Audit log severity + append-only triggers (UPDATE, DELETE, TRUNCATE blocked)
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT 'info'
  CHECK (severity IN ('info', 'warn', 'alert'));

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_time
  ON audit_logs(action, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is forbidden.', TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON audit_logs;
CREATE TRIGGER trg_audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();

DROP TRIGGER IF EXISTS trg_wallet_ledger_no_truncate ON wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_no_truncate
  BEFORE TRUNCATE ON wallet_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_ledger_mutation();
