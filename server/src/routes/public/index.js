import { Router } from 'express';
import { query } from '../../db/pool.js';
import authRoutes from './authRoutes.js';
import catalogRoutes from './catalogRoutes.js';

const router = Router();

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
