import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { addToMySchedule, registerForEvent } from '../services/registrationService.js';

const TAG = `__t_vendor_scope_${Date.now()}`;

async function login(baseUrl, email, password = 'pearl2027') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const setCookie = res.headers.getSetCookie?.() || [res.headers.get('set-cookie')].filter(Boolean);
  return setCookie.map((c) => c.split(';')[0]).join('; ');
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

  let tempItemId = null;
  let tempEventId = null;
  let tempSessionId = null;

  try {
    const stallsRes = await query(
      `SELECT s.id, s.name, s.vendor_user_id, u.email AS vendor_email
       FROM stalls s
       JOIN users u ON u.id = s.vendor_user_id
       ORDER BY s.svg_group_id
       LIMIT 2`
    );
    assert.ok(stallsRes.rows.length >= 2, 'Need at least 2 seeded stalls with vendors');
    const stallA = stallsRes.rows[0];
    const stallB = stallsRes.rows[1];
    const otherItem = (await query(`SELECT id FROM menu_items WHERE stall_id = $1 LIMIT 1`, [stallB.id])).rows[0];
    assert.ok(otherItem, 'Stall B needs at least 1 seeded menu item');

    const attendeeUser = (await query(`SELECT id, email FROM users WHERE email = 'attendee@pearl.demo' LIMIT 1`)).rows[0];
    const club = (await query(`SELECT id FROM clubs LIMIT 1`)).rows[0];
    const venue = (await query(`SELECT id FROM venues WHERE is_bookable = TRUE AND is_active = TRUE LIMIT 1`)).rows[0];

    const evRes = await query(
      `INSERT INTO events (slug, title, description, club_id, capacity, is_published)
       VALUES ($1, $2, 'Temp vendor scope test', $3, 10, TRUE) RETURNING id`,
      [TAG, `Test Event ${TAG}`, club.id]
    );
    tempEventId = evRes.rows[0].id;
    const sessRes = await query(
      `INSERT INTO event_sessions (event_id, venue_id, display_day, starts_at, ends_at)
       VALUES ($1, $2, 1, '2027-01-22T15:00:00+05:30', '2027-01-22T16:00:00+05:30') RETURNING id`,
      [tempEventId, venue.id]
    );
    tempSessionId = sessRes.rows[0].id;

    // 1. Service-layer refusal for vendor
    await assert.rejects(
      () =>
        registerForEvent({
          eventId: tempEventId,
          userId: stallA.vendor_user_id,
          fullName: 'Demo Vendor',
          email: stallA.vendor_email,
          phone: '9000000003',
          college: 'Vendor',
        }),
      (err) => err.status === 403
    );
    await assert.rejects(
      () => addToMySchedule(stallA.vendor_user_id, tempSessionId),
      (err) => err.status === 403
    );
    console.log('[PASS] Service layer refuses vendor registerForEvent & addToMySchedule (403)');

    const vendorACookie = await login(baseUrl, stallA.vendor_email);
    const attendeeCookie = await login(baseUrl, attendeeUser.email);

    // 2. Vendor refused on all event actions & registration lists
    for (const [method, path, body] of [
      ['POST', `/api/events/${tempEventId}/register`, {
        fullName: 'Demo Vendor',
        email: stallA.vendor_email,
        phone: '9000000003',
        college: 'Vendor',
      }],
      ['GET', '/api/attendee/registrations'],
      ['GET', '/api/attendee/my-schedule'],
      ['POST', `/api/attendee/my-schedule/${tempSessionId}`],
      ['DELETE', `/api/attendee/my-schedule/${tempSessionId}`],
      ['GET', '/api/attendee/my-schedule/export.ics'],
      ['GET', '/api/club/events'],
      ['GET', '/api/admin/events'],
    ]) {
      const r = await req(baseUrl, path, { method, cookie: vendorACookie, body });
      assert.equal(r.status, 403, `Vendor ${method} ${path} expected 403, got ${r.status}`);
    }
    console.log('[PASS] HTTP API refuses vendor on register, my-schedule, passes, .ics, club & admin events (403)');

    // 3. Vendor stall isolation (own stall only)
    const myStalls = await req(baseUrl, '/api/vendor/stalls', { cookie: vendorACookie });
    assert.equal(myStalls.status, 200);
    assert.ok(myStalls.json.stalls.every((s) => s.id !== stallB.id), 'Vendor A saw Stall B!');

    const dash = await req(baseUrl, '/api/vendor/dashboard', { cookie: vendorACookie });
    assert.equal(dash.status, 200);
    assert.ok(dash.json.recentOrders.every((o) => o.stall_id !== stallB.id), 'Vendor A saw Stall B orders!');

    const crossStatus = await req(baseUrl, `/api/vendor/stalls/${stallB.id}/status`, {
      method: 'PATCH',
      cookie: vendorACookie,
      body: { isOpen: false },
    });
    assert.equal(crossStatus.status, 403);

    const crossAdd = await req(baseUrl, `/api/vendor/stalls/${stallB.id}/menu`, {
      method: 'POST',
      cookie: vendorACookie,
      body: { name: 'Hack Item', priceRupees: 99 },
    });
    assert.equal(crossAdd.status, 403);

    const crossEdit = await req(baseUrl, `/api/vendor/menu/${otherItem.id}`, {
      method: 'PATCH',
      cookie: vendorACookie,
      body: { priceRupees: 1 },
    });
    assert.equal(crossEdit.status, 403);
    console.log('[PASS] Vendor stall isolation enforced: own stall/orders only, cross-stall writes 403');

    // 4. Vendor own menu add & edit works
    const added = await req(baseUrl, `/api/vendor/stalls/${stallA.id}/menu`, {
      method: 'POST',
      cookie: vendorACookie,
      body: { name: `${TAG} Chai`, priceRupees: 40 },
    });
    assert.equal(added.status, 201);
    tempItemId = added.json.item.id;

    const edited = await req(baseUrl, `/api/vendor/menu/${tempItemId}`, {
      method: 'PATCH',
      cookie: vendorACookie,
      body: { name: `${TAG} Special Chai`, priceRupees: 55 },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.item.price_paise, 5500);
    console.log('[PASS] Vendor can add and edit name/price on own stall menu');

    // 5. Crowd Planner returns estimate totals ONLY (no PII)
    const cp = await req(baseUrl, '/api/vendor/crowd-planner', { cookie: vendorACookie });
    assert.equal(cp.status, 200);
    assert.equal(cp.json.isEstimate, true);
    assert.equal(cp.json.days.length, 3);
    assert.ok(cp.json.days[0].hours.length === 20);
    const cpStr = JSON.stringify(cp.json).toLowerCase();
    assert.ok(!cpStr.includes('"email"'), 'PII email leaked in crowd planner');
    assert.ok(!cpStr.includes('"phone"'), 'PII phone leaked in crowd planner');
    assert.ok(!cpStr.includes('"bits_id"'), 'PII bits_id leaked in crowd planner');
    assert.ok(!cpStr.includes('"full_name"'), 'PII full_name leaked in crowd planner');
    console.log('[PASS] Crowd Planner returns Day 1/2/3 hourly estimates with zero PII');

    // 6. Attendee still works cleanly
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
    assert.equal(attReg.status, 201);
    const attSched = await req(baseUrl, `/api/attendee/my-schedule/${tempSessionId}`, {
      method: 'POST',
      cookie: attendeeCookie,
    });
    assert.equal(attSched.status, 201);
    console.log('[PASS] Attendee event registration & My Schedule still succeed');

    console.log('\nALL VENDOR SCOPE, ISOLATION, CROWD PLANNER & REGRESSION TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    if (tempItemId) {
      await query(`DELETE FROM menu_items WHERE id = $1`, [tempItemId]);
    }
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
