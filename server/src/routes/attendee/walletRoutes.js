import { Router } from 'express';
import { z } from 'zod';
import { requireIdempotencyKey } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import {
  createBuyerPaymentQr,
  getWalletSummary,
  listPaidEvents,
  topUpWallet,
} from '../../services/walletService.js';

const router = Router();

const topupSchema = z.object({
  amountPaise: z.coerce.number().int().min(100).max(1_000_000),
  note: z.string().trim().max(120).optional(),
});

const qrSchema = z.object({
  maxAmountPaise: z.coerce.number().int().min(100).max(1_000_000),
  targetScope: z.enum(['any', 'stall', 'event', 'casino_chips']).optional().default('any'),
  approved: z.literal(true, {
    errorMap: () => ({ message: 'Please confirm the maximum amount before creating a code.' }),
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

router.post('/wallet/topup', requireIdempotencyKey, validate(topupSchema), async (req, res, next) => {
  try {
    const result = await topUpWallet({
      userId: req.user.id,
      amountPaise: req.body.amountPaise,
      idempotencyKey: req.idempotencyKey,
      note: req.body.note || 'Mock wallet top-up',
    });
    if (!result.replayed) liveBus.emit('live', { type: 'sale' });
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/wallet/qr', validate(qrSchema), async (req, res, next) => {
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
