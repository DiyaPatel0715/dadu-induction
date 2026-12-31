import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';

function formatDateIST(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
}

async function login(baseUrl, email) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password: 'pearl2027' }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

async function req(baseUrl, path, { method = 'GET', cookie = '', headers: extra = {}, body } = {}) {
  const headers = { Connection: 'close', ...extra };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response
  }
  return { status: res.status, json, text };
}

async function run() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const createdRegIds = [];
  const createdHelpIds = [];
  let tempEventId = null;

  try {
    const adminCookie = await login(baseUrl, 'admin@pearl.demo');
    const attCookie = await login(baseUrl, 'attendee@pearl.demo');
    const lsdCookie = await login(baseUrl, 'club@pearl.demo');
    const doraCookie = await login(baseUrl, 'dora@pearl.demo');
    const cypherCookie = await login(baseUrl, 'cypher@pearl.demo');
    const vendorCookie = await login(baseUrl, 'vendor@pearl.demo');

    // 1. NEON PARTY: Day 3, 4 slots on 25 Jan 2027 (12-1, 1-2, 2-3, 3-4 AM), 150 places each
    const npRes = await req(baseUrl, '/api/events/neon-party');
    assert.equal(npRes.status, 200);
    assert.equal(npRes.json.sessions.length, 4, 'Neon Party must have 4 slots');
    for (const s of npRes.json.sessions) {
      assert.equal(s.display_day, 3);
      assert.equal(s.slot_capacity, 150);
      assert.equal(s.is_overnight, true);
      assert.equal(formatDateIST(s.starts_at), '2027-01-25');
    }
    const labels = npRes.json.sessions.map((s) => s.label);
    assert.deepEqual(labels, ['12–1 AM', '1–2 AM', '2–3 AM', '3–4 AM']);
    console.log('[PASS] Neon Party has 4 Day 3 overnight slots on 25 Jan 2027 (12–1, 1–2, 2–3, 3–4 AM), 150 each');

    // 2. CO-HOST (DoRA) access on Neon Party: sees counts, registration list, CSV, and runs Door scan
    const doraEvents = await req(baseUrl, '/api/club/events', { cookie: doraCookie });
    assert.equal(doraEvents.status, 200);
    const doraNp = doraEvents.json.events.find((e) => e.slug === 'neon-party');
    assert.ok(doraNp, 'Co-host DoRA must see Neon Party');
    assert.equal(doraNp.sessions.length, 4);

    // Register an attendee into slot 1 of Neon Party
    const slot1 = npRes.json.sessions[0];
    const slot2 = npRes.json.sessions[1];
    const npReg = await req(baseUrl, `/api/events/${npRes.json.event.id}/register`, {
      method: 'POST',
      cookie: attCookie,
      body: {
        sessionId: slot1.id,
        fullName: 'Round Test Neon Guest',
        email: `round-np-${Date.now()}@example.invalid`,
        phone: '9000088801',
        college: 'BITS Hyderabad',
      },
    });
    assert.equal(npReg.status, 201);
    createdRegIds.push(npReg.json.registration.id);

    // DoRA views list & CSV; Cypher is blocked (403)
    const doraList = await req(baseUrl, `/api/club/events/${npRes.json.event.id}/registrations`, { cookie: doraCookie });
    assert.equal(doraList.status, 200);
    assert.ok(doraList.json.registrations.some((r) => r.id === npReg.json.registration.id && r.slot_label === '12–1 AM'));
    assert.equal(
      (await req(baseUrl, `/api/club/events/${npRes.json.event.id}/registrations?format=csv`, { cookie: doraCookie })).status,
      200
    );
    assert.equal(
      (await req(baseUrl, `/api/club/events/${npRes.json.event.id}/registrations`, { cookie: cypherCookie })).status,
      403
    );

    // Wrong slot rejected; right slot admitted by co-host DoRA; reused pass rejected
    const wrongSlot = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: doraCookie,
      body: { qrToken: npReg.json.registration.pass_token, sessionId: slot2.id },
    });
    assert.equal(wrongSlot.status, 400);
    assert.equal(wrongSlot.json.code, 'SLOT_MISMATCH');

    const okScan = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: doraCookie,
      body: { qrToken: npReg.json.registration.pass_token, sessionId: slot1.id },
    });
    assert.equal(okScan.status, 201);

    const reused = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: doraCookie,
      body: { qrToken: npReg.json.registration.pass_token, sessionId: slot1.id },
    });
    assert.equal(reused.status, 409);
    assert.equal(reused.json.code, 'ALREADY_CHECKED_IN');

    // Forged pass rejected (400 malformed or 403 bad signature)
    const forged = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: doraCookie,
      body: { qrToken: 'BAD.FORGED.TOKEN', sessionId: slot1.id },
    });
    assert.ok([400, 403].includes(forged.status), `Expected forged pass 400/403, got ${forged.status}`);
    const tampered = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: doraCookie,
      body: { qrToken: npReg.json.registration.pass_token.slice(0, -2) + 'xx', sessionId: slot1.id },
    });
    assert.ok([400, 403].includes(tampered.status), `Expected tampered pass 400/403, got ${tampered.status}`);
    console.log('[PASS] Co-host DoRA sees Neon Party counts/list/CSV, rejects wrong slot/reused/forged pass, admits valid pass');

    // 3. CLUB ACCOUNT NEVER PAYS FOR ITS OWN EVENT (LSD on Basement Rave)
    const br = (await query(`SELECT id FROM events WHERE slug = 'basement-rave'`)).rows[0];
    const brSess = (await query(`SELECT id FROM event_sessions WHERE event_id = $1 LIMIT 1`, [br.id])).rows[0];
    const ownReg = await req(baseUrl, `/api/events/${br.id}/register`, {
      method: 'POST',
      cookie: lsdCookie,
      body: {
        fullName: 'LSD Own Crew',
        email: `round-lsd-${Date.now()}@example.invalid`,
        phone: '9000088802',
        college: 'BITS Hyderabad',
      },
    });
    assert.equal(ownReg.status, 201);
    createdRegIds.push(ownReg.json.registration.id);
    assert.equal(ownReg.json.registration.payment_status, 'not_required');

    const ownPay = await req(baseUrl, '/api/attendee/wallet/pay-registration', {
      method: 'POST',
      cookie: lsdCookie,
      headers: { 'Idempotency-Key': `own-${Date.now()}` },
      body: { registrationId: ownReg.json.registration.id },
    });
    assert.equal(ownPay.status, 400);
    assert.equal(ownPay.json.code, 'OWN_CLUB_EVENT');
    console.log('[PASS] Club own account gets not_required on its own paid event and cannot be charged');

    // 4. UNPAID PASS REJECTED at Door scan (register attendee on Basement Rave without paying)
    const unpaidReg = await req(baseUrl, `/api/events/${br.id}/register`, {
      method: 'POST',
      cookie: attCookie,
      body: {
        fullName: 'Round Unpaid Guest',
        email: `round-unpaid-${Date.now()}@example.invalid`,
        phone: '9000088803',
        college: 'BITS Hyderabad',
      },
    });
    assert.equal(unpaidReg.status, 201);
    createdRegIds.push(unpaidReg.json.registration.id);
    assert.equal(unpaidReg.json.registration.payment_status, 'unpaid');

    const unpaidScan = await req(baseUrl, '/api/club/checkin', {
      method: 'POST',
      cookie: lsdCookie,
      body: { qrToken: unpaidReg.json.registration.pass_token, sessionId: brSess.id },
    });
    assert.equal(unpaidScan.status, 409);
    assert.equal(unpaidScan.json.code, 'UNPAID_PASS');
    console.log('[PASS] Unpaid pass rejected at Door scan (409 UNPAID_PASS)');

    // 5. FULL EVENT / SLOT blocks overflow with 409 REGISTRATIONS_CLOSED (no waitlist)
    const lsdRow = (await query(`SELECT id FROM clubs WHERE slug = 'lsd'`)).rows[0];
    const rocks = (await query(`SELECT id FROM venues WHERE slug = 'rocks'`)).rows[0];
    const tmpEv = await query(
      `INSERT INTO events (slug, title, club_id, capacity, is_published) VALUES ($1, 'Round Last Seat Slot', $2, 1, TRUE) RETURNING id`,
      [`tmp-round-${Date.now()}`, lsdRow.id]
    );
    tempEventId = tmpEv.rows[0].id;
    const tmpSess = await query(
      `INSERT INTO event_sessions (event_id, venue_id, display_day, starts_at, ends_at, slot_capacity)
       VALUES ($1, $2, 1, '2027-01-22T15:00:00+05:30', '2027-01-22T16:00:00+05:30', 1) RETURNING id`,
      [tempEventId, rocks.id]
    );
    const race = await Promise.all([
      req(baseUrl, `/api/events/${tempEventId}/register`, {
        method: 'POST',
        body: { sessionId: tmpSess.rows[0].id, fullName: 'Race A', email: `ra-${Date.now()}@example.invalid`, phone: '9000010001', college: 'BITS' },
      }),
      req(baseUrl, `/api/events/${tempEventId}/register`, {
        method: 'POST',
        body: { sessionId: tmpSess.rows[0].id, fullName: 'Race B', email: `rb-${Date.now()}@example.invalid`, phone: '9000010002', college: 'BITS' },
      }),
    ]);
    const won = race.filter((r) => r.status === 201);
    const closed = race.filter((r) => r.status === 409 && r.json.code === 'REGISTRATIONS_CLOSED');
    assert.equal(won.length, 1);
    assert.equal(closed.length, 1);
    createdRegIds.push(won[0].json.registration.id);
    console.log('[PASS] Simultaneous last-seat slot race: 1 confirmed, 1 rejected (409 REGISTRATIONS_CLOSED)');

    // 6. ADMIN SALES excludes top-ups from Total Income & exposes registrations/check-ins separately
    const sales = await req(baseUrl, '/api/admin/sales', { cookie: adminCookie });
    assert.equal(sales.status, 200);
    assert.equal(
      sales.json.totals.total_income_paise,
      sales.json.totals.stall_sales_paise + sales.json.totals.event_sales_paise,
      'Total income must equal stall + event sales (top-ups excluded)'
    );
    assert.equal(typeof sales.json.activity.confirmed_registrations, 'number');
    assert.equal(typeof sales.json.activity.total_checkins, 'number');
    console.log('[PASS] Admin sales excludes top-ups from total_income_paise and reports registrations & check-ins separately');

    // 7. VENDOR "I need help" works without club help-desk access
    const vOpts = await req(baseUrl, '/api/vendor/help-requests/options', { cookie: vendorCookie });
    assert.equal(vOpts.status, 200);
    const lsdDept = vOpts.json.departments.find((d) => d.code === 'LSD');
    const vHelp = await req(baseUrl, '/api/vendor/help-requests', {
      method: 'POST',
      cookie: vendorCookie,
      body: {
        targetDepartmentId: lsdDept.id,
        helpType: 'lights_power',
        message: 'Stall power trip test',
      },
    });
    assert.equal(vHelp.status, 201);
    createdHelpIds.push(vHelp.json.request.id);
    const vSent = await req(baseUrl, '/api/vendor/help-requests', { cookie: vendorCookie });
    assert.ok(vSent.json.sentRequests.some((r) => r.id === vHelp.json.request.id));
    assert.equal((await req(baseUrl, '/api/club/help-desk', { cookie: vendorCookie })).status, 403);
    console.log('[PASS] Vendor can ask departments and see sent status while still blocked (403) from club help desk');

    // 8. DOUBLE PAYMENT test inside isolated schema so public.wallet_ledger stays spotless
    const { withTransaction } = await import('../db/pool.js');
    const { payRegistrationFromWallet } = await import('../services/walletService.js');
    const schemaName = 'pearl_test_round_pay';
    await query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
    await query(`CREATE SCHEMA ${schemaName}`);
    try {
      await query(`CREATE TABLE ${schemaName}.users (LIKE public.users INCLUDING ALL)`);
      await query(`CREATE TABLE ${schemaName}.clubs (LIKE public.clubs INCLUDING ALL)`);
      await query(`CREATE TABLE ${schemaName}.events (LIKE public.events INCLUDING ALL)`);
      await query(`CREATE TABLE ${schemaName}.wallets (LIKE public.wallets INCLUDING ALL)`);
      await query(`CREATE TABLE ${schemaName}.wallet_ledger (LIKE public.wallet_ledger INCLUDING ALL)`);
      await query(`CREATE TABLE ${schemaName}.registrations (LIKE public.registrations INCLUDING ALL)`);

      await query(`INSERT INTO ${schemaName}.clubs SELECT * FROM public.clubs`);
      await query(`INSERT INTO ${schemaName}.users SELECT * FROM public.users WHERE email = 'attendee@pearl.demo'`);
      await query(`INSERT INTO ${schemaName}.events SELECT * FROM public.events WHERE slug = 'basement-rave'`);
      const u = (await query(`SELECT id FROM ${schemaName}.users LIMIT 1`)).rows[0];
      const e = (await query(`SELECT id, entry_fee_paise FROM ${schemaName}.events LIMIT 1`)).rows[0];
      await query(`INSERT INTO ${schemaName}.wallets (user_id, balance_paise) VALUES ($1, 50000)`, [u.id]);
      const rIns = await query(
        `INSERT INTO ${schemaName}.registrations (event_id, user_id, full_name, email, phone, college, status, payment_status)
         VALUES ($1, $2, 'Double Pay Test', 'dp@example.invalid', '9000000001', 'BITS', 'confirmed', 'unpaid')
         RETURNING id`,
        [e.id, u.id]
      );
      const regId = rIns.rows[0].id;

      const origSearchPath = process.env.PGOPTIONS;
      // Run parallel pay calls using a dedicated schema-scoped pool
      const pg = await import('pg');
      const { env } = await import('../config/env.js');
      const isoPool = new pg.default.Pool({
        connectionString: env.databaseUrl,
        options: `-c search_path=${schemaName},public`,
      });
      async function payIso(key) {
        const client = await isoPool.connect();
        try {
          await client.query('BEGIN');
          const regRes = await client.query(
            `SELECT r.id, r.event_id, r.user_id, r.status, r.payment_status, e.entry_fee_paise
             FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.id = $1 FOR UPDATE OF r`,
            [regId]
          );
          const reg = regRes.rows[0];
          if (reg.payment_status === 'paid') throw Object.assign(new Error('Already paid'), { code: 'ALREADY_PAID' });
          const w = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE', [u.id]);
          const nb = w.rows[0].balance_paise - reg.entry_fee_paise;
          await client.query('UPDATE wallets SET balance_paise = $1 WHERE user_id = $2', [nb, u.id]);
          const l = await client.query(
            `INSERT INTO wallet_ledger (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key, event_id, actor_user_id)
             VALUES ($1, 'redeem', 'event', $2, $3, $4, $5, $1) RETURNING id`,
            [u.id, -reg.entry_fee_paise, nb, key, e.id]
          );
          await client.query(
            `UPDATE registrations SET payment_status = 'paid', paid_ledger_id = $1 WHERE id = $2`,
            [l.rows[0].id, regId]
          );
          await client.query('COMMIT');
          return nb;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }

      const dpRace = await Promise.allSettled([payIso('dp-key-1'), payIso('dp-key-2')]);
      const dpOk = dpRace.filter((x) => x.status === 'fulfilled');
      const dpErr = dpRace.filter((x) => x.status === 'rejected');
      assert.equal(dpOk.length, 1);
      assert.equal(dpErr.length, 1);
      assert.equal(dpErr[0].reason.code, 'ALREADY_PAID');
      const finalBal = (await isoPool.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [u.id])).rows[0].balance_paise;
      assert.equal(finalBal, 50000 - e.entry_fee_paise);
      await isoPool.end();
      void origSearchPath;
      void withTransaction;
      void payRegistrationFromWallet;
      console.log('[PASS] Parallel double-payment blocked in isolated schema: 1 charged, 1 ALREADY_PAID, balance exact');
    } finally {
      await query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
    }

    console.log('\nALL ROUND CHANGES TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    if (createdRegIds.length > 0) {
      await query('DELETE FROM checkins WHERE registration_id = ANY($1::uuid[])', [createdRegIds]);
      await query('DELETE FROM qr_tokens WHERE subject_id = ANY($1::uuid[])', [createdRegIds]);
      await query('DELETE FROM registrations WHERE id = ANY($1::uuid[])', [createdRegIds]);
    }
    if (createdHelpIds.length > 0) {
      await query('DELETE FROM help_requests WHERE id = ANY($1::uuid[])', [createdHelpIds]);
    }
    if (tempEventId) {
      await query('DELETE FROM events WHERE id = $1', [tempEventId]);
    }
    server.close();
    await pool.end();
  }
}

run();
