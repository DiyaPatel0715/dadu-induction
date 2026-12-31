import { Router } from 'express';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { serializeUser } from '../../services/authService.js';
import { listHelpRequests, updateHelpRequestStatus } from '../../services/helpRequestService.js';
import bookingRoutes from './bookingRoutes.js';
import eventRoutes from './eventRoutes.js';
import helpDeskRoutes from './helpDeskRoutes.js';
import redeemRoutes from './redeemRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('club', 'admin'));

router.get('/me', (req, res) => {
  res.json({ scope: 'club', user: serializeUser(req.user) });
});

// Read-only overview of the club's own upcoming events and booking requests.
router.get('/overview', async (req, res, next) => {
  try {
    const clubId = req.user.club_id;
    const eventsQuery = clubId
      ? query(
          `SELECT e.id, e.slug, e.title, e.poster_url, e.is_team_event, e.wallet_mode,
                  e.entry_fee_paise, s.display_day, s.starts_at, s.ends_at, s.is_overnight,
                  v.name AS venue_name, v.svg_group_id
           FROM events e
           JOIN event_sessions s ON s.event_id = e.id
           JOIN venues v ON v.id = s.venue_id
           WHERE e.club_id = $1 AND e.is_published = TRUE
           ORDER BY s.starts_at ASC
           LIMIT 8`,
          [clubId]
        )
      : query(
          `SELECT e.id, e.slug, e.title, e.poster_url, e.is_team_event, e.wallet_mode,
                  e.entry_fee_paise, s.display_day, s.starts_at, s.ends_at, s.is_overnight,
                  v.name AS venue_name, v.svg_group_id
           FROM events e
           JOIN event_sessions s ON s.event_id = e.id
           JOIN venues v ON v.id = s.venue_id
           WHERE e.is_published = TRUE
           ORDER BY s.starts_at ASC
           LIMIT 6`
        );

    const bookingsQuery = clubId
      ? query(
          `SELECT b.id, b.purpose, b.starts_at, b.ends_at, b.status, b.headcount,
                  b.review_note, v.name AS venue_name
           FROM room_bookings b
           JOIN venues v ON v.id = b.venue_id
           WHERE b.club_id = $1
           ORDER BY b.created_at DESC
           LIMIT 6`,
          [clubId]
        )
      : query(
          `SELECT b.id, b.purpose, b.starts_at, b.ends_at, b.status, b.headcount,
                  b.review_note, v.name AS venue_name
           FROM room_bookings b
           JOIN venues v ON v.id = b.venue_id
           ORDER BY b.created_at DESC
           LIMIT 6`
        );

    const [evRes, bkRes] = await Promise.all([eventsQuery, bookingsQuery]);
    res.json({ events: evRes.rows, bookings: bkRes.rows });
  } catch (err) {
    next(err);
  }
});

const helpStatusSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved']),
});

router.get('/help-requests', async (req, res, next) => {
  try {
    res.json({ requests: await listHelpRequests(req.user) });
  } catch (err) {
    next(err);
  }
});

router.patch('/help-requests/:id/status', validate(helpStatusSchema), async (req, res, next) => {
  try {
    const request = await updateHelpRequestStatus(req.params.id, req.body.status, req.user);
    res.json({ request });
  } catch (err) {
    next(err);
  }
});

router.use('/', bookingRoutes);
router.use('/', helpDeskRoutes);
router.use('/', redeemRoutes);
router.use('/', eventRoutes);

export default router;
