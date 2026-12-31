import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { logAuditEvent } from './auditService.js';
import { liveBus } from './eventBus.js';
import { decryptPassToken, issuePassQr, parseAndVerifyQrToken } from './qrService.js';
import { chargeRegistration } from './walletService.js';

function cleanMembers(members) {
  if (!Array.isArray(members)) return [];
  return members
    .map((m) => String(m || '').trim())
    .filter(Boolean);
}

/** Formats RFC 4180 CSV with basic spreadsheet formula-injection protection. */
function csvCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function formatRegistrationsCsv(rows, isTeamEvent = false) {
  const headers = isTeamEvent
    ? ['Name', 'BITS ID', 'Email', 'Phone', 'College', 'Team Name', 'Team Number', 'Members', 'Status', 'Payment', 'Checked-in Sessions', 'Registered At']
    : ['Name', 'BITS ID', 'Email', 'Phone', 'College', 'Status', 'Payment', 'Checked-in Sessions', 'Registered At'];

  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    const membersStr = Array.isArray(r.team_members) ? r.team_members.join('; ') : '';
    const payLabel =
      r.payment_status === 'paid'
        ? 'Paid'
        : r.payment_status === 'unpaid'
          ? 'Unpaid'
          : r.payment_status === 'refunded'
            ? 'Refunded'
            : 'Free';
    const base = isTeamEvent
      ? [r.full_name, r.bits_id || '', r.email || '', r.phone, r.college, r.team_name || '', r.team_number || '', membersStr, r.status, payLabel, r.checkin_count || 0, new Date(r.created_at).toISOString()]
      : [r.full_name, r.bits_id || '', r.email || '', r.phone, r.college, r.status, payLabel, r.checkin_count || 0, new Date(r.created_at).toISOString()];
    lines.push(base.map(csvCell).join(','));
  }
  return lines.join('\r\n');
}

function isOrganiserClub(ev, clubId) {
  return Boolean(clubId && (ev.club_id === clubId || ev.co_host_club_id === clubId));
}

/**
 * Registers an attendee (or team) for an event or slot with duplicate prevention,
 * row-locked capacity enforcement (closing registrations when full — no waitlist),
 * and signed event-pass QR issuance. A club's own account never pays for its own event.
 */
