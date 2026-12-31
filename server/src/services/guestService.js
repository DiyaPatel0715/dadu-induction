import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { logAuditEvent } from './auditService.js';
import { liveBus } from './eventBus.js';
import { decryptPassToken, issuePassQr, parseAndVerifyQrToken } from './qrService.js';

function hashInviteToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function makeRawInviteToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/** Admin list of all registered guests/performers with slot, venue & check-in stats. */
export async function listGuestsAdmin() {
  const res = await query(`
    SELECT g.id, g.full_name, g.role_label, g.email, g.phone, g.organisation,
           g.invite_status, g.invited_at, g.invite_expires_at, g.responded_at,
           g.arrival_at, g.departure_at, g.accommodation, g.transport_notes, g.rider_notes,
           g.assigned_event_id, g.pass_jti, g.pass_token, g.pass_token_enc, g.created_at,
           e.title AS event_title, e.slug AS event_slug, e.poster_url AS event_poster, e.is_concert,
           s.id AS first_session_id, s.display_day, s.starts_at, s.ends_at, s.stage_starts_at,
           v.name AS venue_name, v.svg_group_id,
           COALESCE(chk.checkin_count, 0)::int AS checkin_count,
           COALESCE(chk.checked_sessions, '[]'::jsonb) AS checked_in_session_ids
    FROM guests g
    LEFT JOIN events e ON e.id = g.assigned_event_id
    LEFT JOIN LATERAL (
      SELECT id, display_day, starts_at, ends_at, stage_starts_at, venue_id
      FROM event_sessions
      WHERE event_id = e.id
      ORDER BY starts_at ASC
      LIMIT 1
    ) s ON TRUE
    LEFT JOIN venues v ON v.id = s.venue_id
    LEFT JOIN (
      SELECT guest_id, COUNT(*)::int AS checkin_count, jsonb_agg(session_id) AS checked_sessions
      FROM checkins
      WHERE guest_id IS NOT NULL
      GROUP BY guest_id
    ) chk ON chk.guest_id = g.id
    ORDER BY g.created_at DESC
  `);
  return res.rows.map((row) => {
    const token = row.pass_token_enc ? decryptPassToken(row.pass_token_enc) : row.pass_token;
    const { pass_token_enc: _enc, ...rest } = row;
    return { ...rest, pass_token: token };
  });
}

async function resolveGuestPassExpiry(client, assignedEventId) {
  if (assignedEventId) {
    const r = await client.query(
      'SELECT MAX(ends_at) AS ends_at FROM event_sessions WHERE event_id = $1',
      [assignedEventId]
    );
    if (r.rows[0]?.ends_at) return r.rows[0].ends_at;
  }
  const f = await client.query('SELECT day3_date FROM fest_settings WHERE id = 1');
  if (f.rows[0]?.day3_date) return `${f.rows[0].day3_date}T23:59:59+05:30`;
  return new Date(Date.now() + 7 * 86_400_000).toISOString();
}

/** Registers a guest/performer, creates a hashed expiring invitation link, and issues an encrypted expiring QR pass. */
export async function createGuest(payload, actorId) {
  const rawInvite = makeRawInviteToken();
  const inviteHash = hashInviteToken(rawInvite);

  const created = await withTransaction(async (client) => {
    const passExpiresAt = await resolveGuestPassExpiry(client, payload.assignedEventId || null);
    const ins = await client.query(
      `INSERT INTO guests (
         full_name, role_label, email, phone, organisation,
         invite_token_hash, invite_status, invited_at, invite_expires_at,
         arrival_at, departure_at, accommodation, transport_notes, rider_notes,
         assigned_event_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW(), $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        payload.fullName.trim(),
        (payload.roleLabel || 'Guest').trim(),
        payload.email.trim().toLowerCase(),
        (payload.phone || '').trim() || null,
        (payload.organisation || '').trim(),
        inviteHash,
        passExpiresAt,
        payload.arrivalAt || null,
        payload.departureAt || null,
        (payload.accommodation || '').trim(),
        (payload.transportNotes || '').trim(),
        (payload.riderNotes || '').trim(),
        payload.assignedEventId || null,
      ]
    );
    const guest = ins.rows[0];

    const pass = await issuePassQr(client, {
      purpose: 'guest_pass',
      userId: null,
      subjectId: guest.id,
      expiresAt: passExpiresAt,
    });
    const upd = await client.query(
      `UPDATE guests SET pass_jti = $1, pass_token = NULL, pass_token_enc = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [pass.jti, pass.encryptedToken, guest.id]
    );

    await logAuditEvent({
      client,
      actorId,
      action: 'guest_created',
      entityType: 'guest',
      entityId: guest.id,
      meta: { fullName: guest.full_name, roleLabel: guest.role_label },
    });

    const { pass_token_enc: _enc, ...rest } = upd.rows[0];
    return { ...rest, pass_token: pass.token };
  });

  liveBus.emit('live', { type: 'guest' });
  return { guest: created, inviteToken: rawInvite };
}

