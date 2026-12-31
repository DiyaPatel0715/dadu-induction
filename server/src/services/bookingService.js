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
            b.is_public_event, b.event_title, b.event_description, b.event_fee_paise,
            b.event_capacity, b.event_is_team, b.event_max_team_size, b.published_event_id,
            pe.slug AS published_event_slug,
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
     LEFT JOIN events pe ON pe.id = b.published_event_id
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

function makeEventSlug(title) {
  const base = String(title || 'event')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'event';
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

function istDateString(ts) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
}

function istHour(ts) {
  const str = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(new Date(ts));
  return Number(str);
}

/**
 * Club booking request — ALWAYS inserted as 'pending' for admin approval.
 * Optionally carries a public event proposal (created ONLY when admin approves).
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
  isPublicEvent = false,
  eventTitle = '',
  eventDescription = '',
  eventFeeRupees = 0,
  eventCapacity = null,
  eventIsTeam = false,
  eventMaxTeamSize = null,
}) {
  return withTransaction(async (client) => {
    const venue = await validateBookingSlot(client, { venueId, startsAt, endsAt, headcount });

    let cleanTitle = null;
    let cleanDesc = '';
    let feePaise = 0;
    let cap = null;
    let isTeam = false;
    let maxTeam = null;

    if (isPublicEvent) {
      cleanTitle = String(eventTitle || '').trim();
      if (cleanTitle.length < 3 || cleanTitle.length > 120) {
        throw new HttpError(400, 'Please enter an event title (3–120 characters).', 'INVALID_EVENT_TITLE');
      }
      cleanDesc = String(eventDescription || '').trim().slice(0, 800);

      const feeNum = Number(eventFeeRupees ?? 0);
      if (!Number.isInteger(feeNum) || feeNum < 0 || feeNum > 5000) {
        throw new HttpError(400, 'Registration fee must be a whole number between ₹0 and ₹5,000.', 'INVALID_FEE');
      }
      feePaise = feeNum * 100;

      const capNum = eventCapacity !== null && eventCapacity !== '' ? Number(eventCapacity) : Number(headcount);
      if (!Number.isInteger(capNum) || capNum < 1) {
        throw new HttpError(400, 'Event capacity must be at least 1.', 'INVALID_CAPACITY');
      }
      if (capNum > venue.capacity) {
        throw new HttpError(
          400,
          `Event capacity (${capNum}) cannot exceed "${venue.name}" capacity (${venue.capacity}).`,
          'CAPACITY_EXCEEDS_ROOM'
        );
      }
      cap = capNum;

      isTeam = Boolean(eventIsTeam);
      if (isTeam) {
        const teamNum = Number(eventMaxTeamSize);
        if (!Number.isInteger(teamNum) || teamNum < 2 || teamNum > 20) {
          throw new HttpError(400, 'Team size must be a whole number between 2 and 20.', 'INVALID_TEAM_SIZE');
        }
        maxTeam = teamNum;
      }
    }

    const clashRes = await client.query(
      `SELECT purpose FROM room_bookings
       WHERE venue_id = $1 AND status = 'approved'
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2, $3, '[)')
       LIMIT 1`,
      [venueId, startsAt, endsAt]
    );

    const res = await client.query(
      `INSERT INTO room_bookings
         (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements,
          is_public_event, event_title, event_description, event_fee_paise, event_capacity,
          event_is_team, event_max_team_size, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'pending')
       RETURNING *`,
      [
        venueId,
        requestedBy,
        clubId || null,
        purpose.trim(),
        startsAt,
        endsAt,
        headcount,
        (requirements || '').trim(),
        Boolean(isPublicEvent),
        cleanTitle,
        cleanDesc,
        feePaise,
        cap,
        isTeam,
        maxTeam,
      ]
    );

    await logAuditEvent({
      client,
      actorId: requestedBy,
      action: 'booking_requested',
      entityType: 'room_booking',
      entityId: res.rows[0].id,
      meta: {
        venueId,
        purpose: purpose.trim(),
        headcount,
        isPublicEvent: Boolean(isPublicEvent),
        eventFeePaise: feePaise,
      },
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

/**
 * Admin approves or rejects a pending club request.
 * If approved and `is_public_event` is TRUE, creates the published event and its
 * session atomically inside the SAME DB transaction (default disco poster).
 */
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
      let finalRow = res.rows[0];

      // Create the public event + session strictly in the same transaction on approval.
      if (decision === 'approved' && booking.is_public_event && !booking.published_event_id) {
        const festRes = await client.query(
          'SELECT day1_date, day2_date, day3_date FROM fest_settings WHERE id = 1'
        );
        const fest = festRes.rows[0];
        const startDateStr = istDateString(booking.starts_at);
        const endDateStr = istDateString(booking.ends_at);
        let displayDay = 1;
        if (fest?.day3_date && startDateStr >= fest.day3_date) displayDay = 3;
        else if (fest?.day2_date && startDateStr >= fest.day2_date) displayDay = 2;
        const isOvernight = endDateStr > startDateStr || istHour(booking.starts_at) >= 23;

        const slug = makeEventSlug(booking.event_title || booking.purpose);
        const feePaise = booking.event_fee_paise || 0;
        const walletMode = feePaise > 0 ? 'entry_fee' : 'free';
        const cap = booking.event_capacity || booking.headcount;

        const evIns = await client.query(
          `INSERT INTO events
             (slug, title, club_id, description, poster_url, is_team_event, max_team_size,
              capacity, wallet_mode, entry_fee_paise, is_published)
           VALUES ($1, $2, $3, $4, '/posters/default-disco.svg', $5, $6, $7, $8, $9, TRUE)
           RETURNING *`,
          [
            slug,
            (booking.event_title || booking.purpose).trim(),
            booking.club_id,
            booking.event_description || '',
            Boolean(booking.event_is_team),
            booking.event_is_team ? booking.event_max_team_size : null,
            cap,
            walletMode,
            feePaise,
          ]
        );
        const createdEv = evIns.rows[0];

        await client.query(
          `INSERT INTO event_sessions
             (event_id, venue_id, booking_id, display_day, starts_at, ends_at, is_overnight, label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, '')`,
          [createdEv.id, booking.venue_id, booking.id, displayDay, booking.starts_at, booking.ends_at, isOvernight]
        );

        const linkRes = await client.query(
          `UPDATE room_bookings SET published_event_id = $1 WHERE id = $2 RETURNING *`,
          [createdEv.id, booking.id]
        );
        finalRow = { ...linkRes.rows[0], published_event_slug: createdEv.slug };

        await logAuditEvent({
          client,
          actorId: adminUserId,
          action: 'booking_event_published',
          entityType: 'event',
          entityId: createdEv.id,
          meta: { bookingId, title: createdEv.title, feePaise, walletMode },
        });
      }

      await logAuditEvent({
        client,
        actorId: adminUserId,
        action: `booking_${decision}`,
        entityType: 'room_booking',
        entityId: bookingId,
        meta: { venueId: booking.venue_id, purpose: booking.purpose, note: cleanNote },
      });

      return finalRow;
    } catch (err) {
      if (err?.code === '23P01') {
        throw new HttpError(409, 'That room is already booked for this time.', 'BOOKING_CONFLICT');
      }
      throw err;
    }
  });
}

