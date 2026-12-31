import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { query } from '../../db/pool.js';
import { signupRateLimit } from '../../middleware/actionRateLimit.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../../middleware/auth.js';
import {
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
} from '../../middleware/loginRateLimit.js';
import { validate } from '../../middleware/validate.js';
import { logAuditEvent } from '../../services/auditService.js';
import { login, registerAttendee, serializeUser } from '../../services/authService.js';

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(100),
  bitsId: z.string().trim().max(32).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  college: z.string().trim().max(120).optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Public sign-up ALWAYS creates attendee accounts (role field is intentionally ignored/not accepted).
router.post('/register', signupRateLimit, validate(signupSchema), async (req, res, next) => {
  try {
    const { token, user } = await registerAttendee(req.body);
    setSessionCookie(res, token);
    await logAuditEvent({
      actorId: user.id,
      action: 'signup',
      entityType: 'user',
      entityId: user.id,
      meta: { email: user.email, role: user.role },
    });
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

router.post('/login', validate(loginSchema), checkLoginRateLimit, async (req, res, next) => {
  try {
    const { token, user } = await login(req.body);
    recordSuccessfulLogin(req);
    setSessionCookie(res, token);
    await logAuditEvent({
      actorId: user.id,
      action: 'login_success',
      entityType: 'user',
      entityId: user.id,
      meta: { email: user.email, role: user.role },
    });
    res.json({ user });
  } catch (err) {
    if (err?.status === 401) {
      recordFailedLogin(req);
      await logAuditEvent({
        actorId: null,
        action: 'login_failed',
        entityType: 'user',
        entityId: String(req.body?.email || '').trim().toLowerCase(),
        severity: 'warn',
        meta: { email: String(req.body?.email || '').trim().toLowerCase() },
      });
    }
    next(err);
  }
});

// Server-side session invalidation: bumps token_version so any copied JWT cookie stops working immediately.
router.post('/logout', async (req, res) => {
  const token = req.cookies?.[env.cookieName];
  if (token) {
    try {
      const payload = jwt.verify(token, env.jwtSecret);
      if (payload?.sub) {
        await query(
          'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
          [payload.sub]
        );
        await logAuditEvent({
          actorId: payload.sub,
          action: 'logout',
          entityType: 'user',
          entityId: payload.sub,
        });
      }
    } catch {
      // Invalid/expired cookie — clear it cleanly anyway
    }
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

export default router;
