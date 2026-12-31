import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import {
  cancelBooking,
  listBookableVenues,
  listBookings,
  requestBooking,
} from '../../services/bookingService.js';

const router = Router();

const createBookingSchema = z.object({
  venueId: z.string().uuid(),
  purpose: z.string().trim().min(3).max(160),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  headcount: z.coerce.number().int().min(1).max(10000),
  requirements: z.string().trim().max(500).optional().default(''),
  isPublicEvent: z.boolean().optional().default(false),
  eventTitle: z.string().trim().max(120).optional().default(''),
  eventDescription: z.string().trim().max(800).optional().default(''),
  eventFeeRupees: z.coerce.number().int().min(0).max(5000).optional().default(0),
  eventCapacity: z.coerce.number().int().min(1).max(10000).optional().nullable(),
  eventIsTeam: z.boolean().optional().default(false),
  eventMaxTeamSize: z.coerce.number().int().min(2).max(20).optional().nullable(),
});

// Shared calendar availability view (all clubs can see room availability to avoid clashes)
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
    const scopeMine = req.query.mine === 'true';
    const bookings = await listBookings({
      venueId: req.query.venueId || undefined,
      status: req.query.status || undefined,
      from: req.query.from || undefined,
      to: req.query.to || undefined,
      clubId: scopeMine && req.user.role === 'club' ? req.user.club_id : undefined,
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
      clubId: req.user.club_id || null,
    });
    liveBus.emit('live', { type: 'booking' });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/bookings/:id/cancel', async (req, res, next) => {
  try {
    const booking = await cancelBooking({
      bookingId: req.params.id,
      actor: req.user,
      reason: req.body?.reason || 'Cancelled by club',
    });
    liveBus.emit('live', { type: 'booking' });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

export default router;
