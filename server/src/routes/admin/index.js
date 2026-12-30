import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { createUserByAdmin, serializeUser } from '../../services/authService.js';
import bookingRoutes from './bookingRoutes.js';
import eventRoutes from './eventRoutes.js';
import helpDeskRoutes from './helpDeskRoutes.js';
import salesRoutes from './salesRoutes.js';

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

// Read-only overview counts and queues backed purely by live database queries.
router.get('/overview', async (_req, res, next) => {
  try {
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const dayStart = `${todayIst}T00:00:00+05:30`;
    const dayEnd = `${todayIst}T23:59:59+05:30`;

    const [countsRes, pendingRes, todayRes, annRes] = await Promise.all([
      query(`
        SELECT
          (SELECT COUNT(*)::int FROM events WHERE is_published = TRUE) AS events_count,
          (SELECT COUNT(*)::int FROM clubs) AS clubs_count,
          (SELECT COUNT(*)::int FROM users) AS users_count,
          (SELECT COUNT(*)::int FROM stalls) AS stalls_count,
          (SELECT COUNT(*)::int FROM room_bookings WHERE status = 'pending') AS pending_bookings_count
      `),
      query(`
        SELECT b.id, b.purpose, b.starts_at, b.ends_at, b.headcount, b.requirements,
               v.name AS venue_name, v.capacity AS venue_capacity,
               c.name AS club_name,
               EXISTS (
                 SELECT 1 FROM room_bookings other
                 WHERE other.id <> b.id
                   AND other.venue_id = b.venue_id
                   AND other.status = 'approved'
                   AND tstzrange(other.starts_at, other.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')
               ) AS has_approved_clash
        FROM room_bookings b
        JOIN venues v ON v.id = b.venue_id
        LEFT JOIN clubs c ON c.id = b.club_id
        WHERE b.status = 'pending'
        ORDER BY b.starts_at ASC
        LIMIT 6
      `),
      query(
        `SELECT b.id, b.purpose, b.starts_at, b.ends_at, b.status,
                v.name AS venue_name, c.name AS club_name
         FROM room_bookings b
         JOIN venues v ON v.id = b.venue_id
         LEFT JOIN clubs c ON c.id = b.club_id
         WHERE b.status IN ('approved', 'pending')
           AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange($1, $2, '[)')
         ORDER BY b.starts_at ASC`,
        [dayStart, dayEnd]
      ),
      query(`
        SELECT a.id, a.title, a.body, a.severity, a.created_at, v.name AS venue_name
        FROM announcements a
        LEFT JOIN venues v ON v.id = a.venue_id
        ORDER BY a.created_at DESC
        LIMIT 4
      `),
    ]);

    res.json({
      todayDate: todayIst,
      counts: countsRes.rows[0],
      pendingBookings: pendingRes.rows,
      todayBookings: todayRes.rows,
      announcements: annRes.rows,
    });
  } catch (err) {
    next(err);
  }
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
router.use('/', helpDeskRoutes);
router.use('/', salesRoutes);
router.use('/', eventRoutes);

export default router;
