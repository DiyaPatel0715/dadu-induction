import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import { env } from '../config/env.js';
// Importing pool registers the global PostgreSQL DATE type parser (OID 1082 -> string).
import { pool, query } from '../db/pool.js';
import { parseAndVerifyQrToken } from '../services/qrService.js';

function sign(payload) {
  return crypto.createHmac('sha256', env.qrSigningSecret).update(payload).digest('hex');
}

// 1. Offline cryptographic QR verification tests (no DB required)
function runQrUnitTests() {
  const jti = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const nonce = crypto.randomBytes(16).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60;
  const payload = `v1.${jti}.wallet_pay.${userId}.25000.${exp}.${nonce}`;
  const validToken = `${payload}.${sign(payload)}`;

  const parsed = parseAndVerifyQrToken(validToken, 'wallet_pay');
  assert.equal(parsed.jti, jti);
  assert.equal(parsed.userId, userId);
  assert.equal(parsed.maxAmountPaise, 25000);

  // Tampered amount must fail signature check
  const tamperedAmount = `v1.${jti}.wallet_pay.${userId}.100.${exp}.${nonce}.${sign(payload)}`;
  assert.throws(
    () => parseAndVerifyQrToken(tamperedAmount, 'wallet_pay'),
    (err) => err.code === 'INVALID_QR_SIGNATURE'
  );

  // Wrong purpose must fail
  assert.throws(
    () => parseAndVerifyQrToken(validToken, 'event_pass'),
    (err) => err.code === 'WRONG_QR_PURPOSE'
  );

  // Malformed token must fail
  assert.throws(
    () => parseAndVerifyQrToken('not-a-valid-token', 'wallet_pay'),
    (err) => err.code === 'MALFORMED_QR'
  );

  console.log('[PASS] QR HMAC sign/verify/tamper/purpose unit tests');
}

// 2. Regression test: DATE columns must stay plain YYYY-MM-DD strings (no IST->UTC shift)
function runDateParserRegressionTest() {
  const dateParser = pg.types.getTypeParser(pg.types.builtins.DATE);
  for (const raw of ['2027-01-22', '2027-01-23', '2027-01-24']) {
    const parsed = dateParser(raw);
    assert.equal(typeof parsed, 'string', 'DATE must parse as string, not JS Date');
    assert.equal(parsed, raw);
    assert.equal(JSON.parse(JSON.stringify({ d: parsed })).d, raw);
  }
  console.log('[PASS] pg DATE type parser regression test (YYYY-MM-DD preserved across timezones)');
}

// 3. Live API RBAC tests (run with server already running: node src/scripts/testStage1.js --live)
async function runLiveApiTests() {
  const base = process.env.API_URL || `http://localhost:${env.port}/api`;

  async function req(path, { method = 'GET', body, cookie } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        // Closing keep-alive sockets avoids Windows libuv handle-closing races on exit.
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

  // Health & fest dates (plain YYYY-MM-DD strings — no timezone shift)
  const health = await req('/health');
  assert.equal(health.status, 200);
  const fest = await req('/fest');
  assert.equal(fest.status, 200);
  assert.equal(typeof fest.json.fest.day1_date, 'string');
  assert.match(fest.json.fest.day1_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(fest.json.fest.day1_date, '2027-01-22');
  assert.equal(fest.json.fest.day2_date, '2027-01-23');
  assert.equal(fest.json.fest.day3_date, '2027-01-24');
  console.log('[PASS] /health and /fest (2027-01-22..2027-01-24 plain YYYY-MM-DD)');

  // Unauthenticated access denied
  for (const path of ['/auth/me', '/attendee/me', '/club/me', '/vendor/me', '/admin/me']) {
    const r = await req(path);
    assert.equal(r.status, 401, `Expected 401 for ${path}`);
  }
  console.log('[PASS] Unauthenticated protected routes return 401');

  // Login attendee & check RBAC
  const att = await req('/auth/login', {
    method: 'POST',
    body: { email: 'attendee@pearl.demo', password: 'pearl2027' },
  });
  assert.equal(att.status, 200);
  assert.equal(att.json.user.role, 'attendee');
  assert.equal((await req('/attendee/me', { cookie: att.cookie })).status, 200);
  assert.equal((await req('/club/me', { cookie: att.cookie })).status, 403);
  assert.equal((await req('/vendor/me', { cookie: att.cookie })).status, 403);
  assert.equal((await req('/admin/me', { cookie: att.cookie })).status, 403);
  console.log('[PASS] Attendee RBAC enforced (200 own, 403 club/vendor/admin)');

  // Login club & check RBAC
  const club = await req('/auth/login', {
    method: 'POST',
    body: { email: 'club@pearl.demo', password: 'pearl2027' },
  });
  assert.equal(club.status, 200);
  assert.equal((await req('/club/me', { cookie: club.cookie })).status, 200);
  assert.equal((await req('/vendor/me', { cookie: club.cookie })).status, 403);
  assert.equal((await req('/admin/me', { cookie: club.cookie })).status, 403);
  console.log('[PASS] Club RBAC enforced');

  // Login vendor & check RBAC
  const vendor = await req('/auth/login', {
    method: 'POST',
    body: { email: 'vendor@pearl.demo', password: 'pearl2027' },
  });
  assert.equal(vendor.status, 200);
  assert.equal((await req('/vendor/me', { cookie: vendor.cookie })).status, 200);
  assert.equal((await req('/club/me', { cookie: vendor.cookie })).status, 403);
  assert.equal((await req('/admin/me', { cookie: vendor.cookie })).status, 403);
  console.log('[PASS] Vendor RBAC enforced');

  // Login admin & check full access
  const admin = await req('/auth/login', {
    method: 'POST',
    body: { email: 'admin@pearl.demo', password: 'pearl2027' },
  });
  assert.equal(admin.status, 200);
  for (const path of ['/attendee/me', '/club/me', '/vendor/me', '/admin/me', '/admin/users']) {
    assert.equal((await req(path, { cookie: admin.cookie })).status, 200);
  }
  console.log('[PASS] Admin full access verified');

  // Public signup ignores attempted role escalation (and cleans up the test account)
  const testEmail = `smoke-${Date.now()}@example.invalid`;
  try {
    const signup = await req('/auth/register', {
      method: 'POST',
      body: {
        name: 'Smoke Test Attendee',
        email: testEmail,
        password: 'password123',
        role: 'admin', // intentionally malicious
      },
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.json.user.role, 'attendee');
    console.log('[PASS] Public signup forces role=attendee even if role=admin is sent');
  } finally {
    await query('DELETE FROM users WHERE email = $1', [testEmail]);
  }
}

async function main() {
  runQrUnitTests();
  runDateParserRegressionTest();
  if (process.argv.includes('--live')) {
    try {
      await runLiveApiTests();
    } finally {
      await pool.end();
    }
  }
}

// Use process.exitCode (never process.exit()) so Windows libuv handles drain cleanly.
main().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
