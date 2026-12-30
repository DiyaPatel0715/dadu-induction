import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import {
  getGuestByInviteToken,
  respondToGuestInvite,
} from '../../services/guestService.js';

const router = Router();

const respondSchema = z.object({
  status: z.enum(['accepted', 'declined']),
});

// Public non-personal guest invitation overview (omits private email/phone/pass tokens).
router.get('/overview', async (_req, res, next) => {
  try {
    const r = await query(`
      SELECT g.id, g.full_name, g.role_label, g.organisation, g.invite_status,
             g.arrival_at, g.departure_at, g.accommodation,
             e.title AS event_title, e.poster_url AS event_poster, e.slug AS event_slug, e.is_concert,
             s.display_day, s.starts_at, s.ends_at, s.stage_starts_at,
             v.name AS venue_name, v.svg_group_id
      FROM guests g
      LEFT JOIN events e ON e.id = g.assigned_event_id
      LEFT JOIN LATERAL (
        SELECT display_day, starts_at, ends_at, stage_starts_at, venue_id
        FROM event_sessions
        WHERE event_id = e.id
        ORDER BY starts_at ASC
        LIMIT 1
      ) s ON TRUE
      LEFT JOIN venues v ON v.id = s.venue_id
      ORDER BY g.created_at ASC
      LIMIT 12
    `);
    res.json({ guests: r.rows });
  } catch (err) {
    next(err);
  }
});

// Invitee-only private portal lookup via SHA-256-hashed invite token.
router.get('/invite/:token', async (req, res, next) => {
  try {
    const guest = await getGuestByInviteToken(req.params.token);
    res.json({ guest });
  } catch (err) {
    next(err);
  }
});

router.post('/invite/:token/respond', validate(respondSchema), async (req, res, next) => {
  try {
    const guest = await respondToGuestInvite(req.params.token, req.body.status);
    res.json({ guest });
  } catch (err) {
    next(err);
  }
});

export default router;
