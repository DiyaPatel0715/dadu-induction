/**
 * Campus-NAT-safe rate limiters for sign-up, top-up, QR creation, and redemption.
 * - Authenticated wallet/redemption actions key by userId (never IP), so hundreds of
 *   students sharing campus Wi-Fi never block each other.
 * - Public sign-up keys per (IP, email) plus a high per-IP flood safety valve.
 */
const buckets = new Map();

function prune(key, windowMs, now) {
  const arr = buckets.get(key);
  if (!arr) return [];
  const kept = arr.filter((t) => now - t < windowMs);
  if (kept.length === 0) buckets.delete(key);
  else buckets.set(key, kept);
  return kept;
}

function hit(key, windowMs, now) {
  const arr = prune(key, windowMs, now);
  arr.push(now);
  buckets.set(key, arr);
  return arr.length;
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createUserLimiter({ name, max, windowMs, message }) {
  return (req, res, next) => {
    const now = Date.now();
    const id = req.user?.id || clientIp(req);
    const key = `${name}:${id}`;
    const count = prune(key, windowMs, now).length;
    if (count >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: message, code: 'RATE_LIMITED' });
    }
    hit(key, windowMs, now);
    return next();
  };
}

export function signupRateLimit(req, res, next) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const ip = clientIp(req);
  const email = String(req.body?.email || '').trim().toLowerCase();

  const pairKey = `signup_pair:${ip}|${email}`;
  const ipKey = `signup_ip:${ip}`;
  if (
    (email && prune(pairKey, windowMs, now).length >= 5) ||
    prune(ipKey, windowMs, now).length >= 60
  ) {
    res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
    return res.status(429).json({
      error: 'Too many sign-up attempts. Please wait a few minutes and try again.',
      code: 'RATE_LIMITED',
    });
  }
  if (email) hit(pairKey, windowMs, now);
  hit(ipKey, windowMs, now);
  return next();
}

export const topupRateLimit = createUserLimiter({
  name: 'topup',
  max: 15,
  windowMs: 60 * 1000,
  message: 'Too many top-up requests. Please wait a moment and try again.',
});

export const qrCreateRateLimit = createUserLimiter({
  name: 'qr_create',
  max: 20,
  windowMs: 60 * 1000,
  message: 'Too many payment codes created at once. Please wait a moment.',
});

export const redeemRateLimit = createUserLimiter({
  name: 'redeem',
  max: 60,
  windowMs: 60 * 1000,
  message: 'Too many redemptions in a short time. Please pause briefly.',
});

export function resetActionRateLimits() {
  buckets.clear();
}
