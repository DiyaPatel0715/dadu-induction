import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/auth.js';

/**
 * HMAC-SHA256 QR token signing & verification + AES-256-GCM at-rest encryption for pass tokens.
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

function passEncryptionKey() {
  return crypto.createHash('sha256').update(`pearl-pass-enc:${env.qrSigningSecret}`).digest();
}

/** Encrypts a pass token with AES-256-GCM so plaintext usable tokens are never stored in Postgres. */
export function encryptPassToken(rawToken) {
  if (!rawToken) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', passEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(rawToken), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc1:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

/** Decrypts an AES-256-GCM encrypted pass token for authenticated owner display only. */
export function decryptPassToken(enc) {
  if (!enc || typeof enc !== 'string' || !enc.startsWith('enc1:')) return null;
  try {
    const [, ivHex, tagHex, dataHex] = enc.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      passEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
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

/**
 * Issues a signed pass QR (event_pass or guest_pass) with an explicit expiry
 * (session/event end time). Returns `encryptedToken` for at-rest storage.
 */
export async function issuePassQr(client, { purpose, userId = null, subjectId, expiresAt = null }) {
  if (!['event_pass', 'guest_pass'].includes(purpose)) {
    throw new HttpError(400, 'Invalid pass QR purpose.', 'INVALID_QR_PURPOSE');
  }
  const jti = crypto.randomUUID();
  const nonce = crypto.randomBytes(16).toString('base64url');
  const expIso = expiresAt ? new Date(expiresAt).toISOString() : null;
  const expUnix = expIso ? Math.floor(new Date(expIso).getTime() / 1000) : 0;
  const payloadStr = `v1.${jti}.${purpose}.${userId || 'guest'}.${subjectId}.${expUnix}.${nonce}`;
  const signature = signPayload(payloadStr);

  await client.query(
    `INSERT INTO qr_tokens (jti, purpose, user_id, subject_id, expires_at, nonce_hash, signature)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [jti, purpose, userId, subjectId, expIso, hashNonce(nonce), signature]
  );

  const token = `${payloadStr}.${signature}`;
  return {
    token,
    encryptedToken: encryptPassToken(token),
    jti,
    signature,
    expiresAt: expIso,
  };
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
    expUnix: Number(field6) || null,
    nonceHash: hashNonce(nonce),
    signature: providedSig,
  };
}
