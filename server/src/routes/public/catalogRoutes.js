import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { query } from '../../db/pool.js';
import { HttpError, requireAuth } from '../../middleware/auth.js';
import { redeemRateLimit } from '../../middleware/actionRateLimit.js';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import { getHappeningNow } from '../../services/happeningNowService.js';
import { getOrLoad } from '../../services/readCache.js';
import { registerForEvent } from '../../services/registrationService.js';

const router = Router();

const registerSchema = z.object({
  sessionId: z.string().uuid().optional().nullable().or(z.literal('')),
  fullName: z.string().trim().min(2).max(120),
  bitsId: z.string().trim().max(32).optional().or(z.literal('')),
  email: z.string().trim().email().max(150).optional().or(z.literal('')),
  phone: z.string().trim().min(7).max(20),
  college: z.string().trim().min(2).max(120),
  teamName: z.string().trim().max(120).optional().or(z.literal('')),
  teamNumber: z.string().trim().max(40).optional().or(z.literal('')),
  teamMembers: z.array(z.string().trim().max(100)).optional().default([]),
  walletAmountPaise: z.number().int().positive().optional(),
});

function optionalUserId(req) {
  const token = req.cookies?.[env.cookieName];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    return payload.sub || null;
  } catch {
    return null;
  }
}

async function isAdminCookie(req) {
  const userId = optionalUserId(req);
  if (!userId) return false;
  const r = await query('SELECT role FROM users WHERE id = $1 AND is_active = TRUE', [userId]);
  return r.rows[0]?.role === 'admin';
}

/**
 * GET /api/home/live — Live Happening Now / Coming to PEARL 2027 payload.
 * Admin-only `?previewAt=<ISO/IST timestamp>` lets admins preview without affecting others or DB state.
 */
router.get('/home/live', async (req, res, next) => {
  try {
    let previewDate = null;
    if (req.query.previewAt) {
      const adminOk = await isAdminCookie(req);
      if (adminOk) {
        const parsed = new Date(String(req.query.previewAt));
        if (Number.isNaN(parsed.getTime())) {
          throw new HttpError(400, 'Please pick a valid preview date and time.', 'INVALID_PREVIEW_TIME');
        }
        previewDate = parsed;
      }
    }
    const payload = await getHappeningNow({ previewDate });
    res.setHeader('Cache-Control', previewDate ? 'no-store' : 'public, max-age=5');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

/** GET /api/home/stream — SSE notifying open opening pages on schedule, event, stall, or order changes. */
router.get('/home/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  let timer = null;
  const push = (reason) => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (!closed) res.write(`event: updated\ndata: ${JSON.stringify({ reason })}\n\n`);
    }, 150);
  };

  const onStalls = () => push('stalls');
  const onLive = (p) => {
    if (p?.type === 'booking' || p?.type === 'event' || p?.type === 'sale') push(p.type);
  };

  res.write(': connected\n\n');
  liveBus.on('stalls', onStalls);
  liveBus.on('live', onLive);
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 25_000);

  req.on('close', () => {
    closed = true;
    if (timer) clearTimeout(timer);
    clearInterval(heartbeat);
    liveBus.off('stalls', onStalls);
    liveBus.off('live', onLive);
  });
});

async function assertCanRegister(userId) {
  if (!userId) return;
  const r = await query('SELECT role FROM users WHERE id = $1', [userId]);
  const role = r.rows[0]?.role;
  if (role === 'admin' || role === 'vendor') {
    throw new HttpError(
      403,
      role === 'admin'
        ? 'Admin accounts cannot register for events.'
        : 'Vendor accounts cannot register for events.',
      'ROLE_CANNOT_REGISTER'
    );
  }
}

/** GET /api/venues — all venues including D Block sub-rooms and map SVG IDs. */
router.get('/venues', async (_req, res, next) => {
  try {
    const r = await query(
      `SELECT v.id, v.slug, v.name, v.svg_group_id, v.parent_venue_id,
              p.slug AS parent_slug, p.name AS parent_name,
              v.capacity, v.is_bookable, v.is_landmark
       FROM venues v
       LEFT JOIN venues p ON p.id = v.parent_venue_id
       ORDER BY v.svg_group_id, v.parent_venue_id NULLS FIRST, v.name`
    );
    res.json({ venues: r.rows });
  } catch (err) {
    next(err);
  }
});

