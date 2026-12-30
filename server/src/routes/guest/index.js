import { Router } from 'express';
import { query } from '../../db/pool.js';

const router = Router();

// Public non-personal guest invitation overview (omits private email/phone fields).
router.get('/overview', async (_req, res, next) => {
  try {
    const r = await query(`
      SELECT g.id, g.full_name, g.role_label, g.organisation, g.invite_status,
             g.arrival_at, g.departure_at, g.accommodation,
             e.title AS event_title, e.poster_url AS event_poster, e.slug AS event_slug,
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
      LIMIT 6
    `);
    res.json({ guests: r.rows });
  } catch (err) {
    next(err);
  }
});

export default router;
