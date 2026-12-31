import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { resetHelpRequestRateLimits } from '../middleware/helpRateLimit.js';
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
  resetHelpRequestRateLimits();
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

    const opts = await req(baseUrl, '/api/help-requests/options');
    const venueId = opts.json.venues[0].id;

    // 2. Department scoping & handledByAdmin flag
    const lsdReq = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { venueId, problemCategory: 'av_sound', description: 'Test LSD' },
    });
    assert.equal(lsdReq.status, 201);
    assert.equal(lsdReq.json.routedTo.code, 'LSD');
    assert.equal(lsdReq.json.routedTo.handledByAdmin, false);
    createdIds.push(lsdReq.json.request.id);

    const ctrlReq = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { venueId, problemCategory: 'crowd_safety', description: 'Test Controlz' },
    });
    assert.equal(ctrlReq.status, 201);
    assert.equal(ctrlReq.json.routedTo.code, 'Controlz');
    assert.equal(ctrlReq.json.routedTo.handledByAdmin, false, 'Controlz now has its own demo login');
    createdIds.push(ctrlReq.json.request.id);

    const adminList = await req(baseUrl, '/api/admin/help-requests', { cookie: adminCookie });
    assert.ok(adminList.json.requests.some((r) => r.id === lsdReq.json.request.id));
    assert.ok(adminList.json.requests.some((r) => r.id === ctrlReq.json.request.id));

    const lsdList = await req(baseUrl, '/api/club/help-requests', { cookie: lsdCookie });
    assert.ok(lsdList.json.requests.some((r) => r.id === lsdReq.json.request.id), 'LSD must see own request');
    assert.ok(!lsdList.json.requests.some((r) => r.id === ctrlReq.json.request.id), 'LSD must NOT see Controlz request');

    const doraList = await req(baseUrl, '/api/club/help-requests', { cookie: doraCookie });
    assert.ok(!doraList.json.requests.some((r) => r.id === lsdReq.json.request.id), 'DoRA must NOT see LSD request');
    assert.equal(
      (
        await req(baseUrl, `/api/club/help-requests/${lsdReq.json.request.id}/status`, {
          method: 'PATCH',
          cookie: doraCookie,
          body: { status: 'resolved' },
        })
      ).status,
      403
    );
    console.log('[PASS] Help requests scoped strictly: admin sees all; clubs see own dept only; no-login depts flagged for admin');

    // 3. Help request rate limit (5 per 10 min per IP; 2 already sent above -> 3 more ok, 6th -> 429)
    for (let i = 0; i < 3; i += 1) {
      const r = await req(baseUrl, '/api/help-requests', {
        method: 'POST',
        body: { venueId, problemCategory: 'other', description: `RL ${i}` },
      });
      assert.equal(r.status, 201);
      createdIds.push(r.json.request.id);
    }
    const rlBlocked = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      body: { venueId, problemCategory: 'other', description: 'Should block' },
    });
    assert.equal(rlBlocked.status, 429);
    console.log('[PASS] Help request rate limiter blocks 6th request with 429');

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
    resetHelpRequestRateLimits();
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
