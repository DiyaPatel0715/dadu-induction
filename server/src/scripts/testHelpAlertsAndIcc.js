import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { resetHelpRequestRateLimits } from '../middleware/helpRateLimit.js';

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
  resetHelpRequestRateLimits();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const createdRequestIds = [];
  let savedIccMember = null;

  try {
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
    const lsdCookie = await login(baseUrl, 'club@pearl.demo');
    const doraCookie = await login(baseUrl, 'dora@pearl.demo');
    const andCookie = await login(baseUrl, 'and@pearl.demo');

    // 2. Public options include the 4 seeded demo ICC contacts (no StuCCAN phones)
    const pubOpts = await req(baseUrl, '/api/help-requests/options');
    assert.equal(pubOpts.status, 200);
    const iccMembers = pubOpts.json.iccMembers;
    assert.equal(iccMembers.length, 4, 'Expected 4 ICC members');
    assert.equal(iccMembers[0].full_name, 'Demo Member One');
    assert.equal(iccMembers[0].email, 'icc.member1@example.com');
    assert.equal(iccMembers[0].phone, '+91 00000 00201');
    assert.equal(iccMembers[3].full_name, 'Demo Member Four');
    assert.ok(iccMembers.every((m) => m.is_demo === true), 'All seeded ICC contacts must be flagged is_demo');
    assert.equal(pubOpts.json.departments, undefined, 'Public options must not leak dept phone/roster');
    console.log('[PASS] Public options return all 4 demo ICC contacts cleanly');

    // 3. Harassment complaints NEVER enter the help_requests queue
    const venueId = pubOpts.json.venues[0].id;
    const beforeCount = (await query('SELECT COUNT(*)::int AS c FROM help_requests')).rows[0].c;

    const hCat = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { venueId, problemCategory: 'harassment', description: 'Need help' },
    });
    assert.equal(hCat.status, 400);
    assert.equal(hCat.json.code, 'USE_ICC_CHANNEL');

    const hText = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { venueId, problemCategory: 'other', description: 'Reporting sexual harassment near gate' },
    });
    assert.equal(hText.status, 400);
    assert.equal(hText.json.code, 'USE_ICC_CHANNEL');

    const clubOpts = await req(baseUrl, '/api/club/help-requests/options', { cookie: lsdCookie });
    const doraDept = clubOpts.json.departments.find((d) => d.code === 'DoRA');
    const lsdDept = clubOpts.json.departments.find((d) => d.code === 'LSD');
    assert.equal(lsdDept.is_own, true);

    const hClub = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: lsdCookie,
      body: { targetDepartmentId: doraDept.id, venueId, message: 'Harassment incident report' },
    });
    assert.equal(hClub.status, 400);
    assert.equal(hClub.json.code, 'USE_ICC_CHANNEL');

    const afterBlockedCount = (await query('SELECT COUNT(*)::int AS c FROM help_requests')).rows[0].c;
    assert.equal(afterBlockedCount, beforeCount, 'Harassment complaints must never insert rows');
    console.log('[PASS] Harassment complaints blocked (400 USE_ICC_CHANNEL) and never enter help_requests');

    // 4. ICC edit permissions: only admin can GET/PATCH /api/admin/icc
    assert.equal((await req(baseUrl, '/api/admin/icc')).status, 401);
    assert.equal((await req(baseUrl, '/api/admin/icc', { cookie: attendeeCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/admin/icc', { cookie: vendorCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/admin/icc', { cookie: lsdCookie })).status, 403);
    assert.equal(
      (await req(baseUrl, `/api/admin/icc/${iccMembers[0].id}`, {
        method: 'PATCH',
        cookie: lsdCookie,
        body: { fullName: 'Hacked Name' },
      })).status,
      403
    );

    savedIccMember = iccMembers[0];
    const iccPatch = await req(baseUrl, `/api/admin/icc/${savedIccMember.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { fullName: 'Demo Member One (Edited)', isDemo: true },
    });
    assert.equal(iccPatch.status, 200);
    assert.equal(iccPatch.json.member.full_name, 'Demo Member One (Edited)');
    console.log('[PASS] ICC editing strictly restricted to admin (401/403 for all others)');

    // 5. Inter-department request flow + scoping + status tracking + self-send block
    const selfSend = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: lsdCookie,
      body: { targetDepartmentId: lsdDept.id, venueId, message: 'Asking myself' },
    });
    assert.equal(selfSend.status, 400);
    assert.equal(selfSend.json.code, 'CANNOT_ASK_OWN_DEPT');

    const sent = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: lsdCookie,
      body: { targetDepartmentId: doraDept.id, venueId, message: 'Need extra barricades near stage' },
    });
    assert.equal(sent.status, 201);
    const reqId = sent.json.request.id;
    createdRequestIds.push(reqId);

    // Target dept (DoRA) sees it + open count >= 1; unrelated dept (AnD) does NOT
    const doraList = await req(baseUrl, '/api/club/help-requests', { cookie: doraCookie });
    assert.ok(doraList.json.requests.some((r) => r.id === reqId && r.is_inter_department));
    assert.ok(doraList.json.counts.open >= 1);

    const andList = await req(baseUrl, '/api/club/help-requests', { cookie: andCookie });
    assert.ok(!andList.json.requests.some((r) => r.id === reqId));
    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: andCookie,
        body: { status: 'resolved' },
      })).status,
      403
    );

    // Admin sees it too
    const adminList = await req(baseUrl, '/api/admin/help-requests', { cookie: adminCookie });
    assert.ok(adminList.json.requests.some((r) => r.id === reqId));
    assert.ok(adminList.json.counts.open >= 1);

    // Sender (LSD) sees it in sentRequests as open -> acknowledged -> resolved
    const lsdBefore = await req(baseUrl, '/api/club/help-requests', { cookie: lsdCookie });
    assert.equal(lsdBefore.json.sentRequests.find((r) => r.id === reqId)?.status, 'open');

    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: doraCookie,
        body: { status: 'acknowledged' },
      })).status,
      200
    );
    const lsdAck = await req(baseUrl, '/api/club/help-requests', { cookie: lsdCookie });
    assert.equal(lsdAck.json.sentRequests.find((r) => r.id === reqId)?.status, 'acknowledged');

    assert.equal(
      (await req(baseUrl, `/api/club/help-requests/${reqId}/status`, {
        method: 'PATCH',
        cookie: doraCookie,
        body: { status: 'resolved' },
      })).status,
      200
    );
    const lsdRes = await req(baseUrl, '/api/club/help-requests', { cookie: lsdCookie });
    assert.equal(lsdRes.json.sentRequests.find((r) => r.id === reqId)?.status, 'resolved');
    console.log('[PASS] Inter-department request scoping, self-send block, status updates & sender tracking verified');

    // 6. Attendee & vendor cannot access club/admin help request queues or streams
    assert.equal((await req(baseUrl, '/api/club/help-requests', { cookie: attendeeCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/club/help-requests', { cookie: vendorCookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/club/help-requests/options', { cookie: attendeeCookie })).status, 403);
    console.log('[PASS] Attendee & vendor blocked (403) from club help queues & inter-department options');

    console.log('\nALL HELP ALERTS, DEPARTMENT LOGINS, & ICC TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    resetHelpRequestRateLimits();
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
