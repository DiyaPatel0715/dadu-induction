import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { HttpError } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { decideEventFeeChange } from '../../services/bookingService.js';
import { liveBus } from '../../services/eventBus.js';
import {
  checkInByPassQr,
  formatRegistrationsCsv,
  getEventRegistrations,
  listEventsWithStats,
} from '../../services/registrationService.js';

const router = Router();

const checkinSchema = z.object({
  qrToken: z.string().min(10),
  sessionId: z.string().uuid(),
});

const featuredSchema = z.object({
  isFeatured: z.boolean(),
});

const feeDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

router.patch('/events/:eventId/fee-change-decision', validate(feeDecisionSchema), async (req, res, next) => {
  try {
    const event = await decideEventFeeChange({
      eventId: req.params.eventId,
      decision: req.body.decision,
      adminUserId: req.user.id,
    });
    liveBus.emit('live', { type: 'event', eventId: event.id });
    liveBus.emit('registration', { eventId: event.id, clubId: event.club_id, coHostClubId: event.co_host_club_id });
    res.json({ event });
  } catch (err) {
    next(err);
  }
});

router.patch('/events/:eventId/featured', validate(featuredSchema), async (req, res, next) => {
  try {
    const upd = await query(
      `UPDATE events SET is_featured = $1 WHERE id = $2 RETURNING id, slug, title, is_featured`,
      [req.body.isFeatured, req.params.eventId]
    );
    if (upd.rowCount === 0) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    liveBus.emit('live', { type: 'event', eventId: req.params.eventId });
    res.json({ event: upd.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Admin sees ALL events with live DB counts (0 when none).
router.get('/events', async (req, res, next) => {
  try {
    const events = await listEventsWithStats({
      day: req.query.day ? Number(req.query.day) : null,
      search: req.query.search || '',
    });
    const clubSlug = req.query.club;
    const filtered = clubSlug ? events.filter((e) => e.club_slug === clubSlug) : events;
    res.json({ events: filtered });
  } catch (err) {
    next(err);
  }
});

router.get('/events/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const onUpdate = (payload) => {
    res.write(`event: update\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  liveBus.on('registration', onUpdate);
  const keepAlive = setInterval(() => res.write(': ping\n\n'), 25_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    liveBus.off('registration', onUpdate);
  });
});

router.get('/events/:eventId/registrations', async (req, res, next) => {
  try {
    const data = await getEventRegistrations({ eventId: req.params.eventId, actor: req.user });
    if (req.query.format === 'csv') {
      const csv = formatRegistrationsCsv(data.registrations, data.event.is_team_event);
      const safeName = data.event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-registrations.csv"`);
      return res.send(csv);
    }
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

router.post('/checkin', validate(checkinSchema), async (req, res, next) => {
  try {
    const result = await checkInByPassQr({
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
