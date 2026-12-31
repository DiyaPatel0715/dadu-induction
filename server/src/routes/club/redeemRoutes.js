import { Router } from 'express';
import { z } from 'zod';
import { redeemRateLimit } from '../../middleware/actionRateLimit.js';
import { requireIdempotencyKey } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import {
  listClubEventRedemptions,
  listClubPaidEvents,
  redeemForClubEvent,
} from '../../services/walletService.js';

const router = Router();

const redeemEventSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().int().min(1).max(20).optional().default(1),
  qrToken: z.string().min(10),
});

router.get('/paid-events', async (req, res, next) => {
  try {
    const events = await listClubPaidEvents(req.user.club_id, req.user.role === 'admin');
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

router.get('/redemptions', async (req, res, next) => {
  try {
    const redemptions = await listClubEventRedemptions(req.user.club_id, req.user.role === 'admin');
    res.json({ redemptions });
  } catch (err) {
    next(err);
  }
});

router.post('/redeem', redeemRateLimit, requireIdempotencyKey, validate(redeemEventSchema), async (req, res, next) => {
  try {
    const result = await redeemForClubEvent({
      clubUser: req.user,
      eventId: req.body.eventId,
      registrationId: req.body.registrationId || null,
      quantity: req.body.quantity,
      rawQrToken: req.body.qrToken,
      idempotencyKey: req.idempotencyKey,
    });
    if (!result.replayed) {
      liveBus.emit('live', { type: 'sale' });
      if (result.registrationId) {
        liveBus.emit('registration', {
          eventId: result.eventId,
          clubId: req.user.club_id,
          coHostClubId: result.coHostClubId || null,
        });
      }
    }
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
