import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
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
