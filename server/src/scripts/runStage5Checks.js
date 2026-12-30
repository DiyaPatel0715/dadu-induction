import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { pool, query } from '../db/pool.js';
import {
  createBuyerPaymentQr,
  getWalletSummary,
  redeemForClubEvent,
  redeemForStallOrder,
  topUpWallet,
} from '../services/walletService.js';

async function run() {
  try {
    const attendee = (await query(`SELECT id FROM users WHERE email = 'attendee@pearl.demo'`)).rows[0];
    const vendor1 = (await query(`SELECT id, role FROM users WHERE email = 'vendor@pearl.demo'`)).rows[0];
    const vendor2 = (await query(`SELECT id, role FROM users WHERE email = 'vendor2@pearl.demo'`)).rows[0];
    const lsdUser = (await query(`SELECT id, role, club_id FROM users WHERE email = 'club@pearl.demo'`)).rows[0];
    const doraUser = (await query(`SELECT id, role, club_id FROM users WHERE email = 'dora@pearl.demo'`)).rows[0];
    const cypherUser = (await query(`SELECT id, role, club_id FROM users WHERE email = 'cypher@pearl.demo'`)).rows[0];

    const stall1 = (await query(`SELECT id FROM stalls WHERE svg_group_id = 'stall-1'`)).rows[0];
    const vegMomos = (await query(`SELECT id, price_paise FROM menu_items WHERE stall_id = $1 AND name = 'Veg Momos'`, [stall1.id])).rows[0];
    const chickenMomos = (await query(`SELECT id, price_paise FROM menu_items WHERE stall_id = $1 AND name = 'Chicken Momos'`, [stall1.id])).rows[0];
    const basementRave = (await query(`SELECT id, entry_fee_paise FROM events WHERE slug = 'basement-rave'`)).rows[0];
    const casinoRooms = (await query(`SELECT id, entry_fee_paise FROM events WHERE slug = 'casino-rooms'`)).rows[0];

    // Starting seeded balance is ₹500 (50000 paise)
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 50000);

    // 1. Repeated top-up request with same Idempotency-Key credits ONCE
    const topupKey = `test-topup-${crypto.randomUUID()}`;
    const t1 = await topUpWallet({ userId: attendee.id, amountPaise: 10000, idempotencyKey: topupKey });
    const t2 = await topUpWallet({ userId: attendee.id, amountPaise: 10000, idempotencyKey: topupKey });
    assert.equal(t1.replayed, false);
    assert.equal(t2.replayed, true);
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 60000);
    console.log('[PASS] Repeated top-up with same Idempotency-Key credited once (balance ₹600)');

    // 2. Forged / altered QR code fails
    const goodQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 20000, targetScope: 'stall' });
    const parts = goodQr.token.split('.');
    parts[4] = '100'; // tamper approved max amount
    const forgedToken = parts.join('.');
    await assert.rejects(
      () => redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }],
        rawQrToken: forgedToken,
        idempotencyKey: `forged-${crypto.randomUUID()}`,
      }),
      (err) => err.code === 'INVALID_QR_SIGNATURE'
    );
    console.log('[PASS] Forged/tampered QR code rejected (INVALID_QR_SIGNATURE)');

    // 3. Expired QR code fails
    const expQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 20000, targetScope: 'stall' });
    await query(`UPDATE qr_tokens SET expires_at = NOW() - INTERVAL '5 seconds' WHERE jti = $1`, [expQr.jti]);
    await assert.rejects(
      () => redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }],
        rawQrToken: expQr.token,
        idempotencyKey: `expired-${crypto.randomUUID()}`,
      }),
      (err) => err.code === 'QR_EXPIRED'
    );
    console.log('[PASS] Expired QR code rejected (QR_EXPIRED)');

    // 4. Exceeding buyer-approved limit fails
    const lowQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 5000, targetScope: 'stall' });
    await assert.rejects(
      () => redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }], // ₹80 > ₹50 limit
        rawQrToken: lowQr.token,
        idempotencyKey: `limit-${crypto.randomUUID()}`,
      }),
      (err) => err.code === 'EXCEEDS_QR_LIMIT'
    );
    console.log('[PASS] Order exceeding buyer-approved QR limit rejected (EXCEEDS_QR_LIMIT)');

    // 5. Another vendor's stall fails
    await assert.rejects(
      () => redeemForStallOrder({
        vendorUserId: vendor2.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }],
        rawQrToken: goodQr.token,
        idempotencyKey: `wrongvendor-${crypto.randomUUID()}`,
      }),
      (err) => err.code === 'NOT_STALL_OWNER'
    );
    console.log('[PASS] Another vendor blocked from redeeming at stall-1 (NOT_STALL_OWNER)');

    // 6. Parallel double-scan of the SAME QR -> 1 succeeds, 1 rejected (QR_ALREADY_USED), charged once
    const raceResults = await Promise.allSettled([
      redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }], // ₹80
        rawQrToken: goodQr.token,
        idempotencyKey: `dbl-a-${crypto.randomUUID()}`,
      }),
      redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: vegMomos.id, quantity: 1 }],
        rawQrToken: goodQr.token,
        idempotencyKey: `dbl-b-${crypto.randomUUID()}`,
      }),
    ]);
    console.log('--- Parallel double-scan of same QR ---');
    raceResults.forEach((r, i) => {
      console.log(`  Scan ${i + 1}: ${r.status === 'fulfilled' ? 'SUCCEEDED (₹80 charged)' : `REJECTED (${r.reason.code}: ${r.reason.message})`}`);
    });
    assert.equal(raceResults.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(raceResults.filter((r) => r.status === 'rejected')[0].reason.code, 'QR_ALREADY_USED');
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 52000);
    console.log('[PASS] Double-scan blocked, charged once (balance ₹520)');

    // 7. Network-drop retry with SAME Idempotency-Key returns existing order without double-charging
    const retryKey = `retry-${crypto.randomUUID()}`;
    const retryQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 20000, targetScope: 'stall' });
    const o1 = await redeemForStallOrder({
      vendorUserId: vendor1.id,
      stallId: stall1.id,
      items: [{ menuItemId: vegMomos.id, quantity: 1 }], // ₹80 -> balance ₹440
      rawQrToken: retryQr.token,
      idempotencyKey: retryKey,
    });
    const o2 = await redeemForStallOrder({
      vendorUserId: vendor1.id,
      stallId: stall1.id,
      items: [{ menuItemId: vegMomos.id, quantity: 1 }],
      rawQrToken: retryQr.token,
      idempotencyKey: retryKey,
    });
    assert.equal(o1.replayed, false);
    assert.equal(o2.replayed, true);
    assert.equal(o1.order.id, o2.order.id);
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 44000);
    console.log('[PASS] Repeated stall checkout with same Idempotency-Key replayed safely (balance ₹440)');

    // 8. Club paid event redemption: Cypher blocked from LSD's Basement Rave; LSD succeeds (₹100 -> ₹340)
    const evQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 10000, targetScope: 'event' });
    await assert.rejects(
      () => redeemForClubEvent({
        clubUser: cypherUser,
        eventId: basementRave.id,
        quantity: 1,
        rawQrToken: evQr.token,
        idempotencyKey: `wrongclub-${crypto.randomUUID()}`,
      }),
      (err) => err.code === 'NOT_EVENT_CLUB'
    );
    const lsdOk = await redeemForClubEvent({
      clubUser: lsdUser,
      eventId: basementRave.id,
      quantity: 1,
      rawQrToken: evQr.token,
      idempotencyKey: `lsd-${crypto.randomUUID()}`,
    });
    assert.equal(lsdOk.totalPaise, 10000);
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 34000);
    console.log('[PASS] Another club blocked (NOT_EVENT_CLUB); LSD redeemed Basement Rave ₹100 (balance ₹340)');

    // 9. DoRA Casino play chips (₹50 -> +100 play chips, balance ₹290)
    const casinoQr = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 5000, targetScope: 'casino_chips' });
    const casinoOk = await redeemForClubEvent({
      clubUser: doraUser,
      eventId: casinoRooms.id,
      quantity: 1,
      rawQrToken: casinoQr.token,
      idempotencyKey: `dora-${crypto.randomUUID()}`,
    });
    assert.equal(casinoOk.chipsGranted, 100);
    const afterCasino = await getWalletSummary(attendee.id);
    assert.equal(afterCasino.balancePaise, 29000);
    assert.equal(afterCasino.casinoChips, 100);
    console.log('[PASS] DoRA redeemed Casino play chips (₹50 -> +100 chips, balance ₹290)');

    // 10. Parallel spending with 2 DIFFERENT valid QRs (each ₹220 on ₹290 balance) -> 1 wins, 1 INSUFFICIENT_BALANCE, balance ₹70 (never negative!)
    const pQr1 = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 25000, targetScope: 'stall' });
    const pQr2 = await createBuyerPaymentQr({ userId: attendee.id, maxAmountPaise: 25000, targetScope: 'stall' });
    const spendRace = await Promise.allSettled([
      redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: chickenMomos.id, quantity: 2 }], // ₹220
        rawQrToken: pQr1.token,
        idempotencyKey: `par-1-${crypto.randomUUID()}`,
      }),
      redeemForStallOrder({
        vendorUserId: vendor1.id,
        stallId: stall1.id,
        items: [{ menuItemId: chickenMomos.id, quantity: 2 }], // ₹220
        rawQrToken: pQr2.token,
        idempotencyKey: `par-2-${crypto.randomUUID()}`,
      }),
    ]);
    console.log('--- Parallel spending with 2 valid QRs (₹220 each, balance ₹290) ---');
    spendRace.forEach((r, i) => {
      console.log(`  Spend ${i + 1}: ${r.status === 'fulfilled' ? 'SUCCEEDED (₹220 charged)' : `REJECTED (${r.reason.code}: ${r.reason.message})`}`);
    });
    assert.equal(spendRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(spendRace.filter((r) => r.status === 'rejected')[0].reason.code, 'INSUFFICIENT_BALANCE');
    assert.equal((await getWalletSummary(attendee.id)).balancePaise, 7000);
    console.log('[PASS] Parallel overspend blocked; final balance ₹70 (never negative)');

    // 11. Append-only ledger immutability enforced by Postgres trigger
    await assert.rejects(
      () => query(`UPDATE wallet_ledger SET amount_paise = 999999 WHERE wallet_user_id = $1`, [attendee.id]),
      (err) => err.code === '55000'
    );
    await assert.rejects(
      () => query(`DELETE FROM wallet_ledger WHERE wallet_user_id = $1`, [attendee.id]),
      (err) => err.code === '55000'
    );
    console.log('[PASS] Append-only ledger blocks UPDATE and DELETE (trigger 55000)');

    console.log('\nALL STAGE 5 WALLET & QR SECURITY TESTS PASSED (on isolated pearl_fest_test DB).');
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
