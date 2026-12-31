import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';

const DEPT_LOGINS = [
  ['AnD', 'and@pearl.demo'],
  ['Controlz', 'controlz@pearl.demo'],
  ['CRC', 'crc@pearl.demo'],
  ['DePP', 'depp@pearl.demo'],
  ['DoPE', 'dope@pearl.demo'],
  ['DoPY', 'dopy@pearl.demo'],
  ['DoRA', 'dora@pearl.demo'],
  ['DoSH', 'dosh@pearl.demo'],
  ['DoTA', 'dota@pearl.demo'],
  ['DoVE', 'dove@pearl.demo'],
  ['EC', 'ec@pearl.demo'],
  ['LSD', 'club@pearl.demo'],
  ['SUC', 'suc@pearl.demo'],
];

async function login(baseUrl, email) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password: 'pearl2027' }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function run() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const createdRequestIds = [];
  let savedIccMember = null;

  try {
    // 0. Zero leftover attendee/visitor help requests in DB
    const legacyCnt = (
      await query('SELECT COUNT(*)::int AS c FROM help_requests WHERE is_inter_department = FALSE')
    ).rows[0].c;
    assert.equal(legacyCnt, 0, 'Old attendee/visitor help requests must be removed');
    console.log('[PASS] Zero leftover attendee/visitor rows in help_requests');

    // 1. All 13 Help Desk departments have linked clubs and working demo logins
    const deptRows = (await query('SELECT code, club_id FROM department_help_desks ORDER BY code')).rows;
    for (const [code, email] of DEPT_LOGINS) {
      const d = deptRows.find((r) => r.code === code);
      assert.ok(d && d.club_id, `Department ${code} must be linked to a club_id`);
      await login(baseUrl, email);
    }
    console.log('[PASS] All 13 Help Desk departments have linked club_id and working demo logins');

    const adminCookie = await login(baseUrl, 'admin@pearl.demo');
    const attendeeCookie = await login(baseUrl, 'attendee@pearl.demo');
    const vendorCookie = await login(baseUrl, 'vendor@pearl.demo');
    const cypherCookie = await login(baseUrl, 'cypher@pearl.demo');
    const dopyCookie = await login(baseUrl, 'dopy@pearl.demo');
    const andCookie = await login(baseUrl, 'and@pearl.demo');

    // 2. Public options return ONLY the 4 demo ICC contacts (no help form data)
    const pubOpts = await req(baseUrl, '/api/help-requests/options');
    assert.equal(pubOpts.status, 200);
    assert.equal(pubOpts.json.venues, undefined, 'Public Safety & ICC options must not expose form venues');
    assert.equal(pubOpts.json.categories, undefined, 'Public Safety & ICC options must not expose form categories');
    const iccMembers = pubOpts.json.iccMembers;
    assert.equal(iccMembers.length, 4);
    assert.equal(iccMembers[0].full_name, 'Demo Member One');
    assert.equal(iccMembers[3].full_name, 'Demo Member Four');
    assert.ok(iccMembers.every((m) => m.is_demo === true));
    console.log('[PASS] Public /api/help-requests/options returns ONLY 4 demo ICC-BPHC contacts');

    // 3. Attendees, logged-out visitors, and vendors are BLOCKED on the server from sending help requests
    const pubPost = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { problemCategory: 'other', description: 'Visitor trying to submit' },
    });
    assert.equal(pubPost.status, 403);
    assert.equal(pubPost.json.code, 'HELP_DESK_CLUBS_ONLY');

    const attPost = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      cookie: attendeeCookie,
      body: { problemCategory: 'other', description: 'Attendee trying to submit' },
    });
    assert.equal(attPost.status, 403);
    assert.equal(attPost.json.code, 'HELP_DESK_CLUBS_ONLY');

    assert.equal((await req(baseUrl, '/api/club/help-requests', { method: 'POST', body: {} })).status, 401);
    assert.equal(
      (await req(baseUrl, '/api/club/help-requests', { method: 'POST', cookie: attendeeCookie, body: {} })).status,
      403
    );
    assert.equal(
      (await req(baseUrl, '/api/club/help-requests', { method: 'POST', cookie: vendorCookie, body: {} })).status,
      403
    );
    console.log('[PASS] Logged-out visitors, attendees & vendors blocked (401/403) from sending help requests');

    // 4. ICC edit permissions: only admin can GET/PATCH /api/admin/icc
    assert.equal((await req(baseUrl, '/api/admin/icc')).status, 401);
    assert.equal((await req(baseUrl, '/api/admin/icc', { cookie: attendeeCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/admin/icc', { cookie: cypherCookie })).status, 403);

    savedIccMember = iccMembers[0];
    const iccPatch = await req(baseUrl, `/api/admin/icc/${savedIccMember.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { fullName: 'Demo Member One (Edited)', isDemo: true },
    });
    assert.equal(iccPatch.status, 200);
    assert.equal(iccPatch.json.member.full_name, 'Demo Member One (Edited)');
    console.log('[PASS] ICC editing strictly restricted to admin');

    // 5. Club asking DoPY for photographers (type, venue, neededAt, details) + harassment block
    const clubOpts = await req(baseUrl, '/api/club/help-requests/options', { cookie: cypherCookie });
    assert.equal(clubOpts.status, 200);
    assert.ok(clubOpts.json.helpTypes.some((t) => t.key === 'photography'));
    const dopyDept = clubOpts.json.departments.find((d) => d.code === 'DoPY');
    const venueId = clubOpts.json.venues[0].id;

    // Harassment keyword still rejected from Help Desk queue
    const hClub = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: cypherCookie,
      body: {
        targetDepartmentId: dopyDept.id,
        helpType: 'other',
        venueId,
        message: 'Harassment incident report',
      },
    });
    assert.equal(hClub.status, 400);
    assert.equal(hClub.json.code, 'USE_ICC_CHANNEL');

    // Valid Cypher -> DoPY request
    const sent = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: cypherCookie,
      body: {
        targetDepartmentId: dopyDept.id,
        helpType: 'photography',
        venueId,
        neededAt: '2027-01-22T23:30:00+05:30',
        message: 'Need 2 photographers for Floor Is Lava Cypher finals',
      },
    });
    assert.equal(sent.status, 201);
    const reqId = sent.json.request.id;
    createdRequestIds.push(reqId);
    assert.equal(sent.json.request.help_type, 'photography');
    assert.ok(sent.json.request.needed_at);

    // DoPY sees it; AnD cannot see or update it; admin sees it
    const dopyList = await req(baseUrl, '/api/club/help-requests', { cookie: dopyCookie });
    assert.ok(dopyList.json.requests.some((r) => r.id === reqId));
    assert.ok(dopyList.json.counts.open >= 1);

    const andList = await req(baseUrl, '/api/club/help-requests', { cookie: andCookie });
    assert.ok(!andList.json.requests.some((r) => r.id === reqId));
    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: andCookie,
        body: { status: 'accepted' },
      })).status,
      403
    );

    const adminList = await req(baseUrl, '/api/admin/help-requests', { cookie: adminCookie });
    assert.ok(adminList.json.requests.some((r) => r.id === reqId));

    // Decline REQUIRES a reason
    const noReason = await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
      method: 'PATCH',
      cookie: dopyCookie,
      body: { status: 'declined', reason: '' },
    });
    assert.equal(noReason.status, 400);
    assert.equal(noReason.json.code, 'REASON_REQUIRED');

    // Decline with reason -> sender sees status + reason
    const declined = await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
      method: 'PATCH',
      cookie: dopyCookie,
      body: { status: 'declined', reason: 'Team booked at Lib Lawns concert' },
    });
    assert.equal(declined.status, 200);

    const cypherDeclined = await req(baseUrl, '/api/club/help-requests', { cookie: cypherCookie });
    const rowDec = cypherDeclined.json.sentRequests.find((r) => r.id === reqId);
    assert.equal(rowDec.status, 'declined');
    assert.equal(rowDec.response_note, 'Team booked at Lib Lawns concert');

    // Accept -> Mark done
    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: dopyCookie,
        body: { status: 'accepted' },
      })).status,
      200
    );
    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: dopyCookie,
        body: { status: 'done' },
      })).status,
      200
    );
    const cypherDone = await req(baseUrl, '/api/club/help-requests', { cookie: cypherCookie });
    assert.equal(cypherDone.json.sentRequests.find((r) => r.id === reqId)?.status, 'done');

    console.log('[PASS] Cypher→DoPY photography request: decline requires reason, sender sees reason, accept & mark done, admin sees all');
    console.log('\nALL SAFETY & ICC + CLUB HELP REQUEST TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    for (const id of createdRequestIds) {
      await query('DELETE FROM help_requests WHERE id = $1', [id]);
    }
    if (savedIccMember) {
      await query(
        'UPDATE icc_members SET full_name = $1, email = $2, phone = $3, is_demo = $4 WHERE id = $5',
        [savedIccMember.full_name, savedIccMember.email, savedIccMember.phone, savedIccMember.is_demo, savedIccMember.id]
      );
    }
    server.close();
    await pool.end();
  }
}

run();