export async function registerForEvent({
  eventId,
  sessionId = null,
  userId = null,
  fullName,
  bitsId = null,
  email = null,
  phone,
  college,
  teamName = null,
  teamNumber = null,
  teamMembers = [],
  walletAmountPaise = null,
}) {
  const normEmail = email ? email.trim().toLowerCase() : null;
  const normBitsId = bitsId ? bitsId.trim().toUpperCase() : null;
  if (!normEmail && !normBitsId) {
    throw new HttpError(400, 'Please enter either your BITS ID or email address.', 'CONTACT_REQUIRED');
  }
  const membersList = cleanMembers(teamMembers);

  const result = await withTransaction(async (client) => {
    let callerClubId = null;
    if (userId) {
      const roleRes = await client.query('SELECT role, club_id FROM users WHERE id = $1', [userId]);
      const role = roleRes.rows[0]?.role;
      callerClubId = roleRes.rows[0]?.club_id || null;
      if (role === 'admin' || role === 'vendor') {
        throw new HttpError(
          403,
          role === 'admin'
            ? 'Admin accounts cannot register for events.'
            : 'Vendor accounts cannot register for events.',
          'ROLE_CANNOT_REGISTER'
        );
      }
      if (walletAmountPaise !== null && !['attendee', 'club'].includes(role)) {
        throw new HttpError(403, 'This account cannot pay for a registration.', 'FORBIDDEN');
      }
    }

    // Lock the event row so simultaneous last-seat registrations serialize strictly.
    const evRes = await client.query(
      `SELECT id, slug, title, club_id, co_host_club_id, capacity, is_team_event, max_team_size,
              wallet_mode, entry_fee_paise, is_published
       FROM events WHERE id = $1 FOR UPDATE`,
      [eventId]
    );
    const ev = evRes.rows[0];
    if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    if (!ev.is_published) {
      throw new HttpError(
        409,
        'This event has been cancelled and is no longer accepting registrations.',
        'EVENT_CANCELLED'
      );
    }

    if (ev.is_team_event) {
      if (!teamName?.trim()) {
        throw new HttpError(400, 'Please enter a team name.', 'TEAM_NAME_REQUIRED');
      }
      if (membersList.length === 0) {
        throw new HttpError(400, 'Please list at least one team member.', 'TEAM_MEMBERS_REQUIRED');
      }
      if (ev.max_team_size && membersList.length > ev.max_team_size) {
        throw new HttpError(
          400,
          `This event allows at most ${ev.max_team_size} members per team.`,
          'TEAM_TOO_LARGE'
        );
      }
    }

    // Check if this event uses per-slot capacities (e.g. Neon Party 4 slots x 150)
    const slottedCheck = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM event_sessions WHERE event_id = $1 AND slot_capacity IS NOT NULL',
      [eventId]
    );
    const hasSlottedCapacity = slottedCheck.rows[0].cnt > 0;
    let chosenSessionId = null;

    if (hasSlottedCapacity) {
      if (!sessionId) {
        throw new HttpError(400, 'Please pick a time slot to register.', 'SLOT_REQUIRED');
      }
      const sessRes = await client.query(
        'SELECT id, event_id, label, slot_capacity FROM event_sessions WHERE id = $1 FOR UPDATE',
        [sessionId]
      );
      const sess = sessRes.rows[0];
      if (!sess || sess.event_id !== eventId) {
        throw new HttpError(404, 'Selected slot was not found for this event.', 'SLOT_NOT_FOUND');
      }
      const cap = sess.slot_capacity || ev.capacity;
      const confirmedSlotRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM registrations WHERE session_id = $1 AND status = 'confirmed'`,
        [sess.id]
      );
      if (confirmedSlotRes.rows[0].cnt >= cap) {
        throw new HttpError(409, 'Registrations closed — this slot is full.', 'REGISTRATIONS_CLOSED');
      }
      chosenSessionId = sess.id;
    } else {
      const confirmedRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM registrations WHERE event_id = $1 AND status = 'confirmed'`,
        [eventId]
      );
      if (confirmedRes.rows[0].cnt >= ev.capacity) {
        throw new HttpError(409, 'Registrations closed — this event is full.', 'REGISTRATIONS_CLOSED');
      }
      if (sessionId) {
        const sessCheck = await client.query(
          'SELECT id FROM event_sessions WHERE id = $1 AND event_id = $2',
          [sessionId, eventId]
        );
        if (sessCheck.rowCount > 0) chosenSessionId = sessionId;
      }
    }

    const status = 'confirmed';
    const isOwnClub = isOrganiserClub(ev, callerClubId);
    const requiresPayment = ev.wallet_mode === 'entry_fee' && ev.entry_fee_paise > 0 && !isOwnClub;
    const paymentStatus =
      requiresPayment ? 'unpaid' : 'not_required';

    if (walletAmountPaise !== null) {
      if (!userId) throw new HttpError(401, 'Sign in to pay from your wallet.', 'UNAUTHENTICATED');
      if (!requiresPayment || ev.entry_fee_paise !== walletAmountPaise) {
        throw new HttpError(409, 'The entry fee has changed. Refresh the event before registering.', 'FEE_CHANGED');
      }
      const previous = await client.query(
        `SELECT 1 FROM registrations WHERE event_id = $1 AND user_id = $2 AND status <> 'cancelled'`,
        [eventId, userId]
      );
      if (previous.rowCount) {
        throw new HttpError(409, 'You are already registered. Check My Passes for this event.', 'DUPLICATE_REGISTRATION');
      }
    }

    let created;
    try {
      const insertRes = await client.query(
        `INSERT INTO registrations
           (event_id, session_id, user_id, full_name, bits_id, email, phone, college, team_name, team_number, team_members, status, payment_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
         RETURNING *`,
        [
          eventId,
          chosenSessionId,
          userId,
          fullName.trim(),
          normBitsId,
          normEmail,
          phone.trim(),
          college.trim(),
          ev.is_team_event ? teamName.trim() : null,
          ev.is_team_event ? (teamNumber?.trim() || null) : null,
          JSON.stringify(ev.is_team_event ? membersList : []),
          status,
          paymentStatus,
        ]
      );
      created = insertRes.rows[0];
    } catch (err) {
      if (err?.code === '23505') {
        throw new HttpError(409, 'You are already registered for this event.', 'DUPLICATE_REGISTRATION');
      }
      throw err;
    }

    const payment = walletAmountPaise === null ? null : await chargeRegistration(client, {
      userId,
      registrationId: created.id,
      idempotencyKey: `payreg-${created.id}`,
    });

    // Issue a signed event-pass QR token; store AES-256-GCM ciphertext only (no plaintext usable token in DB).
    const pass = await issuePassQr(client, {
      purpose: 'event_pass',
      userId,
      subjectId: created.id,
    });
    const updatedRes = await client.query(
      'UPDATE registrations SET pass_jti = $1, pass_token = NULL, pass_token_enc = $2 WHERE id = $3 RETURNING *',
      [pass.jti, pass.encryptedToken, created.id]
    );

    const { pass_token_enc: _encrypted, ...registration } = updatedRes.rows[0];
    return {
      registration: { ...registration, pass_token: pass.token },
      payment: payment && { totalPaise: payment.totalPaise, balancePaise: payment.balancePaise },
      event: {
        id: ev.id,
        title: ev.title,
        club_id: ev.club_id,
        co_host_club_id: ev.co_host_club_id,
      },
    };
  });
  if (result.payment) liveBus.emit('live', { type: 'sale' });

  liveBus.emit('registration', {
    eventId: result.event.id,
    clubId: result.event.club_id,
    coHostClubId: result.event.co_host_club_id,
  });
  return result;
}

