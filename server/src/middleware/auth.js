import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';

export class HttpError extends Error {
  constructor(status, message, code = 'ERROR', details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function setSessionCookie(res, token) {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
  });
}

/** Verifies the HttpOnly JWT session cookie and checks DB user status & token_version. */
export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[env.cookieName];
    if (!token) {
      return next(new HttpError(401, 'Authentication required.', 'UNAUTHENTICATED'));
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      return next(new HttpError(401, 'Invalid or expired session.', 'INVALID_SESSION'));
    }

    const res = await query(
      `SELECT u.id, u.name, u.email, u.role, u.bits_id, u.phone, u.college,
              u.club_id, u.token_version, u.is_active, c.slug AS club_slug, c.name AS club_name
       FROM users u
       LEFT JOIN clubs c ON c.id = u.club_id
       WHERE u.id = $1`,
      [payload.sub]
    );

    const user = res.rows[0];
    if (!user || !user.is_active || user.token_version !== payload.tv) {
      return next(new HttpError(401, 'Session is no longer valid.', 'REVOKED_SESSION'));
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Enforces server-side RBAC. Usage: requireRole('admin') or requireRole('club', 'admin'). */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new HttpError(401, 'Authentication required.', 'UNAUTHENTICATED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new HttpError(
          403,
          `Forbidden: requires role ${allowedRoles.join(' or ')}.`,
          'FORBIDDEN'
        )
      );
    }
    return next();
  };
}
