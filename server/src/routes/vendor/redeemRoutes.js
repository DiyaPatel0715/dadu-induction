import { Router } from 'express';
import { z } from 'zod';
import { qrCreateRateLimit, redeemRateLimit } from '../../middleware/actionRateLimit.js';
import { HttpError } from '../../middleware/auth.js';
import { requireIdempotencyKey } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { liveBus } from '../../services/eventBus.js';
import { cancelStallBill, createStallBill, getVendorBill } from '../../services/stallBillService.js';
import {
  listVendorSales,
  quoteStallOrder,
  redeemForStallOrder,
} from '../../services/walletService.js';

const router = Router();

router.param('id', (req, _res, next, id) => {
  if (!z.uuid().safeParse(id).success) return next(new HttpError(400, 'Invalid bill ID.', 'INVALID_BILL_ID'));
  next();
});

const itemSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.coerce.number().int().min(1).max(50),
});

const quoteSchema = z.object({
  stallId: z.string().uuid(),
  items: z.array(itemSchema).min(1),
});

const redeemSchema = z.object({
  stallId: z.string().uuid(),
  items: z.array(itemSchema).min(1),
  qrToken: z.string().min(10),
});

router.post('/orders/quote', validate(quoteSchema), async (req, res, next) => {
  try {
    const quote = await quoteStallOrder({
      vendorUserId: req.user.id,
      vendorRole: req.user.role,
      stallId: req.body.stallId,
      items: req.body.items,
    });
    res.json({
      stallName: quote.stall.name,
      items: quote.resolvedItems,
      totalPaise: quote.totalPaise,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/bills', qrCreateRateLimit, requireIdempotencyKey,
  validate(quoteSchema.extend({ items: z.array(itemSchema).min(1).max(50) })),
  async (req, res, next) => {
    try {
      const bill = await createStallBill({ ...req.body, user: req.user, requestKey: req.idempotencyKey });
      res.status(201).json({ bill });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/bills/:id', async (req, res, next) => {
  try {
    const bill = await getVendorBill(req.params.id, req.user);
    res.set('Cache-Control', 'no-store').json({ bill });
  } catch (err) {
    next(err);
  }
});

router.delete('/bills/:id', async (req, res, next) => {
  try {
    const bill = await cancelStallBill(req.params.id, req.user);
    res.json({ bill });
  } catch (err) {
    next(err);
  }
});

router.post('/redeem', redeemRateLimit, requireIdempotencyKey, validate(redeemSchema), async (req, res, next) => {
  try {
    const result = await redeemForStallOrder({
      vendorUserId: req.user.id,
      vendorRole: req.user.role,
      stallId: req.body.stallId,
      items: req.body.items,
      rawQrToken: req.body.qrToken,
      idempotencyKey: req.idempotencyKey,
    });
    if (!result.replayed) liveBus.emit('live', { type: 'sale' });
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/sales', async (req, res, next) => {
  try {
    const sales = await listVendorSales(req.user.id, req.user.role === 'admin');
    res.json({ sales });
  } catch (err) {
    next(err);
  }
});

export default router;
