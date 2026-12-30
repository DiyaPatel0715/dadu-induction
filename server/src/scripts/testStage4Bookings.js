import assert from 'node:assert/strict';
import { env } from '../config/env.js';
import { pool, query } from '../db/pool.js';
import {
  bookRoomByAdmin,
  createRoom,
  decideBooking,
  deleteRoomIfUnused,
  requestBooking,
  updateRoom,
} from '../services/bookingService.js';

const PREFIX = '[TEST-S4]';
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, cookie: setCookie };
}

async function cleanup() {
  await query(`DELETE FROM audit_logs WHERE entity_type = 'room_booking' AND meta->>'purpose' LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM room_bookings WHERE purpose LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM venues WHERE name LIKE $1`, [`${PREFIX}%`]);
}

async function run() {
  await cleanup();

  const adminRes = await query(`SELECT id FROM users WHERE email = 'admin@pearl.demo' LIMIT 1`);
  const clubRes = await query(`SELECT id, club_id FROM users WHERE email = 'club@pearl.demo' LIMIT 1`);
  const audiRes = await query(`SELECT id, capacity FROM venues WHERE slug = 'audi' LIMIT 1`);
  const dBlockParentRes = await query(`SELECT id FROM venues WHERE slug = 'd-block' LIMIT 1`);

  const adminId = adminRes.rows[0].id;
  const clubUser = clubRes.rows[0];
  const audi = audiRes.rows[0];
  const dBlockParent = dBlockParentRes.rows[0];

  const dayA = '2027-01-26';
  const dayB = '2027-01-27';

  try {
    // 1. Non-bookable parent D Block
    await assert.rejects(
      () =>
        requestBooking({
          venueId: dBlockParent.id,
          requestedBy: clubUser.id,
          clubId: clubUser.club_id,
          purpose: `${PREFIX} Parent D Block`,
          startsAt: `${dayA}T10:00:00+05:30`,
          endsAt: `${dayA}T12:00:00+05:30`,
          headcount: 20,
          requirements: '',
        }),
      (err) => err.code === 'VENUE_NOT_BOOKABLE'
    );
    console.log('[PASS] Non-bookable parent D Block rejected (VENUE_NOT_BOOKABLE)');

    // 2. Headcount above capacity
    await assert.rejects(
      () =>
        requestBooking({
          venueId: audi.id,
          requestedBy: clubUser.id,
          clubId: clubUser.club_id,
          purpose: `${PREFIX} Over capacity`,
          startsAt: `${dayA}T10:00:00+05:30`,
          endsAt: `${dayA}T12:00:00+05:30`,
          headcount: audi.capacity + 1,
          requirements: '',
        }),
      (err) => err.code === 'HEADCOUNT_EXCEEDS_CAPACITY'
    );
    console.log(`[PASS] Headcount ${audi.capacity + 1} > capacity ${audi.capacity} rejected (HEADCOUNT_EXCEEDS_CAPACITY)`);

    // 3. End before start
    await assert.rejects(
      () =>
        requestBooking({
          venueId: audi.id,
          requestedBy: clubUser.id,
          clubId: clubUser.club_id,
          purpose: `${PREFIX} Backwards time`,
          startsAt: `${dayA}T14:00:00+05:30`,
          endsAt: `${dayA}T12:00:00+05:30`,
          headcount: 50,
          requirements: '',
        }),
      (err) => err.code === 'INVALID_TIME_RANGE'
    );
    console.log('[PASS] End time before start time rejected (INVALID_TIME_RANGE)');

    // 4. Past-dated request
    await assert.rejects(
      () =>
        requestBooking({
          venueId: audi.id,
          requestedBy: clubUser.id,
          clubId: clubUser.club_id,
          purpose: `${PREFIX} Past date`,
          startsAt: '2026-12-01T10:00:00+05:30',
          endsAt: '2026-12-01T12:00:00+05:30',
          headcount: 50,
          requirements: '',
        }),
      (err) => err.code === 'PAST_DATE_BOOKING'
    );
    console.log('[PASS] Past-dated request rejected (PAST_DATE_BOOKING)');

    // 5. Reject requires reason
    const { booking: rejTarget } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Reject test`,
      startsAt: `${dayA}T06:00:00+05:30`,
      endsAt: `${dayA}T07:00:00+05:30`,
      headcount: 25,
      requirements: '2 mics',
    });
    await assert.rejects(
      () => decideBooking({ bookingId: rejTarget.id, decision: 'rejected', reviewNote: '', adminUserId: adminId }),
      (err) => err.code === 'REASON_REQUIRED'
    );
    const rejected = await decideBooking({
      bookingId: rejTarget.id,
      decision: 'rejected',
      reviewNote: 'Early morning maintenance',
      adminUserId: adminId,
    });
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.review_note, 'Early morning maintenance');
    console.log('[PASS] Reject requires reason and stores review_note');

    // 6. Simultaneous overlapping approvals
    const { booking: ovA } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Concurrent A`,
      startsAt: `${dayA}T10:00:00+05:30`,
      endsAt: `${dayA}T12:00:00+05:30`,
      headcount: 100,
      requirements: 'Stage lights',
    });
    const { booking: ovB } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Concurrent B`,
      startsAt: `${dayA}T11:00:00+05:30`,
      endsAt: `${dayA}T13:00:00+05:30`,
      headcount: 100,
      requirements: 'Sound system',
    });
    const raceResults = await Promise.allSettled([
      decideBooking({ bookingId: ovA.id, decision: 'approved', reviewNote: 'Race A', adminUserId: adminId }),
      decideBooking({ bookingId: ovB.id, decision: 'approved', reviewNote: 'Race B', adminUserId: adminId }),
    ]);
    const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
    const failed = raceResults.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].reason.code, 'BOOKING_CONFLICT');
    console.log(`[PASS] Simultaneous overlapping approvals: 1 won, 1 rejected (${failed[0].reason.message})`);

    // 7. Back-to-back handoff
    const winner = fulfilled[0].value;
    const { booking: b2b } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Back-to-back`,
      startsAt: winner.ends_at,
      endsAt: new Date(new Date(winner.ends_at).getTime() + 2 * 3600_000).toISOString(),
      headcount: 80,
      requirements: 'Quick changeover',
    });
    const b2bApproved = await decideBooking({
      bookingId: b2b.id,
      decision: 'approved',
      reviewNote: 'OK',
      adminUserId: adminId,
    });
    assert.equal(b2bApproved.status, 'approved');
    console.log('[PASS] Back-to-back booking approved cleanly');

    // 8. Cross-midnight booking
    const { booking: cm } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Cross-midnight`,
      startsAt: `${dayA}T22:00:00+05:30`,
      endsAt: `${dayB}T02:00:00+05:30`,
      headcount: 150,
      requirements: '',
    });
    assert.equal((await decideBooking({ bookingId: cm.id, decision: 'approved', adminUserId: adminId })).status, 'approved');

    const { booking: cmOverlap } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Midnight overlap`,
      startsAt: `${dayB}T01:00:00+05:30`,
      endsAt: `${dayB}T03:00:00+05:30`,
      headcount: 60,
      requirements: '',
    });
    await assert.rejects(
      () => decideBooking({ bookingId: cmOverlap.id, decision: 'approved', adminUserId: adminId }),
      (err) => err.code === 'BOOKING_CONFLICT'
    );
    const { booking: cmAfter } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Midnight handoff`,
      startsAt: `${dayB}T02:00:00+05:30`,
      endsAt: `${dayB}T04:00:00+05:30`,
      headcount: 60,
      requirements: '',
    });
    assert.equal((await decideBooking({ bookingId: cmAfter.id, decision: 'approved', adminUserId: adminId })).status, 'approved');
    console.log('[PASS] Cross-midnight [22:00–02:00) blocked [01:00–03:00) and allowed [02:00–04:00)');

    // 9. Admin direct "Book a room" approves immediately, still blocks clashes & capacity
    const { booking: direct } = await bookRoomByAdmin({
      venueId: audi.id,
      adminUserId: adminId,
      purpose: `${PREFIX} Admin Direct`,
      startsAt: `${dayB}T10:00:00+05:30`,
      endsAt: `${dayB}T12:00:00+05:30`,
      headcount: 100,
    });
    assert.equal(direct.status, 'approved');
    await assert.rejects(
      () => bookRoomByAdmin({
        venueId: audi.id,
        adminUserId: adminId,
        purpose: `${PREFIX} Admin Direct Clash`,
        startsAt: `${dayB}T11:00:00+05:30`,
        endsAt: `${dayB}T13:00:00+05:30`,
        headcount: 50,
      }),
      (err) => err.code === 'BOOKING_CONFLICT'
    );
    await assert.rejects(
      () => bookRoomByAdmin({
        venueId: audi.id,
        adminUserId: adminId,
        purpose: `${PREFIX} Admin Direct Cap`,
        startsAt: `${dayB}T14:00:00+05:30`,
        endsAt: `${dayB}T16:00:00+05:30`,
        headcount: audi.capacity + 10,
      }),
      (err) => err.code === 'HEADCOUNT_EXCEEDS_CAPACITY'
    );
    console.log('[PASS] Admin direct booking approves immediately and blocks clash & over-capacity');

    // 10. Manage rooms: add room with no map spot, edit name/capacity, deactivate, refuse delete in use
    const createdRoom = await createRoom({ name: `${PREFIX} Room`, capacity: 30, svgGroupId: null });
    assert.equal(createdRoom.svg_group_id, null);
    const updatedRoom = await updateRoom({ id: createdRoom.id, name: `${PREFIX} Room Renamed`, capacity: 45 });
    assert.equal(updatedRoom.name, `${PREFIX} Room Renamed`);
    assert.equal(updatedRoom.capacity, 45);

    const { booking: roomBk } = await bookRoomByAdmin({
      venueId: createdRoom.id,
      adminUserId: adminId,
      purpose: `${PREFIX} On New Room`,
      startsAt: `${dayB}T16:00:00+05:30`,
      endsAt: `${dayB}T17:00:00+05:30`,
      headcount: 20,
    });
    assert.equal(roomBk.status, 'approved');

    await assert.rejects(
      () => deleteRoomIfUnused(createdRoom.id),
      (err) => err.code === 'ROOM_IN_USE'
    );
    await updateRoom({ id: createdRoom.id, isActive: false });
    await assert.rejects(
      () => bookRoomByAdmin({
        venueId: createdRoom.id,
        adminUserId: adminId,
        purpose: `${PREFIX} On Inactive Room`,
        startsAt: `${dayB}T18:00:00+05:30`,
        endsAt: `${dayB}T19:00:00+05:30`,
        headcount: 10,
      }),
      (err) => err.code === 'ROOM_INACTIVE'
    );
    console.log('[PASS] Manage rooms: no-map room, edit, refuse delete when in use, deactivate blocks bookings');

    // 11. HTTP permission tests: club CANNOT book directly or manage rooms
    const clubLogin = await apiReq('/auth/login', {
      method: 'POST',
      body: { email: 'club@pearl.demo', password: 'pearl2027' },
    });
    assert.equal(clubLogin.status, 200);
    const cc = clubLogin.cookie;

    assert.equal(
      (await apiReq('/admin/bookings', {
        method: 'POST',
        cookie: cc,
        body: {
          venueId: audi.id,
          purpose: `${PREFIX} Club Escalate`,
          startsAt: `${dayB}T20:00:00+05:30`,
          endsAt: `${dayB}T21:00:00+05:30`,
          headcount: 10,
        },
      })).status,
      403
    );
    const forcedReq = await apiReq('/club/bookings', {
      method: 'POST',
      cookie: cc,
      body: {
        venueId: audi.id,
        purpose: `${PREFIX} Club Pending Only`,
        startsAt: `${dayB}T20:00:00+05:30`,
        endsAt: `${dayB}T21:00:00+05:30`,
        headcount: 10,
        status: 'approved', // ignored by server
      },
    });
    assert.equal(forcedReq.status, 201);
    assert.equal(forcedReq.json.booking.status, 'pending');

    assert.equal((await apiReq('/admin/rooms', { cookie: cc })).status, 403);
    assert.equal(
      (await apiReq('/admin/rooms', { method: 'POST', cookie: cc, body: { name: 'Bad', capacity: 10 } })).status,
      403
    );
    assert.equal(
      (await apiReq(`/admin/rooms/${audi.id}`, { method: 'PATCH', cookie: cc, body: { capacity: 999 } })).status,
      403
    );
    assert.equal((await apiReq(`/admin/rooms/${audi.id}`, { method: 'DELETE', cookie: cc })).status, 403);
    console.log('[PASS] Club blocked (403) from direct booking & managing rooms; club requests always start pending');

    console.log('\nALL STAGE 4 BOOKING & ROOM MANAGEMENT TESTS PASSED.');
  } finally {
    await cleanup();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
