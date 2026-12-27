import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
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

// 2. Live API RBAC tests (run with server already running: node src/scripts/testStage1.js --live)
async function runLiveApiTests() {
  const base = process.env.API_URL || `http://localhost:${env.port}/api`;

  async function req(path, { method = 'GET', body, cookie } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie')?.split(';')[0] || null;
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json, cookie: setCookie };
  }

  // Health & fest dates
  const health = await req('/health');
  assert.equal(health.status, 200);
  const fest = await req('/fest');
  assert.equal(fest.json.fest.day1_date.slice(0, 10), '2027-01-22');
  console.log('[PASS] /health and /fest (22–24 Jan 2027)');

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

  // Public signup ignores attempted role escalation
  const testEmail = `smoke-${Date.now()}@example.invalid`;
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
}

runQrUnitTests();
if (process.argv.includes('--live')) {
  runLiveApiTests().catch((err) => {
    console.error('[FAIL]', err);
    process.exit(1);
  });
}
