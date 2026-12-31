import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { requestEventFeeChange } from '../../services/bookingService.js';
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

const feeChangeSchema = z.object({
  newFeeRupees: z.coerce.number().int().min(0).max(5000),
  note: z.string().trim().max(240).optional().default(''),
});

// Club sees ONLY its own events (admin has /api/admin/events for all).
router.get('/events', async (req, res, next) => {
  try {
    const events = await listEventsWithStats({
      clubId: req.user.role === 'admin' ? null : req.user.club_id,
    });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

// Live SSE stream for the club's own events.
router.get('/events/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const onUpdate = (payload) => {
    if (
      req.user.role === 'admin' ||
      payload.clubId === req.user.club_id ||
      payload.coHostClubId === req.user.club_id
    ) {
      res.write(`event: update\ndata: ${JSON.stringify(payload)}\n\n`);
    }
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

router.post('/events/:eventId/fee-change-request', validate(feeChangeSchema), async (req, res, next) => {
  try {
    const event = await requestEventFeeChange({
      eventId: req.params.eventId,
      newFeeRupees: req.body.newFeeRupees,
      note: req.body.note,
      actor: req.user,
    });
    liveBus.emit('live', { type: 'event', eventId: event.id });
    res.status(202).json({ event });
  } catch (err) {
    next(err);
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
