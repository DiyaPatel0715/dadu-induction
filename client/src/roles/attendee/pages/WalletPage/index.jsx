import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  formatWaitEstimate,
  sortMenuByWait,
} from '../../../../shared/utils/time.js';
import './WalletPage.css';

function newKey(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function WalletPage() {
  const [searchParams] = useSearchParams();
  const linkedEventId = searchParams.get('eventId') || '';
  const [wallet, setWallet] = useState(null);
  const [stalls, setStalls] = useState([]);
  const [paidEvents, setPaidEvents] = useState([]);

  const [topupRupees, setTopupRupees] = useState('200');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const topupKeyRef = useRef(newKey('topup'));

  const [mode, setMode] = useState(linkedEventId ? 'event' : 'stall'); // 'stall' | 'event' | 'custom'
  const [stallId, setStallId] = useState('');
  const [sortByWait, setSortByWait] = useState(false);
  const [cart, setCart] = useState({});
  const [selectedEventId, setSelectedEventId] = useState(linkedEventId);
  const [eventQty, setEventQty] = useState(1);
  const [customMax, setCustomMax] = useState('200');
  const [approved, setApproved] = useState(false);

  const [activeQr, setActiveQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [wRes, sRes, eRes] = await Promise.all([
        apiFetch('/attendee/wallet'),
        apiFetch('/stalls'),
        apiFetch('/attendee/paid-events'),
      ]);
      setWallet(wRes);
      setStalls(sRes.stalls || []);
      setPaidEvents(eRes.events || []);
      if (!stallId && sRes.stalls?.[0]) setStallId(sRes.stalls[0].id);
      if (!selectedEventId && eRes.events?.[0]) setSelectedEventId(eRes.events[0].id);
    } catch (err) {
      setError(err.message);
    }
  }, [stallId, selectedEventId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Live SSE updates when vendors change wait times or availability (no page reload)
  useEffect(() => {
    const stream = new EventSource('/api/stalls/stream');
    stream.addEventListener('updated', () => {
      apiFetch('/stalls')
        .then((sRes) => setStalls(sRes.stalls || []))
        .catch(() => {});
    });
    return () => stream.close();
  }, []);

  const activeStall = stalls.find((s) => s.id === stallId);
  const activeEvent = paidEvents.find((e) => e.id === selectedEventId);

  const estimatedPaise = useMemo(() => {
    if (mode === 'stall' && activeStall) {
      return activeStall.items.reduce(
        (sum, item) => sum + item.price_paise * (cart[item.id] || 0),
        0
      );
    }
    if (mode === 'event' && activeEvent) {
      return activeEvent.entry_fee_paise * eventQty;
    }
    return Math.round(Number(customMax || 0) * 100);
  }, [mode, activeStall, cart, activeEvent, eventQty, customMax]);

  const targetScope = useMemo(() => {
    if (mode === 'stall') return 'stall';
    if (mode === 'event' && activeEvent) {
      return activeEvent.wallet_mode === 'play_coupons_no_cashout' ? 'casino_chips' : 'event';
    }
    return 'any';
  }, [mode, activeEvent]);

  function changeQty(itemId, delta) {
    setApproved(false);
    setCart((prev) => {
      const next = Math.max(0, (prev[itemId] || 0) + delta);
      return { ...prev, [itemId]: next };
    });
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
      await loadAll();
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
      setError('Pick at least one item or enter an amount of ₹1 or more.');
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
          targetScope,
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
          subtitle="Top up mock coupons and create single-use payment codes."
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

          {/* Generate single-use payment QR */}
          <section className="pearl-panel wal-card">
            <h2 className="dash-section-title">Create Payment QR</h2>
            <div className="wal-tabs" role="tablist">
              {[
                ['stall', 'Food Stall'],
                ['event', 'Paid Event'],
                ['custom', 'Custom'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  className={`pearl-btn wal-tab ${mode === key ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                  onClick={() => {
                    setMode(key);
                    setApproved(false);
                    setActiveQr(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === 'stall' && (
              <div className="wal-picker">
                <label className="pearl-label" htmlFor="wal-stall">Choose stall</label>
                <select
                  id="wal-stall"
                  className="pearl-input"
                  value={stallId}
                  onChange={(e) => {
                    setStallId(e.target.value);
                    setCart({});
                    setApproved(false);
                  }}
                >
                  {stalls.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.is_open ? '' : ' (Closed)'}
                    </option>
                  ))}
                </select>
                {activeStall && (
                  <>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem' }}>
                      <span className="dash-meta">Wait times are estimates.</span>
                      <button
                        type="button"
                        className={`pearl-btn ${sortByWait ? 'pearl-btn-yellow' : 'pearl-btn-ghost'}`}
                        style={{ minHeight: 32, padding: '0.2rem 0.7rem', fontSize: '0.76rem' }}
                        onClick={() => setSortByWait((v) => !v)}
                        aria-pressed={sortByWait}
                      >
                        {sortByWait ? 'Sorted: Shortest wait ✓' : 'Sort by shortest wait'}
                      </button>
                    </div>
                    <ul className="wal-item-list">
                      {sortMenuByWait(activeStall.items, sortByWait).map((item) => {
                        const waitText = item.is_available ? formatWaitEstimate(item.estimated_wait_min) : null;
                        return (
                          <li key={item.id} className="wal-item-row">
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4rem' }}>
                              <strong>{item.name}</strong>
                              <span className="wal-item-price">{formatRupees(item.price_paise)}</span>
                              {!item.is_available ? (
                                <span className="pearl-chip pearl-chip-pink">Sold out</span>
                              ) : waitText ? (
                                <span className="pearl-chip pearl-chip-yellow">{waitText}</span>
                              ) : null}
                            </div>
                            <div className="wal-stepper">
                              <button
                                type="button"
                                className="pearl-btn pearl-btn-ghost wal-step-btn"
                                onClick={() => changeQty(item.id, -1)}
                                aria-label={`Remove one ${item.name}`}
                              >
                                −
                              </button>
                              <span className="wal-qty">{cart[item.id] || 0}</span>
                              <button
                                type="button"
                                className="pearl-btn pearl-btn-secondary wal-step-btn"
                                disabled={!item.is_available}
                                onClick={() => changeQty(item.id, 1)}
                                aria-label={`Add one ${item.name}`}
                              >
                                +
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>
            )}

            {mode === 'event' && (
              <div className="wal-picker">
                {paidEvents.length === 0 ? (
                  <EmptyState title="No paid events" body="All events are free right now." />
                ) : (
                  <>
                    <label className="pearl-label" htmlFor="wal-event">Choose event</label>
                    <select
                      id="wal-event"
                      className="pearl-input"
                      value={selectedEventId}
                      onChange={(e) => {
                        setSelectedEventId(e.target.value);
                        setApproved(false);
                      }}
                    >
                      {paidEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title} — {formatRupees(ev.entry_fee_paise)}
                        </option>
                      ))}
                    </select>
                    {activeEvent?.wallet_mode === 'play_coupons_no_cashout' && (
                      <p className="pearl-chip pearl-chip-yellow">
                        Play coupons only — strictly no cash-out
                      </p>
                    )}
                    <div className="wal-qty-row">
                      <span className="pearl-label">Quantity</span>
                      <div className="wal-stepper">
                        <button
                          type="button"
                          className="pearl-btn pearl-btn-ghost wal-step-btn"
                          onClick={() => { setEventQty((q) => Math.max(1, q - 1)); setApproved(false); }}
                        >
                          −
                        </button>
                        <span className="wal-qty">{eventQty}</span>
                        <button
                          type="button"
                          className="pearl-btn pearl-btn-secondary wal-step-btn"
                          onClick={() => { setEventQty((q) => Math.min(20, q + 1)); setApproved(false); }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {mode === 'custom' && (
              <div className="wal-picker">
                <label className="pearl-label" htmlFor="wal-max">Maximum amount (₹)</label>
                <input
                  id="wal-max"
                  type="number"
                  min={1}
                  max={10000}
                  className="pearl-input"
                  value={customMax}
                  onChange={(e) => { setCustomMax(e.target.value); setApproved(false); }}
                />
              </div>
            )}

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
                    : 'Select an item or enter an amount to approve payment.'}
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
        </div>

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
