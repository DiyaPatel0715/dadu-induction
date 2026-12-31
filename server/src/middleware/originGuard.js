import { env } from '../config/env.js';
import { HttpError } from './auth.js';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function buildAllowedOrigins() {
  const set = new Set([env.clientOrigin, ...env.allowedOrigins]);
  if (!env.isProd) {
    set.add('http://localhost:5173');
    set.add('http://127.0.0.1:5173');
    set.add(`http://localhost:${env.port}`);
    set.add(`http://127.0.0.1:${env.port}`);
  }
  return set;
}

/**
 * CSRF defense-in-depth: rejects state-changing requests coming from an untrusted
 * Origin (or Referer origin when Origin is absent). Requests with neither header
 * (direct CLI / server-to-server calls without browser cookies) pass through.
 */
export function originGuard(req, _res, next) {
  if (!STATE_CHANGING.has(req.method)) return next();

  const allowed = buildAllowedOrigins();
  const originHeader = req.get('Origin');
  if (originHeader) {
    if (!allowed.has(originHeader)) {
      return next(
        new HttpError(403, 'Request blocked from untrusted origin.', 'UNTRUSTED_ORIGIN')
      );
    }
    return next();
  }

  const refererHeader = req.get('Referer');
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (!allowed.has(refOrigin)) {
        return next(
          new HttpError(403, 'Request blocked from untrusted origin.', 'UNTRUSTED_ORIGIN')
        );
      }
    } catch {
      return next(
        new HttpError(403, 'Request blocked from untrusted origin.', 'UNTRUSTED_ORIGIN')
      );
    }
  }

  return next();
}
