/**
 * Campus-NAT-safe failed-login rate limiter (in-memory sliding window).
 * - Blocks per (IP, email) after 5 failed attempts in 15 min so one mistyping
 *   user behind a shared campus Wi-Fi IP never locks out everyone else.
 * - Caps per email across all IPs at 15 failed attempts in 15 min.
 * - Caps per IP at 300 failed attempts in 15 min as a flood safety valve.
 * Successful logins clear the (IP, email) counter immediately.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_IP_EMAIL = 5;
const MAX_PER_EMAIL = 15;
const MAX_PER_IP = 300;

const ipEmailHits = new Map();
const emailHits = new Map();
const ipHits = new Map();

function prune(map, key, now) {
  const arr = map.get(key);
  if (!arr) return [];
  const kept = arr.filter((t) => now - t < WINDOW_MS);
  if (kept.length === 0) map.delete(key);
  else map.set(key, kept);
  return kept;
}

function record(map, key, now) {
  const arr = prune(map, key, now);
  arr.push(now);
  map.set(key, arr);
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(req, res, next) {
  const now = Date.now();
  const ip = clientIp(req);
  const email = String(req.body?.email || '').trim().toLowerCase();

  const pairCount = email ? prune(ipEmailHits, `${ip}|${email}`, now).length : 0;
  const emailCount = email ? prune(emailHits, email, now).length : 0;
  const ipCount = prune(ipHits, ip, now).length;

  if (pairCount >= MAX_PER_IP_EMAIL || emailCount >= MAX_PER_EMAIL || ipCount >= MAX_PER_IP) {
    res.setHeader('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
    return res.status(429).json({
      error: 'Too many failed sign-in attempts. Please wait a few minutes and try again.',
      code: 'RATE_LIMITED',
    });
  }

  return next();
}

export function recordFailedLogin(req) {
  const now = Date.now();
  const ip = clientIp(req);
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email) {
    record(ipEmailHits, `${ip}|${email}`, now);
    record(emailHits, email, now);
  }
  record(ipHits, ip, now);
}

export function recordSuccessfulLogin(req) {
  const ip = clientIp(req);
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email) {
    ipEmailHits.delete(`${ip}|${email}`);
  }
}

export function resetLoginRateLimits() {
  ipEmailHits.clear();
  emailHits.clear();
  ipHits.clear();
}
