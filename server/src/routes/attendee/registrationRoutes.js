import { Router } from 'express';
import { HttpError } from '../../middleware/auth.js';
import {
  addToMySchedule,
  generateMyScheduleIcs,
  listMyRegistrations,
  listMySchedule,
  removeFromMySchedule,
} from '../../services/registrationService.js';

const router = Router();

// Admin and vendor accounts do not hold personal registrations, passes, or saved schedule items.
router.use((req, _res, next) => {
  if (req.user?.role === 'admin' || req.user?.role === 'vendor') {
    return next(
      new HttpError(
        403,
        req.user.role === 'admin'
          ? 'Admin accounts cannot register for events or keep a personal schedule.'
          : 'Vendor accounts cannot register for events or keep a personal schedule.',
        'ROLE_FORBIDDEN'
      )
    );
  }
  return next();
});

router.get('/registrations', async (req, res, next) => {
  try {
    const registrations = await listMyRegistrations(req.user.id);
    res.json({ registrations });
  } catch (err) {
    next(err);
  }
});

router.get('/my-schedule', async (req, res, next) => {
  try {
    const data = await listMySchedule(req.user.id);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/my-schedule/:sessionId', async (req, res, next) => {
  try {
    const data = await addToMySchedule(req.user.id, req.params.sessionId);
    res.status(201).json(data);
  } catch (err) {
    next(err);
  }
});

router.delete('/my-schedule/:sessionId', async (req, res, next) => {
  try {
    const data = await removeFromMySchedule(req.user.id, req.params.sessionId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/my-schedule/export.ics', async (req, res, next) => {
  try {
    const ics = await generateMyScheduleIcs(req.user.id);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pearl-2027-schedule.ics"');
    res.send(ics);
  } catch (err) {
    next(err);
  }
});

export default router;
