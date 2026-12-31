-- Preserve the existing signed QR codes and remove the schedule cutoff for attendee passes.
UPDATE qr_tokens SET expires_at = NULL WHERE purpose = 'event_pass';

CREATE TABLE stall_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stall_id UUID NOT NULL REFERENCES stalls(id) ON DELETE RESTRICT,
  vendor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_key TEXT NOT NULL,
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  order_id UUID UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  CHECK (order_id IS NULL OR cancelled_at IS NULL),
  UNIQUE (vendor_user_id, request_key)
);
