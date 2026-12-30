import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import {
  cancelBooking,
  decideBooking,
  listBookableVenues,
  listBookings,
  requestBooking,
} from '../../services/bookingService.js';

const router = Router();

const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNote: z.string().trim().max(400).optional().default(''),
});

const createBookingSchema = z.object({
  venueId: z.string().uuid(),
  clubId: z.string().uuid().optional().nullable(),
  purpose: z.string().trim().min(3).max(160),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  headcount: z.coerce.number().int().min(1).max(10000),
  requirements: z.string().trim().max(500).optional().default(''),
});

router.get('/venues', async (_req, res, next) => {
  try {
    const venues = await listBookableVenues();
    res.json({ venues });
  } catch (err) {
    next(err);
  }
});

router.get('/bookings', async (req, res, next) => {
  try {
    const bookings = await listBookings({
      venueId: req.query.venueId || undefined,
      status: req.query.status || undefined,
      from: req.query.from || undefined,
      to: req.query.to || undefined,
    });
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

router.post('/bookings', validate(createBookingSchema), async (req, res, next) => {
  try {
    const result = await requestBooking({
      ...req.body,
      requestedBy: req.user.id,
      clubId: req.body.clubId || null,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/bookings/:id/decision', validate(decisionSchema), async (req, res, next) => {
  try {
    const booking = await decideBooking({
      bookingId: req.params.id,
      decision: req.body.decision,
      reviewNote: req.body.reviewNote,
      adminUserId: req.user.id,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

router.patch('/bookings/:id/cancel', async (req, res, next) => {
  try {
    const booking = await cancelBooking({
      bookingId: req.params.id,
      actor: req.user,
      reason: req.body?.reason || 'Cancelled by admin',
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

export default router;
