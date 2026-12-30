import assert from 'node:assert/strict';
import { pool, query } from '../db/pool.js';
import { decideBooking, requestBooking } from '../services/bookingService.js';

const PREFIX = '[TEST-S4]';

async function cleanup() {
  await query(`DELETE FROM audit_logs WHERE entity_type = 'room_booking' AND meta->>'purpose' LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM room_bookings WHERE purpose LIKE $1`, [`${PREFIX}%`]);
}

async function run() {
  await cleanup();

  const adminRes = await query(`SELECT id FROM users WHERE email = 'admin@pearl.demo' LIMIT 1`);
  const clubRes = await query(`SELECT id, club_id FROM users WHERE email = 'club@pearl.demo' LIMIT 1`);
  const audiRes = await query(`SELECT id, capacity FROM venues WHERE slug = 'audi' LIMIT 1`);
  const dBlockParentRes = await query(`SELECT id FROM venues WHERE slug = 'd-block' LIMIT 1`);

  assert.ok(adminRes.rows[0], 'admin@pearl.demo not seeded');
  assert.ok(clubRes.rows[0], 'club@pearl.demo not seeded');
  assert.ok(audiRes.rows[0], 'venue audi not seeded');
  assert.ok(dBlockParentRes.rows[0], 'venue d-block not seeded');

  const adminId = adminRes.rows[0].id;
  const clubUser = clubRes.rows[0];
  const audi = audiRes.rows[0];
  const dBlockParent = dBlockParentRes.rows[0];

  // Use clean open dates right after the seeded fest window (26–27 Jan 2027)
  const dayA = '2027-01-26';
  const dayB = '2027-01-27';

  try {
    // 1. Non-bookable parent D Block must be rejected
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

    // 2. Headcount above room capacity must be rejected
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

    // 3. End before start must be rejected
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

    // 4. Past-dated request (before today & outside demo fest window) must be rejected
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

    // 5. Reject without reason fails; reject with reason succeeds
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

    // 6. SIMULTANEOUS overlapping approvals -> exactly 1 approved, 1 rejected with 409 BOOKING_CONFLICT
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
    console.log('--- Simultaneous overlapping approval results ---');
    raceResults.forEach((r, idx) => {
      if (r.status === 'fulfilled') {
        console.log(`  Approval ${idx === 0 ? 'A' : 'B'}: FULFILLED -> status=${r.value.status} (${r.value.purpose})`);
      } else {
        console.log(`  Approval ${idx === 0 ? 'A' : 'B'}: REJECTED  -> HTTP ${r.reason.status} ${r.reason.code}: ${r.reason.message}`);
      }
    });
    assert.equal(fulfilled.length, 1, 'Expected exactly 1 concurrent approval to win');
    assert.equal(failed.length, 1, 'Expected exactly 1 concurrent approval to fail');
    assert.equal(failed[0].reason.code, 'BOOKING_CONFLICT');
    console.log('[PASS] Simultaneous overlapping approvals: 1 won, 1 blocked by Postgres EXCLUDE (409)');

    // 7. Back-to-back booking right at the winning booking's end time must SUCCEED
    const winner = fulfilled[0].value;
    const b2bStart = winner.ends_at;
    const b2bEnd = new Date(new Date(winner.ends_at).getTime() + 2 * 3600_000).toISOString();
    const { booking: b2b } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Back-to-back`,
      startsAt: b2bStart,
      endsAt: b2bEnd,
      headcount: 80,
      requirements: 'Quick changeover',
    });
    const b2bApproved = await decideBooking({
      bookingId: b2b.id,
      decision: 'approved',
      reviewNote: 'Back-to-back OK',
      adminUserId: adminId,
    });
    assert.equal(b2bApproved.status, 'approved');
    console.log(`[PASS] Back-to-back booking approved cleanly (${winner.ends_at.toISOString()} handoff)`);

    // 8. Cross-midnight booking: [22:00 D+0, 02:00 D+1) blocks [01:00, 03:00), allows [02:00, 04:00)
    const { booking: cm } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Cross-midnight`,
      startsAt: `${dayA}T22:00:00+05:30`,
      endsAt: `${dayB}T02:00:00+05:30`,
      headcount: 150,
      requirements: 'Overnight crew',
    });
    const cmApproved = await decideBooking({
      bookingId: cm.id,
      decision: 'approved',
      reviewNote: 'Overnight OK',
      adminUserId: adminId,
    });
    assert.equal(cmApproved.status, 'approved');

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
      () => decideBooking({ bookingId: cmOverlap.id, decision: 'approved', reviewNote: 'Should fail', adminUserId: adminId }),
      (err) => err.code === 'BOOKING_CONFLICT'
    );

    const { booking: cmAfter } = await requestBooking({
      venueId: audi.id,
      requestedBy: clubUser.id,
      clubId: clubUser.club_id,
      purpose: `${PREFIX} Midnight back-to-back`,
      startsAt: `${dayB}T02:00:00+05:30`,
      endsAt: `${dayB}T04:00:00+05:30`,
      headcount: 60,
      requirements: '',
    });
    const cmAfterApproved = await decideBooking({
      bookingId: cmAfter.id,
      decision: 'approved',
      reviewNote: 'After midnight handoff OK',
      adminUserId: adminId,
    });
    assert.equal(cmAfterApproved.status, 'approved');
    console.log('[PASS] Cross-midnight [22:00–02:00) blocked [01:00–03:00) overlap and allowed [02:00–04:00) handoff');

    console.log('\nALL STAGE 4 BOOKING TESTS PASSED.');
  } finally {
    await cleanup();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
