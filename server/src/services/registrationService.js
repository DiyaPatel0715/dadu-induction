import { withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';

/**
 * Registers an attendee (or team) for an event with duplicate prevention and capacity waitlist.
 * Uses a row lock on events so concurrent registrations cannot exceed capacity.
 */
export async function registerForEvent({
  eventId,
  userId = null,
  fullName,
  bitsId = null,
  email = null,
  phone,
  college,
  teamName = null,
  teamNumber = null,
  teamMembers = [],
}) {
  const normEmail = email ? email.trim().toLowerCase() : null;
  const normBitsId = bitsId ? bitsId.trim().toUpperCase() : null;
  if (!normEmail && !normBitsId) {
    throw new HttpError(400, 'Provide either a BITS ID or an email address.', 'CONTACT_REQUIRED');
  }

  return withTransaction(async (client) => {
    const evRes = await client.query(
      'SELECT id, title, capacity, is_team_event, max_team_size FROM events WHERE id = $1 FOR UPDATE',
      [eventId]
    );
    const ev = evRes.rows[0];
    if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');

    if (ev.is_team_event && !teamName?.trim()) {
      throw new HttpError(400, 'Team name is required for team events.', 'TEAM_NAME_REQUIRED');
    }
    if (ev.is_team_event && ev.max_team_size && teamMembers.length > ev.max_team_size) {
      throw new HttpError(400, `Team exceeds max size of ${ev.max_team_size}.`, 'TEAM_TOO_LARGE');
    }

    const confirmedRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM registrations WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId]
    );
    const status = confirmedRes.rows[0].cnt < ev.capacity ? 'confirmed' : 'waitlisted';

    const insertRes = await client.query(
      `INSERT INTO registrations
         (event_id, user_id, full_name, bits_id, email, phone, college, team_name, team_number, team_members, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
       RETURNING *`,
      [
        eventId,
        userId,
        fullName.trim(),
        normBitsId,
        normEmail,
        phone.trim(),
        college.trim(),
        teamName?.trim() || null,
        teamNumber?.trim() || null,
        JSON.stringify(teamMembers),
        status,
      ]
    );
    return insertRes.rows[0];
  });
}

/** Records a check-in unique per (registration_id OR guest_id, session_id) for multi-day entry. */
export async function recordSessionCheckin({ registrationId = null, guestId = null, sessionId, actorUserId }) {
  if ((registrationId ? 1 : 0) + (guestId ? 1 : 0) !== 1) {
    throw new HttpError(400, 'Provide exactly one of registrationId or guestId.', 'INVALID_CHECKIN_SUBJECT');
  }

  return withTransaction(async (client) => {
    const sessRes = await client.query(
      'SELECT id, event_id, venue_id, display_day FROM event_sessions WHERE id = $1',
      [sessionId]
    );
    const sess = sessRes.rows[0];
    if (!sess) throw new HttpError(404, 'Event session not found.', 'SESSION_NOT_FOUND');

    const res = await client.query(
      `INSERT INTO checkins (registration_id, guest_id, session_id, venue_id, checked_in_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [registrationId, guestId, sessionId, sess.venue_id, actorUserId]
    );
    return res.rows[0];
  });
}
