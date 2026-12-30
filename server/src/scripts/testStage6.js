import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';

const TAG = `__t_s6_${Date.now()}`;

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

  let guestId = null;

  try {
    const adminCookie = await login(baseUrl, 'admin@pearl.demo');
    const attendeeCookie = await login(baseUrl, 'attendee@pearl.demo');

    // Non-admin blocked from admin guest & live endpoints
    assert.equal((await req(baseUrl, '/api/admin/guests', { cookie: attendeeCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/admin/live/metrics', { cookie: attendeeCookie })).status, 403);
    console.log('[PASS] RBAC blocks attendee from /api/admin/guests and /api/admin/live/metrics (403)');

    // Snapshot footfall before guest check-in
    const before = await req(baseUrl, '/api/admin/live/metrics', { cookie: adminCookie });
    assert.equal(before.status, 200);
    const footfallBefore = before.json.footfall.total_checkins;

    const sessRes = await query(`SELECT id, display_day FROM event_sessions ORDER BY display_day, starts_at LIMIT 2`);
    assert.ok(sessRes.rows.length >= 2, 'Need at least 2 seeded event sessions');
    const [sess1, sess2] = sessRes.rows;
    const evRes = await query(`SELECT id FROM events LIMIT 1`);

    // 1. Admin registers & invites guest
    const created = await req(baseUrl, '/api/admin/guests', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: `Guest ${TAG}`,
        roleLabel: 'Guest Performer',
        email: `${TAG}@pearl.demo`,
        phone: '9000000999',
        organisation: 'Demo Band',
        assignedEventId: evRes.rows[0].id,
        accommodation: 'Guest House Room 99',
        transportNotes: 'Demo pickup 4 PM',
        riderNotes: '2 mics, monitor',
      },
    });
    assert.equal(created.status, 201, created.text);
    guestId = created.json.guest.id;
    const inviteToken = created.json.inviteToken;
    const passToken = created.json.guest.pass_token;
    assert.ok(inviteToken && passToken, 'Invite token and signed QR pass must be issued');

    // Public overview omits private email/phone/pass_token
    const ov = await req(baseUrl, '/api/guest/overview');
    assert.equal(ov.status, 200);
    const ovStr = JSON.stringify(ov.json);
    assert.ok(!ovStr.includes(`${TAG}@pearl.demo`), 'Guest email leaked in public overview');
    assert.ok(!ovStr.includes(passToken), 'Guest pass_token leaked in public overview');
    console.log('[PASS] Guest registered with invite link & QR pass; public overview hides private fields');

    // 2. Invalid invite returns 404; valid invite shows logistics & QR pass
    assert.equal((await req(baseUrl, '/api/guest/invite/invalid-token-123456')).status, 404);
    const inviteRes = await req(baseUrl, `/api/guest/invite/${inviteToken}`);
    assert.equal(inviteRes.status, 200);
    assert.equal(inviteRes.json.guest.accommodation, 'Guest House Room 99');
    assert.equal(inviteRes.json.guest.pass_token, passToken);

    const rsvp = await req(baseUrl, `/api/guest/invite/${inviteToken}/respond`, {
      method: 'POST',
      body: { status: 'accepted' },
    });
    assert.equal(rsvp.status, 200);
    assert.equal(rsvp.json.guest.invite_status, 'accepted');
    console.log('[PASS] Invite token lookup & RSVP accept succeeded; invalid token rejected (404)');

    // 3. Venue QR check-in (per session, duplicate blocked, second session allowed)
    const ci1 = await req(baseUrl, '/api/admin/guests/checkin', {
      method: 'POST',
      cookie: adminCookie,
      body: { qrToken: passToken, sessionId: sess1.id },
    });
    assert.equal(ci1.status, 201, ci1.text);

    const ciDup = await req(baseUrl, '/api/admin/guests/checkin', {
      method: 'POST',
      cookie: adminCookie,
      body: { qrToken: passToken, sessionId: sess1.id },
    });
    assert.equal(ciDup.status, 409, 'Duplicate guest check-in for same session must return 409');

    const ci2 = await req(baseUrl, '/api/admin/guests/checkin', {
      method: 'POST',
      cookie: adminCookie,
      body: { qrToken: passToken, sessionId: sess2.id },
    });
    assert.equal(ci2.status, 201, ci2.text);
    console.log('[PASS] Guest QR check-in: session 1 OK, duplicate blocked (409), session 2 OK');

    // 4. Forged guest QR rejected
    const forged = await req(baseUrl, '/api/admin/guests/checkin', {
      method: 'POST',
      cookie: adminCookie,
      body: { qrToken: `${passToken.slice(0, -2)}xx`, sessionId: sess1.id },
    });
    assert.equal(forged.status, 403);
    console.log('[PASS] Forged guest QR pass rejected (403)');

    // 5. Live metrics reflect increased footfall immediately
    const after = await req(baseUrl, '/api/admin/live/metrics', { cookie: adminCookie });
    assert.equal(after.status, 200);
    assert.equal(after.json.footfall.total_checkins, footfallBefore + 2);
    console.log('[PASS] Live admin metrics reflect +2 guest check-ins immediately');

    // 6. SSE stream emits initial metrics event cleanly
    const sseText = await new Promise((resolve, reject) => {
      const request = http.get(
        `${baseUrl}/api/admin/live/stream`,
        { headers: { Cookie: adminCookie } },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk.toString();
            if (data.includes('event: metrics') && data.includes('"footfall"')) {
              request.destroy();
              resolve(data);
            }
          });
        }
      );
      request.on('error', (err) => {
        if (err.code === 'ECONNRESET') return;
        reject(err);
      });
      setTimeout(() => {
        request.destroy();
        reject(new Error('SSE stream timed out'));
      }, 4000);
    });
    assert.ok(sseText.includes('"total_checkins"'));
    console.log('[PASS] Admin SSE stream (/api/admin/live/stream) pushes live metrics snapshot');

    console.log('\nALL STAGE 6 GUEST, CHECK-IN & LIVE DASHBOARD TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    if (guestId) {
      await query(`DELETE FROM checkins WHERE guest_id = $1`, [guestId]);
      await query(`DELETE FROM qr_tokens WHERE purpose = 'guest_pass' AND subject_id = $1`, [guestId]);
      await query(`DELETE FROM audit_logs WHERE entity_type = 'guest' AND entity_id = $1`, [guestId]);
      await query(`DELETE FROM guests WHERE id = $1`, [guestId]);
    }
    server.close();
    await pool.end();
  }
}

run();