/** Updates guest logistics, assigned event, or invite status. Ensures a QR pass exists. */
export async function updateGuest(id, patch, actorId) {
  const updated = await withTransaction(async (client) => {
    const curRes = await client.query('SELECT * FROM guests WHERE id = $1 FOR UPDATE', [id]);
    const cur = curRes.rows[0];
    if (!cur) throw new HttpError(404, 'Guest not found.', 'GUEST_NOT_FOUND');

    let passJti = cur.pass_jti;
    let passTokenEnc = cur.pass_token_enc;
    const assignedEventId = patch.assignedEventId !== undefined ? (patch.assignedEventId || null) : cur.assigned_event_id;
    const passExpiresAt = await resolveGuestPassExpiry(client, assignedEventId);
    let plainReturnToken = passTokenEnc ? decryptPassToken(passTokenEnc) : cur.pass_token;
    if (!passJti || !passTokenEnc) {
      const pass = await issuePassQr(client, {
        purpose: 'guest_pass',
        userId: null,
        subjectId: cur.id,
        expiresAt: passExpiresAt,
      });
      passJti = pass.jti;
      passTokenEnc = pass.encryptedToken;
      plainReturnToken = pass.token;
    } else if (patch.assignedEventId !== undefined) {
      await client.query('UPDATE qr_tokens SET expires_at = $1 WHERE jti = $2', [passExpiresAt, passJti]);
    }

    const res = await client.query(
      `UPDATE guests
       SET full_name = $1,
           role_label = $2,
           email = $3,
           phone = $4,
           organisation = $5,
           invite_status = $6,
           arrival_at = $7,
           departure_at = $8,
           accommodation = $9,
           transport_notes = $10,
           rider_notes = $11,
           assigned_event_id = $12,
           pass_jti = $13,
           pass_token = NULL,
           pass_token_enc = $14,
           updated_at = NOW()
       WHERE id = $15
       RETURNING *`,
      [
        patch.fullName !== undefined ? patch.fullName.trim() : cur.full_name,
        patch.roleLabel !== undefined ? patch.roleLabel.trim() : cur.role_label,
        patch.email !== undefined ? patch.email.trim().toLowerCase() : cur.email,
        patch.phone !== undefined ? (patch.phone.trim() || null) : cur.phone,
        patch.organisation !== undefined ? patch.organisation.trim() : cur.organisation,
        patch.inviteStatus !== undefined ? patch.inviteStatus : cur.invite_status,
        patch.arrivalAt !== undefined ? (patch.arrivalAt || null) : cur.arrival_at,
        patch.departureAt !== undefined ? (patch.departureAt || null) : cur.departure_at,
        patch.accommodation !== undefined ? patch.accommodation.trim() : cur.accommodation,
        patch.transportNotes !== undefined ? patch.transportNotes.trim() : cur.transport_notes,
        patch.riderNotes !== undefined ? patch.riderNotes.trim() : cur.rider_notes,
        assignedEventId,
        passJti,
        passTokenEnc,
        id,
      ]
    );

    await logAuditEvent({
      client,
      actorId,
      action: 'guest_updated',
      entityType: 'guest',
      entityId: id,
      meta: { inviteStatus: res.rows[0].invite_status },
    });
    const { pass_token_enc: _enc, ...rest } = res.rows[0];
    return { ...rest, pass_token: plainReturnToken };
  });

  liveBus.emit('live', { type: 'guest' });
  return updated;
}

