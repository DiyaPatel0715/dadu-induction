import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { logAuditEvent } from './auditService.js';

/**
 * Lists room bookings newest-first, optionally filtered by venueId, status, window, or clubId.
 */
export async function listBookings({ venueId, status, from, to, clubId } = {}) {
  const params = [];
  const where = [];

  if (venueId) {
    params.push(venueId);
    where.push(`b.venue_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    where.push(`b.status = $${params.length}`);
  }
  if (clubId) {
    params.push(clubId);
    where.push(`b.club_id = $${params.length}`);
  }
  if (from && to) {
    params.push(from, to);
    where.push(
      `tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange($${params.length - 1}, $${params.length}, '[)')`
    );
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const res = await query(
    `SELECT b.id, b.venue_id, b.requested_by, b.club_id, b.purpose,
            b.starts_at, b.ends_at, b.headcount, b.requirements,
            b.status, b.reviewed_by, b.review_note, b.reviewed_at, b.created_at,
            v.name AS venue_name, v.slug AS venue_slug, v.svg_group_id, v.capacity AS venue_capacity,
            c.name AS club_name, c.slug AS club_slug,
            req_u.name AS requested_by_name,
            rev_u.name AS reviewed_by_name,
            EXISTS (
              SELECT 1 FROM room_bookings other
              WHERE other.id <> b.id
                AND other.venue_id = b.venue_id
                AND other.status = 'approved'
                AND tstzrange(other.starts_at, other.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')
            ) AS has_approved_clash
     FROM room_bookings b
     JOIN venues v ON v.id = b.venue_id
     LEFT JOIN clubs c ON c.id = b.club_id
     LEFT JOIN users req_u ON req_u.id = b.requested_by
     LEFT JOIN users rev_u ON rev_u.id = b.reviewed_by
     ${clause}
     ORDER BY b.created_at DESC, b.starts_at DESC`,
    params
  );
  return res.rows;
}

/** Bookable active rooms for booking dropdowns and calendars. */
export async function listBookableVenues() {
  const res = await query(
    `SELECT v.id, v.slug, v.name, v.svg_group_id, v.capacity, v.is_bookable, v.is_active,
            p.name AS parent_venue_name
     FROM venues v
     LEFT JOIN venues p ON p.id = v.parent_venue_id
     WHERE v.is_bookable = TRUE AND v.is_active = TRUE
     ORDER BY COALESCE(p.name, v.name), v.name`
  );
  return res.rows;
}

/** Admin room directory including inactive rooms and live usage counts. */
export async function listAllRoomsForAdmin() {
  const res = await query(
    `SELECT v.id, v.slug, v.name, v.svg_group_id, v.capacity, v.is_bookable,
            v.is_landmark, v.is_active, p.name AS parent_venue_name,
            (SELECT COUNT(*)::int FROM room_bookings b WHERE b.venue_id = v.id) AS bookings_count,
            (SELECT COUNT(*)::int FROM event_sessions s WHERE s.venue_id = v.id) AS sessions_count
     FROM venues v
     LEFT JOIN venues p ON p.id = v.parent_venue_id
     ORDER BY v.is_active DESC, v.is_bookable DESC, v.name ASC`
  );
  return res.rows;
}

function makeRoomSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'room';
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

export async function createRoom({ name, capacity, svgGroupId = null, isBookable = true }) {
  const cleanName = name.trim();
  const slug = makeRoomSlug(cleanName);
  const res = await query(
    `INSERT INTO venues (slug, name, svg_group_id, capacity, is_bookable, is_landmark, is_active)
     VALUES ($1, $2, $3, $4, $5, FALSE, TRUE)
     RETURNING *`,
    [slug, cleanName, svgGroupId || null, capacity, Boolean(isBookable)]
  );
  return res.rows[0];
}

export async function updateRoom({ id, name, capacity, isActive }) {
  return withTransaction(async (client) => {
    const existingRes = await client.query('SELECT * FROM venues WHERE id = $1 FOR UPDATE', [id]);
    const existing = existingRes.rows[0];
    if (!existing) throw new HttpError(404, 'Room not found.', 'VENUE_NOT_FOUND');

    const res = await client.query(
      `UPDATE venues
       SET name = $1,
           capacity = $2,
           is_active = $3
       WHERE id = $4
       RETURNING *`,
      [
        name !== undefined ? name.trim() : existing.name,
        capacity !== undefined ? capacity : existing.capacity,
        isActive !== undefined ? Boolean(isActive) : existing.is_active,
        id,
      ]
    );
    return res.rows[0];
  });
}

/** Refuses deleting any room that has bookings, scheduled events, or sub-rooms. */
export async function deleteRoomIfUnused(id) {
  return withTransaction(async (client) => {
    const existingRes = await client.query('SELECT id, name FROM venues WHERE id = $1 FOR UPDATE', [id]);
    if (existingRes.rowCount === 0) throw new HttpError(404, 'Room not found.', 'VENUE_NOT_FOUND');

    const bkCnt = await client.query('SELECT COUNT(*)::int AS cnt FROM room_bookings WHERE venue_id = $1', [id]);
    const sessCnt = await client.query('SELECT COUNT(*)::int AS cnt FROM event_sessions WHERE venue_id = $1', [id]);
    const childCnt = await client.query('SELECT COUNT(*)::int AS cnt FROM venues WHERE parent_venue_id = $1', [id]);

    if (bkCnt.rows[0].cnt > 0 || sessCnt.rows[0].cnt > 0 || childCnt.rows[0].cnt > 0) {
      throw new HttpError(
        409,
        'This room has bookings or scheduled events. Deactivate it instead.',
        'ROOM_IN_USE'
      );
    }

    await client.query('DELETE FROM venues WHERE id = $1', [id]);
    return existingRes.rows[0];
  });
}

/** Shared pre-insert validation for both club requests and admin direct bookings. */
async function validateBookingSlot(client, { venueId, startsAt, endsAt, headcount }) {
  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new HttpError(400, 'Start and end must be valid date and time values.', 'INVALID_TIMESTAMP');
  }
  if (endMs <= startMs) {
    throw new HttpError(400, 'End time must be after start time.', 'INVALID_TIME_RANGE');
  }

  const festRes = await client.query(
    'SELECT day1_date, day3_date, demo_mode FROM fest_settings WHERE id = 1'
  );
  const fest = festRes.rows[0];
  const nowMs = Date.now();
  const inDemoFestWindow =
    Boolean(fest?.demo_mode) &&
    startMs >= new Date(`${fest.day1_date}T00:00:00+05:30`).getTime() &&
    startMs <= new Date(`${fest.day3_date}T23:59:59+05:30`).getTime();

  if (startMs < nowMs && !inDemoFestWindow) {
    throw new HttpError(
      400,
      'Cannot book a time slot in the past. Choose a future time.',
      'PAST_DATE_BOOKING'
    );
  }

  const venueRes = await client.query(
    'SELECT id, name, capacity, is_bookable, is_active FROM venues WHERE id = $1',
    [venueId]
  );
  const venue = venueRes.rows[0];
  if (!venue) throw new HttpError(404, 'Room not found.', 'VENUE_NOT_FOUND');
  if (!venue.is_active) {
    throw new HttpError(400, `"${venue.name}" is inactive and cannot be booked.`, 'ROOM_INACTIVE');
  }
  if (!venue.is_bookable) {
    throw new HttpError(
      400,
      `"${venue.name}" cannot be booked directly. Pick one of its rooms instead.`,
      'VENUE_NOT_BOOKABLE'
    );
  }
  if (headcount > venue.capacity) {
    throw new HttpError(
      400,
      `Headcount (${headcount}) is higher than "${venue.name}" capacity (${venue.capacity}).`,
      'HEADCOUNT_EXCEEDS_CAPACITY'
    );
  }

  return venue;
}

/**
 * Club booking request — ALWAYS inserted as 'pending' for admin approval.
 */
export async function requestBooking({
  venueId,
  requestedBy,
  clubId,
  purpose,
  startsAt,
  endsAt,
  headcount,
  requirements,
}) {
  return withTransaction(async (client) => {
    await validateBookingSlot(client, { venueId, startsAt, endsAt, headcount });

    const clashRes = await client.query(
      `SELECT purpose FROM room_bookings
       WHERE venue_id = $1 AND status = 'approved'
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2, $3, '[)')
       LIMIT 1`,
      [venueId, startsAt, endsAt]
    );

    const res = await client.query(
      `INSERT INTO room_bookings
         (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
       RETURNING *`,
      [venueId, requestedBy, clubId || null, purpose.trim(), startsAt, endsAt, headcount, (requirements || '').trim()]
    );

    await logAuditEvent({
      client,
      actorId: requestedBy,
      action: 'booking_requested',
      entityType: 'room_booking',
      entityId: res.rows[0].id,
      meta: { venueId, purpose: purpose.trim(), headcount },
    });

    return {
      booking: res.rows[0],
      warning: clashRes.rows[0]
        ? `Heads up: this slot overlaps "${clashRes.rows[0].purpose}". It cannot be approved until that clash is cleared.`
        : null,
    };
  });
}

/**
 * Admin direct booking — APPROVED immediately, still validated for capacity,
 * time range, active room, and overlap (exclusion constraint -> HTTP 409).
 */
export async function bookRoomByAdmin({
  venueId,
  adminUserId,
  clubId = null,
  purpose,
  startsAt,
  endsAt,
  headcount,
  requirements = '',
}) {
  return withTransaction(async (client) => {
    await validateBookingSlot(client, { venueId, startsAt, endsAt, headcount });

    try {
      const res = await client.query(
        `INSERT INTO room_bookings
           (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements,
            status, reviewed_by, review_note, reviewed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'approved', $2, 'Booked directly by admin', NOW())
         RETURNING *`,
        [venueId, adminUserId, clubId || null, purpose.trim(), startsAt, endsAt, headcount, (requirements || '').trim()]
      );

      await client.query(
        `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, meta)
         VALUES ($1, 'booking_admin_direct', 'room_booking', $2, $3::jsonb)`,
        [adminUserId, res.rows[0].id, JSON.stringify({ venueId, purpose: purpose.trim() })]
      );

      return { booking: res.rows[0] };
    } catch (err) {
      if (err?.code === '23P01') {
        throw new HttpError(409, 'That room is already booked for this time.', 'BOOKING_CONFLICT');
      }
      throw err;
    }
  });
}

/** Admin approves or rejects a pending club request. */
export async function decideBooking({ bookingId, decision, reviewNote = '', adminUserId }) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new HttpError(400, 'Please choose approve or reject.', 'INVALID_DECISION');
  }
  const cleanNote = reviewNote.trim();
  if (decision === 'rejected' && cleanNote.length < 3) {
    throw new HttpError(400, 'Please enter a reason when rejecting a request.', 'REASON_REQUIRED');
  }

  return withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT * FROM room_bookings WHERE id = $1 FOR UPDATE',
      [bookingId]
    );
    const booking = existing.rows[0];
    if (!booking) throw new HttpError(404, 'Booking not found.', 'BOOKING_NOT_FOUND');
    if (booking.status !== 'pending') {
      throw new HttpError(409, `Booking is already ${booking.status}.`, 'BOOKING_ALREADY_DECIDED');
    }

    try {
      const res = await client.query(
        `UPDATE room_bookings
         SET status = $1, reviewed_by = $2, review_note = $3, reviewed_at = NOW(), updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [decision, adminUserId, cleanNote || (decision === 'approved' ? 'Approved' : ''), bookingId]
      );

      await client.query(
        `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, meta)
         VALUES ($1, $2, 'room_booking', $3, $4::jsonb)`,
        [
          adminUserId,
          `booking_${decision}`,
          bookingId,
          JSON.stringify({ venueId: booking.venue_id, purpose: booking.purpose, note: cleanNote }),
        ]
      );

      return res.rows[0];
    } catch (err) {
      if (err?.code === '23P01') {
        throw new HttpError(409, 'That room is already booked for this time.', 'BOOKING_CONFLICT');
      }
      throw err;
    }
  });
}

