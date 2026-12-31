import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { getSecurityAuditReport } from '../../services/auditService.js';
import { createUserByAdmin, serializeUser } from '../../services/authService.js';
import { liveBus } from '../../services/eventBus.js';
import {
  getHelpRequestCounts,
  listHelpRequests,
  listIccMembers,
  updateHelpRequestStatus,
  updateIccMember,
} from '../../services/helpRequestService.js';
import bookingRoutes from './bookingRoutes.js';
import eventRoutes from './eventRoutes.js';
import guestRoutes from './guestRoutes.js';
import helpDeskRoutes from './helpDeskRoutes.js';
import salesRoutes from './salesRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('admin'));

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(100),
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
               b.is_public_event, b.event_title, b.event_description, b.event_fee_paise,
               b.event_capacity, b.event_is_team, b.event_max_team_size,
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

async function getLiveMetrics() {
  const [bookingsRes, salesRes, footfallRes, guestsRes, regsRes, helpRes] = await Promise.all([
    query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
        COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
        COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
      FROM room_bookings
    `),
    query(`
      SELECT
        (SELECT COUNT(*)::int FROM orders) AS orders_count,
        (SELECT COALESCE(SUM(total_paise), 0)::int FROM orders) AS stall_sales_paise,
        (SELECT COALESCE(SUM(ABS(amount_paise)), 0)::int FROM wallet_ledger WHERE entry_type IN ('redeem', 'play_chip_purchase')) AS total_sales_paise,
        (SELECT COALESCE(SUM(ABS(amount_paise)), 0)::int FROM wallet_ledger
          WHERE entry_type IN ('redeem', 'play_chip_purchase')
            AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
        ) AS today_sales_paise,
        (SELECT COALESCE(SUM(amount_paise), 0)::int FROM wallet_ledger WHERE entry_type = 'topup') AS topups_paise
    `),
    query(`
      SELECT
        COUNT(*)::int AS total_checkins,
        COUNT(*) FILTER (WHERE registration_id IS NOT NULL)::int AS attendee_checkins,
        COUNT(*) FILTER (WHERE guest_id IS NOT NULL)::int AS guest_checkins,
        (COUNT(DISTINCT registration_id) + COUNT(DISTINCT guest_id))::int AS unique_people
      FROM checkins
    `),
    query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE invite_status = 'accepted')::int AS accepted,
        COUNT(*) FILTER (WHERE invite_status = 'pending')::int AS pending
      FROM guests
    `),
    query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
        COUNT(*) FILTER (WHERE status = 'waitlisted')::int AS waitlisted
      FROM registrations
    `),
    query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'open')::int AS open,
        COUNT(*) FILTER (WHERE status IN ('open', 'accepted'))::int AS active
      FROM help_requests
    `),
  ]);

  return {
    bookings: bookingsRes.rows[0],
    sales: salesRes.rows[0],
    footfall: footfallRes.rows[0],
    guests: guestsRes.rows[0],
    registrations: regsRes.rows[0],
    helpRequests: helpRes.rows[0],
    updatedAt: new Date().toISOString(),
  };
}

// Live KPI snapshot endpoint (bookings, sales, footfall, pending approvals)
router.get('/live/metrics', async (_req, res, next) => {
  try {
    res.json(await getLiveMetrics());
  } catch (err) {
    next(err);
  }
});

// Live SSE stream pushing KPI snapshots whenever bookings, sales, registrations, check-ins, or guests change
router.get('/live/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let timer = null;
  let closed = false;

  async function pushSnapshot(eventType = 'snapshot') {
    if (closed) return;
    try {
      const data = await getLiveMetrics();
      if (!closed) {
        res.write(`event: metrics\ndata: ${JSON.stringify({ ...data, trigger: eventType })}\n\n`);
      }
    } catch {
      // Keep stream alive across transient DB hiccups
    }
  }

  function schedulePush(payload) {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      pushSnapshot(payload?.type || 'update');
    }, 150);
  }

  await pushSnapshot('initial');

  liveBus.on('live', schedulePush);
  liveBus.on('registration', schedulePush);
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 25000);

  req.on('close', () => {
    closed = true;
    if (timer) clearTimeout(timer);
    clearInterval(heartbeat);
    liveBus.off('live', schedulePush);
    liveBus.off('registration', schedulePush);
  });
});

const helpStatusSchema = z.object({
  status: z.enum(['open', 'accepted', 'declined', 'done']),
  reason: z.string().trim().max(300).optional().default(''),
});

const iccUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(150).optional(),
  phone: z.string().trim().min(4).max(32).optional(),
  isDemo: z.boolean().optional(),
});

router.get('/help-requests', async (req, res, next) => {
  try {
    const [requests, counts] = await Promise.all([
      listHelpRequests(req.user),
      getHelpRequestCounts(req.user),
    ]);
    res.json({ requests, counts });
  } catch (err) {
    next(err);
  }
});

router.patch('/help-requests/:id/status', validate(helpStatusSchema), async (req, res, next) => {
  try {
    const request = await updateHelpRequestStatus(
      req.params.id,
      req.body.status,
      req.user,
      req.body.reason
    );
    res.json({ request });
  } catch (err) {
    next(err);
  }
});

router.get('/icc', async (_req, res, next) => {
  try {
    res.json({ members: await listIccMembers() });
  } catch (err) {
    next(err);
  }
});

router.patch('/icc/:id', validate(iccUpdateSchema), async (req, res, next) => {
  try {
    const member = await updateIccMember(req.params.id, req.body, req.user.id);
    res.json({ member });
  } catch (err) {
    next(err);
  }
});

router.get('/audit', async (_req, res, next) => {
  try {
    res.json(await getSecurityAuditReport());
  } catch (err) {
    next(err);
  }
});

router.use('/', bookingRoutes);
router.use('/', helpDeskRoutes);
router.use('/', salesRoutes);
router.use('/', eventRoutes);
router.use('/', guestRoutes);

export default router;
