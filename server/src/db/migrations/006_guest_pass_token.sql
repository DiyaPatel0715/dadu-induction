-- Store signed guest QR pass token & invitation timestamps for Stage 6 guest flow
ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS pass_token TEXT,
  ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ;
