-- PEARL Campus Fest Platform — Initial Schema (v2)
-- Designed for PostgreSQL 14–17. Requires btree_gist and pgcrypto.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================
-- 1. Enums
-- ============================================================
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('attendee', 'club', 'vendor', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE booking_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE registration_status AS ENUM ('confirmed', 'waitlisted', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wallet_mode AS ENUM ('free', 'entry_fee', 'play_coupons_no_cashout');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ledger_entry_type AS ENUM ('topup', 'redeem', 'refund', 'play_chip_purchase');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ledger_target_type AS ENUM ('topup', 'stall', 'event', 'casino_chips', 'refund');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE qr_purpose AS ENUM ('wallet_pay', 'event_pass', 'guest_pass');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE invite_status AS ENUM ('pending', 'accepted', 'declined');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE announcement_severity AS ENUM ('info', 'highlight', 'alert');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- 2. Fest settings (single row, admin-editable dates)
-- ============================================================
CREATE TABLE IF NOT EXISTS fest_settings (
  id          SMALLINT PRIMARY KEY CHECK (id = 1),
  fest_name   TEXT NOT NULL DEFAULT 'PEARL',
  day1_date   DATE NOT NULL DEFAULT '2027-01-22',
  day2_date   DATE NOT NULL DEFAULT '2027-01-23',
  day3_date   DATE NOT NULL DEFAULT '2027-01-24',
  timezone    TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  demo_mode   BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- 3. Clubs & Users
-- ============================================================
CREATE TABLE IF NOT EXISTS clubs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          user_role NOT NULL DEFAULT 'attendee',
  bits_id       TEXT UNIQUE,
  phone         TEXT,
  college       TEXT,
  club_id       UUID REFERENCES clubs(id) ON DELETE SET NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Only club-role users should carry a club_id binding
  CONSTRAINT chk_club_user_has_club CHECK (
    (role = 'club' AND club_id IS NOT NULL) OR role <> 'club'
  )
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_club_id ON users(club_id);

-- ============================================================
-- 4. Venues (matches pearl-campus-map-v2.svg IDs)
--    Parent D Block is non-bookable; its 4 sub-rooms are bookable
--    and all highlight svg_group_id = 'venue-d-block'.
-- ============================================================
CREATE TABLE IF NOT EXISTS venues (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  svg_group_id    TEXT NOT NULL,
  parent_venue_id UUID REFERENCES venues(id) ON DELETE RESTRICT,
  capacity        INTEGER NOT NULL CHECK (capacity >= 0),
  is_bookable     BOOLEAN NOT NULL DEFAULT TRUE,
  is_landmark     BOOLEAN NOT NULL DEFAULT FALSE,
  amenities       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_venues_svg_group_id ON venues(svg_group_id);
CREATE INDEX IF NOT EXISTS idx_venues_parent ON venues(parent_venue_id);

-- ============================================================
-- 5. Room bookings with DB-level overlap prevention
-- ============================================================
CREATE TABLE IF NOT EXISTS room_bookings (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id     UUID NOT NULL REFERENCES venues(id) ON DELETE RESTRICT,
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  club_id      UUID REFERENCES clubs(id) ON DELETE SET NULL,
  purpose      TEXT NOT NULL,
  starts_at    TIMESTAMPTZ NOT NULL,
  ends_at      TIMESTAMPTZ NOT NULL,
  headcount    INTEGER NOT NULL CHECK (headcount > 0),
  requirements TEXT NOT NULL DEFAULT '',
  status       booking_status NOT NULL DEFAULT 'pending',
  reviewed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  review_note  TEXT NOT NULL DEFAULT '',
  reviewed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_booking_time_range CHECK (ends_at > starts_at),
  -- Half-open [starts_at, ends_at) prevents overlaps while allowing back-to-back handoffs
  CONSTRAINT no_overlapping_approved_bookings EXCLUDE USING gist (
    venue_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status = 'approved')
);

CREATE INDEX IF NOT EXISTS idx_bookings_venue_time ON room_bookings(venue_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON room_bookings(status);

-- Prevent bookings against non-bookable venues (e.g. parent D Block, Gate, Stage)
CREATE OR REPLACE FUNCTION enforce_bookable_venue()
RETURNS TRIGGER AS $$
DECLARE
  v_bookable BOOLEAN;
  v_name TEXT;
BEGIN
  SELECT is_bookable, name INTO v_bookable, v_name
  FROM venues WHERE id = NEW.venue_id;
  IF v_bookable IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Venue "%" is not directly bookable (use a sub-room if applicable).', v_name
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_bookable_venue ON room_bookings;
CREATE TRIGGER trg_enforce_bookable_venue
  BEFORE INSERT OR UPDATE OF venue_id ON room_bookings
  FOR EACH ROW EXECUTE FUNCTION enforce_bookable_venue();

-- ============================================================
-- 6. Events & Event Sessions (1-to-many for All-Days & Concerts)
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  club_id         UUID REFERENCES clubs(id) ON DELETE SET NULL,
  co_organiser    TEXT,
  description     TEXT NOT NULL DEFAULT '',
  poster_url      TEXT,
  is_team_event   BOOLEAN NOT NULL DEFAULT FALSE,
  max_team_size   INTEGER CHECK (max_team_size IS NULL OR max_team_size >= 2),
  capacity        INTEGER NOT NULL DEFAULT 100 CHECK (capacity > 0),
  wallet_mode     wallet_mode NOT NULL DEFAULT 'free',
  entry_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (entry_fee_paise >= 0),
  is_concert      BOOLEAN NOT NULL DEFAULT FALSE,
  billing_tier    SMALLINT NOT NULL DEFAULT 0 CHECK (billing_tier BETWEEN 0 AND 3),
  is_published    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  venue_id        UUID NOT NULL REFERENCES venues(id) ON DELETE RESTRICT,
  booking_id      UUID REFERENCES room_bookings(id) ON DELETE SET NULL,
  display_day     SMALLINT NOT NULL CHECK (display_day IN (1, 2, 3)),
  starts_at       TIMESTAMPTZ NOT NULL,
  ends_at         TIMESTAMPTZ NOT NULL,
  -- For concerts: public show start (e.g. 21:00) while venue reservation begins earlier (18:00)
  stage_starts_at TIMESTAMPTZ,
  is_overnight    BOOLEAN NOT NULL DEFAULT FALSE,
  label           TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_session_time_range CHECK (ends_at > starts_at),
  CONSTRAINT chk_stage_start_inside CHECK (
    stage_starts_at IS NULL OR (stage_starts_at >= starts_at AND stage_starts_at < ends_at)
  )
);

CREATE INDEX IF NOT EXISTS idx_sessions_event ON event_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_sessions_venue ON event_sessions(venue_id);
CREATE INDEX IF NOT EXISTS idx_sessions_day ON event_sessions(display_day);
CREATE INDEX IF NOT EXISTS idx_sessions_time ON event_sessions(starts_at, ends_at);

-- ============================================================
-- 7. Registrations (with waitlist) & My Schedule
-- ============================================================
CREATE TABLE IF NOT EXISTS registrations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  full_name     TEXT NOT NULL,
  bits_id       TEXT,
  email         TEXT,
  phone         TEXT NOT NULL,
  college       TEXT NOT NULL,
  team_name     TEXT,
  team_number   TEXT,
  team_members  JSONB NOT NULL DEFAULT '[]'::jsonb,
  status        registration_status NOT NULL DEFAULT 'confirmed',
  fee_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (fee_paid_paise >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_contact_present CHECK (bits_id IS NOT NULL OR email IS NOT NULL)
);

-- Prevent duplicate active registrations per event by email or BITS ID
CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_event_email
  ON registrations (event_id, LOWER(email))
  WHERE status <> 'cancelled' AND email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_event_bits_id
  ON registrations (event_id, UPPER(bits_id))
  WHERE status <> 'cancelled' AND bits_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reg_event_status ON registrations(event_id, status);
CREATE INDEX IF NOT EXISTS idx_reg_user ON registrations(user_id);

CREATE TABLE IF NOT EXISTS my_schedule_items (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, session_id)
);

-- ============================================================
-- 8. Food Stalls & Menu Items (server-authoritative pricing)
-- ============================================================
CREATE TABLE IF NOT EXISTS stalls (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  svg_group_id   TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  vendor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  description    TEXT NOT NULL DEFAULT '',
  is_open        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stall_id     UUID NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  price_paise  INTEGER NOT NULL CHECK (price_paise > 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   SMALLINT NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stall_id, name)
);

CREATE INDEX IF NOT EXISTS idx_menu_items_stall ON menu_items(stall_id);

-- ============================================================
-- 9. Wallets, Signed Single-Use QR Tokens, Orders & Ledgers
-- ============================================================
CREATE TABLE IF NOT EXISTS wallets (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (balance_paise >= 0),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Non-cashout play chips for DoRA Casino Rooms (bought with wallet coupons only)
CREATE TABLE IF NOT EXISTS casino_chip_balances (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  chip_balance  INTEGER NOT NULL DEFAULT 0 CHECK (chip_balance >= 0),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qr_tokens (
  jti                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose             qr_purpose NOT NULL,
  user_id             UUID REFERENCES users(id) ON DELETE CASCADE,
  subject_id          UUID,
  -- Buyer explicitly sets & approves this ceiling before the QR is displayed
  max_amount_paise    INTEGER CHECK (max_amount_paise IS NULL OR max_amount_paise > 0),
  approved_by_user_at TIMESTAMPTZ,
  target_scope        TEXT NOT NULL DEFAULT 'any',
  expires_at          TIMESTAMPTZ,
  used_at             TIMESTAMPTZ,
  used_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  nonce_hash          TEXT NOT NULL,
  signature           TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_wallet_qr_has_max_and_approval CHECK (
    purpose <> 'wallet_pay'
    OR (max_amount_paise IS NOT NULL AND approved_by_user_at IS NOT NULL AND expires_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_qr_tokens_user ON qr_tokens(user_id, purpose);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_expires ON qr_tokens(expires_at);

CREATE TABLE IF NOT EXISTS orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stall_id        UUID NOT NULL REFERENCES stalls(id) ON DELETE RESTRICT,
  buyer_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  vendor_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  total_paise     INTEGER NOT NULL CHECK (total_paise > 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  qr_jti          UUID REFERENCES qr_tokens(jti) ON DELETE RESTRICT,
  status          TEXT NOT NULL DEFAULT 'paid',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id   UUID NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  item_name      TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0),
  quantity       INTEGER NOT NULL CHECK (quantity > 0)
);

-- Append-only coupon wallet ledger (no UPDATE or DELETE allowed)
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_user_id  UUID NOT NULL REFERENCES wallets(user_id) ON DELETE RESTRICT,
  entry_type      ledger_entry_type NOT NULL,
  target_type     ledger_target_type NOT NULL,
  -- Signed amount: positive for topup/refund, negative for redeem/play_chip_purchase
  amount_paise    INTEGER NOT NULL CHECK (amount_paise <> 0),
  balance_after   INTEGER NOT NULL CHECK (balance_after >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  order_id        UUID REFERENCES orders(id) ON DELETE RESTRICT,
  event_id        UUID REFERENCES events(id) ON DELETE RESTRICT,
  club_id         UUID REFERENCES clubs(id) ON DELETE RESTRICT,
  stall_id        UUID REFERENCES stalls(id) ON DELETE RESTRICT,
  qr_jti          UUID REFERENCES qr_tokens(jti) ON DELETE RESTRICT,
  actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user ON wallet_ledger(wallet_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_stall ON wallet_ledger(stall_id);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_event ON wallet_ledger(event_id);

-- Append-only trigger for wallet_ledger
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'wallet_ledger is append-only; % is forbidden.', TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_wallet_ledger_immutable ON wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_immutable
  BEFORE UPDATE OR DELETE ON wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();

-- ============================================================
-- 10. Guests / Performers & Per-Session Check-ins
-- ============================================================
CREATE TABLE IF NOT EXISTS guests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name         TEXT NOT NULL,
  role_label        TEXT NOT NULL DEFAULT 'Guest',
  email             TEXT NOT NULL,
  phone             TEXT,
  organisation      TEXT NOT NULL DEFAULT '',
  invite_token_hash TEXT UNIQUE,
  invite_status     invite_status NOT NULL DEFAULT 'pending',
  arrival_at        TIMESTAMPTZ,
  departure_at      TIMESTAMPTZ,
  accommodation     TEXT NOT NULL DEFAULT '',
  transport_notes   TEXT NOT NULL DEFAULT '',
  rider_notes       TEXT NOT NULL DEFAULT '',
  assigned_event_id UUID REFERENCES events(id) ON DELETE SET NULL,
  pass_jti          UUID REFERENCES qr_tokens(jti) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique per registration OR guest per SESSION (supports multi-day entry)
CREATE TABLE IF NOT EXISTS checkins (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES registrations(id) ON DELETE CASCADE,
  guest_id        UUID REFERENCES guests(id) ON DELETE CASCADE,
  session_id      UUID NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  venue_id        UUID NOT NULL REFERENCES venues(id) ON DELETE RESTRICT,
  checked_in_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  checked_in_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_checkin_exactly_one_subject CHECK (
    ((registration_id IS NOT NULL)::int + (guest_id IS NOT NULL)::int) = 1
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_checkin_reg_session
  ON checkins (registration_id, session_id)
  WHERE registration_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_checkin_guest_session
  ON checkins (guest_id, session_id)
  WHERE guest_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_checkins_venue_time ON checkins(venue_id, checked_in_at DESC);

-- ============================================================
-- 11. Announcements & Audit Logs
-- ============================================================
CREATE TABLE IF NOT EXISTS announcements (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  severity   announcement_severity NOT NULL DEFAULT 'info',
  venue_id   UUID REFERENCES venues(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