/**
 * Cancels a booking (club may cancel its own pending request; admin may cancel pending/approved).
 * If the booking published a public event, unpublishes it immediately, cancels registrations,
 * and refunds every paid registration ONCE ONLY through the append-only wallet_ledger.
 */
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

    let eventId = booking.published_event_id;
    if (!eventId) {
      const linkedSess = await client.query(
        'SELECT event_id FROM event_sessions WHERE booking_id = $1 LIMIT 1',
        [bookingId]
      );
      eventId = linkedSess.rows[0]?.event_id || null;
    }

    let refundedCount = 0;
    let refundedTotalPaise = 0;

    if (eventId) {
      const evRes = await client.query(
        `UPDATE events SET is_published = FALSE, pending_fee_paise = NULL, updated_at = NOW()
         WHERE id = $1 RETURNING id, title, club_id, co_host_club_id`,
        [eventId]
      );
      const ev = evRes.rows[0];

      // Lock all registrations for this event so concurrent actions cannot double-refund.
      const regsRes = await client.query(
        `SELECT r.id, r.user_id, r.status, r.payment_status, r.fee_paid_paise, r.paid_ledger_id, r.refund_ledger_id
         FROM registrations r
         WHERE r.event_id = $1
         FOR UPDATE`,
        [eventId]
      );

      for (const r of regsRes.rows) {
        if (r.payment_status === 'paid' && !r.refund_ledger_id && r.user_id) {
          let refundPaise = r.fee_paid_paise || 0;
          if (!refundPaise && r.paid_ledger_id) {
            const lRes = await client.query('SELECT amount_paise FROM wallet_ledger WHERE id = $1', [r.paid_ledger_id]);
            refundPaise = Math.abs(lRes.rows[0]?.amount_paise || 0);
          }

          if (refundPaise > 0) {
            const idemKey = `refund:reg:${r.id}`;
            const dupCheck = await client.query(
              'SELECT id FROM wallet_ledger WHERE idempotency_key = $1',
              [idemKey]
            );
            if (dupCheck.rowCount === 0) {
              await client.query(
                'INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
                [r.user_id]
              );
              const wRes = await client.query(
                'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
                [r.user_id]
              );
              const newBal = wRes.rows[0].balance_paise + refundPaise;
              await client.query(
                'UPDATE wallets SET balance_paise = $1, updated_at = NOW() WHERE user_id = $2',
                [newBal, r.user_id]
              );
              const refLedger = await client.query(
                `INSERT INTO wallet_ledger
                   (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key,
                    event_id, club_id, actor_user_id, note)
                 VALUES ($1, 'refund', 'refund', $2, $3, $4, $5, $6, $7, $8)
                 RETURNING id`,
                [
                  r.user_id,
                  refundPaise,
                  newBal,
                  idemKey,
                  eventId,
                  ev?.club_id || null,
                  actor.id,
                  `Refund for cancelled event: ${ev?.title || booking.purpose}`,
                ]
              );
              await client.query(
                `UPDATE registrations
                 SET status = 'cancelled', payment_status = 'refunded',
                     refund_ledger_id = $1, refunded_at = NOW(), updated_at = NOW()
                 WHERE id = $2`,
                [refLedger.rows[0].id, r.id]
              );
              refundedCount += 1;
              refundedTotalPaise += refundPaise;
              await logAuditEvent({
                client,
                actorId: actor.id,
                action: 'event_refund',
                entityType: 'registration',
                entityId: r.id,
                meta: { eventId, refundPaise, walletUserId: r.user_id },
              });
            }
          }
        } else if (r.status !== 'cancelled') {
          await client.query(
            `UPDATE registrations SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
            [r.id]
          );
        }
      }

      await logAuditEvent({
        client,
        actorId: actor.id,
        action: 'event_cancelled',
        entityType: 'event',
        entityId: eventId,
        meta: { bookingId, refundedCount, refundedTotalPaise },
      });
    }

    await logAuditEvent({
      client,
      actorId: actor.id,
      action: 'booking_cancelled',
      entityType: 'room_booking',
      entityId: bookingId,
      meta: { venueId: booking.venue_id, purpose: booking.purpose, reason: reason.trim(), refundedCount },
    });
    return {
      ...res.rows[0],
      unpublished_event_id: eventId || null,
      refunded_count: refundedCount,
      refunded_total_paise: refundedTotalPaise,
    };
  });
}

/**
 * Club requests a fee change for one of its own published events.
 * Does NOT alter the active fee or any past payments until an admin approves.
 */
export async function requestEventFeeChange({ eventId, newFeeRupees, note = '', actor }) {
  const feeNum = Number(newFeeRupees);
  if (!Number.isInteger(feeNum) || feeNum < 0 || feeNum > 5000) {
    throw new HttpError(400, 'Fee must be a whole number between ₹0 and ₹5,000.', 'INVALID_FEE');
  }
  const newFeePaise = feeNum * 100;

  return withTransaction(async (client) => {
    const evRes = await client.query(
      'SELECT id, title, club_id, co_host_club_id, entry_fee_paise FROM events WHERE id = $1 FOR UPDATE',
      [eventId]
    );
    const ev = evRes.rows[0];
    if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    if (actor.role !== 'admin' && ev.club_id !== actor.club_id && ev.co_host_club_id !== actor.club_id) {
      throw new HttpError(403, 'You can only request fee changes for your own club events.', 'FORBIDDEN');
    }

    const upd = await client.query(
      `UPDATE events
       SET pending_fee_paise = $1,
           pending_fee_requested_by = $2,
           pending_fee_requested_at = NOW(),
           pending_fee_note = $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING id, title, entry_fee_paise, wallet_mode, pending_fee_paise, pending_fee_note, pending_fee_requested_at`,
      [newFeePaise, actor.id, String(note || '').trim().slice(0, 240), eventId]
    );

    await logAuditEvent({
      client,
      actorId: actor.id,
      action: 'event_fee_change_requested',
      entityType: 'event',
      entityId: eventId,
      meta: { oldFeePaise: ev.entry_fee_paise, requestedFeePaise: newFeePaise },
    });
    return upd.rows[0];
  });
}

/**
 * Admin approves or rejects a pending event fee change.
 * Never alters past payments (`registrations.fee_paid_paise` or `wallet_ledger`).
 */
export async function decideEventFeeChange({ eventId, decision, adminUserId }) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new HttpError(400, 'Please choose approve or reject.', 'INVALID_DECISION');
  }

  return withTransaction(async (client) => {
    const evRes = await client.query(
      'SELECT id, title, entry_fee_paise, pending_fee_paise FROM events WHERE id = $1 FOR UPDATE',
      [eventId]
    );
    const ev = evRes.rows[0];
    if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    if (ev.pending_fee_paise === null) {
      throw new HttpError(409, 'No fee change request is pending for this event.', 'NO_PENDING_FEE_CHANGE');
    }

    let upd;
    if (decision === 'approved') {
      const nextMode = ev.pending_fee_paise > 0 ? 'entry_fee' : 'free';
      upd = await client.query(
        `UPDATE events
         SET entry_fee_paise = $1,
             wallet_mode = $2,
             pending_fee_paise = NULL,
             pending_fee_requested_by = NULL,
             pending_fee_requested_at = NULL,
             pending_fee_note = '',
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, title, club_id, co_host_club_id, entry_fee_paise, wallet_mode, pending_fee_paise`,
        [ev.pending_fee_paise, nextMode, eventId]
      );
    } else {
      upd = await client.query(
        `UPDATE events
         SET pending_fee_paise = NULL,
             pending_fee_requested_by = NULL,
             pending_fee_requested_at = NULL,
             pending_fee_note = '',
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, title, club_id, co_host_club_id, entry_fee_paise, wallet_mode, pending_fee_paise`,
        [eventId]
      );
    }

    await logAuditEvent({
      client,
      actorId: adminUserId,
      action: `event_fee_change_${decision}`,
      entityType: 'event',
      entityId: eventId,
      meta: { oldFeePaise: ev.entry_fee_paise, requestedFeePaise: ev.pending_fee_paise },
    });
    return upd.rows[0];
  });
}
