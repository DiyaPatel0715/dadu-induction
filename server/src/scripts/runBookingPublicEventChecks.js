import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { resetActionRateLimits } from '../middleware/actionRateLimit.js';
import { resetLoginRateLimits } from '../middleware/loginRateLimit.js';

function startServer() {
  const server = http.createServer(createApp());
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}/api` });
    });
  });
}

async function reqJson(url, { method = 'GET', body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (cookie) finalHeaders.Cookie = cookie;
  const res = await fetch(url, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const rawCookie = setCookie.length > 0 ? setCookie[0].split(';')[0] : null;
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: rawCookie };
}

async function loginAs(base, email, password = 'pearl2027') {
  const r = await reqJson(`${base}/auth/login`, { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `Login failed for ${email}: ${r.status}`);
  return { cookie: r.cookie, user: r.data.user };
}

async function main() {
  resetActionRateLimits();
  resetLoginRateLimits();
  const { server, base } = await startServer();
  let passed = 0;
  const ok = (msg) => {
    passed += 1;
    console.log(`  PASS ${msg}`);
  };

  try {
    const admin = await loginAs(base, 'admin@pearl.demo');
    const club = await loginAs(base, 'club@pearl.demo'); // LSD
    const otherClub = await loginAs(base, 'dora@pearl.demo'); // DoRA
    const attendee = await loginAs(base, 'attendee@pearl.demo'); // ₹500 seeded wallet

    const venueRes = await query(`SELECT id, capacity, svg_group_id FROM venues WHERE slug = 'ltc-lobby' LIMIT 1`);
    const venue = venueRes.rows[0];
    assert.ok(venue, 'Need LTC Lobby venue');

    // 1. Validation checks: fee > 5000, non-int fee, capacity > room max, missing title/team size
    const badFee = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Bad Fee',
        startsAt: '2027-01-22T10:00:00+05:30',
        endsAt: '2027-01-22T11:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: 'Overpriced',
        eventFeeRupees: 5001,
      },
    });
    assert.equal(badFee.status, 400);

    const floatFee = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Float Fee',
        startsAt: '2027-01-22T10:00:00+05:30',
        endsAt: '2027-01-22T11:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: 'Float Show',
        eventFeeRupees: 99.5,
      },
    });
    assert.equal(floatFee.status, 400);

    const overCap = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Over Cap',
        startsAt: '2027-01-22T10:00:00+05:30',
        endsAt: '2027-01-22T11:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: 'Huge Show',
        eventFeeRupees: 0,
        eventCapacity: venue.capacity + 1,
      },
    });
    assert.equal(overCap.status, 400);
    assert.equal(overCap.data?.code, 'CAPACITY_EXCEEDS_ROOM');

    const noTitle = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'No Title Show',
        startsAt: '2027-01-22T10:00:00+05:30',
        endsAt: '2027-01-22T11:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: '',
      },
    });
    assert.equal(noTitle.status, 400);

    const noTeamSize = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'No Team Size',
        startsAt: '2027-01-22T10:00:00+05:30',
        endsAt: '2027-01-22T11:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: 'Team Jam',
        eventIsTeam: true,
      },
    });
    assert.equal(noTeamSize.status, 400);
    ok('Validates fee (0..5000 integer), capacity <= room, required title, and team size');

    // 2. Free public event (fee 0): hidden until approved -> default poster -> schedule/map/register -> not_required
    const freeReq = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Free Jam Session',
        startsAt: '2027-01-22T14:00:00+05:30',
        endsAt: '2027-01-22T15:30:00+05:30',
        headcount: 30,
        isPublicEvent: true,
        eventTitle: 'Sunrise Acoustic Jam',
        eventDescription: 'Bring an instrument and jam!',
        eventFeeRupees: 0,
        eventCapacity: 25,
        eventIsTeam: true,
        eventMaxTeamSize: 3,
      },
    });
    assert.equal(freeReq.status, 201);
    const freeBookingId = freeReq.data.booking.id;

    // Not public before approval
    const schedBefore = await reqJson(`${base}/schedule?day=1`);
    assert.ok(!schedBefore.data.sessions.some((s) => s.title === 'Sunrise Acoustic Jam'));
    const evBefore = await reqJson(`${base}/events`);
    assert.ok(!evBefore.data.events.some((e) => e.title === 'Sunrise Acoustic Jam'));

    // Admin sees event details including fee before deciding
    const adminList = await reqJson(`${base}/admin/bookings`, { cookie: admin.cookie });
    const pendingFree = adminList.data.bookings.find((b) => b.id === freeBookingId);
    assert.equal(pendingFree.is_public_event, true);
    assert.equal(pendingFree.event_title, 'Sunrise Acoustic Jam');
    assert.equal(pendingFree.event_fee_paise, 0);
    assert.equal(pendingFree.event_capacity, 25);
    assert.equal(pendingFree.event_is_team, true);
    assert.equal(pendingFree.event_max_team_size, 3);

    // Club cannot approve own booking
    const clubApprove = await reqJson(`${base}/admin/bookings/${freeBookingId}/decision`, {
      method: 'PATCH',
      cookie: club.cookie,
      body: { decision: 'approved' },
    });
    assert.equal(clubApprove.status, 403);

    // Admin approves -> event + session created atomically
    const freeApp = await reqJson(`${base}/admin/bookings/${freeBookingId}/decision`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { decision: 'approved' },
    });
    assert.equal(freeApp.status, 200);
    assert.ok(freeApp.data.booking.published_event_id);
    const freeEventSlug = freeApp.data.booking.published_event_slug;
    const freeEventId = freeApp.data.booking.published_event_id;

    // Appears on schedule, events, and map with default poster
    const schedAfter = await reqJson(`${base}/schedule?day=1`);
    assert.ok(schedAfter.data.sessions.some((s) => s.event_id === freeEventId));
    const mapAfter = await reqJson(`${base}/venues/${venue.svg_group_id}/events`);
    assert.ok(mapAfter.data.sessions.some((s) => s.event_id === freeEventId));
    const evDetail = await reqJson(`${base}/events/${freeEventSlug}`);
    assert.equal(evDetail.data.event.poster_url, '/posters/default-disco.svg');
    assert.equal(evDetail.data.event.wallet_mode, 'free');
    assert.equal(evDetail.data.event.entry_fee_paise, 0);

    // Attendee registers -> payment_status 'not_required' (no unpaid status, no payment step)
    const freeReg = await reqJson(`${base}/events/${freeEventId}/register`, {
      method: 'POST',
      cookie: attendee.cookie,
      body: {
        fullName: 'Free Att',
        email: 'attendee@pearl.demo',
        phone: '9999911111',
        college: 'BITS Pilani Hyderabad',
        teamName: 'Trio',
        teamMembers: ['A', 'B'],
      },
    });
    assert.equal(freeReg.status, 201);
    assert.equal(freeReg.data.registration.payment_status, 'not_required');
    ok('Free public event: hidden before approval, published on approval with default poster, appears in schedule/map, free registration');

    // 3. Rejected public event never shows publicly
    const rejReq = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Rejected Rave',
        startsAt: '2027-01-22T16:00:00+05:30',
        endsAt: '2027-01-22T17:00:00+05:30',
        headcount: 20,
        isPublicEvent: true,
        eventTitle: 'Ghost Event Never Live',
        eventFeeRupees: 250,
      },
    });
    assert.equal(rejReq.status, 201);
    const rejDec = await reqJson(`${base}/admin/bookings/${rejReq.data.booking.id}/decision`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { decision: 'rejected', reviewNote: 'Slot reserved for setup' },
    });
    assert.equal(rejDec.status, 200);
    assert.equal(rejDec.data.booking.published_event_id, null);
    const evsAfterRej = await reqJson(`${base}/events`);
    assert.ok(!evsAfterRej.data.events.some((e) => e.title === 'Ghost Event Never Live'));
    ok('Rejected public event creates no event row and never appears publicly');

    // 4. Paid public event (₹150), fee authority, admin-approved fee change, cancel + once-only refund
    const paidReq = await reqJson(`${base}/club/bookings`, {
      method: 'POST',
      cookie: club.cookie,
      body: {
        venueId: venue.id,
        purpose: 'Paid Synth Workshop',
        startsAt: '2027-01-23T15:00:00+05:30',
        endsAt: '2027-01-23T17:00:00+05:30',
        headcount: 30,
        isPublicEvent: true,
        eventTitle: 'Modular Synth Lab',
        eventDescription: 'Hands-on analog synths.',
        eventFeeRupees: 150,
        eventCapacity: 30,
      },
    });
    assert.equal(paidReq.status, 201);
    const paidBookingId = paidReq.data.booking.id;

    const paidApp = await reqJson(`${base}/admin/bookings/${paidBookingId}/decision`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { decision: 'approved' },
    });
    assert.equal(paidApp.status, 200);
    const paidEventId = paidApp.data.booking.published_event_id;
    assert.ok(paidEventId);

    // Attendee registers (sending spoofed fee=0 in body must be ignored!)
    const paidReg = await reqJson(`${base}/events/${paidEventId}/register`, {
      method: 'POST',
      cookie: attendee.cookie,
      body: {
        fullName: 'Paid Att',
        email: 'attendee@pearl.demo',
        phone: '9999911111',
        college: 'BITS Pilani Hyderabad',
        entryFeePaise: 0,
        amountPaise: 0,
      },
    });
    assert.equal(paidReg.status, 201);
    assert.equal(paidReg.data.registration.payment_status, 'unpaid');
    const paidRegId = paidReg.data.registration.id;

    const balBeforeRes = await reqJson(`${base}/attendee/wallet`, { cookie: attendee.cookie });
    const balBefore = balBeforeRes.data.balancePaise;

    // Pay ₹150 from wallet (server reads DB fee)
    const payRes = await reqJson(`${base}/attendee/wallet/pay-registration`, {
      method: 'POST',
      cookie: attendee.cookie,
      headers: { 'Idempotency-Key': `bpe-pay-${crypto.randomUUID()}` },
      body: { registrationId: paidRegId, amountPaise: 100 },
    });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.totalPaise, 15000);
    assert.equal(payRes.data.balancePaise, balBefore - 15000);

    // Fee change permissions & approval (does NOT alter past payments!)
    const crossClubFee = await reqJson(`${base}/club/events/${paidEventId}/fee-change-request`, {
      method: 'POST',
      cookie: otherClub.cookie,
      body: { newFeeRupees: 300 },
    });
    assert.equal(crossClubFee.status, 403);

    const feeReq = await reqJson(`${base}/club/events/${paidEventId}/fee-change-request`, {
      method: 'POST',
      cookie: club.cookie,
      body: { newFeeRupees: 300, note: 'Extra patch cables' },
    });
    assert.equal(feeReq.status, 202);
    assert.equal(feeReq.data.event.entry_fee_paise, 15000, 'Fee must NOT change before admin approves');
    assert.equal(feeReq.data.event.pending_fee_paise, 30000);

    const clubSelfApprove = await reqJson(`${base}/admin/events/${paidEventId}/fee-change-decision`, {
      method: 'PATCH',
      cookie: club.cookie,
      body: { decision: 'approved' },
    });
    assert.equal(clubSelfApprove.status, 403);

    const feeApp = await reqJson(`${base}/admin/events/${paidEventId}/fee-change-decision`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { decision: 'approved' },
    });
    assert.equal(feeApp.status, 200);
    assert.equal(feeApp.data.event.entry_fee_paise, 30000);

    // Verify past attendee payment stayed ₹150!
    const pastRegCheck = await query('SELECT fee_paid_paise, payment_status FROM registrations WHERE id = $1', [paidRegId]);
    assert.equal(pastRegCheck.rows[0].fee_paid_paise, 15000);
    assert.equal(pastRegCheck.rows[0].payment_status, 'paid');
    ok('Server enforces DB fee, fee change needs admin approval, and past payments stay unchanged');

    // Club cannot cancel an approved booking
    const clubCancel = await reqJson(`${base}/club/bookings/${paidBookingId}/cancel`, {
      method: 'PATCH',
      cookie: club.cookie,
      body: {},
    });
    assert.equal(clubCancel.status, 409);

    // Admin cancels booking -> unpublishes event, stops new registrations, refunds ₹150 ONCE via ledger
    const cancelRes = await reqJson(`${base}/admin/bookings/${paidBookingId}/cancel`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { reason: 'Speaker unavailable' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.refundedCount, 1);
    assert.equal(cancelRes.data.refundedTotalPaise, 15000);

    // Event hidden from public schedule/events
    const evsAfterCancel = await reqJson(`${base}/events`);
    assert.ok(!evsAfterCancel.data.events.some((e) => e.id === paidEventId));
    const schedAfterCancel = await reqJson(`${base}/schedule?day=2`);
    assert.ok(!schedAfterCancel.data.sessions.some((s) => s.event_id === paidEventId));

    // New registration blocked
    const lateReg = await reqJson(`${base}/events/${paidEventId}/register`, {
      method: 'POST',
      body: {
        fullName: 'Late Comer',
        email: 'late@pearl.demo',
        phone: '9999922222',
        college: 'BITS',
      },
    });
    assert.equal(lateReg.status, 409);
    assert.equal(lateReg.data?.code, 'EVENT_CANCELLED');

    // Refunded exact ₹150 (NOT new ₹300!) & registration marked refunded/cancelled
    const balAfterRes = await reqJson(`${base}/attendee/wallet`, { cookie: attendee.cookie });
    assert.equal(balAfterRes.data.balancePaise, balBefore);
    const refLedger = await query(
      `SELECT entry_type, target_type, amount_paise FROM wallet_ledger WHERE event_id = $1 AND entry_type = 'refund'`,
      [paidEventId]
    );
    assert.equal(refLedger.rowCount, 1);
    assert.equal(refLedger.rows[0].amount_paise, 15000);

    const regAfterRefund = await query('SELECT status, payment_status FROM registrations WHERE id = $1', [paidRegId]);
    assert.equal(regAfterRefund.rows[0].status, 'cancelled');
    assert.equal(regAfterRefund.rows[0].payment_status, 'refunded');

    // Calling cancel again is rejected and never double-refunds
    const cancelAgain = await reqJson(`${base}/admin/bookings/${paidBookingId}/cancel`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: {},
    });
    assert.equal(cancelAgain.status, 409);
    const balFinalRes = await reqJson(`${base}/attendee/wallet`, { cookie: attendee.cookie });
    assert.equal(balFinalRes.data.balancePaise, balBefore);
    ok('Cancel unpublishes event, blocks new registrations, and refunds paid attendee exact ₹150 once via ledger');

    console.log(`\nBooking public events checks: ${passed} passed, 0 failed.`);
  } finally {
    await new Promise((r) => server.close(r));
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[bpe-checks] FAILED:', err);
  process.exit(1);
});
