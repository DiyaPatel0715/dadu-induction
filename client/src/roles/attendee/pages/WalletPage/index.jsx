import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrDisplay } from '../../../../shared/components/QrDisplay.jsx';
import { ATTENDEE_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import {
  formatDateIST,
  formatRupees,
  formatTimeIST,
} from '../../../../shared/utils/time.js';
import { StallPayment } from './StallPayment.jsx';
import './WalletPage.css';

function newKey(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function WalletPage() {
  const [wallet, setWallet] = useState(null);
  const [paidEvents, setPaidEvents] = useState([]);

  const [topupRupees, setTopupRupees] = useState('200');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const topupKeyRef = useRef(newKey('topup'));

  const [selectedEventId, setSelectedEventId] = useState('');
  const [eventQty, setEventQty] = useState(1);
  const [approved, setApproved] = useState(false);

  const [activeQr, setActiveQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadWallet = useCallback(async () => {
    try {
      setWallet(await apiFetch('/attendee/wallet'));
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadWallet();
    apiFetch('/attendee/paid-events')
      .then(({ events }) => {
        setPaidEvents(events);
        setSelectedEventId(events[0]?.id || '');
      })
      .catch((err) => setError(err.message));
  }, [loadWallet]);

  const activeEvent = paidEvents.find((event) => event.id === selectedEventId);
  const isCasino = activeEvent?.wallet_mode === 'play_coupons_no_cashout';
  const estimatedPaise = (activeEvent?.entry_fee_paise || 0) * (isCasino ? eventQty : 1);

  async function refreshAfterPurchase(balancePaise) {
    setWallet((current) => current && { ...current, balancePaise });
    await loadWallet();
  }

  async function handleTopup(amountRupees) {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const paise = Math.round(Number(amountRupees) * 100);
      const res = await apiFetch('/attendee/wallet/topup', {
        method: 'POST',
        headers: { 'Idempotency-Key': topupKeyRef.current },
        body: {
          amountPaise: paise,
          note: 'Mock coupon top-up',
          simulateFailure,
        },
      });
      topupKeyRef.current = newKey('topup');
      if (res.intent?.status === 'FAILED') {
        setError('Payment FAILED (simulated). No money was added to your wallet.');
      } else {
        setSuccess(
          res.replayed
            ? 'That top-up was already added.'
            : `Payment SUCCESS — added ${formatRupees(paise)} (mock coupons) to your wallet.`
        );
      }
      await loadWallet();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateQr() {
    setError('');
    setSuccess('');
    if (!estimatedPaise || estimatedPaise < 100) {
      setError('Choose a paid event first.');
      return;
    }
    if (!approved) {
      setError('Tick the box to approve the maximum amount first.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/attendee/wallet/qr', {
        method: 'POST',
        body: {
          maxAmountPaise: estimatedPaise,
          targetScope: isCasino ? 'casino_chips' : 'event',
          approved: true,
        },
      });
      setActiveQr(res.qr);
      setApproved(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Mock Payments Only"
          title="Coupon Wallet"
          subtitle="Top up mock coupons, pay food stall bills and view your event passes."
          tone="cyan"
        />
        <RoleTabs tabs={ATTENDEE_TABS} label="Attendee sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        <section className="dash-stats-grid wal-stats-2">
          <StatTile
            icon={DashIcons.ticket}
            value={wallet ? formatRupees(wallet.balancePaise) : '—'}
            label="Wallet Balance (mock ₹)"
            tone="cyan"
          />
          <StatTile
            icon={DashIcons.spark}
            value={wallet ? wallet.casinoChips : '—'}
            label="Casino Play Chips (no cash-out)"
            tone="yellow"
          />
        </section>

        <Link to="/attendee/passes" className="pearl-btn pearl-btn-secondary">View saved event passes</Link>

        <div className="dash-cols-equal">
          {/* Mock Top-up */}
          <section className="pearl-panel wal-card">
            <h2 className="dash-section-title">Mock Top-up</h2>
            <p className="dash-meta">
              No real money is charged. Pick a quick amount or type your own.
            </p>
            <div className="wal-quick-row">
              {['100', '200', '500'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="pearl-btn pearl-btn-secondary wal-amt-btn"
                  disabled={busy}
                  onClick={() => handleTopup(amt)}
                >
                  + ₹{amt}
                </button>
              ))}
            </div>
            <div className="wal-custom-topup">
              <label className="sr-only" htmlFor="wal-topup">Custom top-up amount in rupees</label>
              <input
                id="wal-topup"
                type="number"
                min={1}
                max={10000}
                className="pearl-input"
                value={topupRupees}
                onChange={(e) => setTopupRupees(e.target.value)}
              />
              <button
                type="button"
                className="pearl-btn pearl-btn-primary"
                disabled={busy}
                onClick={() => handleTopup(topupRupees)}
              >
                Add mock ₹
              </button>
            </div>
            <label className="wal-check-label" style={{ marginTop: '0.75rem' }}>
              <input
                type="checkbox"
                checked={simulateFailure}
                onChange={(e) => setSimulateFailure(e.target.checked)}
              />
              <span>Simulate payment failure</span>
            </label>
            {wallet?.paymentIntents?.length > 0 && (
              <div style={{ marginTop: '0.85rem' }}>
                <p className="pearl-label" style={{ marginBottom: '0.35rem' }}>Recent top-up attempts</p>
                <ul className="dash-list">
                  {wallet.paymentIntents.slice(0, 4).map((pi) => (
                    <li key={pi.id} className="dash-list-row" style={{ padding: '0.4rem 0' }}>
                      <div className="dash-list-top">
                        <span>{formatRupees(pi.amount_paise)}</span>
                        <span
                          className={`pearl-chip ${
                            pi.status === 'SUCCESS'
                              ? 'pearl-chip-cyan'
                              : pi.status === 'FAILED'
                                ? 'pearl-chip-pink'
                                : 'pearl-chip-yellow'
                          }`}
                        >
                          {pi.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <StallPayment balancePaise={wallet?.balancePaise || 0} onPaid={refreshAfterPurchase} />
        </div>

        <details className="pearl-panel">
          <summary className="dash-section-title">Door payments and casino play coupons</summary>
          <section className="wal-card">
            <p className="dash-meta">Show this QR only at a club desk or casino table. For food stalls, use Pay a food stall above and scan the stall’s QR. Event fees paid at registration are already recorded.</p>
            <div className="wal-picker">
              <label className="pearl-label" htmlFor="wal-event">Choose event</label>
              <select
                id="wal-event"
                className="pearl-input"
                value={selectedEventId}
                disabled={!paidEvents.length || busy}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  setApproved(false);
                  setActiveQr(null);
                  setEventQty(1);
                }}
              >
                {!paidEvents.length && <option value="">No paid events</option>}
                {paidEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} — {formatRupees(ev.entry_fee_paise)}
                  </option>
                ))}
              </select>
              {isCasino && (
                <div>
                  <label className="pearl-label" htmlFor="wal-packs">Play coupon packs (no cash-out)</label>
                  <input id="wal-packs" type="number" className="pearl-input" min={1} max={20}
                    disabled={busy} value={eventQty} onChange={(e) => {
                      setEventQty(Math.min(20, Math.max(1, Number(e.target.value) || 1)));
                      setApproved(false);
                      setActiveQr(null);
                    }}
                  />
                </div>
              )}
            </div>
            <div className={`wal-approve-box ${estimatedPaise < 100 ? 'is-empty' : ''}`}>
              <div className="wal-total-row">
                <span>Maximum charge</span>
                <strong className="wal-total">
                  {estimatedPaise > 0 ? formatRupees(estimatedPaise) : '₹0'}
                </strong>
              </div>
              <label className="wal-check-label">
                <input
                  type="checkbox"
                  checked={approved && estimatedPaise >= 100}
                  disabled={estimatedPaise < 100}
                  onChange={(e) => setApproved(e.target.checked)}
                />
                <span>
                  {estimatedPaise > 0
                    ? `I approve paying up to ${formatRupees(estimatedPaise)} with this code.`
                    : 'Choose a paid event or coupon pack.'}
                </span>
              </label>
              <button
                type="button"
                className="pearl-btn pearl-btn-yellow"
                disabled={busy || !approved || estimatedPaise < 100}
                onClick={handleGenerateQr}
              >
                Show Payment QR
              </button>
            </div>

            {activeQr && <QrDisplay qr={activeQr} onNewCode={handleGenerateQr} />}
          </section>
        </details>

        {/* Transaction history */}
        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Transaction History</h2>
          </div>
          {!wallet || wallet.history.length === 0 ? (
            <EmptyState
              icon="₹"
              title="No transactions yet"
              body="Top up mock coupons above to start paying at stalls and events."
            />
          ) : (
            <ul className="dash-list">
              {wallet.history.map((tx) => {
                const isCredit = tx.amount_paise > 0;
                return (
                  <li key={tx.id} className="dash-list-row wal-tx-row">
                    <div>
                      <strong>{tx.note || tx.stall_name || tx.event_title || tx.entry_type}</strong>
                      <p className="dash-meta">
                        {formatDateIST(tx.created_at)} {formatTimeIST(tx.created_at)} · Balance after {formatRupees(tx.balance_after)}
                      </p>
                    </div>
                    <strong className={isCredit ? 'wal-credit' : 'wal-debit'}>
                      {isCredit ? '+' : '−'}{formatRupees(Math.abs(tx.amount_paise))}
                    </strong>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
