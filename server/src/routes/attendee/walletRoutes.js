import { Router } from 'express';
import { z } from 'zod';
import { qrCreateRateLimit, redeemRateLimit, topupRateLimit } from '../../middleware/actionRateLimit.js';
import { requireRole } from '../../middleware/auth.js';
import { requireIdempotencyKey } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import { payStallBill, previewStallBill } from '../../services/stallBillService.js';
import {
  createBuyerPaymentQr,
  getWalletSummary,
  listPaidEvents,
  payRegistrationFromWallet,
  topUpWallet,
} from '../../services/walletService.js';

const router = Router();

const topupSchema = z.object({
  amountPaise: z.coerce.number().int().min(100).max(1_000_000),
  note: z.string().trim().max(120).optional(),
  simulateFailure: z.boolean().optional().default(false),
});

const qrSchema = z.object({
  maxAmountPaise: z.coerce.number().int().min(100).max(1_000_000),
  targetScope: z.enum(['any', 'stall', 'event', 'casino_chips']).optional().default('any'),
  approved: z.literal(true, {
    error: 'Please confirm the maximum amount before creating a code.',
  }),
});

router.get('/wallet', async (req, res, next) => {
  try {
    const summary = await getWalletSummary(req.user.id);
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

router.get('/paid-events', async (_req, res, next) => {
  try {
    const events = await listPaidEvents();
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

const stallBillSchema = z.object({ billId: z.uuid() });
const walletPayer = requireRole('attendee', 'club');

router.post('/wallet/stall-bill/preview', walletPayer, redeemRateLimit, validate(stallBillSchema), async (req, res, next) => {
  try {
    const bill = await previewStallBill(req.body.billId);
    res.set('Cache-Control', 'no-store').json({ bill });
  } catch (err) {
    next(err);
  }
});

router.post('/wallet/stall-bill/pay', walletPayer, redeemRateLimit, validate(stallBillSchema), async (req, res, next) => {
  try {
    const result = await payStallBill(req.body.billId, req.user.id);
    if (!result.replayed) liveBus.emit('live', { type: 'sale' });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/wallet/topup', topupRateLimit, requireIdempotencyKey, validate(topupSchema), async (req, res, next) => {
  try {
    const result = await topUpWallet({
      userId: req.user.id,
      amountPaise: req.body.amountPaise,
      idempotencyKey: req.idempotencyKey,
      note: req.body.note || 'Mock wallet top-up',
      simulateFailure: Boolean(req.body.simulateFailure),
    });
    if (!result.replayed && result.intent?.status === 'SUCCESS') {
      liveBus.emit('live', { type: 'sale' });
    }
    const statusCode = result.replayed
      ? 200
      : result.intent?.status === 'FAILED'
        ? 200
        : 201;
    res.status(statusCode).json(result);
  } catch (err) {
    next(err);
  }
});

const payRegSchema = z.object({
  registrationId: z.string().uuid(),
});

router.post('/wallet/pay-registration', topupRateLimit, requireIdempotencyKey, validate(payRegSchema), async (req, res, next) => {
  try {
    const result = await payRegistrationFromWallet({
      userId: req.user.id,
      registrationId: req.body.registrationId,
      idempotencyKey: req.idempotencyKey,
    });
    if (!result.replayed) {
      liveBus.emit('live', { type: 'sale' });
      liveBus.emit('registration', {
        eventId: result.eventId,
        clubId: result.clubId,
        coHostClubId: result.coHostClubId,
      });
    }
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/wallet/qr', qrCreateRateLimit, validate(qrSchema), async (req, res, next) => {
  try {
    const qr = await createBuyerPaymentQr({
      userId: req.user.id,
      maxAmountPaise: req.body.maxAmountPaise,
      targetScope: req.body.targetScope,
    });
    res.status(201).json({ qr });
  } catch (err) {
    next(err);
  }
});

export default router;
