import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { addToMySchedule, registerForEvent } from '../services/registrationService.js';

const TAG = `__t_adm_noreg_${Date.now()}`;

async function login(baseUrl, email, password = 'pearl2027') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const setCookie = res.headers.getSetCookie?.() || [res.headers.get('set-cookie')].filter(Boolean);
  const cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  return cookie;
}

async function req(baseUrl, path, { method = 'GET', cookie = '', body } = {}) {
  const headers = { Connection: 'close' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json };
}

async function run() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let tempEventId = null;
  let tempSessionId = null;

  try {
    const adminUser = (await query(`SELECT id, email FROM users WHERE role = 'admin' LIMIT 1`)).rows[0];
    const attendeeUser = (await query(`SELECT id, email FROM users WHERE email = 'attendee@pearl.demo' LIMIT 1`)).rows[0];
    const club = (await query(`SELECT id FROM clubs LIMIT 1`)).rows[0];
    const venue = (await query(`SELECT id FROM venues WHERE is_bookable = TRUE AND is_active = TRUE LIMIT 1`)).rows[0];
    assert.ok(adminUser && attendeeUser && club && venue, 'Seed data missing');

    // Create a temporary event & session so real fest events are untouched
    const evRes = await query(
      `INSERT INTO events (slug, title, description, club_id, capacity, is_published)
       VALUES ($1, $2, 'Temp admin block test event', $3, 10, TRUE)
       RETURNING id`,
      [TAG, `Test Event ${TAG}`, club.id]
    );
    tempEventId = evRes.rows[0].id;

    const sessRes = await query(
      `INSERT INTO event_sessions (event_id, venue_id, display_day, starts_at, ends_at)
       VALUES ($1, $2, 1, '2027-01-22T15:00:00+05:30', '2027-01-22T16:00:00+05:30')
       RETURNING id`,
      [tempEventId, venue.id]
    );
    tempSessionId = sessRes.rows[0].id;

    // 1. Service-layer guard checks
    await assert.rejects(
      () =>
        registerForEvent({
          eventId: tempEventId,
          userId: adminUser.id,
          fullName: 'Demo Admin',
          email: adminUser.email,
          phone: '9000000001',
          college: 'BITS Pilani Hyderabad',
        }),
      (err) => err.status === 403
    );
    await assert.rejects(
      () => addToMySchedule(adminUser.id, tempSessionId),
      (err) => err.status === 403
    );
    console.log('[PASS] Service layer refuses admin registerForEvent & addToMySchedule (403)');

    const adminCookie = await login(baseUrl, adminUser.email);
    const attendeeCookie = await login(baseUrl, attendeeUser.email);

    // 2. HTTP route refusal checks for admin
    const adminReg = await req(baseUrl, `/api/events/${tempEventId}/register`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: 'Demo Admin',
        email: adminUser.email,
        phone: '9000000001',
        college: 'BITS Pilani Hyderabad',
      },
    });
    assert.equal(adminReg.status, 403, `Expected 403, got ${adminReg.status}`);

    for (const [method, path] of [
      ['GET', '/api/attendee/registrations'],
      ['GET', '/api/attendee/my-schedule'],
      ['POST', `/api/attendee/my-schedule/${tempSessionId}`],
      ['DELETE', `/api/attendee/my-schedule/${tempSessionId}`],
      ['GET', '/api/attendee/my-schedule/export.ics'],
    ]) {
      const r = await req(baseUrl, path, { method, cookie: adminCookie });
      assert.equal(r.status, 403, `Admin ${method} ${path} expected 403, got ${r.status}`);
    }
    console.log('[PASS] HTTP API refuses admin on register, my-schedule, passes & .ics export (403)');

    // 3. Admin retains full viewing & CSV export
    const admEvents = await req(baseUrl, '/api/admin/events', { cookie: adminCookie });
    assert.equal(admEvents.status, 200);
    const admCsv = await req(baseUrl, `/api/admin/events/${tempEventId}/registrations?format=csv`, {
      cookie: adminCookie,
    });
    assert.equal(admCsv.status, 200);
    console.log('[PASS] Admin keeps event counts, registration list & CSV export (200)');

    // 4. Attendee still succeeds on register, my-schedule, passes & .ics export
    const attReg = await req(baseUrl, `/api/events/${tempEventId}/register`, {
      method: 'POST',
      cookie: attendeeCookie,
      body: {
        fullName: 'Demo Attendee',
        email: attendeeUser.email,
        phone: '9000000002',
        college: 'BITS Pilani Hyderabad',
      },
    });
    assert.equal(attReg.status, 201, `Attendee register expected 201, got ${attReg.status}: ${attReg.text}`);

    const attAdd = await req(baseUrl, `/api/attendee/my-schedule/${tempSessionId}`, {
      method: 'POST',
      cookie: attendeeCookie,
    });
    assert.equal(attAdd.status, 201);

    const attSched = await req(baseUrl, '/api/attendee/my-schedule', { cookie: attendeeCookie });
    assert.equal(attSched.status, 200);
    assert.ok(attSched.json.items.some((i) => i.session_id === tempSessionId));

    const attPasses = await req(baseUrl, '/api/attendee/registrations', { cookie: attendeeCookie });
    assert.equal(attPasses.status, 200);
    assert.ok(attPasses.json.registrations.some((r) => r.event_id === tempEventId));

    const attIcs = await req(baseUrl, '/api/attendee/my-schedule/export.ics', { cookie: attendeeCookie });
    assert.equal(attIcs.status, 200);
    assert.ok(attIcs.text.includes('BEGIN:VCALENDAR'));
    console.log('[PASS] Attendee still succeeds on register, passes, my-schedule & .ics export');

    console.log('\nALL ADMIN NO-REGISTER & ATTENDEE REGRESSION TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    // Clean up all test rows
    if (tempEventId) {
      await query(
        `DELETE FROM checkins WHERE registration_id IN (SELECT id FROM registrations WHERE event_id = $1)`,
        [tempEventId]
      );
      await query(
        `DELETE FROM qr_tokens WHERE purpose = 'event_pass' AND subject_id IN (SELECT id FROM registrations WHERE event_id = $1)`,
        [tempEventId]
      );
      await query(`DELETE FROM registrations WHERE event_id = $1`, [tempEventId]);
    }
    if (tempSessionId) {
      await query(`DELETE FROM my_schedule_items WHERE session_id = $1`, [tempSessionId]);
      await query(`DELETE FROM event_sessions WHERE id = $1`, [tempSessionId]);
    }
    if (tempEventId) {
      await query(`DELETE FROM events WHERE id = $1`, [tempEventId]);
    }
    server.close();
    await pool.end();
  }
}

run();
