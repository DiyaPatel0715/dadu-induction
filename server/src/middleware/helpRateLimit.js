/**
 * Sliding-window rate limiter for public "I need help" submissions (5 per 10 min per IP).
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 5;
const hits = new Map();

export function helpRequestRateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const kept = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (kept.length >= MAX_PER_IP) {
    res.setHeader('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
    return res.status(429).json({
      error: 'Too many help requests submitted recently. Please wait a few minutes before sending another.',
      code: 'RATE_LIMITED',
    });
  }
  kept.push(now);
  hits.set(ip, kept);
  return next();
}

export function resetHelpRequestRateLimits() {
  hits.clear();
}
