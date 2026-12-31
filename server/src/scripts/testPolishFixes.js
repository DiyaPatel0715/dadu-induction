import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { clearReadCache } from '../services/readCache.js';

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
  clearReadCache();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const createdIds = [];
  let itemId = null;
  let origWait = null;
  let origUpdatedAt = null;

  try {
    // 1. Seed note removed from DB
    const noteCnt = (
      await query(`SELECT COUNT(*)::int AS c FROM room_bookings WHERE review_note = 'Initial fest schedule seed'`)
    ).rows[0].c;
    assert.equal(noteCnt, 0, 'Found leftover Initial fest schedule seed notes');
    console.log('[PASS] Zero leftover "Initial fest schedule seed" notes in room_bookings');

    const adminCookie = await login(baseUrl, 'admin@pearl.demo');
    const lsdCookie = await login(baseUrl, 'club@pearl.demo'); // LSD
    const doraCookie = await login(baseUrl, 'dora@pearl.demo'); // DoRA
    const cypherCookie = await login(baseUrl, 'cypher@pearl.demo');

    // 2. Public POST /api/help-requests is blocked (clubs & departments only)
    const pubBlocked = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { problemCategory: 'av_sound', description: 'Blocked public post' },
    });
    assert.equal(pubBlocked.status, 403);
    assert.equal(pubBlocked.json.code, 'HELP_DESK_CLUBS_ONLY');
    console.log('[PASS] Public/attendee help requests blocked on server (403 HELP_DESK_CLUBS_ONLY)');

    // 3. Club/department scoping: Cypher asks LSD; DoRA cannot see or update it
    const opts = await req(baseUrl, '/api/club/help-requests/options', { cookie: cypherCookie });
    const venueId = opts.json.venues[0].id;
    const lsdDept = opts.json.departments.find((d) => d.code === 'LSD');

    const lsdReq = await req(baseUrl, '/api/club/help-requests', {
      method: 'POST',
      cookie: cypherCookie,
      body: {
        targetDepartmentId: lsdDept.id,
        helpType: 'av_sound',
        venueId,
        message: 'Test scoping LSD',
      },
    });
    assert.equal(lsdReq.status, 201);
    createdIds.push(lsdReq.json.request.id);

    const adminList = await req(baseUrl, '/api/admin/help-requests', { cookie: adminCookie });
    assert.ok(adminList.json.requests.some((r) => r.id === lsdReq.json.request.id));

    const lsdList = await req(baseUrl, '/api/club/help-requests', { cookie: lsdCookie });
    assert.ok(lsdList.json.requests.some((r) => r.id === lsdReq.json.request.id), 'LSD must see own request');

    const doraList = await req(baseUrl, '/api/club/help-requests', { cookie: doraCookie });
    assert.ok(!doraList.json.requests.some((r) => r.id === lsdReq.json.request.id), 'DoRA must NOT see LSD request');
    assert.equal(
      (
        await req(baseUrl, `/api/club/help-requests/${lsdReq.json.request.id}/status`, {
          method: 'PATCH',
          cookie: doraCookie,
          body: { status: 'done' },
        })
      ).status,
      403
    );
    console.log('[PASS] Help requests scoped strictly: admin sees all; departments see own only');

    // 4. Read cache invalidation check: warm /api/stalls, update wait time, confirm fresh data immediately
    const vendorCookie = await login(baseUrl, 'vendor@pearl.demo');
    const st1 = await req(baseUrl, '/api/stalls');
    const stall1 = st1.json.stalls.find((s) => s.svg_group_id === 'stall-1');
    const item = stall1.items[0];
    itemId = item.id;
    origWait = item.estimated_wait_min;
    origUpdatedAt = item.wait_updated_at;

    await req(baseUrl, `/api/vendor/menu/${item.id}/wait`, {
      method: 'PATCH',
      cookie: vendorCookie,
      body: { estimatedWaitMin: 22 },
    });

    const st2 = await req(baseUrl, '/api/stalls');
    const updatedItem = st2.json.stalls.flatMap((s) => s.items).find((i) => i.id === item.id);
    assert.equal(updatedItem.estimated_wait_min, 22, 'Cache must invalidate immediately on wait time update');
    console.log('[PASS] Public /api/stalls cache invalidates immediately on live wait-time update');

    console.log('\nALL POLISH FIXES TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    clearReadCache();
    for (const id of createdIds) {
      await query('DELETE FROM help_requests WHERE id = $1', [id]);
    }
    if (itemId) {
      await query('UPDATE menu_items SET estimated_wait_min = $1, wait_updated_at = $2 WHERE id = $3', [
        origWait,
        origUpdatedAt,
        itemId,
      ]);
    }
    server.close();
    await pool.end();
  }
}

run();
