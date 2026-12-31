import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';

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

  let itemAId = null;
  let origWait = null;
  let origUpdatedAt = null;

  try {
    const stallsRes = await query(`
      SELECT s.id, s.vendor_user_id, u.email AS vendor_email
      FROM stalls s JOIN users u ON u.id = s.vendor_user_id
      ORDER BY s.svg_group_id LIMIT 2
    `);
    assert.ok(stallsRes.rows.length >= 2);
    const [stallA, stallB] = stallsRes.rows;

    const itemA = (
      await query(
        `SELECT id, estimated_wait_min, wait_updated_at FROM menu_items WHERE stall_id = $1 LIMIT 1`,
        [stallA.id]
      )
    ).rows[0];
    itemAId = itemA.id;
    origWait = itemA.estimated_wait_min;
    origUpdatedAt = itemA.wait_updated_at;

    const vendorACookie = await login(baseUrl, stallA.vendor_email);
    const vendorBCookie = await login(baseUrl, stallB.vendor_email);
    const attendeeCookie = await login(baseUrl, 'attendee@pearl.demo');
    const clubCookie = await login(baseUrl, 'club@pearl.demo');
    const adminCookie = await login(baseUrl, 'admin@pearl.demo');

    // 1. Permission checks
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', body: { estimatedWaitMin: 10 } })).status,
      401
    );
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', cookie: attendeeCookie, body: { estimatedWaitMin: 10 } })).status,
      403
    );
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', cookie: clubCookie, body: { estimatedWaitMin: 10 } })).status,
      403
    );
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', cookie: vendorBCookie, body: { estimatedWaitMin: 10 } })).status,
      403
    );
    console.log('[PASS] Wait time RBAC: logged-out 401; attendee, club & other vendor 403');

    // 2. Range validation (0..120)
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', cookie: vendorACookie, body: { estimatedWaitMin: -5 } })).status,
      400
    );
    assert.equal(
      (await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, { method: 'PATCH', cookie: vendorACookie, body: { estimatedWaitMin: 121 } })).status,
      400
    );
    console.log('[PASS] Wait time rejects out-of-range values (< 0 or > 120)');

    // 3. Open SSE listener, update wait as own vendor, confirm live event pushed
    const ssePromise = new Promise((resolve, reject) => {
      const r = http.get(`${baseUrl}/api/stalls/stream`, (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk.toString();
          if (data.includes('event: updated')) {
            r.destroy();
            resolve(data);
          }
        });
      });
      r.on('error', (err) => {
        if (err.code === 'ECONNRESET') return;
        reject(err);
      });
      setTimeout(() => {
        r.destroy();
        reject(new Error('SSE update timed out'));
      }, 4000);
    });

    await new Promise((r) => setTimeout(r, 120));
    const updVendor = await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, {
      method: 'PATCH',
      cookie: vendorACookie,
      body: { estimatedWaitMin: 15 },
    });
    assert.equal(updVendor.status, 200);
    assert.equal(updVendor.json.item.estimated_wait_min, 15);
    assert.ok(updVendor.json.item.wait_updated_at, 'wait_updated_at must be set');

    const sseData = await ssePromise;
    assert.ok(sseData.includes(stallA.id));
    console.log('[PASS] Own vendor sets 15 min with timestamp & SSE /api/stalls/stream fires live');

    // 4. Public /api/stalls exposes wait estimate
    const pub = await req(baseUrl, '/api/stalls');
    assert.equal(pub.status, 200);
    const found = pub.json.stalls.flatMap((s) => s.items).find((i) => i.id === itemA.id);
    assert.equal(found.estimated_wait_min, 15);

    // 5. Admin can also edit & clear wait time
    const updAdmin = await req(baseUrl, `/api/vendor/menu/${itemA.id}/wait`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { estimatedWaitMin: null },
    });
    assert.equal(updAdmin.status, 200);
    assert.equal(updAdmin.json.item.estimated_wait_min, null);
    assert.equal(updAdmin.json.item.wait_updated_at, null);
    console.log('[PASS] Admin can update & clear wait time; public /api/stalls reflects changes');

    console.log('\nALL MENU WAIT TIME, PERMISSION & LIVE SSE TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    if (itemAId) {
      await query(
        `UPDATE menu_items SET estimated_wait_min = $1, wait_updated_at = $2 WHERE id = $3`,
        [origWait, origUpdatedAt, itemAId]
      );
    }
    server.close();
    await pool.end();
  }
}

run();
