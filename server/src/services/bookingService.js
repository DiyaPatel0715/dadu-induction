import { withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';

/** Creates a room booking request (status = 'pending'). Non-bookable venues are rejected by trigger. */
export async function requestBooking({ venueId, requestedBy, clubId, purpose, startsAt, endsAt, headcount, requirements }) {
  if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw new HttpError(400, 'End time must be after start time.', 'INVALID_TIME_RANGE');
  }

  return withTransaction(async (client) => {
    const venueRes = await client.query('SELECT id, name, capacity, is_bookable FROM venues WHERE id = $1', [venueId]);
    const venue = venueRes.rows[0];
    if (!venue) throw new HttpError(404, 'Venue not found.', 'VENUE_NOT_FOUND');
    if (!venue.is_bookable) {
      throw new HttpError(400, `"${venue.name}" cannot be booked directly. Select one of its sub-rooms.`, 'VENUE_NOT_BOOKABLE');
    }

    const res = await client.query(
      `INSERT INTO room_bookings
         (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
       RETURNING *`,
      [venueId, requestedBy, clubId || null, purpose.trim(), startsAt, endsAt, headcount, requirements || '']
    );
    return res.rows[0];
  });
}

/**
 * Admin approves or rejects a booking request.
 * On approve, PostgreSQL EXCLUDE USING gist (23P01) atomically blocks any concurrent double-booking.
 */
export async function decideBooking({ bookingId, decision, reviewNote = '', adminUserId }) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new HttpError(400, 'Decision must be "approved" or "rejected".', 'INVALID_DECISION');
  }

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM room_bookings WHERE id = $1 FOR UPDATE', [bookingId]);
    const booking = existing.rows[0];
    if (!booking) throw new HttpError(404, 'Booking not found.', 'BOOKING_NOT_FOUND');
    if (booking.status !== 'pending') {
      throw new HttpError(409, `Booking is already ${booking.status}.`, 'BOOKING_ALREADY_DECIDED');
    }

    // errorHandler maps Postgres 23P01 (exclusion violation) -> HTTP 409 BOOKING_CONFLICT
    const res = await client.query(
      `UPDATE room_bookings
       SET status = $1, reviewed_by = $2, review_note = $3, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [decision, adminUserId, reviewNote, bookingId]
    );
    return res.rows[0];
  });
}
