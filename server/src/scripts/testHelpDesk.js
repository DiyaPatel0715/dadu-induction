import assert from 'node:assert/strict';
import { env } from '../config/env.js';

const base = process.env.API_URL || `http://localhost:${env.port}/api`;

async function req(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Connection: 'close',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || null;
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, cookie: setCookie };
}

async function login(email) {
  const r = await req('/auth/login', {
    method: 'POST',
    body: { email, password: 'pearl2027' },
  });
  assert.equal(r.status, 200, `Login failed for ${email}`);
  return r.cookie;
}

async function main() {
  let createdId = null;
  let adminCookie = null;

  try {
    // 1. Logged-out visitor cannot receive help desk data
    assert.equal((await req('/club/help-desk')).status, 401);
    assert.equal((await req('/admin/help-desk')).status, 401);
    console.log('[PASS] Logged-out visitors get 401 on help desk routes');

    // 2. Attendee & vendor cannot receive help desk data
    const attendeeCookie = await login('attendee@pearl.demo');
    assert.equal((await req('/club/help-desk', { cookie: attendeeCookie })).status, 403);
    assert.equal((await req('/admin/help-desk', { cookie: attendeeCookie })).status, 403);
    console.log('[PASS] Attendee gets 403 on help desk routes');

    const vendorCookie = await login('vendor@pearl.demo');
    assert.equal((await req('/club/help-desk', { cookie: vendorCookie })).status, 403);
    assert.equal((await req('/admin/help-desk', { cookie: vendorCookie })).status, 403);
    console.log('[PASS] Vendor gets 403 on help desk routes');

    // 3. Club has READ-ONLY access, gets all 13 departments, DoRA & LSD linked to clubs
    const clubCookie = await login('club@pearl.demo');
    const clubGet = await req('/club/help-desk', { cookie: clubCookie });
    assert.equal(clubGet.status, 200);
    const depts = clubGet.json.departments;
    const expectedCodes = ['AnD', 'DoSH', 'DoTA', 'DoRA', 'LSD', 'DePP', 'Controlz', 'DoPY', 'DoVE', 'DoPE', 'CRC', 'EC', 'SUC'];
    for (const code of expectedCodes) {
      assert.ok(depts.some((d) => d.code === code), `Missing department ${code}`);
    }
    const dora = depts.find((d) => d.code === 'DoRA');
    const lsd = depts.find((d) => d.code === 'LSD');
    assert.ok(dora.club_id && dora.club_slug === 'dora', 'DoRA should link to existing dora club');
    assert.ok(lsd.club_id && lsd.club_slug === 'lsd', 'LSD should link to existing lsd club');
    console.log('[PASS] Club reads all 13 seeded departments (DoRA & LSD linked to existing clubs)');

    // Club cannot mutate help desk
    assert.equal(
      (await req('/admin/help-desk', {
        method: 'POST',
        cookie: clubCookie,
        body: { code: 'TEST-NO', gBlockRoom: 'G-999' },
      })).status,
      403
    );
    assert.equal(
      (await req(`/admin/help-desk/${dora.id}`, {
        method: 'PATCH',
        cookie: clubCookie,
        body: { gBlockRoom: 'G-888' },
      })).status,
      403
    );
    assert.equal(
      (await req(`/admin/help-desk/${dora.id}`, {
        method: 'DELETE',
        cookie: clubCookie,
      })).status,
      403
    );
    console.log('[PASS] Club blocked (403) from creating, editing, or deleting help desk entries');

    // 4. Admin creates temp department on occupied room -> 409 unless confirmShared=true
    adminCookie = await login('admin@pearl.demo');
    const occupiedRoom = depts.find((d) => d.code === 'AnD').g_block_room;
    assert.ok(occupiedRoom, 'Expected AnD to have a seeded room');

    const conflictRes = await req('/admin/help-desk', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        code: 'TEST-HD-SHARE',
        fullName: 'Temporary Test Dept',
        gBlockRoom: occupiedRoom,
        stuccanName: 'Demo Test',
        stuccanPhone: '+91 00000 99999',
        confirmShared: false,
      },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.json.code, 'ROOM_ALREADY_ASSIGNED');
    console.log(`[PASS] Duplicate room ${occupiedRoom} blocked (409 ROOM_ALREADY_ASSIGNED) without confirmation`);

    // Confirm sharing succeeds and marks both departments shared
    const sharedRes = await req('/admin/help-desk', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        code: 'TEST-HD-SHARE',
        fullName: 'Temporary Test Dept',
        gBlockRoom: occupiedRoom,
        stuccanName: 'Demo Test',
        stuccanPhone: '+91 00000 99999',
        confirmShared: true,
      },
    });
    assert.equal(sharedRes.status, 201);
    createdId = sharedRes.json.department.id;
    assert.equal(sharedRes.json.department.is_shared_room, true);

    const afterShare = await req('/admin/help-desk', { cookie: adminCookie });
    const andAfter = afterShare.json.departments.find((d) => d.code === 'AnD');
    assert.equal(andAfter.is_shared_room, true);
    console.log('[PASS] Confirm sharing succeeds and marks both departments is_shared_room=true');

    // Clear room on temp dept -> AnD automatically reverts to is_shared_room=false
    const cleared = await req(`/admin/help-desk/${createdId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { gBlockRoom: '' },
    });
    assert.equal(cleared.status, 200);
    const afterClear = await req('/admin/help-desk', { cookie: adminCookie });
    assert.equal(afterClear.json.departments.find((d) => d.code === 'AnD').is_shared_room, false);
    console.log('[PASS] Clearing shared room resets remaining occupant is_shared_room=false');

    console.log('\nALL HELP DESK PERMISSION & SHARING TESTS PASSED.');
  } finally {
    if (createdId && adminCookie) {
      await req(`/admin/help-desk/${createdId}`, { method: 'DELETE', cookie: adminCookie });
    }
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
