import { HttpError } from './auth.js';

/** Requires a non-empty Idempotency-Key header for mutating payment/top-up endpoints. */
export function requireIdempotencyKey(req, _res, next) {
  const key = req.get('Idempotency-Key')?.trim();
  if (!key || key.length < 8 || key.length > 128) {
    return next(
      new HttpError(
        400,
        'Missing or invalid Idempotency-Key header (8–128 characters required).',
        'INVALID_IDEMPOTENCY_KEY'
      )
    );
  }
  req.idempotencyKey = key;
  return next();
}
