import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { logAuditEvent } from './auditService.js';
import { issueWalletPaymentQr, parseAndVerifyQrToken } from './qrService.js';

/**
 * Core coupon wallet & QR redemption service — written ONCE and reused by:
 *   - Attendees (mock top-up, balance, history, buyer-approved single-use QR)
 *   - Vendors (authoritative menu quote, QR redemption at own stall, sales)
 *   - Clubs (QR redemption for own paid events & casino play chips, no cash-out)
 *   - Admins (all transactions & sales overview)
 */

export async function getWalletSummary(userId) {
  await query(
    'INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
    [userId]
  );
  await query(
    'INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
    [userId]
  );

  const [balRes, chipsRes, histRes, intentsRes] = await Promise.all([
    query('SELECT balance_paise, updated_at FROM wallets WHERE user_id = $1', [userId]),
    query('SELECT chip_balance FROM casino_chip_balances WHERE user_id = $1', [userId]),
    query(
      `SELECT l.id, l.entry_type, l.target_type, l.amount_paise, l.balance_after,
              l.note, l.created_at, s.name AS stall_name, e.title AS event_title
       FROM wallet_ledger l
       LEFT JOIN stalls s ON s.id = l.stall_id
       LEFT JOIN events e ON e.id = l.event_id
       WHERE l.wallet_user_id = $1
       ORDER BY l.created_at DESC
       LIMIT 100`,
      [userId]
    ),
    query(
      `SELECT id, amount_paise, status, note, failure_reason, created_at, updated_at
       FROM mock_payment_intents
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId]
    ),
  ]);

  return {
    balancePaise: balRes.rows[0]?.balance_paise || 0,
    casinoChips: chipsRes.rows[0]?.chip_balance || 0,
    history: histRes.rows,
    paymentIntents: intentsRes.rows,
  };
}

/** Lists all paid events & casino play-chip packs available for wallet purchase. */
export async function listPaidEvents() {
  const res = await query(
    `SELECT e.id, e.slug, e.title, e.wallet_mode, e.entry_fee_paise, e.poster_url,
            c.name AS club_name, c.slug AS club_slug
     FROM events e
     LEFT JOIN clubs c ON c.id = e.club_id
     WHERE e.is_published = TRUE AND e.wallet_mode <> 'free' AND e.entry_fee_paise > 0
     ORDER BY e.title ASC`
  );
  return res.rows;
}

/**
 * Mock wallet top-up with payment intent state machine (PENDING -> SUCCESS | FAILED),
 * row lock, idempotency key, and append-only ledger. Credits wallet strictly once on SUCCESS.
 */
export async function topUpWallet({
  userId,
  amountPaise,
  idempotencyKey,
  note = 'Mock wallet top-up',
  simulateFailure = false,
}) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0 || amountPaise > 1_000_000) {
    throw new HttpError(400, 'Please enter a top-up amount between ₹1 and ₹10,000.', 'INVALID_AMOUNT');
  }

  return withTransaction(async (client) => {
    const existingIntent = await client.query(
      'SELECT * FROM mock_payment_intents WHERE idempotency_key = $1 FOR UPDATE',
      [idempotencyKey]
    );
    if (existingIntent.rowCount > 0) {
      const intentRow = existingIntent.rows[0];
      if (intentRow.user_id !== userId) {
        throw new HttpError(409, 'This request key was already used.', 'IDEMPOTENCY_CONFLICT');
      }
      const w = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [userId]);
      let ledgerEntry = null;
      if (intentRow.ledger_id) {
        const lRes = await client.query('SELECT * FROM wallet_ledger WHERE id = $1', [intentRow.ledger_id]);
        ledgerEntry = lRes.rows[0] || null;
      }
      return {
        intent: intentRow,
        ledgerEntry,
        balancePaise: w.rows[0]?.balance_paise ?? 0,
        replayed: true,
      };
    }

    const existingLedger = await client.query(
      'SELECT * FROM wallet_ledger WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (existingLedger.rowCount > 0) {
      if (existingLedger.rows[0].wallet_user_id !== userId) {
        throw new HttpError(409, 'This request key was already used.', 'IDEMPOTENCY_CONFLICT');
      }
      const w = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [userId]);
      return {
        intent: { status: 'SUCCESS', idempotency_key: idempotencyKey, amount_paise: existingLedger.rows[0].amount_paise },
        ledgerEntry: existingLedger.rows[0],
        balancePaise: w.rows[0]?.balance_paise ?? existingLedger.rows[0].balance_after,
        replayed: true,
      };
    }

    // Step 1: Create PENDING intent
    const pendingRes = await client.query(
      `INSERT INTO mock_payment_intents (user_id, amount_paise, status, idempotency_key, note)
       VALUES ($1, $2, 'PENDING', $3, $4)
       RETURNING *`,
      [userId, amountPaise, idempotencyKey, note]
    );
    const pendingIntent = pendingRes.rows[0];
    await logAuditEvent({
      client,
      actorId: userId,
      action: 'wallet_topup_pending',
      entityType: 'payment_intent',
      entityId: pendingIntent.id,
      meta: { amountPaise },
    });

    await client.query(
      'INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
      [userId]
    );
    const w = await client.query(
      'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );

    // Step 2a: Simulated failure -> FAILED (wallet untouched)
    if (simulateFailure) {
      const failedRes = await client.query(
        `UPDATE mock_payment_intents
         SET status = 'FAILED', failure_reason = $1, updated_at = NOW()
         WHERE id = $2 AND status = 'PENDING'
         RETURNING *`,
        ['Simulated payment failure (mock gateway). No money was added.', pendingIntent.id]
      );
      await logAuditEvent({
        client,
        actorId: userId,
        action: 'wallet_topup_failed',
        entityType: 'payment_intent',
        entityId: pendingIntent.id,
        severity: 'warn',
        meta: { amountPaise, reason: 'simulated_failure' },
      });
      return {
        intent: failedRes.rows[0],
        ledgerEntry: null,
        balancePaise: w.rows[0].balance_paise,
        replayed: false,
      };
    }

    // Step 2b: Atomic PENDING -> SUCCESS & credit wallet strictly once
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
    const successRes = await client.query(
      `UPDATE mock_payment_intents
       SET status = 'SUCCESS', ledger_id = $1, updated_at = NOW()
       WHERE id = $2 AND status = 'PENDING'
       RETURNING *`,
      [ledger.rows[0].id, pendingIntent.id]
    );
    await logAuditEvent({
      client,
      actorId: userId,
      action: 'wallet_topup_success',
      entityType: 'payment_intent',
      entityId: pendingIntent.id,
      meta: { amountPaise, balanceAfter: newBalance, ledgerId: ledger.rows[0].id },
    });

    return {
      intent: successRes.rows[0],
      ledgerEntry: ledger.rows[0],
      balancePaise: newBalance,
      replayed: false,
    };
  });
}

/** Issues a signed short-lived single-use payment QR after buyer approves the max amount. */
export async function createBuyerPaymentQr({ userId, maxAmountPaise, targetScope = 'any' }) {
  if (!['any', 'stall', 'event', 'casino_chips'].includes(targetScope)) {
    throw new HttpError(400, 'Please pick a valid payment type.', 'INVALID_SCOPE');
  }
  return withTransaction(async (client) => {
    const wRes = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [userId]);
    const balance = wRes.rows[0]?.balance_paise || 0;
    if (maxAmountPaise > balance) {
      throw new HttpError(
        409,
        `Not enough balance. Your wallet has ₹${(balance / 100).toFixed(0)}.`,
        'INSUFFICIENT_BALANCE'
      );
    }
    const qr = await issueWalletPaymentQr(client, { userId, maxAmountPaise, targetScope });
    await logAuditEvent({
      client,
      actorId: userId,
      action: 'payment_qr_created',
      entityType: 'qr_token',
      entityId: qr.jti,
      meta: { maxAmountPaise, targetScope },
    });
    return qr;
  });
}

/** Computes authoritative stall order total from DB menu prices. */
async function resolveStallOrderItems(client, { vendorUserId, vendorRole, stallId, items }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpError(400, 'Pick at least one menu item.', 'EMPTY_ORDER');
  }
  const stallRes = await client.query(
    'SELECT id, name, vendor_user_id, is_open FROM stalls WHERE id = $1',
    [stallId]
  );
  const stall = stallRes.rows[0];
  if (!stall) throw new HttpError(404, 'Stall not found.', 'STALL_NOT_FOUND');
  if (vendorRole !== 'admin' && stall.vendor_user_id !== vendorUserId) {
    throw new HttpError(403, 'You can only charge orders for your own stall.', 'NOT_STALL_OWNER');
  }
  if (!stall.is_open) {
    throw new HttpError(409, `${stall.name} is currently closed.`, 'STALL_CLOSED');
  }

  const menuIds = items.map((i) => i.menuItemId);
  const menuRes = await client.query(
    `SELECT id, name, price_paise, is_available FROM menu_items WHERE stall_id = $1 AND id = ANY($2::uuid[])`,
    [stallId, menuIds]
  );
  const menuMap = new Map(menuRes.rows.map((m) => [m.id, m]));

  let totalPaise = 0;
  const resolvedItems = items.map((reqItem) => {
    const m = menuMap.get(reqItem.menuItemId);
    if (!m) throw new HttpError(400, 'That item does not belong to this stall.', 'INVALID_MENU_ITEM');
    if (!m.is_available) throw new HttpError(409, `${m.name} is currently sold out.`, 'ITEM_UNAVAILABLE');
    if (!Number.isInteger(reqItem.quantity) || reqItem.quantity <= 0 || reqItem.quantity > 50) {
      throw new HttpError(400, 'Quantity must be between 1 and 50.', 'INVALID_QUANTITY');
    }
    totalPaise += m.price_paise * reqItem.quantity;
    return { menuItemId: m.id, name: m.name, unitPricePaise: m.price_paise, quantity: reqItem.quantity };
  });

  return { stall, resolvedItems, totalPaise };
}

export async function quoteStallOrder({ vendorUserId, vendorRole, stallId, items }) {
  return withTransaction((client) =>
    resolveStallOrderItems(client, { vendorUserId, vendorRole, stallId, items })
  );
}

/**
 * Shared atomic QR debit helper. Must be called inside withTransaction(client).
 * Always locks qr_tokens BEFORE wallets to prevent deadlocks under concurrent scans.
 */
async function debitWalletWithQr(
  client,
  { rawQrToken, totalPaise, idempotencyKey, actorUserId, entryType, targetType, expectedScope, eventId = null, clubId = null, stallId = null, orderId = null, note = '' }
) {
  const parsed = parseAndVerifyQrToken(rawQrToken, 'wallet_pay');

  const qrRes = await client.query(
    'SELECT * FROM qr_tokens WHERE jti = $1 FOR UPDATE',
    [parsed.jti]
  );
  const qrRow = qrRes.rows[0];
  if (!qrRow || qrRow.nonce_hash !== parsed.nonceHash || qrRow.signature !== parsed.signature) {
    throw new HttpError(403, 'This payment code is not valid.', 'INVALID_QR');
  }
  if (qrRow.used_at !== null) {
    throw new HttpError(409, 'This payment code has already been used.', 'QR_ALREADY_USED');
  }
  if (qrRow.expires_at && new Date(qrRow.expires_at).getTime() <= Date.now()) {
    throw new HttpError(410, 'This payment code has expired. Ask the guest to create a new one.', 'QR_EXPIRED');
  }
  if (qrRow.target_scope !== 'any' && expectedScope && qrRow.target_scope !== expectedScope) {
    throw new HttpError(403, 'This payment code cannot be used for this type of purchase.', 'QR_SCOPE_MISMATCH');
  }
  if (totalPaise > qrRow.max_amount_paise) {
    throw new HttpError(
      403,
      `Order total (₹${(totalPaise / 100).toFixed(0)}) is higher than the approved limit (₹${(qrRow.max_amount_paise / 100).toFixed(0)}).`,
      'EXCEEDS_QR_LIMIT'
    );
  }

  // Lock buyer wallet second
  const walletRes = await client.query(
    'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
    [qrRow.user_id]
  );
  if (walletRes.rowCount === 0 || walletRes.rows[0].balance_paise < totalPaise) {
    throw new HttpError(409, 'Not enough balance in the wallet.', 'INSUFFICIENT_BALANCE');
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
export async function redeemForStallOrder({ vendorUserId, vendorRole = 'vendor', stallId, items, rawQrToken, idempotencyKey }) {
  try {
    return await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
      if (existing.rowCount > 0) {
        if (vendorRole !== 'admin' && existing.rows[0].vendor_user_id !== vendorUserId) {
          throw new HttpError(409, 'This request key was already used.', 'IDEMPOTENCY_CONFLICT');
        }
        const orderItemsRes = await client.query(
          'SELECT menu_item_id AS "menuItemId", item_name AS name, unit_price_paise AS "unitPricePaise", quantity FROM order_items WHERE order_id = $1',
          [existing.rows[0].id]
        );
        return { order: existing.rows[0], items: orderItemsRes.rows, replayed: true };
      }

      const { stall, resolvedItems, totalPaise } = await resolveStallOrderItems(client, {
        vendorUserId,
        vendorRole,
        stallId,
        items,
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
        note: `Order at ${stall.name}`,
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

      await logAuditEvent({
        client,
        actorId: vendorUserId,
        action: 'stall_redeem',
        entityType: 'order',
        entityId: order.id,
        meta: { stallId, stallName: stall.name, totalPaise, walletUserId: debit.buyerUserId },
      });

      return { order, items: resolvedItems, stallName: stall.name, replayed: false };
    });
  } catch (err) {
    await logAuditEvent({
      actorId: vendorUserId,
      action: 'redeem_failed',
      entityType: 'stall',
      entityId: stallId,
      severity: 'warn',
      meta: { code: err.code || 'REDEEM_FAILED' },
    });
    throw err;
  }
}

function isOrganiserClub(ev, clubId) {
  return Boolean(clubId && (ev.club_id === clubId || ev.co_host_club_id === clubId));
}

/**
 * Direct one-step wallet payment for an attendee's own paid-event registration.
 * Locks registration + wallet rows, checks idempotency key, blocks double payment,
 * and refuses to charge a club's own account for its own (or co-hosted) event.
 */
export async function payRegistrationFromWallet({ userId, registrationId, idempotencyKey }) {
  return withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT * FROM wallet_ledger WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (existing.rowCount > 0) {
      if (existing.rows[0].wallet_user_id !== userId) {
        throw new HttpError(409, 'This request key was already used.', 'IDEMPOTENCY_CONFLICT');
      }
      const w = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [userId]);
      return {
        registrationId,
        paymentStatus: 'paid',
        totalPaise: Math.abs(existing.rows[0].amount_paise),
        balancePaise: w.rows[0]?.balance_paise ?? existing.rows[0].balance_after,
        ledgerEntry: existing.rows[0],
        replayed: true,
      };
    }

    const regRes = await client.query(
      `SELECT r.id, r.event_id, r.user_id, r.status, r.payment_status,
              e.title, e.club_id, e.co_host_club_id, e.wallet_mode, e.entry_fee_paise
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [registrationId]
    );
    const reg = regRes.rows[0];
    if (!reg) throw new HttpError(404, 'Registration not found.', 'REGISTRATION_NOT_FOUND');
    if (reg.user_id !== userId) {
      throw new HttpError(403, 'You can only pay for your own registration.', 'FORBIDDEN');
    }
    if (reg.status !== 'confirmed') {
      throw new HttpError(409, 'Only confirmed registrations can be paid.', 'NOT_CONFIRMED');
    }

    const uRes = await client.query('SELECT club_id FROM users WHERE id = $1', [userId]);
    if (isOrganiserClub(reg, uRes.rows[0]?.club_id)) {
      throw new HttpError(400, 'Your club does not need to pay for its own event.', 'OWN_CLUB_EVENT');
    }

    if (reg.wallet_mode === 'free' || reg.entry_fee_paise <= 0) {
      throw new HttpError(400, `${reg.title} is free and does not require payment.`, 'EVENT_IS_FREE');
    }
    if (reg.payment_status === 'paid') {
      throw new HttpError(409, 'This registration has already been paid.', 'ALREADY_PAID');
    }

    await client.query(
      'INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
      [userId]
    );
    const wRes = await client.query(
      'SELECT balance_paise FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const feePaise = reg.entry_fee_paise;
    if (wRes.rows[0].balance_paise < feePaise) {
      throw new HttpError(
        409,
        `Not enough balance. Top up your wallet first (need ₹${(feePaise / 100).toFixed(0)}, have ₹${(wRes.rows[0].balance_paise / 100).toFixed(0)}).`,
        'INSUFFICIENT_BALANCE'
      );
    }

    const newBalance = wRes.rows[0].balance_paise - feePaise;
    await client.query(
      'UPDATE wallets SET balance_paise = $1, updated_at = NOW() WHERE user_id = $2',
      [newBalance, userId]
    );

    const isCasino = reg.wallet_mode === 'play_coupons_no_cashout';
    const ledgerRes = await client.query(
      `INSERT INTO wallet_ledger
         (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key,
          event_id, club_id, actor_user_id, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $1, $9)
       RETURNING *`,
      [
        userId,
        isCasino ? 'play_chip_purchase' : 'redeem',
        isCasino ? 'casino_chips' : 'event',
        -feePaise,
        newBalance,
        idempotencyKey,
        reg.event_id,
        reg.club_id,
        `Entry fee paid for ${reg.title}`,
      ]
    );

    await client.query(
      `UPDATE registrations
       SET payment_status = 'paid', fee_paid_paise = $1, paid_ledger_id = $2, paid_at = NOW(), updated_at = NOW()
       WHERE id = $3`,
      [feePaise, ledgerRes.rows[0].id, reg.id]
    );

    await logAuditEvent({
      client,
      actorId: userId,
      action: 'wallet_debit',
      entityType: 'registration',
      entityId: reg.id,
      meta: { eventId: reg.event_id, eventTitle: reg.title, totalPaise: feePaise, walletUserId: userId },
    });

    return {
      registrationId: reg.id,
      eventId: reg.event_id,
      clubId: reg.club_id,
      coHostClubId: reg.co_host_club_id,
      eventTitle: reg.title,
      paymentStatus: 'paid',
      totalPaise: feePaise,
      balancePaise: newBalance,
      ledgerEntry: ledgerRes.rows[0],
      replayed: false,
    };
  });
}

/** Club redemption for its OWN or CO-HOSTED paid event (or casino play chips, no cash-out). */
export async function redeemForClubEvent({
  clubUser,
  eventId,
  registrationId = null,
  quantity = 1,
  rawQrToken,
  idempotencyKey,
}) {
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 20) {
    throw new HttpError(400, 'Quantity must be between 1 and 20.', 'INVALID_QUANTITY');
  }

  try {
    return await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM wallet_ledger WHERE idempotency_key = $1', [idempotencyKey]);
      if (existing.rowCount > 0) {
        return { ledgerEntry: existing.rows[0], totalPaise: Math.abs(existing.rows[0].amount_paise), replayed: true };
      }

      const evRes = await client.query(
        'SELECT id, title, club_id, co_host_club_id, wallet_mode, entry_fee_paise FROM events WHERE id = $1',
        [eventId]
      );
      const ev = evRes.rows[0];
      if (!ev) throw new HttpError(404, 'Event not found.', 'EVENT_NOT_FOUND');
      if (clubUser.role !== 'admin' && !isOrganiserClub(ev, clubUser.club_id)) {
        throw new HttpError(403, 'You can only accept payments for your own or co-hosted club events.', 'NOT_EVENT_CLUB');
      }
      if (ev.wallet_mode === 'free' || ev.entry_fee_paise <= 0) {
        throw new HttpError(400, `${ev.title} is free and does not require payment.`, 'EVENT_IS_FREE');
      }

      // Optional registration link: lock row and prevent double-charging any registration.
      let reg = null;
      if (registrationId) {
        const regRes = await client.query(
          'SELECT id, event_id, user_id, payment_status FROM registrations WHERE id = $1 FOR UPDATE',
          [registrationId]
        );
        reg = regRes.rows[0];
        if (!reg) throw new HttpError(404, 'Registration not found.', 'REGISTRATION_NOT_FOUND');
        if (reg.event_id !== ev.id) {
          throw new HttpError(400, 'That registration is for a different event.', 'REGISTRATION_MISMATCH');
        }
        if (reg.payment_status === 'paid') {
          throw new HttpError(409, 'This registration has already been paid.', 'ALREADY_PAID');
        }
      }

      const isCasino = ev.wallet_mode === 'play_coupons_no_cashout';
      // Fixed entry fee (no quantity selector) for regular paid events; quantity allowed ONLY for casino chips
      const effQuantity = isCasino && !reg ? quantity : 1;
      const totalPaise = ev.entry_fee_paise * effQuantity;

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
          ? `${quantity}x Casino play chips (no cash-out)`
          : reg
            ? `Entry fee paid for ${ev.title} (registration)`
            : `${quantity}x Entry for ${ev.title}`,
      });

      if (reg) {
        if (reg.user_id && reg.user_id !== debit.buyerUserId) {
          throw new HttpError(403, 'That payment code belongs to a different attendee account.', 'BUYER_MISMATCH');
        }
        await client.query(
          `UPDATE registrations
           SET payment_status = 'paid', fee_paid_paise = $1, paid_ledger_id = $2, paid_at = NOW(), updated_at = NOW()
           WHERE id = $3`,
          [totalPaise, debit.ledgerEntry.id, reg.id]
        );
      }

      if (isCasino) {
        const chipsGranted = effQuantity * 100;
        await client.query(
          'INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING',
          [debit.buyerUserId]
        );
        await client.query(
          'UPDATE casino_chip_balances SET chip_balance = chip_balance + $1, updated_at = NOW() WHERE user_id = $2',
          [chipsGranted, debit.buyerUserId]
        );
      }

      await logAuditEvent({
        client,
        actorId: clubUser.id,
        action: 'event_redeem',
        entityType: 'event',
        entityId: ev.id,
        meta: { eventTitle: ev.title, totalPaise, quantity: effQuantity, walletUserId: debit.buyerUserId },
      });

      return {
        eventId: ev.id,
        eventTitle: ev.title,
        coHostClubId: ev.co_host_club_id || null,
        registrationId: reg?.id || null,
        paymentStatus: reg ? 'paid' : null,
        quantity: effQuantity,
        totalPaise,
        walletMode: ev.wallet_mode,
        chipsGranted: isCasino ? effQuantity * 100 : 0,
        ledgerEntry: debit.ledgerEntry,
        replayed: false,
      };
    });
  } catch (err) {
    await logAuditEvent({
      actorId: clubUser?.id,
      action: 'redeem_failed',
      entityType: 'event',
      entityId: eventId,
      severity: 'warn',
      meta: { code: err.code || 'REDEEM_FAILED' },
    });
    throw err;
  }
}

