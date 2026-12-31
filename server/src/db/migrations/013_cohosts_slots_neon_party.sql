-- Co-host clubs, per-slot registration capacity, and Neon Party 4-slot Day 3 schedule (25 Jan, 12-4 AM)

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS co_host_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL;

ALTER TABLE event_sessions
  ADD COLUMN IF NOT EXISTS slot_capacity INTEGER CHECK (slot_capacity IS NULL OR slot_capacity > 0);

ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES event_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reg_session_status ON registrations(session_id, status);

-- Link DoRA as co-host on Neon Party
UPDATE events
SET co_host_club_id = (SELECT id FROM clubs WHERE slug = 'dora'),
    capacity = 600
WHERE slug = 'neon-party';

-- Replace Neon Party's old single session with 4 overnight slots (12-1, 1-2, 2-3, 3-4 AM on 25 Jan 2027)
DO $$
DECLARE
  np_id UUID;
  lsd_id UUID;
  amp_id UUID;
  adm_id UUID;
  old_booking_ids UUID[];
  b_id UUID;
  slot_rec RECORD;
BEGIN
  SELECT id, club_id INTO np_id, lsd_id FROM events WHERE slug = 'neon-party';
  SELECT id INTO amp_id FROM venues WHERE slug = 'amphitheatre';
  SELECT id INTO adm_id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1;

  IF np_id IS NULL OR amp_id IS NULL OR adm_id IS NULL THEN
    RETURN;
  END IF;

  -- Only replace if it does not already have 4 slot_capacity=150 sessions
  IF (SELECT COUNT(*) FROM event_sessions WHERE event_id = np_id AND slot_capacity = 150) = 4 THEN
    RETURN;
  END IF;

  SELECT ARRAY_AGG(booking_id) INTO old_booking_ids
  FROM event_sessions WHERE event_id = np_id AND booking_id IS NOT NULL;

  DELETE FROM event_sessions WHERE event_id = np_id;
  IF old_booking_ids IS NOT NULL THEN
    DELETE FROM room_bookings WHERE id = ANY(old_booking_ids);
  END IF;

  FOR slot_rec IN
    SELECT * FROM (VALUES
      ('2027-01-25T00:00:00+05:30'::timestamptz, '2027-01-25T01:00:00+05:30'::timestamptz, '12–1 AM'),
      ('2027-01-25T01:00:00+05:30'::timestamptz, '2027-01-25T02:00:00+05:30'::timestamptz, '1–2 AM'),
      ('2027-01-25T02:00:00+05:30'::timestamptz, '2027-01-25T03:00:00+05:30'::timestamptz, '2–3 AM'),
      ('2027-01-25T03:00:00+05:30'::timestamptz, '2027-01-25T04:00:00+05:30'::timestamptz, '3–4 AM')
    ) AS t(starts_at, ends_at, lbl)
  LOOP
    INSERT INTO room_bookings
      (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements,
       status, reviewed_by, review_note, reviewed_at)
    VALUES
      (amp_id, adm_id, lsd_id, 'Neon Party (' || slot_rec.lbl || ')', slot_rec.starts_at, slot_rec.ends_at,
       150, slot_rec.lbl, 'approved', adm_id, '', NOW())
    RETURNING id INTO b_id;

    INSERT INTO event_sessions
      (event_id, venue_id, booking_id, display_day, starts_at, ends_at, is_overnight, label, slot_capacity)
    VALUES
      (np_id, amp_id, b_id, 3, slot_rec.starts_at, slot_rec.ends_at, TRUE, slot_rec.lbl, 150);
  END LOOP;
END $$;