/** Lists events with live DB counts (0 when none). Filters optionally by clubId, day, search. */
export async function listEventsWithStats({ clubId = null, day = null, search = '' } = {}) {
  const params = [];
  const where = ['e.is_published = TRUE'];

  if (clubId) {
    params.push(clubId);
    where.push(`(e.club_id = $${params.length} OR e.co_host_club_id = $${params.length})`);
  }
  if (day) {
    params.push(Number(day));
    where.push(`EXISTS (SELECT 1 FROM event_sessions s2 WHERE s2.event_id = e.id AND s2.display_day = $${params.length})`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim().toLowerCase()}%`);
    where.push(`(LOWER(e.title) LIKE $${params.length} OR LOWER(COALESCE(c.name, '')) LIKE $${params.length})`);
  }

  const res = await query(
    `SELECT e.id, e.slug, e.title, e.club_id, e.co_host_club_id, e.co_organiser, e.poster_url,
            e.is_team_event, e.max_team_size, e.capacity, e.wallet_mode, e.entry_fee_paise,
            e.pending_fee_paise, e.pending_fee_note, e.pending_fee_requested_at,
            e.is_concert, e.is_featured,
            c.name AS club_name, c.slug AS club_slug,
            COALESCE(reg.confirmed_count, 0)::int AS confirmed_count,
            COALESCE(reg.waitlisted_count, 0)::int AS waitlisted_count,
            COALESCE(reg.teams_count, 0)::int AS teams_count,
            COALESCE(reg.total_people_count, 0)::int AS total_people_count,
            COALESCE(chk.checked_in_count, 0)::int AS checked_in_count,
            COALESCE(sess.sessions_json, '[]'::jsonb) AS sessions
     FROM events e
     LEFT JOIN clubs c ON c.id = e.club_id
     LEFT JOIN (
       SELECT event_id,
              COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count,
              COUNT(*) FILTER (WHERE status = 'waitlisted')::int AS waitlisted_count,
              COUNT(*) FILTER (WHERE status = 'confirmed')::int AS teams_count,
              COALESCE(SUM(
                CASE WHEN status = 'confirmed'
                  THEN GREATEST(1, CASE WHEN jsonb_typeof(team_members) = 'array' THEN jsonb_array_length(team_members) ELSE 0 END)
                  ELSE 0
                END
              ), 0)::int AS total_people_count
       FROM registrations
       GROUP BY event_id
     ) reg ON reg.event_id = e.id
     LEFT JOIN (
       SELECT s.event_id, COUNT(DISTINCT ch.registration_id)::int AS checked_in_count
       FROM checkins ch
       JOIN event_sessions s ON s.id = ch.session_id
       WHERE ch.registration_id IS NOT NULL
       GROUP BY s.event_id
     ) chk ON chk.event_id = e.id
     LEFT JOIN (
       SELECT s.event_id,
              jsonb_agg(
                jsonb_build_object(
                  'id', s.id,
                  'display_day', s.display_day,
                  'starts_at', s.starts_at,
                  'ends_at', s.ends_at,
                  'is_overnight', s.is_overnight,
                  'label', s.label,
                  'slot_capacity', s.slot_capacity,
                  'venue_name', v.name,
                  'svg_group_id', v.svg_group_id,
                  'confirmed_count', (SELECT COUNT(*)::int FROM registrations r2 WHERE r2.session_id = s.id AND r2.status = 'confirmed'),
                  'checked_in_count', (SELECT COUNT(DISTINCT ch2.registration_id)::int FROM checkins ch2 WHERE ch2.session_id = s.id AND ch2.registration_id IS NOT NULL)
                ) ORDER BY s.display_day, s.starts_at
              ) AS sessions_json
       FROM event_sessions s
       JOIN venues v ON v.id = s.venue_id
       GROUP BY s.event_id
     ) sess ON sess.event_id = e.id
     WHERE ${where.join(' AND ')}
     ORDER BY e.title ASC`,
    params
  );

  return res.rows;
}

/** Lists registrations for an event, allowing main club, co-host club, and admin. */
export async function getEventRegistrations({ eventId, actor }) {
  const evRes = await query(
    `SELECT e.id, e.title, e.club_id, e.co_host_club_id, e.co_organiser,
            e.is_team_event, e.capacity, e.wallet_mode, e.entry_fee_paise, c.name AS club_name
     FROM events e LEFT JOIN clubs c ON c.id = e.club_id WHERE e.id = $1`,
    [eventId]
  );
  const ev = evRes.rows[0];
  if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
  if (actor.role !== 'admin' && !isOrganiserClub(ev, actor.club_id)) {
    throw new HttpError(403, 'You can only view registrations for your own or co-hosted club events.', 'FORBIDDEN');
  }

  const regsRes = await query(
    `SELECT r.id, r.session_id, r.full_name, r.bits_id, r.email, r.phone, r.college,
            r.team_name, r.team_number, r.team_members, r.status,
            r.payment_status, r.paid_at, r.created_at,
            s.label AS slot_label, s.starts_at AS slot_starts_at, s.ends_at AS slot_ends_at,
            (SELECT COUNT(*)::int FROM checkins ch WHERE ch.registration_id = r.id) AS checkin_count
     FROM registrations r
     LEFT JOIN event_sessions s ON s.id = r.session_id
     WHERE r.event_id = $1
     ORDER BY r.status ASC, r.created_at ASC`,
    [eventId]
  );
  return { event: ev, registrations: regsRes.rows };
}

/** Lists an attendee's own registrations with signed QR passes and per-session check-ins. */
export async function listMyRegistrations(userId) {
  const res = await query(
    `SELECT r.id, r.event_id, r.session_id, r.full_name, r.bits_id, r.email, r.team_name, r.team_number,
            r.team_members, r.status, r.payment_status, r.paid_at, r.pass_token, r.pass_token_enc, r.created_at,
            s_chosen.label AS slot_label, s_chosen.starts_at AS slot_starts_at, s_chosen.ends_at AS slot_ends_at,
            e.slug AS event_slug, e.title AS event_title, e.poster_url, e.is_team_event,
            e.wallet_mode, e.entry_fee_paise,
            c.name AS club_name,
            COALESCE(sess.sessions_json, '[]'::jsonb) AS sessions,
            COALESCE(chk.checked_sessions, '[]'::jsonb) AS checked_in_session_ids
     FROM registrations r
     JOIN events e ON e.id = r.event_id
     LEFT JOIN event_sessions s_chosen ON s_chosen.id = r.session_id
     LEFT JOIN clubs c ON c.id = e.club_id
     LEFT JOIN (
       SELECT s.event_id,
              jsonb_agg(
                jsonb_build_object(
                  'id', s.id,
                  'display_day', s.display_day,
                  'starts_at', s.starts_at,
                  'ends_at', s.ends_at,
                  'is_overnight', s.is_overnight,
                  'label', s.label,
                  'venue_name', v.name,
                  'svg_group_id', v.svg_group_id
                ) ORDER BY s.display_day, s.starts_at
              ) AS sessions_json
       FROM event_sessions s
       JOIN venues v ON v.id = s.venue_id
       GROUP BY s.event_id
     ) sess ON sess.event_id = e.id
     LEFT JOIN (
       SELECT registration_id, jsonb_agg(session_id) AS checked_sessions
       FROM checkins
       WHERE registration_id IS NOT NULL
       GROUP BY registration_id
     ) chk ON chk.registration_id = r.id
     WHERE r.user_id = $1
     ORDER BY r.created_at DESC`,
    [userId]
  );
  return res.rows.map((row) => {
    const token = row.pass_token_enc ? decryptPassToken(row.pass_token_enc) : row.pass_token;
    const { pass_token_enc: _enc, ...rest } = row;
    return { ...rest, pass_token: token };
  });
}

/**
 * Verifies an event_pass QR token and records a check-in unique per (registration, session).
 * Allows the organising clubs and admin to check in confirmed, eligible passes.
 * Times in the published schedule do not invalidate attendee passes.
 */
export async function checkInByPassQr({ rawQrToken, sessionId, actor }) {
  let parsed;
  try {
    parsed = parseAndVerifyQrToken(rawQrToken, 'event_pass');
  } catch (err) {
    await logAuditEvent({
      actorId: actor?.id,
      action: 'event_checkin_failed',
      entityType: 'checkin',
      entityId: sessionId,
      severity: 'warn',
      meta: { code: err.code || 'INVALID_PASS' },
    });
    throw err;
  }

  let result;
  try {
    result = await withTransaction(async (client) => {
      const qrRes = await client.query('SELECT * FROM qr_tokens WHERE jti = $1', [parsed.jti]);
      const qr = qrRes.rows[0];
      if (!qr || qr.nonce_hash !== parsed.nonceHash || qr.signature !== parsed.signature) {
        throw new HttpError(403, 'This pass code is not valid.', 'INVALID_PASS');
      }
      const regRes = await client.query(
        `SELECT r.id, r.event_id, r.session_id, r.full_name, r.team_name, r.status, r.payment_status,
                e.title AS event_title, e.club_id, e.co_host_club_id, e.is_published
         FROM registrations r
         JOIN events e ON e.id = r.event_id
         WHERE r.id = $1 AND r.pass_jti = $2
         FOR SHARE OF r`,
        [parsed.subjectId, parsed.jti]
      );
      const reg = regRes.rows[0];
      if (!reg) throw new HttpError(404, 'Registration not found.', 'REGISTRATION_NOT_FOUND');
      if (actor.role !== 'admin' && !isOrganiserClub(reg, actor.club_id)) {
        throw new HttpError(403, 'You can only check in attendees for your own or co-hosted club events.', 'FORBIDDEN');
      }
      if (reg.status !== 'confirmed' || !reg.is_published || reg.payment_status === 'refunded') {
        throw new HttpError(409, 'Only confirmed registrations can check in.', 'NOT_CONFIRMED');
      }
      if (reg.payment_status === 'unpaid') {
        throw new HttpError(
          409,
          'This pass is unpaid. Ask the guest to pay before checking in.',
          'UNPAID_PASS'
        );
      }

      const sessRes = await client.query(
        'SELECT id, event_id, venue_id, display_day, label FROM event_sessions WHERE id = $1',
        [sessionId]
      );
      const sess = sessRes.rows[0];
      if (!sess) throw new HttpError(404, 'Session not found.', 'SESSION_NOT_FOUND');
      if (sess.event_id !== reg.event_id) {
        throw new HttpError(400, 'That pass is for a different event.', 'SESSION_MISMATCH');
      }
      if (reg.session_id && reg.session_id !== sess.id) {
        throw new HttpError(400, 'That pass is booked for a different time slot.', 'SLOT_MISMATCH');
      }

      try {
        const ins = await client.query(
          `INSERT INTO checkins (registration_id, session_id, venue_id, checked_in_by)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [reg.id, sess.id, sess.venue_id, actor.id]
        );
        await logAuditEvent({
          client,
          actorId: actor.id,
          action: 'event_checkin',
          entityType: 'registration',
          entityId: reg.id,
          meta: { eventId: reg.event_id, sessionId: sess.id, eventTitle: reg.event_title },
        });
        return {
          checkin: ins.rows[0],
          attendeeName: reg.full_name,
          teamName: reg.team_name,
          eventTitle: reg.event_title,
          eventId: reg.event_id,
          clubId: reg.club_id,
          coHostClubId: reg.co_host_club_id,
          day: sess.display_day,
          slotLabel: sess.label || '',
        };
      } catch (err) {
        if (err?.code === '23505') {
          throw new HttpError(409, 'Already checked in for this session.', 'ALREADY_CHECKED_IN');
        }
        throw err;
      }
    });
  } catch (err) {
    await logAuditEvent({
      actorId: actor?.id,
      action: 'event_checkin_failed',
      entityType: 'checkin',
      entityId: sessionId,
      severity: 'warn',
      meta: { code: err.code || 'CHECKIN_FAILED' },
    });
    throw err;
  }

  liveBus.emit('registration', {
    eventId: result.eventId,
    clubId: result.clubId,
    coHostClubId: result.coHostClubId,
  });
  return result;
}

