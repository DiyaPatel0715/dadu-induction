import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { HttpError, requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { serializeUser } from '../../services/authService.js';
import { liveBus } from '../../services/eventBus.js';
import {
  createInterDepartmentHelpRequest,
  getClubHelpRequestOptions,
  listSentHelpRequests,
} from '../../services/helpRequestService.js';
import redeemRoutes from './redeemRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('vendor', 'admin'));

const stallStatusSchema = z.object({ isOpen: z.boolean() });
const itemAvailSchema = z.object({ isAvailable: z.boolean() });
const itemWaitSchema = z.object({
  estimatedWaitMin: z.union([z.null(), z.coerce.number().int().min(0).max(120)]),
});
const addItemSchema = z.object({
  name: z.string().trim().min(2).max(120),
  priceRupees: z.coerce.number().positive().max(10000),
  isAvailable: z.boolean().optional().default(true),
});
const editItemSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    priceRupees: z.coerce.number().positive().max(10000).optional(),
    isAvailable: z.boolean().optional(),
  })
  .refine((d) => d.name !== undefined || d.priceRupees !== undefined || d.isAvailable !== undefined, {
    message: 'Provide a name, price, or availability update.',
  });

function getIstHourFloat(isoInstant, refDayDate) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(isoInstant));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  const dateStr = `${get('year')}-${String(get('month')).padStart(2, '0')}-${String(get('day')).padStart(2, '0')}`;
  let hour = get('hour');
  if (hour === 24) hour = 0;
  let val = hour + get('minute') / 60;
  if (refDayDate && dateStr > refDayDate) val += 24;
  return val;
}

function formatHourLabel(h) {
  const mod = h % 24;
  if (mod === 0) return 'Midnight';
  if (mod === 12) return '12 PM';
  const suffix = mod >= 12 ? 'PM' : 'AM';
  const h12 = mod % 12 === 0 ? 12 : mod % 12;
  return h >= 24 ? `${h12} ${suffix} (+1d)` : `${h12} ${suffix}`;
}

router.get('/me', (req, res) => {
  res.json({ scope: 'vendor', user: serializeUser(req.user) });
});

