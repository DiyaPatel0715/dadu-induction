-- Attendee "I need help" requests routed automatically to the right G Block Help Desk department
CREATE TABLE IF NOT EXISTS help_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id          UUID REFERENCES venues(id) ON DELETE SET NULL,
  problem_category  TEXT NOT NULL,
  department_id     UUID REFERENCES department_help_desks(id) ON DELETE SET NULL,
  department_code   TEXT NOT NULL,
  description       TEXT NOT NULL DEFAULT '',
  reporter_name     TEXT NOT NULL DEFAULT 'Guest',
  reporter_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_help_requests_status_time ON help_requests(status, created_at DESC);
