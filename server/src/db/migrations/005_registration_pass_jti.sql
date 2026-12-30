-- Persist pass QR reference on registrations so passes reload cleanly and cache offline

ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS pass_jti UUID REFERENCES qr_tokens(jti) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pass_token TEXT;