/** GET /api/vendor/stalls — returns own stall(s) and menu items (all stalls for admin). */
router.get('/stalls', async (req, res, next) => {
  try {
    const stallsRes =
      req.user.role === 'admin'
        ? await query(
            `SELECT id, svg_group_id, name, description, is_open, vendor_user_id
             FROM stalls ORDER BY svg_group_id`
          )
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
      `SELECT id, stall_id, name, price_paise, is_available, sort_order,
              estimated_wait_min, wait_updated_at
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

/** GET /api/vendor/dashboard — real orders today, sales today, recent orders, and top items (own stall only). */
router.get('/dashboard', async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const stallFilterSql = isAdmin ? 'TRUE' : 's.vendor_user_id = $1';
    const params = isAdmin ? [] : [req.user.id];

    const summaryRes = await query(
      `SELECT
         COUNT(o.id) FILTER (
           WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
         )::int AS orders_today,
         COALESCE(SUM(o.total_paise) FILTER (
           WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
         ), 0)::int AS sales_today_paise,
         COUNT(o.id) FILTER (WHERE o.status <> 'paid')::int AS pending_orders,
         COUNT(o.id)::int AS total_orders,
         COALESCE(SUM(o.total_paise), 0)::int AS total_sales_paise
       FROM stalls s
       LEFT JOIN orders o ON o.stall_id = s.id
       WHERE ${stallFilterSql}`,
      params
    );

    const recentRes = await query(
      `SELECT o.id, o.stall_id, s.name AS stall_name, o.total_paise, o.status, o.created_at,
              COALESCE(
                (SELECT string_agg(oi.quantity || '× ' || oi.item_name, ', ' ORDER BY oi.item_name)
                 FROM order_items oi WHERE oi.order_id = o.id),
                ''
              ) AS items_summary
       FROM orders o
       JOIN stalls s ON s.id = o.stall_id
       WHERE ${stallFilterSql}
       ORDER BY o.created_at DESC
       LIMIT 25`,
      params
    );

    const topRes = await query(
      `SELECT oi.menu_item_id, oi.item_name,
              SUM(oi.quantity)::int AS qty_sold,
              SUM(oi.quantity * oi.unit_price_paise)::int AS revenue_paise
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN stalls s ON s.id = o.stall_id
       WHERE ${stallFilterSql}
       GROUP BY oi.menu_item_id, oi.item_name
       ORDER BY qty_sold DESC, revenue_paise DESC
       LIMIT 8`,
      params
    );

    return res.json({
      summary: summaryRes.rows[0] || {
        orders_today: 0,
        sales_today_paise: 0,
        pending_orders: 0,
        total_orders: 0,
        total_sales_paise: 0,
      },
      recentOrders: recentRes.rows,
      topItems: topRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

/** GET /api/vendor/crowd-planner — aggregate hourly event/concert counts & registration totals (NO PII). */
router.get('/crowd-planner', async (_req, res, next) => {
  try {
    const festRes = await query('SELECT day1_date, day2_date, day3_date FROM fest_settings WHERE id = 1');
    const fest = festRes.rows[0] || {
      day1_date: '2027-01-22',
      day2_date: '2027-01-23',
      day3_date: '2027-01-24',
    };
    const dayDates = { 1: fest.day1_date, 2: fest.day2_date, 3: fest.day3_date };

    // Strictly aggregate confirmed registration count — NEVER names, emails, phones or IDs.
    const sessRes = await query(
      `SELECT s.id, s.display_day, s.starts_at, s.ends_at, s.stage_starts_at, s.is_overnight,
              e.title, e.is_concert,
              COALESCE(reg.confirmed_count, 0)::int AS confirmed_count
       FROM event_sessions s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN (
         SELECT event_id, COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count
         FROM registrations
         GROUP BY event_id
       ) reg ON reg.event_id = e.id
       WHERE e.is_published = TRUE
       ORDER BY s.display_day, s.starts_at`
    );

    const days = [1, 2, 3].map((d) => {
      const refDate = dayDates[d];
      const daySessions = sessRes.rows.filter((s) => s.display_day === d);
      const hours = [];
      for (let h = 10; h < 30; h += 1) {
        let eventCount = 0;
        let concertCount = 0;
        let estimatedCrowd = 0;
        const titles = [];

        for (const s of daySessions) {
          const startSource = s.is_concert && s.stage_starts_at ? s.stage_starts_at : s.starts_at;
          const sStart = getIstHourFloat(startSource, refDate);
          const sEnd = getIstHourFloat(s.ends_at, refDate);
          if (sStart < h + 1 && sEnd > h) {
            if (s.is_concert) concertCount += 1;
            else eventCount += 1;
            estimatedCrowd += s.confirmed_count;
            titles.push(s.is_concert ? `${s.title} (Concert)` : s.title);
          }
        }

        hours.push({
          hour: h,
          label: formatHourLabel(h),
          eventCount,
          concertCount,
          totalActive: eventCount + concertCount,
          estimatedCrowd,
          titles,
          isOvernight: h >= 24,
        });
      }
      return {
        day: d,
        date: refDate,
        hours,
      };
    });

    res.json({ isEstimate: true, days });
  } catch (err) {
    next(err);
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
    liveBus.emit('stalls', { stallId: req.params.stallId });
    res.json({ stall: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

/** POST /api/vendor/stalls/:stallId/menu — add a menu item to own stall. */
router.post('/stalls/:stallId/menu', validate(addItemSchema), async (req, res, next) => {
  try {
    const check = await query('SELECT id, vendor_user_id FROM stalls WHERE id = $1', [req.params.stallId]);
    if (check.rowCount === 0) throw new HttpError(404, 'Stall not found.', 'STALL_NOT_FOUND');
    if (req.user.role !== 'admin' && check.rows[0].vendor_user_id !== req.user.id) {
      throw new HttpError(403, 'You can only add items to your own stall.', 'FORBIDDEN');
    }

    const pricePaise = Math.round(req.body.priceRupees * 100);
    const maxSortRes = await query(
      'SELECT COALESCE(MAX(sort_order), 0)::int AS max_sort FROM menu_items WHERE stall_id = $1',
      [req.params.stallId]
    );
    const created = await query(
      `INSERT INTO menu_items (stall_id, name, price_paise, is_available, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, stall_id, name, price_paise, is_available, sort_order`,
      [
        req.params.stallId,
        req.body.name,
        pricePaise,
        req.body.isAvailable,
        maxSortRes.rows[0].max_sort + 1,
      ]
    );
    liveBus.emit('stalls', { stallId: req.params.stallId });
    res.status(201).json({ item: created.rows[0] });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/vendor/menu/:itemId — edit menu item name, price, or availability (own stall only). */
router.patch('/menu/:itemId', validate(editItemSchema), async (req, res, next) => {
  try {
    const check = await query(
      `SELECT m.id, m.name, m.price_paise, m.is_available, s.vendor_user_id
       FROM menu_items m
       JOIN stalls s ON s.id = m.stall_id
       WHERE m.id = $1`,
      [req.params.itemId]
    );
    if (check.rowCount === 0) throw new HttpError(404, 'Menu item not found.', 'ITEM_NOT_FOUND');
    if (req.user.role !== 'admin' && check.rows[0].vendor_user_id !== req.user.id) {
      throw new HttpError(403, 'You can only update items at your own stall.', 'FORBIDDEN');
    }

    const current = check.rows[0];
    const nextName = req.body.name ?? current.name;
    const nextPrice =
      req.body.priceRupees !== undefined ? Math.round(req.body.priceRupees * 100) : current.price_paise;
    const nextAvail = req.body.isAvailable ?? current.is_available;

    const updated = await query(
      `UPDATE menu_items
       SET name = $1, price_paise = $2, is_available = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, stall_id, name, price_paise, is_available, sort_order, estimated_wait_min, wait_updated_at`,
      [nextName, nextPrice, nextAvail, req.params.itemId]
    );
    liveBus.emit('stalls', { stallId: updated.rows[0].stall_id });
    res.json({ item: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/vendor/menu/:itemId/wait — set or clear estimated wait (0..120 min, own stall only). */
router.patch('/menu/:itemId/wait', validate(itemWaitSchema), async (req, res, next) => {
  try {
    const check = await query(
      `SELECT m.id, m.stall_id, s.vendor_user_id
       FROM menu_items m
       JOIN stalls s ON s.id = m.stall_id
       WHERE m.id = $1`,
      [req.params.itemId]
    );
    if (check.rowCount === 0) throw new HttpError(404, 'Menu item not found.', 'ITEM_NOT_FOUND');
    if (req.user.role !== 'admin' && check.rows[0].vendor_user_id !== req.user.id) {
      throw new HttpError(403, 'You can only update wait times at your own stall.', 'FORBIDDEN');
    }

    const waitVal = req.body.estimatedWaitMin;
    const updated = await query(
      `UPDATE menu_items
       SET estimated_wait_min = $1,
           wait_updated_at = CASE WHEN $1::int IS NULL THEN NULL ELSE NOW() END,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, stall_id, name, price_paise, is_available, sort_order, estimated_wait_min, wait_updated_at`,
      [waitVal, req.params.itemId]
    );
    liveBus.emit('stalls', { stallId: check.rows[0].stall_id });
    res.json({ item: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/vendor/menu/:itemId/availability — toggle item available / sold out. */
router.patch('/menu/:itemId/availability', validate(itemAvailSchema), async (req, res, next) => {
  try {
    const check = await query(
      `SELECT m.id, m.stall_id, s.vendor_user_id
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
    liveBus.emit('stalls', { stallId: check.rows[0].stall_id });
    res.json({ item: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

const vendorHelpCreateSchema = z.object({
  targetDepartmentId: z.string().uuid(),
  helpType: z.string().trim().min(2).max(40).optional().default('other'),
  venueId: z.string().uuid().optional().nullable().or(z.literal('')),
  neededAt: z.string().trim().optional().nullable().or(z.literal('')),
  message: z.string().trim().min(1, 'Please add details.').max(400),
});

router.get('/help-requests/options', async (req, res, next) => {
  try {
    res.json(await getClubHelpRequestOptions(req.user));
  } catch (err) {
    next(err);
  }
});

router.get('/help-requests', async (req, res, next) => {
  try {
    const sentRequests = await listSentHelpRequests(req.user);
    res.json({ sentRequests });
  } catch (err) {
    next(err);
  }
});

router.post('/help-requests', validate(vendorHelpCreateSchema), async (req, res, next) => {
  try {
    const result = await createInterDepartmentHelpRequest({
      actor: req.user,
      targetDepartmentId: req.body.targetDepartmentId,
      helpType: req.body.helpType,
      venueId: req.body.venueId || null,
      neededAt: req.body.neededAt || null,
      message: req.body.message,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.use('/', redeemRoutes);

export default router;