/** GET /api/venues/:svgGroupId/events — events & sessions mapped to a clickable SVG venue group. */
router.get('/venues/:svgGroupId/events', async (req, res, next) => {
  try {
    const { svgGroupId } = req.params;
    const venueRes = await query(
      `SELECT id, slug, name, svg_group_id, parent_venue_id, capacity, is_bookable, is_landmark
       FROM venues
       WHERE svg_group_id = $1
       ORDER BY parent_venue_id NULLS FIRST, name`,
      [svgGroupId]
    );
    if (venueRes.rowCount === 0) {
      throw new HttpError(404, 'Venue not found for map ID.', 'VENUE_NOT_FOUND');
    }

    // Stage landmark shows the Lib Lawns headline concerts.
    const lookupGroup = svgGroupId === 'venue-stage' ? 'venue-lib-lawns' : svgGroupId;

    const sessRes = await query(
      `SELECT s.id AS session_id, s.display_day, s.starts_at, s.ends_at,
              s.stage_starts_at, s.is_overnight, s.label,
              v.slug AS venue_slug, v.name AS venue_name, v.svg_group_id,
              e.id AS event_id, e.slug AS event_slug, e.title, e.description,
              e.poster_url, e.co_organiser, e.is_team_event, e.max_team_size,
              e.capacity, e.wallet_mode, e.entry_fee_paise, e.is_concert, e.billing_tier,
              c.slug AS club_slug, c.name AS club_name
       FROM event_sessions s
       JOIN venues v ON v.id = s.venue_id
       JOIN events e ON e.id = s.event_id
       LEFT JOIN clubs c ON c.id = e.club_id
       WHERE v.svg_group_id = $1 AND e.is_published = TRUE
       ORDER BY s.display_day, s.starts_at, e.title`,
      [lookupGroup]
    );

    res.json({
      svgGroupId,
      venues: venueRes.rows,
      sessions: sessRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/stalls — all 6 food stalls with server-authoritative menu items, ₹ prices & wait estimates. */
router.get('/stalls', async (_req, res, next) => {
  try {
    const payload = await getOrLoad('stalls:all', 10000, async () => {
      const stallsRes = await query(
        `SELECT id, svg_group_id, name, description, is_open
         FROM stalls
         ORDER BY svg_group_id`
      );
      const itemsRes = await query(
        `SELECT id, stall_id, name, price_paise, is_available, sort_order,
                estimated_wait_min, wait_updated_at
         FROM menu_items
         ORDER BY stall_id, sort_order, name`
      );

      const itemsByStall = new Map();
      for (const item of itemsRes.rows) {
        if (!itemsByStall.has(item.stall_id)) itemsByStall.set(item.stall_id, []);
        itemsByStall.get(item.stall_id).push(item);
      }

      const stalls = stallsRes.rows.map((s) => ({
        ...s,
        items: itemsByStall.get(s.id) || [],
      }));
      return { stalls };
    });
    res.setHeader('Cache-Control', 'public, max-age=5');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

/** GET /api/stalls/stream — live SSE notification stream when stall wait times or availability change. */
router.get('/stalls/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  let timer = null;

  const notify = (payload) => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (!closed) {
        res.write(`event: updated\ndata: ${JSON.stringify({ stallId: payload?.stallId || null })}\n\n`);
      }
    }, 80);
  };

  res.write(': connected\n\n');
  liveBus.on('stalls', notify);
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 25000);

  req.on('close', () => {
    closed = true;
    if (timer) clearTimeout(timer);
    clearInterval(heartbeat);
    liveBus.off('stalls', notify);
  });
});

/** GET /api/schedule — filterable by day (1|2|3), club (slug), venue (svg_group_id). */
router.get('/schedule', async (req, res, next) => {
  try {
    const params = [];
    const where = ['e.is_published = TRUE'];

    if (req.query.day) {
      const day = Number(req.query.day);
      if (![1, 2, 3].includes(day)) {
        throw new HttpError(400, 'day must be 1, 2, or 3.', 'INVALID_DAY');
      }
      params.push(day);
      where.push(`s.display_day = $${params.length}`);
    }
    if (req.query.club) {
      params.push(String(req.query.club));
      where.push(`c.slug = $${params.length}`);
    }
    if (req.query.venue) {
      params.push(String(req.query.venue));
      where.push(`v.svg_group_id = $${params.length}`);
    }

    const cacheKey = `schedule:${req.query.day || 'all'}:${req.query.club || 'all'}:${req.query.venue || 'all'}`;
    const payload = await getOrLoad(cacheKey, 10000, async () => {
      const r = await query(
        `SELECT s.id AS session_id, s.display_day, s.starts_at, s.ends_at,
                s.stage_starts_at, s.is_overnight, s.label,
                v.id AS venue_id, v.slug AS venue_slug, v.name AS venue_name,
                v.svg_group_id, p.name AS parent_venue_name,
                e.id AS event_id, e.slug AS event_slug, e.title, e.description,
                e.poster_url, e.co_organiser, e.is_team_event, e.max_team_size,
                e.capacity, e.wallet_mode, e.entry_fee_paise, e.is_concert, e.billing_tier,
                c.slug AS club_slug, c.name AS club_name, c.category AS club_category
         FROM event_sessions s
         JOIN events e ON e.id = s.event_id
         JOIN venues v ON v.id = s.venue_id
         LEFT JOIN venues p ON p.id = v.parent_venue_id
         LEFT JOIN clubs c ON c.id = e.club_id
         WHERE ${where.join(' AND ')}
         ORDER BY s.display_day, s.starts_at, v.svg_group_id, e.title`,
        params
      );
      return { sessions: r.rows };
    });

    res.setHeader('Cache-Control', 'public, max-age=5');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

/** GET /api/concerts — Lib Lawns headline concerts ordered Day 1 -> Day 3 (billing_tier 1..3). */
router.get('/concerts', async (_req, res, next) => {
  try {
    const r = await query(
      `SELECT e.id AS event_id, e.slug, e.title, e.description, e.poster_url,
              e.billing_tier, e.capacity,
              s.id AS session_id, s.display_day, s.starts_at, s.ends_at, s.stage_starts_at,
              v.name AS venue_name, v.svg_group_id
       FROM events e
       JOIN event_sessions s ON s.event_id = e.id
       JOIN venues v ON v.id = s.venue_id
       WHERE e.is_concert = TRUE AND e.is_published = TRUE
       ORDER BY e.billing_tier ASC, s.display_day ASC`
    );
    res.json({ concerts: r.rows });
  } catch (err) {
    next(err);
  }
});

/** GET /api/events — all published events (used for home reveals & browsing). */
router.get('/events', async (_req, res, next) => {
  try {
    const payload = await getOrLoad('events:all', 10000, async () => {
      const r = await query(
        `SELECT e.id, e.slug, e.title, e.description, e.poster_url, e.co_organiser,
                e.is_team_event, e.max_team_size, e.capacity, e.wallet_mode,
                e.entry_fee_paise, e.is_concert, e.billing_tier, e.is_featured,
                c.slug AS club_slug, c.name AS club_name, c.category AS club_category
         FROM events e
         LEFT JOIN clubs c ON c.id = e.club_id
         WHERE e.is_published = TRUE
         ORDER BY e.is_concert DESC, e.billing_tier DESC, e.title ASC`
      );
      return { events: r.rows };
    });
    res.setHeader('Cache-Control', 'public, max-age=5');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

/** GET /api/events/:slug — single event with all scheduled sessions. */
router.get('/events/:slug', async (req, res, next) => {
  try {
    const evRes = await query(
      `SELECT e.*, c.slug AS club_slug, c.name AS club_name, c.category AS club_category
       FROM events e
       LEFT JOIN clubs c ON c.id = e.club_id
       WHERE e.slug = $1 AND e.is_published = TRUE`,
      [req.params.slug]
    );
    if (evRes.rowCount === 0) {
      throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    }
    const sessRes = await query(
      `SELECT s.id, s.display_day, s.starts_at, s.ends_at, s.stage_starts_at,
              s.is_overnight, s.label, s.slot_capacity, v.name AS venue_name, v.svg_group_id,
              (SELECT COUNT(*)::int FROM registrations r2 WHERE r2.session_id = s.id AND r2.status = 'confirmed') AS confirmed_count
       FROM event_sessions s
       JOIN venues v ON v.id = s.venue_id
       WHERE s.event_id = $1
       ORDER BY s.display_day, s.starts_at`,
      [evRes.rows[0].id]
    );
    res.json({ event: evRes.rows[0], sessions: sessRes.rows });
  } catch (err) {
    next(err);
  }
});

function authorizeRegistrationPayment(req, res, next) {
  if (req.body.walletAmountPaise === undefined) return next();
  return requireAuth(req, res, () => redeemRateLimit(req, res, next));
}

/** POST /api/events/:id/register — registration with optional attendee-approved wallet payment. */
router.post('/events/:id/register', validate(registerSchema), authorizeRegistrationPayment, async (req, res, next) => {
  try {
    const userId = req.user?.id || optionalUserId(req);
    await assertCanRegister(userId);
    const result = await registerForEvent({
      eventId: req.params.id,
      sessionId: req.body.sessionId || null,
      userId,
      fullName: req.body.fullName,
      bitsId: req.body.bitsId || null,
      email: req.body.email || null,
      phone: req.body.phone,
      college: req.body.college,
      teamName: req.body.teamName || null,
      teamNumber: req.body.teamNumber || null,
      teamMembers: req.body.teamMembers || [],
      walletAmountPaise: req.body.walletAmountPaise,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

/** GET /api/events/:slug/availability — live confirmed count & capacity. */
router.get('/events/:id/availability', async (req, res, next) => {
  try {
    const r = await query(
      `SELECT e.capacity,
              COUNT(r.id) FILTER (WHERE r.status = 'confirmed')::int AS confirmed_count,
              COUNT(r.id) FILTER (WHERE r.status = 'waitlisted')::int AS waitlisted_count
       FROM events e
       LEFT JOIN registrations r ON r.event_id = e.id
       WHERE e.id = $1
       GROUP BY e.id`,
      [req.params.id]
    );
    if (r.rowCount === 0) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

/** GET /api/announcements — public announcements strip. */
router.get('/announcements', async (_req, res, next) => {
  try {
    const r = await query(
      `SELECT a.id, a.title, a.body, a.severity, a.created_at,
              v.name AS venue_name, v.svg_group_id
       FROM announcements a
       LEFT JOIN venues v ON v.id = a.venue_id
       ORDER BY a.created_at DESC
       LIMIT 20`
    );
    res.json({ announcements: r.rows });
  } catch (err) {
    next(err);
  }
});

export default router;
