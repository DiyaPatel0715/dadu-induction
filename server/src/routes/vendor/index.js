import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { HttpError, requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { serializeUser } from '../../services/authService.js';
import redeemRoutes from './redeemRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('vendor', 'admin'));

const stallStatusSchema = z.object({ isOpen: z.boolean() });
const itemAvailSchema = z.object({ isAvailable: z.boolean() });

router.get('/me', (req, res) => {
  res.json({ scope: 'vendor', user: serializeUser(req.user) });
});

/** GET /api/vendor/stalls — returns own stall(s) and menu items (all stalls for admin). */
router.get('/stalls', async (req, res, next) => {
  try {
    const stallsRes =
      req.user.role === 'admin'
        ? await query(`SELECT id, svg_group_id, name, description, is_open, vendor_user_id FROM stalls ORDER BY svg_group_id`)
        : await query(
            `SELECT id, svg_group_id, name, description, is_open, vendor_user_id
             FROM stalls WHERE vendor_user_id = $1 ORDER BY svg_group_id`,
            [req.user.id]
          );

    const stallIds = stallsRes.rows.map((s) => s.id);
    if (stallIds.length === 0) {
      return res.json({ stalls: [] });
    }

    const itemsRes = await query(
      `SELECT id, stall_id, name, price_paise, is_available, sort_order
       FROM menu_items WHERE stall_id = ANY($1::uuid[])
       ORDER BY sort_order, name`,
      [stallIds]
    );
    const byStall = new Map();
    for (const item of itemsRes.rows) {
      if (!byStall.has(item.stall_id)) byStall.set(item.stall_id, []);
      byStall.get(item.stall_id).push(item);
    }

    return res.json({
      stalls: stallsRes.rows.map((s) => ({ ...s, items: byStall.get(s.id) || [] })),
    });
  } catch (err) {
    return next(err);
  }
});

/** PATCH /api/vendor/stalls/:stallId/status — toggle stall open / closed. */
router.patch('/stalls/:stallId/status', validate(stallStatusSchema), async (req, res, next) => {
  try {
    const check = await query('SELECT id, vendor_user_id FROM stalls WHERE id = $1', [req.params.stallId]);
    if (check.rowCount === 0) throw new HttpError(404, 'Stall not found.', 'STALL_NOT_FOUND');
    if (req.user.role !== 'admin' && check.rows[0].vendor_user_id !== req.user.id) {
      throw new HttpError(403, 'You can only update your own stall.', 'FORBIDDEN');
    }

    const updated = await query(
      'UPDATE stalls SET is_open = $1 WHERE id = $2 RETURNING id, svg_group_id, name, description, is_open',
      [req.body.isOpen, req.params.stallId]
    );
    res.json({ stall: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/vendor/menu/:itemId/availability — toggle item available / sold out. */
router.patch('/menu/:itemId/availability', validate(itemAvailSchema), async (req, res, next) => {
  try {
    const check = await query(
      `SELECT m.id, s.vendor_user_id
       FROM menu_items m
       JOIN stalls s ON s.id = m.stall_id
       WHERE m.id = $1`,
      [req.params.itemId]
    );
    if (check.rowCount === 0) throw new HttpError(404, 'Menu item not found.', 'ITEM_NOT_FOUND');
    if (req.user.role !== 'admin' && check.rows[0].vendor_user_id !== req.user.id) {
      throw new HttpError(403, 'You can only update items at your own stall.', 'FORBIDDEN');
    }

    const updated = await query(
      'UPDATE menu_items SET is_available = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [req.body.isAvailable, req.params.itemId]
    );
    res.json({ item: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.use('/', redeemRoutes);

export default router;
