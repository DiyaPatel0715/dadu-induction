import { HttpError } from './auth.js';

/**
 * Translates application HttpErrors and PostgreSQL integrity errors
 * (exclusion conflicts, unique violations, append-only violations) into clean JSON.
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // PostgreSQL error codes
  if (err?.code === '23P01') {
    return res.status(409).json({
      error: 'Time slot conflicts with an existing approved booking for this venue.',
      code: 'BOOKING_CONFLICT',
    });
  }
  if (err?.code === '23505') {
    return res.status(409).json({
      error: 'A record with these unique details already exists.',
      code: 'DUPLICATE_RECORD',
    });
  }
  if (err?.code === '22023') {
    return res.status(400).json({ error: err.message, code: 'INVALID_INPUT' });
  }
  if (err?.code === '55000') {
    return res.status(403).json({ error: err.message, code: 'IMMUTABLE_RECORD' });
  }
  if (err?.code === '23514') {
    return res.status(400).json({ error: 'Constraint violation.', code: 'CHECK_FAILED' });
  }

  console.error('[server error]', err);
  return res.status(500).json({
    error: 'Internal server error.',
    code: 'INTERNAL_ERROR',
  });
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}