/** Cancels a booking (club may cancel its own pending request; admin may cancel pending/approved). */
export async function cancelBooking({ bookingId, actor, reason = '' }) {
  return withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM room_bookings WHERE id = $1 FOR UPDATE', [bookingId]);
    const booking = existing.rows[0];
    if (!booking) throw new HttpError(404, 'Booking not found.', 'BOOKING_NOT_FOUND');

    const isAdmin = actor.role === 'admin';
    if (!isAdmin) {
      if (booking.club_id !== actor.club_id && booking.requested_by !== actor.id) {
        throw new HttpError(403, 'You can only cancel your own club requests.', 'FORBIDDEN');
      }
      if (booking.status !== 'pending') {
        throw new HttpError(409, 'Only pending requests can be cancelled. Ask an admin for help.', 'CANNOT_CANCEL');
      }
    }
    if (!['pending', 'approved'].includes(booking.status)) {
      throw new HttpError(409, `Booking is already ${booking.status}.`, 'ALREADY_CLOSED');
    }

    const res = await client.query(
      `UPDATE room_bookings
       SET status = 'cancelled', review_note = COALESCE(NULLIF($1, ''), review_note), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [reason.trim(), bookingId]
    );
    await logAuditEvent({
      client,
      actorId: actor.id,
      action: 'booking_cancelled',
      entityType: 'room_booking',
      entityId: bookingId,
      meta: { venueId: booking.venue_id, purpose: booking.purpose, reason: reason.trim() },
    });
    return res.rows[0];
  });
}