export async function listVendorSales(vendorUserId, isAdmin = false) {
  const res = isAdmin
    ? await query(`
        SELECT o.id, o.total_paise, o.created_at, s.name AS stall_name, u.name AS buyer_name
        FROM orders o
        JOIN stalls s ON s.id = o.stall_id
        JOIN users u ON u.id = o.buyer_user_id
        ORDER BY o.created_at DESC
        LIMIT 50`)
    : await query(
        `SELECT o.id, o.total_paise, o.created_at, s.name AS stall_name, u.name AS buyer_name
         FROM orders o
         JOIN stalls s ON s.id = o.stall_id
         JOIN users u ON u.id = o.buyer_user_id
         WHERE s.vendor_user_id = $1
         ORDER BY o.created_at DESC
         LIMIT 50`,
        [vendorUserId]
      );
  return res.rows;
}

export async function listClubPaidEvents(clubId, isAdmin = false) {
  const res = isAdmin
    ? await query(
        `SELECT id, title, wallet_mode, entry_fee_paise, poster_url
         FROM events WHERE wallet_mode <> 'free' AND entry_fee_paise > 0 ORDER BY title`)
    : await query(
        `SELECT id, title, wallet_mode, entry_fee_paise, poster_url
         FROM events
         WHERE (club_id = $1 OR co_host_club_id = $1)
           AND wallet_mode <> 'free' AND entry_fee_paise > 0
         ORDER BY title`,
        [clubId]
      );
  return res.rows;
}

