import assert from 'node:assert/strict';
import { env } from '../config/env.js';
import { pool, query } from '../db/pool.js';
import {
  addToMySchedule,
  checkInByPassQr,
  formatRegistrationsCsv,
  generateMyScheduleIcs,
  listEventsWithStats,
  registerForEvent,
} from '../services/registrationService.js';

const PREFIX = '[TEST-S3]';
const API_BASE = process.env.API_URL || `http://localhost:${env.port}/api`;

async function apiReq(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Connection: 'close',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || null;
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response (e.g. CSV/ICS)
  }
  return { status: res.status, json, text, cookie: setCookie };
}

async function login(email) {
  const r = await apiReq('/auth/login', {
    method: 'POST',
    body: { email, password: 'pearl2027' },
  });
  assert.equal(r.status, 200);
  return r.cookie;
}

async function run() {
  let tempEventId = null;
  let tempSessionId = null;
  const cleanupRegEmails = [];
  const origCapacities = new Map();

  const attendee = (await query(`SELECT id FROM users WHERE email = 'attendee@pearl.demo'`)).rows[0];
  const admin = (await query(`SELECT id, role, club_id FROM users WHERE email = 'admin@pearl.demo'`)).rows[0];
  const lsdClub = (await query(`SELECT id, role, club_id FROM users WHERE email = 'club@pearl.demo'`)).rows[0];
  const cypherClub = (await query(`SELECT id, role, club_id FROM users WHERE email = 'cypher@pearl.demo'`)).rows[0];
  const rocksVenue = (await query(`SELECT id FROM venues WHERE slug = 'rocks'`)).rows[0];

  const chillEvent = (await query(`SELECT id FROM events WHERE slug = 'the-chill-room'`)).rows[0];
  const chillSessions = (await query(`SELECT id, display_day FROM event_sessions WHERE event_id = $1 ORDER BY display_day`, [chillEvent.id])).rows;
  const cypherEvent = (await query(`SELECT id FROM events WHERE slug = 'floor-is-lava-cypher'`)).rows[0];
  const cypherSession = (await query(`SELECT id FROM event_sessions WHERE event_id = $1 LIMIT 1`, [cypherEvent.id])).rows[0];
  const casinoEvent = (await query(`SELECT id FROM events WHERE slug = 'casino-rooms'`)).rows[0];

  try {
    // 1. Create a temporary 1-seat team event for isolated duplicate/last-seat/team tests
    const tempEvRes = await query(
      `INSERT INTO events (slug, title, club_id, capacity, is_team_event, max_team_size, is_published)
       VALUES ($1, $2, $3, 1, TRUE, 4, TRUE) RETURNING id`,
      [`test-s3-${Date.now()}`, `${PREFIX} Last Seat Team Event`, lsdClub.club_id]
    );
    tempEventId = tempEvRes.rows[0].id;
    const tempSessRes = await query(
      `INSERT INTO event_sessions (event_id, venue_id, display_day, starts_at, ends_at, is_overnight)
       VALUES ($1, $2, 2, '2027-01-23T02:00:00+05:30', '2027-01-23T04:00:00+05:30', TRUE) RETURNING id`,
      [tempEventId, rocksVenue.id]
    );
    tempSessionId = tempSessRes.rows[0].id;

    // 2. Simultaneous last-seat registrations -> exactly 1 confirmed, 1 rejected (REGISTRATIONS_CLOSED, no waitlist)
    const emailA = `t3-a-${Date.now()}@example.invalid`;
    const emailB = `t3-b-${Date.now()}@example.invalid`;
    cleanupRegEmails.push(emailA, emailB);

    const race = await Promise.allSettled([
      registerForEvent({
        eventId: tempEventId,
        fullName: `${PREFIX} Alpha`,
        email: emailA,
        phone: '9000011111',
        college: 'BITS Hyderabad',
        teamName: 'Team Alpha',
        teamNumber: 'T1',
        teamMembers: ['A1', 'A2', 'A3'],
      }),
      registerForEvent({
        eventId: tempEventId,
        fullName: `${PREFIX} Beta`,
        email: emailB,
        phone: '9000022222',
        college: 'BITS Hyderabad',
        teamName: 'Team Beta',
        teamNumber: 'T2',
        teamMembers: ['B1', 'B2'],
      }),
    ]);
    const won = race.filter((r) => r.status === 'fulfilled');
    const lost = race.filter((r) => r.status === 'rejected');
    assert.equal(won.length, 1, 'Expected exactly 1 confirmed seat');
    assert.equal(lost.length, 1, 'Expected exactly 1 rejected when full');
    assert.equal(won[0].value.registration.status, 'confirmed');
    assert.equal(lost[0].reason.code, 'REGISTRATIONS_CLOSED');
    console.log('[PASS] Simultaneous last-seat registrations: 1 confirmed, 1 REGISTRATIONS_CLOSED (no waitlist)');

    // 3. Duplicate registration blocked (same email different case)
    const winnerEmail = won[0].value.registration.email;
    await query('UPDATE events SET capacity = 2 WHERE id = $1', [tempEventId]);
    await assert.rejects(
      () =>
        registerForEvent({
          eventId: tempEventId,
          fullName: `${PREFIX} Dup`,
          email: winnerEmail.toUpperCase(),
          phone: '9000033333',
          college: 'BITS Hyderabad',
          teamName: 'Dup Team',
          teamMembers: ['D1'],
        }),
      (err) => err.code === 'DUPLICATE_REGISTRATION'
    );
    await query('UPDATE events SET capacity = 1 WHERE id = $1', [tempEventId]);
    console.log('[PASS] Duplicate registration blocked (DUPLICATE_REGISTRATION)');

    // 4. Live DB stats: team event reports both teams and total people; empty event reports 0
    const stats = await listEventsWithStats({ clubId: lsdClub.club_id });
    const tempStat = stats.find((e) => e.id === tempEventId);
    assert.equal(tempStat.confirmed_count, 1);
    assert.equal(tempStat.waitlisted_count, 0);
    assert.equal(tempStat.teams_count, 1);
    assert.ok(tempStat.total_people_count === 2 || tempStat.total_people_count === 3);
    assert.equal(tempStat.checked_in_count, 0);
    console.log(`[PASS] Team event live counts: ${tempStat.teams_count} team, ${tempStat.total_people_count} people, 0 waitlisted`);

    // 5. Multi-day per-session check-in on The Chill Room (Day 1 allowed, repeat Day 1 blocked, Day 2 allowed!)
    const multiEmail = `t3-multi-${Date.now()}@example.invalid`;
    cleanupRegEmails.push(multiEmail);
    const chillReg = await registerForEvent({
      eventId: chillEvent.id,
      userId: attendee.id,
      fullName: `${PREFIX} Multi Day Guest`,
      email: multiEmail,
      phone: '9000044444',
      college: 'BITS Hyderabad',
    });
    const passToken = chillReg.registration.pass_token;
    await checkInByPassQr({ rawQrToken: passToken, sessionId: chillSessions[0].id, actor: admin });
    await assert.rejects(
      () => checkInByPassQr({ rawQrToken: passToken, sessionId: chillSessions[0].id, actor: admin }),
      (err) => err.code === 'ALREADY_CHECKED_IN'
    );
    await checkInByPassQr({ rawQrToken: passToken, sessionId: chillSessions[1].id, actor: admin });
    console.log('[PASS] Per-session check-in: Day 1 OK, duplicate Day 1 blocked, Day 2 OK');

    // 6. Cross-midnight clash detection + .ics calendar export
    await addToMySchedule(attendee.id, cypherSession.id); // D1 24:00 -> D2 06:00
    const schedAfter = await addToMySchedule(attendee.id, tempSessionId); // D2 02:00 -> D2 04:00
    assert.ok(
      schedAfter.clashes.some((c) => c.sessionA === cypherSession.id || c.sessionB === cypherSession.id),
      'Expected cross-midnight clash to be detected'
    );
    const ics = await generateMyScheduleIcs(attendee.id);
    assert.ok(ics.includes('BEGIN:VCALENDAR') && ics.includes('DTSTART:20270122T183000Z'));
    console.log('[PASS] Cross-midnight clash detected in My Schedule & valid UTC .ics exported');

    // 7. CSV formula sanitization
    const csv = formatRegistrationsCsv([{
      full_name: '=CMD()',
      bits_id: '2025A7PS0001H',
      email: 'a@b.c',
      phone: '9000000000',
      college: 'BITS',
      status: 'confirmed',
      checkin_count: 1,
      created_at: new Date(),
    }]);
    assert.ok(csv.includes('"\'=CMD()"'));
    console.log('[PASS] CSV export sanitizes spreadsheet formulas');

    // 8. Server RBAC checks over HTTP
    assert.equal((await apiReq('/club/events')).status, 401);
    assert.equal((await apiReq('/admin/events')).status, 401);

    const attCookie = await login('attendee@pearl.demo');
    assert.equal((await apiReq('/club/events', { cookie: attCookie })).status, 403);
    assert.equal((await apiReq('/admin/events', { cookie: attCookie })).status, 403);

    const lsdCookie = await login('club@pearl.demo');
    const lsdEvents = await apiReq('/club/events', { cookie: lsdCookie });
    assert.equal(lsdEvents.status, 200);
    assert.ok(lsdEvents.json.events.every((e) => e.club_slug === 'lsd'));
    assert.equal((await apiReq('/admin/events', { cookie: lsdCookie })).status, 403);
    assert.equal((await apiReq(`/club/events/${casinoEvent.id}/registrations`, { cookie: lsdCookie })).status, 403);
    assert.equal((await apiReq(`/club/events/${tempEventId}/registrations?format=csv`, { cookie: lsdCookie })).status, 200);

    const adminCookie = await login('admin@pearl.demo');
    const allEv = await apiReq('/admin/events', { cookie: adminCookie });
    assert.equal(allEv.status, 200);
    assert.ok(allEv.json.events.length >= 26);
    assert.equal((await apiReq(`/admin/events/${casinoEvent.id}/registrations?format=csv`, { cookie: adminCookie })).status, 200);
    console.log('[PASS] Server RBAC enforced: club sees only own events/CSV; admin sees all; attendee/logged-out blocked');

    console.log('\nALL STAGE 3 REGISTRATION, CHECK-IN, CLASH & RBAC TESTS PASSED.');
  } finally {
    await query('DELETE FROM my_schedule_items WHERE user_id = $1 AND session_id = ANY($2::uuid[])', [
      attendee.id,
      [cypherSession.id, tempSessionId].filter(Boolean),
    ]);
    if (cleanupRegEmails.length > 0) {
      await query('DELETE FROM qr_tokens WHERE subject_id IN (SELECT id FROM registrations WHERE LOWER(email) = ANY($1::text[]))', [
        cleanupRegEmails.map((e) => e.toLowerCase()),
      ]);
      await query('DELETE FROM registrations WHERE LOWER(email) = ANY($1::text[])', [
        cleanupRegEmails.map((e) => e.toLowerCase()),
      ]);
    }
    if (tempEventId) {
      await query('DELETE FROM events WHERE id = $1', [tempEventId]);
    }
    await pool.end();
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
