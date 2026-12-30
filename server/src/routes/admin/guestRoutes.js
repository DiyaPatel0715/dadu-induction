import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import {
  checkInGuestByQr,
  createGuest,
  listGuestsAdmin,
  regenerateGuestInvite,
  updateGuest,
} from '../../services/guestService.js';

const router = Router();

const guestCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  roleLabel: z.string().trim().min(2).max(60).optional().default('Guest'),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().max(24).optional().or(z.literal('')),
  organisation: z.string().trim().max(120).optional().or(z.literal('')),
  arrivalAt: z.string().optional().nullable().or(z.literal('')),
  departureAt: z.string().optional().nullable().or(z.literal('')),
  accommodation: z.string().trim().max(200).optional().or(z.literal('')),
  transportNotes: z.string().trim().max(240).optional().or(z.literal('')),
  riderNotes: z.string().trim().max(400).optional().or(z.literal('')),
  assignedEventId: z.string().uuid().optional().nullable().or(z.literal('')),
});

const guestUpdateSchema = guestCreateSchema.partial().extend({
  inviteStatus: z.enum(['pending', 'accepted', 'declined']).optional(),
});

const checkinSchema = z.object({
  qrToken: z.string().min(10),
  sessionId: z.string().uuid(),
});

router.get('/guests', async (_req, res, next) => {
  try {
    const [guests, sessionsRes, eventsRes] = await Promise.all([
      listGuestsAdmin(),
      query(
        `SELECT s.id, s.display_day, s.starts_at, s.ends_at, e.title AS event_title, v.name AS venue_name
         FROM event_sessions s
         JOIN events e ON e.id = s.event_id
         JOIN venues v ON v.id = s.venue_id
         WHERE e.is_published = TRUE
         ORDER BY s.display_day, s.starts_at, e.title`
      ),
      query(`SELECT id, title, is_concert FROM events WHERE is_published = TRUE ORDER BY is_concert DESC, title ASC`),
    ]);
    res.json({ guests, sessions: sessionsRes.rows, events: eventsRes.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/guests', validate(guestCreateSchema), async (req, res, next) => {
  try {
    const result = await createGuest(req.body, req.user.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/guests/:id', validate(guestUpdateSchema), async (req, res, next) => {
  try {
    const guest = await updateGuest(req.params.id, req.body, req.user.id);
    res.json({ guest });
  } catch (err) {
    next(err);
  }
});

router.post('/guests/:id/invite', async (req, res, next) => {
  try {
    const result = await regenerateGuestInvite(req.params.id, req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/guests/checkin', validate(checkinSchema), async (req, res, next) => {
  try {
    const result = await checkInGuestByQr({
      rawQrToken: req.body.qrToken,
      sessionId: req.body.sessionId,
      actor: req.user,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