/** Issues a fresh expiring invite link hash (and ensures the guest has an encrypted expiring QR pass token). */
export async function regenerateGuestInvite(id, actorId) {
  const rawInvite = makeRawInviteToken();
  const inviteHash = hashInviteToken(rawInvite);

  const guest = await withTransaction(async (client) => {
    const curRes = await client.query('SELECT * FROM guests WHERE id = $1 FOR UPDATE', [id]);
    const cur = curRes.rows[0];
    if (!cur) throw new HttpError(404, 'Guest not found.', 'GUEST_NOT_FOUND');

    const passExpiresAt = await resolveGuestPassExpiry(client, cur.assigned_event_id);
    const pass = await issuePassQr(client, {
      purpose: 'guest_pass',
      userId: null,
      subjectId: cur.id,
      expiresAt: passExpiresAt,
    });

    const res = await client.query(
      `UPDATE guests
       SET invite_token_hash = $1, invited_at = NOW(), invite_expires_at = $2,
           pass_jti = $3, pass_token = NULL, pass_token_enc = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [inviteHash, passExpiresAt, pass.jti, pass.encryptedToken, id]
    );
    await logAuditEvent({
      client,
      actorId,
      action: 'guest_invite_regenerated',
      entityType: 'guest',
      entityId: id,
      meta: { inviteExpiresAt: passExpiresAt },
    });
    const { pass_token_enc: _enc, ...rest } = res.rows[0];
    return { ...rest, pass_token: pass.token };
  });

  liveBus.emit('live', { type: 'guest' });
  return { guest, inviteToken: rawInvite };
}

/** Invitee-only lookup by raw invite token (returns ONLY that guest's pass, slot & logistics). */
export async function getGuestByInviteToken(rawToken) {
  if (!rawToken || rawToken.length < 16) {
    throw new HttpError(404, 'Invitation link not found or expired.', 'INVITE_NOT_FOUND');
  }
  const hash = hashInviteToken(rawToken);
  const res = await query(
    `SELECT g.id, g.full_name, g.role_label, g.organisation, g.invite_status,
            g.invited_at, g.invite_expires_at, g.responded_at,
            g.arrival_at, g.departure_at, g.accommodation, g.transport_notes, g.rider_notes,
            g.pass_token, g.pass_token_enc,
            e.title AS event_title, e.slug AS event_slug, e.poster_url AS event_poster, e.is_concert,
            COALESCE(sess.sessions_json, '[]'::jsonb) AS sessions,
            COALESCE(chk.checkins_json, '[]'::jsonb) AS checkins
     FROM guests g
     LEFT JOIN events e ON e.id = g.assigned_event_id
     LEFT JOIN (
       SELECT s.event_id,
              jsonb_agg(
                jsonb_build_object(
                  'id', s.id,
                  'display_day', s.display_day,
                  'starts_at', s.starts_at,
                  'ends_at', s.ends_at,
                  'stage_starts_at', s.stage_starts_at,
                  'is_overnight', s.is_overnight,
                  'venue_name', v.name,
                  'svg_group_id', v.svg_group_id
                ) ORDER BY s.display_day, s.starts_at
              ) AS sessions_json
       FROM event_sessions s
       JOIN venues v ON v.id = s.venue_id
       GROUP BY s.event_id
     ) sess ON sess.event_id = e.id
     LEFT JOIN (
       SELECT c.guest_id,
              jsonb_agg(
                jsonb_build_object(
                  'session_id', c.session_id,
                  'venue_name', v.name,
                  'display_day', s.display_day,
                  'checked_in_at', c.checked_in_at
                ) ORDER BY c.checked_in_at DESC
              ) AS checkins_json
       FROM checkins c
       JOIN venues v ON v.id = c.venue_id
       JOIN event_sessions s ON s.id = c.session_id
       WHERE c.guest_id IS NOT NULL
       GROUP BY c.guest_id
     ) chk ON chk.guest_id = g.id
     WHERE g.invite_token_hash = $1`,
    [hash]
  );
  if (res.rowCount === 0) {
    throw new HttpError(404, 'Invitation link not found or expired.', 'INVITE_NOT_FOUND');
  }
  const row = res.rows[0];
  if (row.invite_expires_at && new Date(row.invite_expires_at).getTime() <= Date.now()) {
    throw new HttpError(410, 'This invitation link has expired.', 'INVITE_EXPIRED');
  }
  const token = row.pass_token_enc ? decryptPassToken(row.pass_token_enc) : row.pass_token;
  const { pass_token_enc: _enc, ...rest } = row;
  return { ...rest, pass_token: token };
}

/** Allows an invited guest to accept or decline using their unique unexpired invite token. */
export async function respondToGuestInvite(rawToken, status) {
  if (!['accepted', 'declined'].includes(status)) {
    throw new HttpError(400, 'Choose accepted or declined.', 'INVALID_STATUS');
  }
  const hash = hashInviteToken(rawToken);
  const existing = await query('SELECT id, invite_expires_at FROM guests WHERE invite_token_hash = $1', [hash]);
  if (existing.rowCount === 0) {
    throw new HttpError(404, 'Invitation link not found or expired.', 'INVITE_NOT_FOUND');
  }
  if (existing.rows[0].invite_expires_at && new Date(existing.rows[0].invite_expires_at).getTime() <= Date.now()) {
    throw new HttpError(410, 'This invitation link has expired.', 'INVITE_EXPIRED');
  }
  await query(
    `UPDATE guests
     SET invite_status = $1, responded_at = NOW(), updated_at = NOW()
     WHERE id = $2`,
    [status, existing.rows[0].id]
  );
  liveBus.emit('live', { type: 'guest' });
  return getGuestByInviteToken(rawToken);
}

/** Verifies an unexpired guest_pass QR token and records check-in unique per (guest, session). */
export async function checkInGuestByQr({ rawQrToken, sessionId, actor }) {
  let parsed;
  try {
    parsed = parseAndVerifyQrToken(rawQrToken, 'guest_pass');
  } catch (err) {
    await logAuditEvent({
      actorId: actor?.id,
      action: 'guest_checkin_failed',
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
        throw new HttpError(403, 'This guest pass code is not valid.', 'INVALID_PASS');
      }
      if (qr.expires_at && new Date(qr.expires_at).getTime() <= Date.now()) {
        throw new HttpError(410, 'This guest pass has expired.', 'PASS_EXPIRED');
      }

      const gRes = await client.query(
        'SELECT id, full_name, role_label, invite_status FROM guests WHERE id = $1',
        [parsed.subjectId]
      );
      const guest = gRes.rows[0];
      if (!guest) throw new HttpError(404, 'Guest not found.', 'GUEST_NOT_FOUND');

      const sessRes = await client.query(
        `SELECT s.id, s.display_day, s.venue_id, v.name AS venue_name, e.title AS event_title
         FROM event_sessions s
         JOIN venues v ON v.id = s.venue_id
         JOIN events e ON e.id = s.event_id
         WHERE s.id = $1`,
        [sessionId]
      );
      const sess = sessRes.rows[0];
      if (!sess) throw new HttpError(404, 'Session not found.', 'SESSION_NOT_FOUND');

      try {
        const ins = await client.query(
          `INSERT INTO checkins (guest_id, session_id, venue_id, checked_in_by)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [guest.id, sess.id, sess.venue_id, actor.id]
        );
        await logAuditEvent({
          client,
          actorId: actor.id,
          action: 'guest_checkin',
          entityType: 'guest',
          entityId: guest.id,
          meta: { sessionId: sess.id, eventTitle: sess.event_title },
        });
        return {
          checkin: ins.rows[0],
          guestName: guest.full_name,
          roleLabel: guest.role_label,
          venueName: sess.venue_name,
          eventTitle: sess.event_title,
          day: sess.display_day,
        };
      } catch (err) {
        if (err?.code === '23505') {
          throw new HttpError(409, `${guest.full_name} is already checked in for this session.`, 'ALREADY_CHECKED_IN');
        }
        throw err;
      }
    });
  } catch (err) {
    await logAuditEvent({
      actorId: actor?.id,
      action: 'guest_checkin_failed',
      entityType: 'checkin',
      entityId: sessionId,
      severity: 'warn',
      meta: { code: err.code || 'CHECKIN_FAILED' },
    });
    throw err;
  }

  liveBus.emit('live', { type: 'checkin' });
  liveBus.emit('registration', { source: 'guest_checkin' });
  return result;
}
