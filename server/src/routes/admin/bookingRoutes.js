import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import {
  bookRoomByAdmin,
  cancelBooking,
  createRoom,
  decideBooking,
  deleteRoomIfUnused,
  listAllRoomsForAdmin,
  listBookableVenues,
  listBookings,
  updateRoom,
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

const createRoomSchema = z.object({
  name: z.string().trim().min(2).max(100),
  capacity: z.coerce.number().int().min(1).max(50000),
  svgGroupId: z.string().trim().max(64).optional().nullable().default(null),
  isBookable: z.boolean().optional().default(true),
});

const updateRoomSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  capacity: z.coerce.number().int().min(1).max(50000).optional(),
  isActive: z.boolean().optional(),
});

router.get('/venues', async (_req, res, next) => {
  try {
    const venues = await listBookableVenues();
    res.json({ venues });
  } catch (err) {
    next(err);
  }
});

// Admin room management (new rooms may have no spot on the map)
router.get('/rooms', async (_req, res, next) => {
  try {
    const rooms = await listAllRoomsForAdmin();
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms', validate(createRoomSchema), async (req, res, next) => {
  try {
    const room = await createRoom(req.body);
    res.status(201).json({ room });
  } catch (err) {
    next(err);
  }
});

router.patch('/rooms/:id', validate(updateRoomSchema), async (req, res, next) => {
  try {
    const room = await updateRoom({ id: req.params.id, ...req.body });
    res.json({ room });
  } catch (err) {
    next(err);
  }
});

router.delete('/rooms/:id', async (req, res, next) => {
  try {
    const deleted = await deleteRoomIfUnused(req.params.id);
    res.json({ deleted });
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

// Admin direct booking — approved immediately, still refuses clashes & over-capacity
router.post('/bookings', validate(createBookingSchema), async (req, res, next) => {
  try {
    const result = await bookRoomByAdmin({
      ...req.body,
      adminUserId: req.user.id,
      clubId: req.body.clubId || null,
    });
    liveBus.emit('live', { type: 'booking' });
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
    liveBus.emit('live', { type: 'booking' });
    if (booking.published_event_id) {
      liveBus.emit('live', { type: 'event', eventId: booking.published_event_id });
    }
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
    liveBus.emit('live', { type: 'booking' });
    if (booking.unpublished_event_id) {
      liveBus.emit('live', { type: 'event', eventId: booking.unpublished_event_id });
      liveBus.emit('registration', { eventId: booking.unpublished_event_id });
    }
    if (booking.refunded_count > 0) {
      liveBus.emit('live', { type: 'sale' });
    }
    res.json({
      booking,
      refundedCount: booking.refunded_count || 0,
      refundedTotalPaise: booking.refunded_total_paise || 0,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
