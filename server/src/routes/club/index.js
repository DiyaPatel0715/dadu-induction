import { Router } from 'express';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { serializeUser } from '../../services/authService.js';
import { liveBus } from '../../services/eventBus.js';
import {
  createInterDepartmentHelpRequest,
  getClubHelpRequestOptions,
  getHelpRequestCounts,
  listHelpRequests,
  listSentHelpRequests,
  updateHelpRequestStatus,
} from '../../services/helpRequestService.js';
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
  status: z.enum(['open', 'accepted', 'declined', 'done']),
  reason: z.string().trim().max(300).optional().default(''),
});

const clubHelpCreateSchema = z.object({
  targetDepartmentId: z.string().uuid(),
  helpType: z.string().trim().min(2).max(40).optional().default('other'),
  venueId: z.string().uuid().optional().nullable().or(z.literal('')),
  neededAt: z.string().trim().optional().nullable().or(z.literal('')),
  message: z.string().trim().min(1, 'Please add details.').max(400),
});

router.get('/help-requests/options', async (req, res, next) => {
  try {
    res.json(await getClubHelpRequestOptions(req.user));
  } catch (err) {
    next(err);
  }
});

router.get('/help-requests', async (req, res, next) => {
  try {
    const [requests, sentRequests, counts] = await Promise.all([
      listHelpRequests(req.user),
      listSentHelpRequests(req.user),
      getHelpRequestCounts(req.user),
    ]);
    res.json({ requests, sentRequests, counts });
  } catch (err) {
    next(err);
  }
});

router.post('/help-requests', validate(clubHelpCreateSchema), async (req, res, next) => {
  try {
    const result = await createInterDepartmentHelpRequest({
      actor: req.user,
      targetDepartmentId: req.body.targetDepartmentId,
      helpType: req.body.helpType,
      venueId: req.body.venueId || null,
      neededAt: req.body.neededAt || null,
      message: req.body.message,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Live SSE stream for department incoming help request counts & updates
router.get('/help-requests/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let timer = null;
  let closed = false;

  async function pushCounts(trigger = 'initial') {
    if (closed) return;
    try {
      const counts = await getHelpRequestCounts(req.user);
      if (!closed) {
        res.write(`event: help\ndata: ${JSON.stringify({ ...counts, trigger })}\n\n`);
      }
    } catch {
      // Keep stream alive across transient errors
    }
  }

  function onLive(payload) {
    if (closed || payload?.type !== 'help_request') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => pushCounts('help_request'), 120);
  }

  await pushCounts('initial');
  liveBus.on('live', onLive);
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 25000);

  req.on('close', () => {
    closed = true;
    if (timer) clearTimeout(timer);
    clearInterval(heartbeat);
    liveBus.off('live', onLive);
  });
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

router.use('/', bookingRoutes);
router.use('/', helpDeskRoutes);
router.use('/', redeemRoutes);
router.use('/', eventRoutes);

export default router;
