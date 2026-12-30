import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { createUserByAdmin, serializeUser } from '../../services/authService.js';
import bookingRoutes from './bookingRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('admin'));

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(6).max(100),
  role: z.enum(['attendee', 'club', 'vendor', 'admin']),
  clubId: z.string().uuid().optional().nullable(),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  college: z.string().trim().max(120).optional().or(z.literal('')),
});

router.get('/me', (req, res) => {
  res.json({ scope: 'admin', user: serializeUser(req.user) });
});

router.get('/users', async (_req, res, next) => {
  try {
    const r = await query(
      `SELECT u.id, u.name, u.email, u.role, u.bits_id, u.phone, u.college,
              u.club_id, u.is_active, u.created_at, c.name AS club_name
       FROM users u
       LEFT JOIN clubs c ON c.id = u.club_id
       ORDER BY u.role, u.name`
    );
    res.json({ users: r.rows });
  } catch (err) {
    next(err);
  }
});

// Admin-only endpoint to provision club, vendor, admin (or attendee) accounts.
router.post('/users', validate(createUserSchema), async (req, res, next) => {
  try {
    const user = await createUserByAdmin(req.body);
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, meta)
       VALUES ($1, 'create_user', 'user', $2, $3::jsonb)`,
      [req.user.id, user.id, JSON.stringify({ role: user.role, email: user.email })]
    );
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

router.use('/', bookingRoutes);

export default router;
