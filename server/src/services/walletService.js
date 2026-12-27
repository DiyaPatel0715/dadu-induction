import { withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { parseAndVerifyQrToken } from './qrService.js';

/**
 * Core wallet & coupon redemption logic — written ONCE and reused by:
 *   - Vendors redeeming at food stalls (orders computed from server menu prices)
 *   - Clubs redeeming at their own paid events (e.g. Basement Rave)
 *   - DoRA redeeming casino play-chip packs (no cash-out)
 */

/** Mock wallet top-up with row lock + idempotency key + append-only ledger. */
export async function topUpWallet({ userId, amountPaise, idempotencyKey, note = 'Mock coupon top-up' }) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0 || amountPaise > 1_000_000) {
    throw new HttpError(400, 'Top-up amount must be between ₹1 and ₹10,000.', 'INVALID_AMOUNT');
  }

  return withTransaction(async (client) => {
    // Idempotency check returns existing ledger result on safe retries
    const existing = await client.query(
      'SELECT * FROM wallet_ledger WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (existing.rowCount > 0) {
      return { ledgerEntry: existing.rows[0], replayed: true };
    }

    await client.query(
      'INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
      [userId]
    );
    const w = await client.query(
      'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const newBalance = w.rows[0].balance_paise + amountPaise;

    await client.query(
      'UPDATE wallets SET balance_paise = $1, updated_at = NOW() WHERE user_id = $2',
      [newBalance, userId]
    );
    const ledger = await client.query(
      `INSERT INTO wallet_ledger
         (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key, actor_user_id, note)
       VALUES ($1, 'topup', 'topup', $2, $3, $4, $1, $5)
       RETURNING *`,
      [userId, amountPaise, newBalance, idempotencyKey, note]
    );

    return { ledgerEntry: ledger.rows[0], balancePaise: newBalance, replayed: false };
  });
}

/**
 * Shared atomic QR debit helper. Must be called inside withTransaction(client).
 * Always locks qr_tokens BEFORE wallets to avoid deadlocks under concurrent scans.
 */
async function debitWalletWithQr(
  client,
  { rawQrToken, totalPaise, idempotencyKey, actorUserId, entryType, targetType, expectedScope, eventId = null, clubId = null, stallId = null, orderId = null, note = '' }
) {
  const parsed = parseAndVerifyQrToken(rawQrToken, 'wallet_pay');

  // Lock the QR row first (consistent lock order across all callers)
  const qrRes = await client.query(
    'SELECT * FROM qr_tokens WHERE jti = $1 FOR UPDATE',
    [parsed.jti]
  );
  const qrRow = qrRes.rows[0];
  if (!qrRow || qrRow.nonce_hash !== parsed.nonceHash || qrRow.signature !== parsed.signature) {
    throw new HttpError(403, 'QR token not recognized.', 'INVALID_QR');
  }
  if (qrRow.used_at !== null) {
    throw new HttpError(409, 'This payment QR has already been redeemed.', 'QR_ALREADY_USED');
  }
  if (qrRow.expires_at && new Date(qrRow.expires_at).getTime() <= Date.now()) {
    throw new HttpError(410, 'This payment QR has expired. Ask the attendee to generate a fresh one.', 'QR_EXPIRED');
  }
  if (qrRow.target_scope !== 'any' && expectedScope && qrRow.target_scope !== expectedScope) {
    throw new HttpError(403, `This QR is restricted to "${qrRow.target_scope}" payments.`, 'QR_SCOPE_MISMATCH');
  }
  if (totalPaise > qrRow.max_amount_paise) {
    throw new HttpError(
      403,
      `Order total (₹${(totalPaise / 100).toFixed(2)}) exceeds buyer-approved QR limit (₹${(qrRow.max_amount_paise / 100).toFixed(2)}).`,
      'EXCEEDS_QR_LIMIT'
    );
  }

  // Lock buyer wallet second
  const walletRes = await client.query(
    'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
    [qrRow.user_id]
  );
  if (walletRes.rowCount === 0 || walletRes.rows[0].balance_paise < totalPaise) {
    throw new HttpError(409, 'Insufficient coupon wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  const newBalance = walletRes.rows[0].balance_paise - totalPaise;
  await client.query(
    'UPDATE wallets SET balance_paise = $1, updated_at = NOW() WHERE user_id = $2',
    [newBalance, qrRow.user_id]
  );
  await client.query(
    'UPDATE qr_tokens SET used_at = NOW(), used_by = $1 WHERE jti = $2',
    [actorUserId, qrRow.jti]
  );

  const ledgerRes = await client.query(
    `INSERT INTO wallet_ledger
       (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key,
        order_id, event_id, club_id, stall_id, qr_jti, actor_user_id, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING *`,
    [
      qrRow.user_id,
      entryType,
      targetType,
      -totalPaise,
      newBalance,
      idempotencyKey,
      orderId,
      eventId,
      clubId,
      stallId,
      qrRow.jti,
      actorUserId,
      note,
    ]
  );

  return {
    buyerUserId: qrRow.user_id,
    qrJti: qrRow.jti,
    newBalancePaise: newBalance,
    ledgerEntry: ledgerRes.rows[0],
  };
}

/** Vendor food stall redemption — server computes total strictly from menu_items.price_paise. */
export async function redeemForStallOrder({ vendorUserId, stallId, items, rawQrToken, idempotencyKey }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpError(400, 'Order must contain at least one menu item.', 'EMPTY_ORDER');
  }

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
    if (existing.rowCount > 0) {
      return { order: existing.rows[0], replayed: true };
    }

    const stallRes = await client.query(
      'SELECT id, name, vendor_user_id, is_open FROM stalls WHERE id = $1',
      [stallId]
    );
    const stall = stallRes.rows[0];
    if (!stall) throw new HttpError(404, 'Stall not found.', 'STALL_NOT_FOUND');
    if (stall.vendor_user_id !== vendorUserId) {
      throw new HttpError(403, 'You can only redeem orders for your own stall.', 'NOT_STALL_OWNER');
    }
    if (!stall.is_open) throw new HttpError(409, 'This stall is currently closed.', 'STALL_CLOSED');

    // Compute authoritative total from DB menu prices
    const menuIds = items.map((i) => i.menuItemId);
    const menuRes = await client.query(
      `SELECT id, name, price_paise, is_available FROM menu_items WHERE stall_id = $1 AND id = ANY($2::uuid[])`,
      [stallId, menuIds]
    );
    const menuMap = new Map(menuRes.rows.map((m) => [m.id, m]));

    let totalPaise = 0;
    const resolvedItems = items.map((reqItem) => {
      const m = menuMap.get(reqItem.menuItemId);
      if (!m) throw new HttpError(400, 'Menu item does not belong to this stall.', 'INVALID_MENU_ITEM');
      if (!m.is_available) throw new HttpError(409, `"${m.name}" is currently sold out.`, 'ITEM_UNAVAILABLE');
      if (!Number.isInteger(reqItem.quantity) || reqItem.quantity <= 0 || reqItem.quantity > 50) {
        throw new HttpError(400, 'Quantity must be between 1 and 50.', 'INVALID_QUANTITY');
      }
      totalPaise += m.price_paise * reqItem.quantity;
      return { menuItemId: m.id, name: m.name, unitPricePaise: m.price_paise, quantity: reqItem.quantity };
    });

    const debit = await debitWalletWithQr(client, {
      rawQrToken,
      totalPaise,
      idempotencyKey,
      actorUserId: vendorUserId,
      entryType: 'redeem',
      targetType: 'stall',
      expectedScope: 'stall',
      stallId,
      note: `Stall order at ${stall.name}`,
    });

    const orderRes = await client.query(
      `INSERT INTO orders (stall_id, buyer_user_id, vendor_user_id, total_paise, idempotency_key, qr_jti, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'paid')
       RETURNING *`,
      [stallId, debit.buyerUserId, vendorUserId, totalPaise, idempotencyKey, debit.qrJti]
    );
    const order = orderRes.rows[0];

    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price_paise, quantity)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, item.menuItemId, item.name, item.unitPricePaise, item.quantity]
      );
    }

    // Link order_id onto the ledger note lookup by updating? No — ledger is append-only!
    // Reference order.id directly via orders.qr_jti = wallet_ledger.qr_jti (immutable audit trail).
    return { order, items: resolvedItems, buyerBalancePaise: debit.newBalancePaise, replayed: false };
  });
}

