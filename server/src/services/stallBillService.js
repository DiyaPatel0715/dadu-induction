import { randomUUID } from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { logAuditEvent } from './auditService.js';
import { debitWallet, quoteStallOrder, recordStallOrder } from './walletService.js';

const billQuery = `SELECT b.*, s.name AS stall_name, s.is_open, s.vendor_user_id AS stall_vendor_id
                   FROM stall_bills b
                   JOIN stalls s ON s.id = b.stall_id`;

function describeBill(bill) {
  return {
    id: bill.id,
    stallName: bill.stall_name,
    items: bill.items,
    totalPaise: bill.total_paise,
    status: bill.order_id ? 'paid' : bill.cancelled_at ? 'cancelled' : 'pending',
  };
}

async function readBill(dbQuery, id, lock = false) {
  const result = await dbQuery(
    `${billQuery} WHERE b.id = $1${lock ? ' FOR UPDATE OF b FOR SHARE OF s' : ''}`,
    [id]
  );
  if (!result.rowCount) throw new HttpError(404, 'Stall bill not found.', 'BILL_NOT_FOUND');
  return result.rows[0];
}

function assertVendor(bill, user) {
  if (bill.vendor_user_id !== user.id) {
    throw new HttpError(403, 'This bill belongs to another vendor.', 'FORBIDDEN');
  }
}

export async function createStallBill({ user, stallId, items, requestKey }) {
  const find = () => query(
    `${billQuery} WHERE b.vendor_user_id = $1 AND b.request_key = $2`, [user.id, requestKey]
  );
  const existing = await find();
  if (existing.rowCount) return describeBill(existing.rows[0]);

  const quote = await quoteStallOrder({ vendorUserId: user.id, vendorRole: user.role, stallId, items });
  if (quote.totalPaise <= 0 || quote.totalPaise > 1_000_000) {
    throw new HttpError(400, 'The bill total must be above ₹0 and at most ₹10,000.', 'INVALID_TOTAL');
  }
  await query(
    `INSERT INTO stall_bills (stall_id, vendor_user_id, request_key, items, total_paise)
     VALUES ($1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (vendor_user_id, request_key) DO NOTHING`,
    [stallId, user.id, requestKey, JSON.stringify(quote.resolvedItems), quote.totalPaise]
  );
  return describeBill((await find()).rows[0]);
}

export async function getVendorBill(id, user) {
  const bill = await readBill(query, id);
  assertVendor(bill, user);
  return describeBill(bill);
}

export async function cancelStallBill(id, user) {
  return withTransaction(async (client) => {
    const bill = await readBill(client.query.bind(client), id, true);
    assertVendor(bill, user);
    if (!bill.order_id && !bill.cancelled_at) {
      await client.query('UPDATE stall_bills SET cancelled_at = NOW() WHERE id = $1', [id]);
      bill.cancelled_at = true;
    }
    return describeBill(bill);
  });
}

export async function previewStallBill(id) {
  return describeBill(await readBill(query, id));
}

export async function payStallBill(id, userId) {
  return withTransaction(async (client) => {
    const bill = await readBill(client.query.bind(client), id, true);
    if (bill.order_id) {
      // Read the committed order in a new statement after acquiring the bill lock.
      const order = await client.query('SELECT buyer_user_id FROM orders WHERE id = $1', [bill.order_id]);
      if (order.rows[0]?.buyer_user_id !== userId) {
        throw new HttpError(409, 'This bill has already been paid.', 'BILL_ALREADY_PAID');
      }
      const balance = await client.query('SELECT balance_paise FROM wallets WHERE user_id = $1', [userId]);
      return { bill: describeBill(bill), balancePaise: balance.rows[0].balance_paise, replayed: true };
    }
    if (bill.cancelled_at) throw new HttpError(409, 'This bill was cancelled.', 'BILL_CANCELLED');
    if (!bill.is_open) throw new HttpError(409, 'This stall is currently closed.', 'STALL_CLOSED');

    const idempotencyKey = `stall-bill-${randomUUID()}`;
    const order = await recordStallOrder(client, {
      stallId: bill.stall_id, buyerUserId: userId, vendorUserId: bill.stall_vendor_id || bill.vendor_user_id,
      totalPaise: bill.total_paise, idempotencyKey, items: bill.items,
    });
    const debit = await debitWallet(client, {
      userId, totalPaise: bill.total_paise, idempotencyKey, targetType: 'stall',
      stallId: bill.stall_id, orderId: order.id, note: `Order at ${bill.stall_name}`,
    });
    await client.query('UPDATE stall_bills SET order_id = $1 WHERE id = $2', [order.id, id]);
    await logAuditEvent({
      client, actorId: userId, action: 'stall_redeem', entityType: 'order', entityId: order.id,
      meta: { stallId: bill.stall_id, totalPaise: bill.total_paise, walletUserId: userId },
    });
    return {
      bill: describeBill({ ...bill, order_id: order.id }),
      balancePaise: debit.newBalancePaise,
      replayed: false,
    };
  });
}
