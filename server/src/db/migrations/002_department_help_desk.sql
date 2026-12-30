-- G Block Department Help Desk (whole-fest assignments, separate from timed room_bookings)

CREATE TABLE IF NOT EXISTS department_help_desks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code           TEXT NOT NULL UNIQUE,
  full_name      TEXT NOT NULL DEFAULT '',
  club_id        UUID REFERENCES clubs(id) ON DELETE SET NULL,
  g_block_room   TEXT,
  stuccan_name   TEXT NOT NULL DEFAULT '',
  stuccan_phone  TEXT NOT NULL DEFAULT '',
  is_shared_room BOOLEAN NOT NULL DEFAULT FALSE,
  notes          TEXT NOT NULL DEFAULT '',
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_help_desk_room ON department_help_desks (UPPER(g_block_room))
  WHERE g_block_room IS NOT NULL;
