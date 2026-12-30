import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import './ClubRedeemPage.css';

function newKey() {
  return `club-${crypto.randomUUID()}`;
}

export function ClubRedeemPage() {
  const [events, setEvents] = useState([]);
  const [redemptions, setRedemptions] = useState([]);
  const [eventId, setEventId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [qrToken, setQrToken] = useState('');
  const keyRef = useRef(newKey());

  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [evRes, rRes] = await Promise.all([
        apiFetch('/club/paid-events'),
        apiFetch('/club/redemptions'),
      ]);
      setEvents(evRes.events || []);
      setRedemptions(rRes.redemptions || []);
      if (!eventId && evRes.events?.[0]) setEventId(evRes.events[0].id);
    } catch (err) {
      setError(err.message);
    }
  }, [eventId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeEvent = events.find((e) => e.id === eventId);
  const totalPaise = activeEvent ? activeEvent.entry_fee_paise * quantity : 0;

  async function handleRedeem(e) {
    e.preventDefault();
    setError('');
    setReceipt(null);
    if (!eventId || !qrToken.trim()) {
      setError('Pick an event and scan or paste the guest payment code.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/club/redeem', {
        method: 'POST',
        headers: { 'Idempotency-Key': keyRef.current },
        body: { eventId, quantity, qrToken: qrToken.trim() },
      });
      setReceipt(res);
      setQrToken('');
      setQuantity(1);
      keyRef.current = newKey();
      await loadAll();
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
          kicker="Club Entry Desk"
          title="Accept Event Payments"
          subtitle="Scan guest payment codes for your club's paid events and casino play chips."
          tone="pink"
          actions={
            <Link to="/club" className="pearl-btn pearl-btn-ghost">
              ← Club Dashboard
            </Link>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {receipt && (
          <section className="pearl-panel crd-receipt" role="status">
            <p className="pearl-kicker">
              {receipt.replayed ? 'Payment already recorded' : 'Payment accepted'}
            </p>
            <h2 className="crd-total">{formatRupees(receipt.totalPaise)}</h2>
            <p className="dash-meta">
              {receipt.eventTitle || 'Paid event'}
              {receipt.chipsGranted > 0 ? ` · +${receipt.chipsGranted} play chips (no cash-out)` : ''}
            </p>
          </section>
        )}

        {events.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="♪"
              title="No paid events for your club"
              body="All events assigned to your club are free to enter."
            />
          </section>
        ) : (
          <form onSubmit={handleRedeem} className="pearl-panel crd-form">
            <div className="dash-cols-equal">
              <div className="crd-fields">
                <div>
                  <label className="pearl-label" htmlFor="crd-ev">Your paid event</label>
                  <select
                    id="crd-ev"
                    className="pearl-input"
                    value={eventId}
                    onChange={(e) => {
                      setEventId(e.target.value);
                      keyRef.current = newKey();
                    }}
                  >
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title} — {formatRupees(ev.entry_fee_paise)}
                      </option>
                    ))}
                  </select>
                </div>

                {activeEvent?.wallet_mode === 'play_coupons_no_cashout' && (
                  <p className="pearl-chip pearl-chip-yellow">
                    Play coupons only — strictly no cash-out
                  </p>
                )}

                <div className="crd-qty-row">
                  <span className="pearl-label">Quantity</span>
                  <div className="crd-stepper">
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost crd-step-btn"
                      onClick={() => { setQuantity((q) => Math.max(1, q - 1)); keyRef.current = newKey(); }}
                    >
                      −
                    </button>
                    <span className="crd-qty">{quantity}</span>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-secondary crd-step-btn"
                      onClick={() => { setQuantity((q) => Math.min(20, q + 1)); keyRef.current = newKey(); }}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="crd-quote">
                  <span>Total charge</span>
                  <strong className="crd-total">{formatRupees(totalPaise)}</strong>
                </div>
              </div>

              <div className="crd-fields">
                <QrScanner value={qrToken} onChange={setQrToken} />
                <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy || !activeEvent}>
                  {busy ? 'Processing…' : `Accept ${formatRupees(totalPaise)}`}
                </button>
              </div>
            </div>
          </form>
        )}

        <section className="pearl-panel">
          <h2 className="dash-section-title">Recent Payments ({redemptions.length})</h2>
          {redemptions.length === 0 ? (
            <EmptyState title="No payments yet" body="Accepted event payments will appear here." />
          ) : (
            <ul className="dash-list">
              {redemptions.map((r) => (
                <li key={r.id} className="dash-list-row crd-row">
                  <div>
                    <strong>{r.event_title} — {r.buyer_name}</strong>
                    <p className="dash-meta">
                      {r.note} · {formatDateIST(r.created_at)} {formatTimeIST(r.created_at)}
                    </p>
                  </div>
                  <strong className="crd-amt">{formatRupees(Math.abs(r.amount_paise))}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
