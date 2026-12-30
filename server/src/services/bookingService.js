import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';

/**
 * Lists bookable rooms (with parent label) and all non-cancelled bookings
 * optionally filtered by venueId, date range, or status.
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
    // Half-open overlap check so cross-midnight bookings spanning the queried window appear!
    params.push(from, to);
    where.push(`tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange($${params.length - 1}, $${params.length}, '[)')`);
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
     ORDER BY b.starts_at ASC, b.created_at ASC`,
    params
  );
  return res.rows;
}

export async function listBookableVenues() {
  const res = await query(
    `SELECT v.id, v.slug, v.name, v.svg_group_id, v.capacity, v.is_bookable,
            p.name AS parent_venue_name
     FROM venues v
     LEFT JOIN venues p ON p.id = v.parent_venue_id
     WHERE v.is_bookable = TRUE
     ORDER BY COALESCE(p.name, v.name), v.name`
  );
  return res.rows;
}

/**
 * Creates a room booking request (status = 'pending').
 * Enforces: valid range, not in the past (respecting demo_mode for fest dates),
 * venue is bookable (also enforced by DB trigger), and headcount <= capacity.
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
  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new HttpError(400, 'Start and end must be valid date-time timestamps.', 'INVALID_TIMESTAMP');
  }
  if (endMs <= startMs) {
    throw new HttpError(400, 'End time must be after start time.', 'INVALID_TIME_RANGE');
  }

  return withTransaction(async (client) => {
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
        'Cannot request a booking in the past. Choose a future time slot.',
        'PAST_DATE_BOOKING'
      );
    }

    const venueRes = await client.query(
      'SELECT id, name, capacity, is_bookable FROM venues WHERE id = $1',
      [venueId]
    );
    const venue = venueRes.rows[0];
    if (!venue) throw new HttpError(404, 'Venue not found.', 'VENUE_NOT_FOUND');
    if (!venue.is_bookable) {
      throw new HttpError(
        400,
        `"${venue.name}" cannot be booked directly. Select one of its sub-rooms.`,
        'VENUE_NOT_BOOKABLE'
      );
    }
    if (headcount > venue.capacity) {
      throw new HttpError(
        400,
        `Requested headcount (${headcount}) exceeds "${venue.name}" capacity (${venue.capacity}).`,
        'HEADCOUNT_EXCEEDS_CAPACITY'
      );
    }

    // Warn (but still allow pending request? No — reject clear clash on insert ONLY? Better:
    // keep request allowed or return clash flag so UI warns clearly, and enforce hard block on approve!)
    const clashRes = await client.query(
      `SELECT purpose, starts_at, ends_at FROM room_bookings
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

    return {
      booking: res.rows[0],
      warning: clashRes.rows[0]
        ? `Heads up: this request overlaps approved booking "${clashRes.rows[0].purpose}" and cannot be approved until resolved.`
        : null,
    };
  });
}

/**
 * Admin approves or rejects a booking request.
 * On approve, PostgreSQL EXCLUDE USING gist (23P01) atomically blocks concurrent double-bookings.
 * A reason (reviewNote) is required when rejecting.
 */
export async function decideBooking({ bookingId, decision, reviewNote = '', adminUserId }) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new HttpError(400, 'Decision must be "approved" or "rejected".', 'INVALID_DECISION');
  }
  const cleanNote = reviewNote.trim();
  if (decision === 'rejected' && cleanNote.length < 3) {
    throw new HttpError(400, 'Please provide a reason when rejecting a booking.', 'REASON_REQUIRED');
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
        throw new HttpError(
          409,
          'Clash detected: another approved booking already occupies this room during that time slot.',
          'BOOKING_CONFLICT'
        );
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
        throw new HttpError(403, 'You can only cancel your own club bookings.', 'FORBIDDEN');
      }
      if (booking.status !== 'pending') {
        throw new HttpError(409, 'Only pending requests can be cancelled by clubs. Ask an admin.', 'CANNOT_CANCEL');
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
    return res.rows[0];
  });
}
