import { Router } from 'express';
import { query } from '../../db/pool.js';
import { HttpError } from '../../middleware/auth.js';
import { getHelpRequestOptions } from '../../services/helpRequestService.js';
import authRoutes from './authRoutes.js';
import catalogRoutes from './catalogRoutes.js';

const router = Router();

// Public Safety & ICC contacts only (no Help Desk form data returned)
router.get('/help-requests/options', async (_req, res, next) => {
  try {
    res.json(await getHelpRequestOptions());
  } catch (err) {
    next(err);
  }
});

// Attendees and logged-out visitors are blocked from submitting Help Desk requests on the server
router.post('/help-requests', (_req, _res, next) => {
  next(
    new HttpError(
      403,
      'Only clubs and departments can send Help Desk requests. Attendees and visitors can view Safety & ICC contacts.',
      'HELP_DESK_CLUBS_ONLY'
    )
  );
});

router.get('/health', async (_req, res, next) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', service: 'pearl-api', db: 'connected', stage: 1 });
  } catch (err) {
    next(err);
  }
});

router.get('/fest', async (_req, res, next) => {
  try {
    const r = await query(
      `SELECT fest_name, day1_date, day2_date, day3_date, timezone, demo_mode
       FROM fest_settings WHERE id = 1`
    );
    res.json({ fest: r.rows[0] || null });
  } catch (err) {
    next(err);
  }
});

router.get('/clubs', async (_req, res, next) => {
  try {
    const r = await query('SELECT id, slug, name, category, description FROM clubs ORDER BY name');
    res.json({ clubs: r.rows });
  } catch (err) {
    next(err);
  }
});

router.use('/auth', authRoutes);
router.use('/', catalogRoutes);

export default router;
