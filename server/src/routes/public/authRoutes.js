import { Router } from 'express';
import { z } from 'zod';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../../middleware/auth.js';
import {
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
} from '../../middleware/loginRateLimit.js';
import { validate } from '../../middleware/validate.js';
import { login, registerAttendee, serializeUser } from '../../services/authService.js';

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(6).max(100),
  bitsId: z.string().trim().max(32).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  college: z.string().trim().max(120).optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Public sign-up ALWAYS creates attendee accounts (role field is intentionally ignored/not accepted).
router.post('/register', validate(signupSchema), async (req, res, next) => {
  try {
    const { token, user } = await registerAttendee(req.body);
    setSessionCookie(res, token);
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
    res.json({ user });
  } catch (err) {
    if (err?.status === 401) {
      recordFailedLogin(req);
    }
    next(err);
  }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

export default router;