/** My Schedule + cross-midnight clash detection using true TIMESTAMPTZ intervals. */
export async function listMySchedule(userId) {
  const res = await query(
    `SELECT s.id AS session_id, s.display_day, s.starts_at, s.ends_at,
            s.stage_starts_at, s.is_overnight, s.label,
            e.id AS event_id, e.slug AS event_slug, e.title, e.poster_url,
            e.is_concert, e.wallet_mode,
            v.name AS venue_name, v.svg_group_id,
            c.name AS club_name
     FROM my_schedule_items ms
     JOIN event_sessions s ON s.id = ms.session_id
     JOIN events e ON e.id = s.event_id
     JOIN venues v ON v.id = s.venue_id
     LEFT JOIN clubs c ON c.id = e.club_id
     WHERE ms.user_id = $1
     ORDER BY s.starts_at ASC, e.title ASC`,
    [userId]
  );

  const items = res.rows;
  const clashes = [];
  for (let i = 0; i < items.length; i += 1) {
    const s1 = new Date(items[i].starts_at).getTime();
    const e1 = new Date(items[i].ends_at).getTime();
    for (let j = i + 1; j < items.length; j += 1) {
      const s2 = new Date(items[j].starts_at).getTime();
      const e2 = new Date(items[j].ends_at).getTime();
      // Half-open overlap check catches cross-midnight clashes automatically!
      if (s1 < e2 && s2 < e1) {
        clashes.push({
          sessionA: items[i].session_id,
          sessionB: items[j].session_id,
          titleA: items[i].title,
          titleB: items[j].title,
        });
      }
    }
  }
  return { items, clashes };
}

