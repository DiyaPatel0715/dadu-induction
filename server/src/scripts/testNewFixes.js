import assert from 'node:assert/strict';
import http from 'node:http';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { pool, query } from '../db/pool.js';
import { resetLoginRateLimits } from '../middleware/loginRateLimit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..', '..');

async function login(baseUrl, email, password = 'pearl2027') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password }),
  });
  const setCookie = res.headers.getSetCookie?.() || [res.headers.get('set-cookie')].filter(Boolean);
  return { status: res.status, cookie: setCookie.map((c) => c.split(';')[0]).join('; ') };
}

async function req(baseUrl, p, { method = 'GET', cookie = '', headers: extra = {}, body } = {}) {
  const headers = { Connection: 'close', ...extra };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json };
}

async function runPublicTests() {
  resetLoginRateLimits();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let helpReqId1 = null;
  let helpReqId2 = null;

  try {
    // 1. Campus-NAT-safe login rate limiter
    for (let i = 0; i < 5; i += 1) {
      const r = await login(baseUrl, 'attendee@pearl.demo', 'wrong-password');
      assert.equal(r.status, 401);
    }
    const blocked = await login(baseUrl, 'attendee@pearl.demo', 'pearl2027');
    assert.equal(blocked.status, 429, 'Expected 429 after 5 failed attempts on same (IP, email)');

    // Different user behind the SAME IP MUST NOT be blocked!
    const otherOk = await login(baseUrl, 'club@pearl.demo', 'pearl2027');
    assert.equal(otherOk.status, 200, 'Different account behind same IP must still log in!');
    resetLoginRateLimits();
    console.log('[PASS] Login rate limit blocks abusive (IP, email) at 429 without blocking other campus users');

    // 2. "I need help" routing + privacy + RBAC
    const attLogin = await login(baseUrl, 'attendee@pearl.demo');
    const clubLogin = await login(baseUrl, 'club@pearl.demo');
    const opts = await req(baseUrl, '/api/help-requests/options');
    assert.equal(opts.status, 200);
    assert.ok(opts.json.venues.length > 0 && opts.json.categories.length > 0);

    const hr1 = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      cookie: attLogin.cookie,
      body: {
        venueId: opts.json.venues[0].id,
        problemCategory: 'av_sound',
        description: 'Mic feedback test',
      },
    });
    assert.equal(hr1.status, 201, hr1.text);
    helpReqId1 = hr1.json.request.id;
    assert.equal(hr1.json.routedTo.code, 'LSD');
    assert.ok(!JSON.stringify(hr1.json).includes('phone'), 'Must not expose private StuCCAN phone to attendee');

    const hr2 = await req(baseUrl, '/api/help-requests', {
      method: 'POST',
      cookie: attLogin.cookie,
      body: {
        venueId: opts.json.venues[0].id,
        problemCategory: 'crowd_safety',
        description: 'Queue check test',
      },
    });
    assert.equal(hr2.status, 201);
    helpReqId2 = hr2.json.request.id;
    assert.equal(hr2.json.routedTo.code, 'Controlz');

    // Attendee blocked from reading/resolving Help Desk queue
    assert.equal((await req(baseUrl, '/api/club/help-requests', { cookie: attLogin.cookie })).status, 403);
    assert.equal((await req(baseUrl, '/api/admin/help-requests', { cookie: attLogin.cookie })).status, 403);

    // Club sees incoming requests & marks one resolved
    const clubList = await req(baseUrl, '/api/club/help-requests', { cookie: clubLogin.cookie });
    assert.equal(clubList.status, 200);
    assert.ok(clubList.json.requests.some((r) => r.id === helpReqId1));

    const resolved = await req(baseUrl, `/api/club/help-requests/${helpReqId1}/status`, {
      method: 'PATCH',
      cookie: clubLogin.cookie,
      body: { status: 'resolved' },
    });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.json.request.status, 'resolved');
    console.log('[PASS] "I need help" routes av_sound->LSD, crowd_safety->Controlz, hides phones & enforces RBAC');
  } finally {
    if (helpReqId1) await query('DELETE FROM help_requests WHERE id = $1', [helpReqId1]);
    if (helpReqId2) await query('DELETE FROM help_requests WHERE id = $1', [helpReqId2]);
    server.close();
  }
}

