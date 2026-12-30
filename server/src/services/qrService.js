import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/auth.js';

/**
 * HMAC-SHA256 QR token signing & verification.
 * Wire format: v1.<jti>.<purpose>.<userId>.<maxPaise|0>.<expUnix>.<nonce>.<sigHex>
 */
function signPayload(payloadStr) {
  return crypto
    .createHmac('sha256', env.qrSigningSecret)
    .update(payloadStr)
    .digest('hex');
}

function hashNonce(nonce) {
  return crypto.createHash('sha256').update(nonce).digest('hex');
}

/** Issues a signed short-lived single-use wallet payment QR with buyer-approved ceiling. */
export async function issueWalletPaymentQr(client, { userId, maxAmountPaise, targetScope = 'any' }) {
  if (!Number.isInteger(maxAmountPaise) || maxAmountPaise <= 0) {
    throw new HttpError(400, 'Approved max amount must be a positive integer (paise).', 'INVALID_MAX_AMOUNT');
  }

  const jti = crypto.randomUUID();
  const nonce = crypto.randomBytes(16).toString('base64url');
  const expiresAt = new Date(Date.now() + env.qrTtlSeconds * 1000);
  const expUnix = Math.floor(expiresAt.getTime() / 1000);
  const payloadStr = `v1.${jti}.wallet_pay.${userId}.${maxAmountPaise}.${expUnix}.${nonce}`;
  const signature = signPayload(payloadStr);

  await client.query(
    `INSERT INTO qr_tokens
       (jti, purpose, user_id, max_amount_paise, approved_by_user_at, target_scope, expires_at, nonce_hash, signature)
     VALUES ($1, 'wallet_pay', $2, $3, NOW(), $4, $5, $6, $7)`,
    [jti, userId, maxAmountPaise, targetScope, expiresAt.toISOString(), hashNonce(nonce), signature]
  );

  return {
    token: `${payloadStr}.${signature}`,
    jti,
    maxAmountPaise,
    targetScope,
    expiresAt: expiresAt.toISOString(),
    ttlSeconds: env.qrTtlSeconds,
  };
}

/** Issues a signed pass QR (event_pass or guest_pass). Valid across sessions unless revoked. */
export async function issuePassQr(client, { purpose, userId = null, subjectId }) {
  if (!['event_pass', 'guest_pass'].includes(purpose)) {
    throw new HttpError(400, 'Invalid pass QR purpose.', 'INVALID_QR_PURPOSE');
  }
  const jti = crypto.randomUUID();
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payloadStr = `v1.${jti}.${purpose}.${userId || 'guest'}.${subjectId}.0.${nonce}`;
  const signature = signPayload(payloadStr);

  await client.query(
    `INSERT INTO qr_tokens (jti, purpose, user_id, subject_id, nonce_hash, signature)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [jti, purpose, userId, subjectId, hashNonce(nonce), signature]
  );

  return { token: `${payloadStr}.${signature}`, jti, signature };
}

/**
 * Parses and cryptographically verifies a QR token BEFORE hitting row locks.
 * Uses crypto.timingSafeEqual to prevent signature timing leaks.
 */
export function parseAndVerifyQrToken(rawToken, expectedPurpose) {
  if (typeof rawToken !== 'string') {
    throw new HttpError(400, 'Please enter a valid payment code.', 'MALFORMED_QR');
  }
  const parts = rawToken.trim().split('.');
  if (parts.length !== 8 || parts[0] !== 'v1') {
    throw new HttpError(400, 'That payment code looks incomplete or invalid.', 'MALFORMED_QR');
  }

  const [version, jti, purpose, userIdOrGuest, field5, field6, nonce, providedSig] = parts;
  if (expectedPurpose && purpose !== expectedPurpose) {
    throw new HttpError(403, 'That code cannot be used for this payment.', 'WRONG_QR_PURPOSE');
  }

  const payloadStr = [version, jti, purpose, userIdOrGuest, field5, field6, nonce].join('.');
  const expectedSig = signPayload(payloadStr);

  const a = Buffer.from(providedSig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(403, 'This payment code is not valid.', 'INVALID_QR_SIGNATURE');
  }

  return {
    jti,
    purpose,
    userId: userIdOrGuest === 'guest' ? null : userIdOrGuest,
    maxAmountPaise: purpose === 'wallet_pay' ? Number(field5) : null,
    subjectId: purpose === 'wallet_pay' ? null : field5,
    expUnix: purpose === 'wallet_pay' ? Number(field6) : null,
    nonceHash: hashNonce(nonce),
    signature: providedSig,
  };
}
