-- Inter-department help requests + Internal Complaints Committee (ICC-BPHC) contacts

ALTER TABLE help_requests
  ADD COLUMN IF NOT EXISTS sender_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sender_label TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_inter_department BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_help_requests_dept_status
  ON help_requests(department_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_help_requests_sender_club
  ON help_requests(sender_club_id, created_at DESC);

CREATE TABLE IF NOT EXISTS icc_members (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sort_order  SMALLINT NOT NULL UNIQUE,
  full_name   TEXT NOT NULL,
  email       TEXT NOT NULL,
  phone       TEXT NOT NULL,
  is_demo     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO icc_members (sort_order, full_name, email, phone, is_demo)
VALUES
  (1, 'Demo Member One',   'icc.member1@example.com', '+91 00000 00201', TRUE),
  (2, 'Demo Member Two',   'icc.member2@example.com', '+91 00000 00202', TRUE),
  (3, 'Demo Member Three', 'icc.member3@example.com', '+91 00000 00203', TRUE),
  (4, 'Demo Member Four',  'icc.member4@example.com', '+91 00000 00204', TRUE)
ON CONFLICT (sort_order) DO NOTHING;