export async function addToMySchedule(userId, sessionId) {
  const roleRes = await query('SELECT role FROM users WHERE id = $1', [userId]);
  const role = roleRes.rows[0]?.role;
  if (role === 'admin' || role === 'vendor') {
    throw new HttpError(
      403,
      role === 'admin'
        ? 'Admin accounts cannot keep a personal schedule.'
        : 'Vendor accounts cannot keep a personal schedule.',
      'ROLE_FORBIDDEN'
    );
  }
  await query(
    `INSERT INTO my_schedule_items (user_id, session_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, sessionId]
  );
  return listMySchedule(userId);
}

export async function removeFromMySchedule(userId, sessionId) {
  await query('DELETE FROM my_schedule_items WHERE user_id = $1 AND session_id = $2', [
    userId,
    sessionId,
  ]);
  return listMySchedule(userId);
}

function icsUtc(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function icsEscape(str) {
  return String(str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/** Generates RFC 5545 .ics calendar using explicit UTC Z instants (zero timezone shift). */
export async function generateMyScheduleIcs(userId) {
  const { items } = await listMySchedule(userId);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PEARL 2027//BITS Pilani Hyderabad//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:PEARL 2027 My Schedule',
  ];
  const nowStamp = icsUtc(new Date().toISOString());
  for (const s of items) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.session_id}@pearl2027.bits-hyderabad`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${icsUtc(s.starts_at)}`,
      `DTEND:${icsUtc(s.ends_at)}`,
      `SUMMARY:${icsEscape(s.title)}`,
      `LOCATION:${icsEscape(s.venue_name)}`,
      `DESCRIPTION:${icsEscape(`${s.club_name || 'PEARL'}${s.is_overnight ? ' (Overnight)' : ''}`)}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