export async function listClubEventRedemptions(clubId, isAdmin = false) {
  const res = isAdmin
    ? await query(
        `SELECT l.id, l.amount_paise, l.entry_type, l.note, l.created_at,
                e.title AS event_title, u.name AS buyer_name
         FROM wallet_ledger l
         JOIN events e ON e.id = l.event_id
         JOIN users u ON u.id = l.wallet_user_id
         WHERE l.target_type IN ('event', 'casino_chips')
         ORDER BY l.created_at DESC LIMIT 50`)
    : await query(
        `SELECT l.id, l.amount_paise, l.entry_type, l.note, l.created_at,
                e.title AS event_title, u.name AS buyer_name
         FROM wallet_ledger l
         JOIN events e ON e.id = l.event_id
         JOIN users u ON u.id = l.wallet_user_id
         WHERE (e.club_id = $1 OR e.co_host_club_id = $1)
           AND l.target_type IN ('event', 'casino_chips')
         ORDER BY l.created_at DESC LIMIT 50`,
        [clubId]
      );
  return res.rows;
}

export async function getAdminSalesOverview() {
  const [totalsRes, stallSalesRes, eventSalesRes, txRes, countsRes] = await Promise.all([
    query(`
      SELECT
        COALESCE(SUM(CASE WHEN entry_type = 'topup' THEN amount_paise ELSE 0 END), 0)::int AS total_topups_paise,
        COALESCE(SUM(CASE WHEN target_type = 'stall' THEN ABS(amount_paise) ELSE 0 END), 0)::int AS stall_sales_paise,
        COALESCE(SUM(CASE WHEN target_type IN ('event', 'casino_chips') THEN ABS(amount_paise) ELSE 0 END), 0)::int AS event_sales_paise,
        COALESCE(SUM(CASE WHEN target_type IN ('stall', 'event', 'casino_chips') THEN ABS(amount_paise) ELSE 0 END), 0)::int AS total_income_paise,
        COUNT(*)::int AS total_transactions
      FROM wallet_ledger
    `),
    query(`
      SELECT s.id, s.name, COUNT(o.id)::int AS orders_count,
             COALESCE(SUM(o.total_paise), 0)::int AS sales_paise
      FROM stalls s
      LEFT JOIN orders o ON o.stall_id = s.id
      GROUP BY s.id, s.name
      ORDER BY sales_paise DESC, s.name ASC
    `),
    query(`
      SELECT e.id, e.title, e.wallet_mode,
             COUNT(l.id)::int AS payments_count,
             COALESCE(SUM(ABS(l.amount_paise)), 0)::int AS sales_paise
      FROM events e
      LEFT JOIN wallet_ledger l ON l.event_id = e.id AND l.target_type IN ('event', 'casino_chips')
      WHERE e.wallet_mode <> 'free'
      GROUP BY e.id, e.title, e.wallet_mode
      ORDER BY sales_paise DESC, e.title ASC
    `),
    query(`
      SELECT l.id, l.entry_type, l.target_type, l.amount_paise, l.balance_after,
             l.note, l.created_at, l.stall_id, l.event_id,
             buyer.name AS buyer_name,
             s.name AS stall_name,
             e.title AS event_title
      FROM wallet_ledger l
      JOIN users buyer ON buyer.id = l.wallet_user_id
      LEFT JOIN stalls s ON s.id = l.stall_id
      LEFT JOIN events e ON e.id = l.event_id
      ORDER BY l.created_at DESC
      LIMIT 150
    `),
    query(`
      SELECT
        (SELECT COUNT(*)::int FROM registrations WHERE status = 'confirmed') AS confirmed_registrations,
        (SELECT COUNT(*)::int FROM checkins) AS total_checkins
    `),
  ]);

  return {
    totals: totalsRes.rows[0],
    activity: countsRes.rows[0],
    byStall: stallSalesRes.rows,
    byEvent: eventSalesRes.rows,
    transactions: txRes.rows,
  };
}