async function runPaidRegistrationIsolatedTest() {
  const schema = 'pearl_test_pay';
  const beforeCnt = (await query('SELECT COUNT(*)::int AS c FROM wallet_ledger')).rows[0].c;
  const u = new URL(env.databaseUrl);
  u.searchParams.set('options', `-c search_path=${schema},public`);
  const isoUrl = u.toString();

  await query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await query(`CREATE SCHEMA ${schema}`);

  try {
    execSync('node src/db/migrate.js', { cwd: serverRoot, env: { ...process.env, DATABASE_URL: isoUrl }, stdio: 'pipe' });
    execSync('node src/db/seed.js', { cwd: serverRoot, env: { ...process.env, DATABASE_URL: isoUrl }, stdio: 'pipe' });

    const script = `
      import assert from 'node:assert/strict';
      import http from 'node:http';
      import { createApp } from './src/app.js';
      import { pool, query } from './src/db/pool.js';

      async function login(b, email) {
        const r = await fetch(b + '/api/auth/login', {
          method: 'POST', headers: {'Content-Type':'application/json', Connection:'close'},
          body: JSON.stringify({ email, password: 'pearl2027' })
        });
        return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
      }
      async function call(b, p, { method='GET', cookie='', headers={}, body } = {}) {
        const h = { Connection:'close', ...headers };
        if (cookie) h.Cookie = cookie;
        if (body !== undefined) h['Content-Type'] = 'application/json';
        const r = await fetch(b + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
        return { status: r.status, json: await r.json().catch(() => ({})) };
      }

      const app = createApp();
      const srv = http.createServer(app);
      await new Promise(r => srv.listen(0, '127.0.0.1', r));
      const base = 'http://127.0.0.1:' + srv.address().port;
      try {
        const att = await login(base, 'attendee@pearl.demo');
        const club = await login(base, 'club@pearl.demo');
        const paidEv = (await query("SELECT id, entry_fee_paise FROM events WHERE slug = 'basement-rave'")).rows[0];
        const freeEv = (await query("SELECT id FROM events WHERE wallet_mode = 'free' LIMIT 1")).rows[0];

        // Free event registration -> not_required
        const fr = await call(base, '/api/events/' + freeEv.id + '/register', {
          method:'POST', cookie:att, body:{ fullName:'Demo Att', email:'attendee@pearl.demo', phone:'9000000001', college:'BITS' }
        });
        assert.equal(fr.status, 201);
        assert.equal(fr.json.registration.payment_status, 'not_required');

        // Paid event registration -> unpaid
        const pr = await call(base, '/api/events/' + paidEv.id + '/register', {
          method:'POST', cookie:att, body:{ fullName:'Demo Att', email:'attendee@pearl.demo', phone:'9000000001', college:'BITS' }
        });
        assert.equal(pr.status, 201);
        assert.equal(pr.json.registration.payment_status, 'unpaid');
        const regId = pr.json.registration.id;

        // Attendee issues QR for ₹100 event entry
        const qr1 = await call(base, '/api/attendee/wallet/qr', {
          method:'POST', cookie:att, body:{ maxAmountPaise: paidEv.entry_fee_paise, targetScope:'event', approved:true }
        });
        assert.equal(qr1.status, 201);

        // Club redeems linked to registrationId -> paid!
        const pay1 = await call(base, '/api/club/redeem', {
          method:'POST', cookie:club, headers:{'Idempotency-Key':'pay-reg-1'},
          body:{ eventId: paidEv.id, registrationId: regId, quantity: 1, qrToken: qr1.json.qr.token }
        });
        assert.equal(pay1.status, 201);
        assert.equal(pay1.json.paymentStatus, 'paid');

        // Second QR attempt on SAME registration -> 409 ALREADY_PAID (never charged twice!)
        const qr2 = await call(base, '/api/attendee/wallet/qr', {
          method:'POST', cookie:att, body:{ maxAmountPaise: paidEv.entry_fee_paise, targetScope:'event', approved:true }
        });
        const pay2 = await call(base, '/api/club/redeem', {
          method:'POST', cookie:club, headers:{'Idempotency-Key':'pay-reg-2'},
          body:{ eventId: paidEv.id, registrationId: regId, quantity: 1, qrToken: qr2.json.qr.token }
        });
        assert.equal(pay2.status, 409);
        assert.equal(pay2.json.code, 'ALREADY_PAID');

        // Both attendee & club see Paid
        const attList = await call(base, '/api/attendee/registrations', { cookie:att });
        assert.equal(attList.json.registrations.find(x => x.id === regId).payment_status, 'paid');
        const clubList = await call(base, '/api/club/events/' + paidEv.id + '/registrations', { cookie:club });
        assert.equal(clubList.json.registrations.find(x => x.id === regId).payment_status, 'paid');

        const w = await call(base, '/api/attendee/wallet', { cookie:att });
        assert.equal(w.json.balancePaise, 50000 - paidEv.entry_fee_paise);

        console.log('[PASS] Paid event registration: unpaid -> paid via wallet QR; double-charge blocked (409 ALREADY_PAID)');
        console.log('[PASS] Both attendee and club see Paid status; wallet charged exactly once');
      } finally {
        srv.close();
        await pool.end();
      }
    `;
    const out = execSync('node --input-type=module', {
      cwd: serverRoot,
      env: { ...process.env, DATABASE_URL: isoUrl },
      input: script,
      encoding: 'utf8',
    });
    process.stdout.write(out);
  } finally {
    await query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    const afterCnt = (await query('SELECT COUNT(*)::int AS c FROM wallet_ledger')).rows[0].c;
    assert.equal(afterCnt, beforeCnt, 'Demo public.wallet_ledger must remain untouched!');
  }
}

try {
  await runPublicTests();
  await runPaidRegistrationIsolatedTest();
  console.log('\nALL NEW FIXES TESTS PASSED.');
} catch (err) {
  console.error('[FAIL]', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
