import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { query } from '../../db/pool.js';
import { helpRequestRateLimit } from '../../middleware/helpRateLimit.js';
import { validate } from '../../middleware/validate.js';
import { createHelpRequest, getHelpRequestOptions } from '../../services/helpRequestService.js';
import authRoutes from './authRoutes.js';
import catalogRoutes from './catalogRoutes.js';

const router = Router();

const helpReqSchema = z.object({
  venueId: z.string().uuid().optional().nullable().or(z.literal('')),
  problemCategory: z.string().trim().min(2).max(40),
  description: z.string().trim().max(400).optional().default(''),
  reporterName: z.string().trim().max(80).optional().default('Attendee'),
});

function optionalUserFromCookie(req) {
  const token = req.cookies?.[env.cookieName];
  if (!token) return null;
  try {
    return jwt.verify(token, env.jwtSecret);
  } catch {
    return null;
  }
}

router.get('/help-requests/options', async (_req, res, next) => {
  try {
    res.json(await getHelpRequestOptions());
  } catch (err) {
    next(err);
  }
});

// Public "I need help" submission — routes automatically to the right Help Desk dept (no phone numbers returned)
router.post('/help-requests', helpRequestRateLimit, validate(helpReqSchema), async (req, res, next) => {
  try {
    const jwtUser = optionalUserFromCookie(req);
    const result = await createHelpRequest({
      venueId: req.body.venueId || null,
      problemCategory: req.body.problemCategory,
      description: req.body.description,
      reporterName: req.body.reporterName || jwtUser?.name || 'Attendee',
      reporterUserId: jwtUser?.sub || null,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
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
