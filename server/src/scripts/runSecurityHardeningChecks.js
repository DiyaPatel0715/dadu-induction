import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { resetActionRateLimits } from '../middleware/actionRateLimit.js';
import { resetLoginRateLimits } from '../middleware/loginRateLimit.js';
import { sanitizeMeta } from '../services/auditService.js';

function startServer() {
  const app = createApp();
  const server = http.createServer(app);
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
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data, cookie: rawCookie };
}

async function loginAs(base, email, password = 'pearl2027') {
  const r = await reqJson(`${base}/auth/login`, {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(r.status, 200, `Login failed for ${email}: ${r.status} ${JSON.stringify(r.data)}`);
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
    // 1. Unit check: sanitizeMeta never leaks secrets
    const scrubbed = sanitizeMeta({
      email: 'u@pearl.demo',
      password: 'secret-password',
      rawToken: 'qr1.abc',
      nested: { authorization: 'Bearer x', cookie: 'a=b', nonce: '123', signature: 'sig', cvv: '999', safe: 42 },
    });
    assert.deepEqual(scrubbed, { email: 'u@pearl.demo', nested: { safe: 42 } });
    ok('sanitizeMeta strips passwords, tokens, secrets, cookies, nonces, signatures, cvv');

    // 2. Demo login still works & logout invalidates session on server
    const demo = await loginAs(base, 'attendee@pearl.demo', 'pearl2027');
    const meBefore = await reqJson(`${base}/auth/me`, { cookie: demo.cookie });
    assert.equal(meBefore.status, 200);
    const lo = await reqJson(`${base}/auth/logout`, { method: 'POST', cookie: demo.cookie });
    assert.equal(lo.status, 200);
    const meAfter = await reqJson(`${base}/auth/me`, { cookie: demo.cookie });
    assert.equal(meAfter.status, 401);
    assert.equal(meAfter.data?.code, 'REVOKED_SESSION');
    ok('Logout invalidates session server-side (reused cookie -> 401 REVOKED_SESSION)');

    // 3. Password policy: 8 chars for new accounts (signup + admin create)
    const weakSignup = await reqJson(`${base}/auth/register`, {
      method: 'POST',
      body: { name: 'Weak User', email: 'weak@pearl.demo', password: 'short' },
    });
    assert.equal(weakSignup.status, 400);

    const admin = await loginAs(base, 'admin@pearl.demo', 'pearl2027');
    const weakAdminCreate = await reqJson(`${base}/admin/users`, {
      method: 'POST',
      cookie: admin.cookie,
      body: { name: 'Weak Vendor', email: 'weakv@pearl.demo', password: '123456', role: 'vendor' },
    });
    assert.equal(weakAdminCreate.status, 400);

    const strongUserEmail = 'secuser1@pearl.demo';
    const strongSignup = await reqJson(`${base}/auth/register`, {
      method: 'POST',
      body: { name: 'Strong User', email: strongUserEmail, password: 'StrongPass123' },
    });
    assert.equal(strongSignup.status, 201);
    const attendee1Cookie = strongSignup.cookie;
    ok('8-character minimum enforced on signup & admin create; demo login pearl2027 still works');

    // 4. Untrusted Origin & Referer rejected on state-changing requests
    const badOrigin = await reqJson(`${base}/auth/logout`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data?.code, 'UNTRUSTED_ORIGIN');

    const badRef = await reqJson(`${base}/auth/logout`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { Referer: 'https://evil.example/csrf.html' },
    });
    assert.equal(badRef.status, 403);
    assert.equal(badRef.data?.code, 'UNTRUSTED_ORIGIN');

    const okOrigin = await reqJson(`${base}/attendee/wallet`, {
      method: 'GET',
      cookie: attendee1Cookie,
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(okOrigin.status, 200);
    ok('Untrusted Origin & Referer blocked (403 UNTRUSTED_ORIGIN) on state-changing requests');

    // 5. Encrypted pass tokens & expiry (event pass + guest pass + invite link)
    const evRes = await query(`
      SELECT e.id, e.title, s.id AS session_id
      FROM events e
      JOIN event_sessions s ON s.event_id = e.id
      WHERE e.wallet_mode = 'free' AND e.is_team_event = FALSE
      ORDER BY e.title
      LIMIT 1
    `);
    const freeEv = evRes.rows[0];
    assert.ok(freeEv, 'Need a free solo event for pass test');

    const regRes = await reqJson(`${base}/events/${freeEv.id}/register`, {
      method: 'POST',
      cookie: attendee1Cookie,
      body: {
        fullName: 'Sec <script>alert(1)</script>',
        email: strongUserEmail,
        phone: '9999900001',
        college: "BITS' OR 1=1 --",
        sessionId: freeEv.session_id,
      },
    });
    assert.equal(regRes.status, 201, `Registration failed: ${JSON.stringify(regRes.data)}`);
    const regId = regRes.data.registration.id;
    const regPlainPass = regRes.data.registration.pass_token;
    assert.ok(regPlainPass && regPlainPass.startsWith('v1.'));

    const regDb = await query('SELECT pass_token, pass_token_enc, pass_jti, full_name, college FROM registrations WHERE id = $1', [regId]);
    assert.equal(regDb.rows[0].pass_token, null, 'Plaintext pass_token must be NULL in registrations');
    assert.ok(regDb.rows[0].pass_token_enc?.startsWith('enc1:'), 'pass_token_enc must be AES-256-GCM ciphertext');
    // Confirm SQLi & XSS stored literally without breaking DB
    assert.equal(regDb.rows[0].full_name, 'Sec <script>alert(1)</script>');
    assert.equal(regDb.rows[0].college, "BITS' OR 1=1 --");
    ok('SQLi & script-injection inputs safely parameterized; event pass encrypted at rest');

    // Expire the event pass -> door scan must return 410 PASS_EXPIRED
    await query(`UPDATE qr_tokens SET expires_at = NOW() - INTERVAL '1 hour' WHERE jti = $1`, [regDb.rows[0].pass_jti]);
    const expiredEvScan = await reqJson(`${base}/admin/checkin`, {
      method: 'POST',
      cookie: admin.cookie,
      body: { qrToken: regPlainPass, sessionId: freeEv.session_id },
    });
    assert.equal(expiredEvScan.status, 410);
    assert.equal(expiredEvScan.data?.code, 'PASS_EXPIRED');

    // Guest pass encryption + expiry + invite link expiry
    const gCreate = await reqJson(`${base}/admin/guests`, {
      method: 'POST',
      cookie: admin.cookie,
      body: {
        fullName: 'Expired Guest',
        roleLabel: 'Performer',
        email: 'expg@pearl.demo',
        assignedEventId: freeEv.id,
      },
    });
    assert.equal(gCreate.status, 201);
    const guestId = gCreate.data.guest.id;
    const guestPlainPass = gCreate.data.guest.pass_token;
    const inviteToken = gCreate.data.inviteToken;
    const gDb = await query('SELECT pass_token, pass_token_enc, pass_jti FROM guests WHERE id = $1', [guestId]);
    assert.equal(gDb.rows[0].pass_token, null, 'Plaintext pass_token must be NULL in guests');
    assert.ok(gDb.rows[0].pass_token_enc?.startsWith('enc1:'), 'guest pass_token_enc must be encrypted');

    await query(`UPDATE qr_tokens SET expires_at = NOW() - INTERVAL '1 hour' WHERE jti = $1`, [gDb.rows[0].pass_jti]);
    const expiredGuestScan = await reqJson(`${base}/admin/guests/checkin`, {
      method: 'POST',
      cookie: admin.cookie,
      body: { qrToken: guestPlainPass, sessionId: freeEv.session_id },
    });
    assert.equal(expiredGuestScan.status, 410);
    assert.equal(expiredGuestScan.data?.code, 'PASS_EXPIRED');

    await query(`UPDATE guests SET invite_expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1`, [guestId]);
    const expiredInvite = await reqJson(`${base}/guest/invite/${inviteToken}`);
    assert.equal(expiredInvite.status, 410);
    assert.equal(expiredInvite.data?.code, 'INVITE_EXPIRED');
    const expiredRsvp = await reqJson(`${base}/guest/invite/${inviteToken}/respond`, {
      method: 'POST',
      body: { status: 'accepted' },
    });
    assert.equal(expiredRsvp.status, 410);
    assert.equal(expiredRsvp.data?.code, 'INVITE_EXPIRED');
    ok('Expired event pass, expired guest pass, and expired invite link rejected (410)');

    // 6. SQLi on login does not bypass auth or crash
    const sqliLogin = await reqJson(`${base}/auth/login`, {
      method: 'POST',
      body: { email: "' OR 1=1 --", password: 'anything' },
    });
    assert.ok([400, 401].includes(sqliLogin.status));
    ok('SQL-injection login attempt rejected safely without error');

    // 7. Mock top-up state machine: FAILED (no credit) -> SUCCESS (single credit) -> replay (no double credit)
    const failKey = `sec-fail-${crypto.randomUUID()}`;
    const failTopup = await reqJson(`${base}/attendee/wallet/topup`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { 'Idempotency-Key': failKey },
      body: { amountPaise: 50000, simulateFailure: true },
    });
    assert.equal(failTopup.status, 200);
    assert.equal(failTopup.data?.intent?.status, 'FAILED');
    assert.equal(failTopup.data?.balancePaise, 0);

    const okKey = `sec-ok-${crypto.randomUUID()}`;
    const okTopup = await reqJson(`${base}/attendee/wallet/topup`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { 'Idempotency-Key': okKey },
      body: { amountPaise: 50000 },
    });
    assert.equal(okTopup.status, 201);
    assert.equal(okTopup.data?.intent?.status, 'SUCCESS');
    assert.equal(okTopup.data?.balancePaise, 50000);

    const replayTopup = await reqJson(`${base}/attendee/wallet/topup`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { 'Idempotency-Key': okKey },
      body: { amountPaise: 50000 },
    });
    assert.equal(replayTopup.status, 200);
    assert.equal(replayTopup.data?.replayed, true);
    assert.equal(replayTopup.data?.balancePaise, 50000);
    ok('Mock top-up PENDING->FAILED (₹0 credited), PENDING->SUCCESS (credited once), replay safe');

    // 8. Trigger fast redemptions (3x within 10s) & repeated failed logins & repeated failed scans
    for (let i = 0; i < 3; i += 1) {
      await reqJson(`${base}/auth/login`, {
        method: 'POST',
        body: { email: 'flagged-user@pearl.demo', password: 'wrong-password-123' },
      });
    }
    const vendor = await loginAs(base, 'vendor@pearl.demo', 'pearl2027');
    const stallRes = await query(`
      SELECT s.id AS stall_id, m.id AS item_id
      FROM stalls s
      JOIN menu_items m ON m.stall_id = s.id
      JOIN users u ON u.id = s.vendor_user_id
      WHERE u.email = 'vendor@pearl.demo' AND m.is_available = TRUE
      ORDER BY m.price_paise ASC LIMIT 1
    `);
    const { stall_id: stallId, item_id: itemId } = stallRes.rows[0];
    // 3 successful rapid redemptions
    for (let i = 0; i < 3; i += 1) {
      const qr = await reqJson(`${base}/attendee/wallet/qr`, {
        method: 'POST',
        cookie: attendee1Cookie,
        body: { maxAmountPaise: 15000, targetScope: 'stall', approved: true },
      });
      assert.equal(qr.status, 201);
      const red = await reqJson(`${base}/vendor/redeem`, {
        method: 'POST',
        cookie: vendor.cookie,
        headers: { 'Idempotency-Key': `sec-red-${i}-${crypto.randomUUID()}` },
        body: { stallId, items: [{ menuItemId: itemId, quantity: 1 }], qrToken: qr.data.qr.token },
      });
      assert.equal(red.status, 201, `Rapid redeem ${i} failed: ${JSON.stringify(red.data)}`);
    }
    // 3 failed vendor scans
    for (let i = 0; i < 3; i += 1) {
      const bad = await reqJson(`${base}/vendor/redeem`, {
        method: 'POST',
        cookie: vendor.cookie,
        headers: { 'Idempotency-Key': `sec-badred-${i}-${crypto.randomUUID()}` },
        body: { stallId, items: [{ menuItemId: itemId, quantity: 1 }], qrToken: 'qr1.forged.token.value' },
      });
      assert.ok([400, 403].includes(bad.status));
    }

    // 9. Admin audit report shows flags, blocks non-admins, and leaks zero secrets
    const nonAdminAudit = await reqJson(`${base}/admin/audit`, { cookie: attendee1Cookie });
    assert.equal(nonAdminAudit.status, 403);
    const audit = await reqJson(`${base}/admin/audit`, { cookie: admin.cookie });
    assert.equal(audit.status, 200);
    const flagTypes = new Set(audit.data.flags.map((f) => f.type));
    assert.ok(flagTypes.has('repeated_failed_logins'), 'Should flag repeated failed logins');
    assert.ok(flagTypes.has('repeated_failed_scans'), 'Should flag repeated failed scans');
    assert.ok(flagTypes.has('fast_redemptions'), 'Should flag fast redemptions');

    const dump = JSON.stringify(audit.data.logs.map((l) => l.meta));
    assert.ok(!dump.includes('pearl2027'), 'Audit logs must never contain password pearl2027');
    assert.ok(!dump.includes('StrongPass123'), 'Audit logs must never contain user password');
    assert.ok(!dump.includes('wrong-password-123'), 'Audit logs must never contain failed password');
    assert.ok(!dump.includes('v1.'), 'Audit logs must never contain raw QR tokens');
    ok('Admin audit report flags failed logins/scans/fast redemptions with zero leaked secrets');

    // 10. Append-only DB triggers block UPDATE / DELETE / TRUNCATE on audit_logs & wallet_ledger
    for (const sql of [
      "UPDATE audit_logs SET action = 'tampered'",
      'DELETE FROM audit_logs',
      'TRUNCATE audit_logs',
      'UPDATE wallet_ledger SET amount_paise = 99999',
      'DELETE FROM wallet_ledger',
      'TRUNCATE wallet_ledger',
    ]) {
      let caught = null;
      try {
        await query(sql);
      } catch (err) {
        caught = err;
      }
      assert.ok(
        ['55000', '0A000'].includes(caught?.code),
        `Expected ERRCODE 55000 (trigger) or 0A000 (FK block) for "${sql}", got ${caught?.code}`
      );
    }
    ok('DB triggers block UPDATE, DELETE, and TRUNCATE on audit_logs & wallet_ledger (ERRCODE 55000)');

    // 11. Campus-NAT-safe rate limiting (signup, topup, qrCreate, redeem)
    resetActionRateLimits();
    const attendee2 = await loginAs(base, 'attendee@pearl.demo', 'pearl2027');

    // Signup: 5 same email -> 6th 429, different email passes
    for (let i = 0; i < 5; i += 1) {
      await reqJson(`${base}/auth/register`, {
        method: 'POST',
        body: { name: 'Dup', email: 'ratelimit-same@pearl.demo', password: 'ValidPassword1' },
      });
    }
    const rlSignup6 = await reqJson(`${base}/auth/register`, {
      method: 'POST',
      body: { name: 'Dup', email: 'ratelimit-same@pearl.demo', password: 'ValidPassword1' },
    });
    assert.equal(rlSignup6.status, 429);
    const rlSignupOther = await reqJson(`${base}/auth/register`, {
      method: 'POST',
      body: { name: 'Other', email: 'ratelimit-other@pearl.demo', password: 'ValidPassword1' },
    });
    assert.equal(rlSignupOther.status, 201);

    // Top-up: 15 user1 -> 16th 429, user2 same IP still 201
    for (let i = 0; i < 15; i += 1) {
      const r = await reqJson(`${base}/attendee/wallet/topup`, {
        method: 'POST',
        cookie: attendee1Cookie,
        headers: { 'Idempotency-Key': `rl-tu-${i}-${crypto.randomUUID()}` },
        body: { amountPaise: 100, simulateFailure: true },
      });
      assert.equal(r.status, 200);
    }
    const rlTu16 = await reqJson(`${base}/attendee/wallet/topup`, {
      method: 'POST',
      cookie: attendee1Cookie,
      headers: { 'Idempotency-Key': `rl-tu-16-${crypto.randomUUID()}` },
      body: { amountPaise: 100, simulateFailure: true },
    });
    assert.equal(rlTu16.status, 429);
    const rlTuUser2 = await reqJson(`${base}/attendee/wallet/topup`, {
      method: 'POST',
      cookie: attendee2.cookie,
      headers: { 'Idempotency-Key': `rl-tu-u2-${crypto.randomUUID()}` },
      body: { amountPaise: 100, simulateFailure: true },
    });
    assert.equal(rlTuUser2.status, 200);

    // QR creation: 20 user1 -> 21st 429, user2 same IP still passes (not 429)
    for (let i = 0; i < 20; i += 1) {
      const r = await reqJson(`${base}/attendee/wallet/qr`, {
        method: 'POST',
        cookie: attendee1Cookie,
        body: { maxAmountPaise: 100, targetScope: 'stall', approved: true },
      });
      assert.equal(r.status, 201);
    }
    const rlQr21 = await reqJson(`${base}/attendee/wallet/qr`, {
      method: 'POST',
      cookie: attendee1Cookie,
      body: { maxAmountPaise: 100, targetScope: 'stall', approved: true },
    });
    assert.equal(rlQr21.status, 429);
    const rlQrUser2 = await reqJson(`${base}/attendee/wallet/qr`, {
      method: 'POST',
      cookie: attendee2.cookie,
      body: { maxAmountPaise: 100, targetScope: 'stall', approved: true },
    });
    assert.notEqual(rlQrUser2.status, 429);

    // Redeem: 60 vendor -> 61st 429, admin on same IP not 429
    for (let i = 0; i < 60; i += 1) {
      const r = await reqJson(`${base}/vendor/redeem`, {
        method: 'POST',
        cookie: vendor.cookie,
        headers: { 'Idempotency-Key': `rl-red-${i}-${crypto.randomUUID()}` },
        body: { stallId, items: [{ menuItemId: itemId, quantity: 1 }], qrToken: 'qr1.bad.token.000' },
      });
      assert.notEqual(r.status, 429);
    }
    const rlRed61 = await reqJson(`${base}/vendor/redeem`, {
      method: 'POST',
      cookie: vendor.cookie,
      headers: { 'Idempotency-Key': `rl-red-61-${crypto.randomUUID()}` },
      body: { stallId, items: [{ menuItemId: itemId, quantity: 1 }], qrToken: 'qr1.bad.token.000' },
    });
    assert.equal(rlRed61.status, 429);
    const rlRedAdmin = await reqJson(`${base}/vendor/redeem`, {
      method: 'POST',
      cookie: admin.cookie,
      headers: { 'Idempotency-Key': `rl-red-adm-${crypto.randomUUID()}` },
      body: { stallId, items: [{ menuItemId: itemId, quantity: 1 }], qrToken: 'qr1.bad.token.000' },
    });
    assert.notEqual(rlRedAdmin.status, 429);
    ok('Campus-NAT-safe rate limits block abusive user/email (429) without blocking peers on same IP');

    console.log(`\nSecurity hardening checks: ${passed} passed, 0 failed.`);
  } finally {
    await new Promise((r) => server.close(r));
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[sec-checks] FAILED:', err);
  process.exit(1);
});