/**
 * Club redemption for its OWN paid event (e.g. Basement Rave) or casino play chips (no cash-out).
 * Reuses the exact same atomic lock & HMAC verification path as food stalls.
 */
export async function redeemForClubEvent({ clubUser, eventId, quantity = 1, rawQrToken, idempotencyKey }) {
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 20) {
    throw new HttpError(400, 'Quantity must be between 1 and 20.', 'INVALID_QUANTITY');
  }

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM wallet_ledger WHERE idempotency_key = $1', [idempotencyKey]);
    if (existing.rowCount > 0) {
      return { ledgerEntry: existing.rows[0], replayed: true };
    }

    const evRes = await client.query(
      'SELECT id, title, club_id, wallet_mode, entry_fee_paise FROM events WHERE id = $1',
      [eventId]
    );
    const ev = evRes.rows[0];
    if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    if (ev.club_id !== clubUser.club_id) {
      throw new HttpError(403, 'You can only redeem coupons for your own club events.', 'NOT_EVENT_CLUB');
    }
    if (ev.wallet_mode === 'free' || ev.entry_fee_paise <= 0) {
      throw new HttpError(400, `"${ev.title}" is free and does not accept coupon redemption.`, 'EVENT_IS_FREE');
    }

    const totalPaise = ev.entry_fee_paise * quantity;
    const isCasino = ev.wallet_mode === 'play_coupons_no_cashout';

    const debit = await debitWalletWithQr(client, {
      rawQrToken,
      totalPaise,
      idempotencyKey,
      actorUserId: clubUser.id,
      entryType: isCasino ? 'play_chip_purchase' : 'redeem',
      targetType: isCasino ? 'casino_chips' : 'event',
      expectedScope: isCasino ? 'casino_chips' : 'event',
      eventId: ev.id,
      clubId: ev.club_id,
      note: isCasino
        ? `${quantity}x Casino play-chip pack (no cash-out)`
        : `${quantity}x Entry fee for ${ev.title}`,
    });

    if (isCasino) {
      const chipsGranted = quantity * 100; // 100 play chips per ₹50 pack
      await client.query(
        'INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
        [debit.buyerUserId]
      );
      await client.query(
        'UPDATE casino_chip_balances SET chip_balance = chip_balance + $1, updated_at = NOW() WHERE user_id = $2',
        [chipsGranted, debit.buyerUserId]
      );
    }

    return {
      eventId: ev.id,
      eventTitle: ev.title,
      totalPaise,
      walletMode: ev.wallet_mode,
      ledgerEntry: debit.ledgerEntry,
      buyerBalancePaise: debit.newBalancePaise,
      replayed: false,
    };
  });
}
