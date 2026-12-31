import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrDisplay } from '../../../../shared/components/QrDisplay.jsx';
import { RoleTabs, VENDOR_TABS } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import './VendorRedeemPage.css';

function newCheckoutKey() {
  return `stall-${crypto.randomUUID()}`;
}

export function VendorRedeemPage() {
  const [stalls, setStalls] = useState([]);
  const [stallId, setStallId] = useState('');
  const [cart, setCart] = useState({});
  const [quote, setQuote] = useState(null);
  const [bill, setBill] = useState(null);
  const [sales, setSales] = useState([]);

  // Same key is reused on retries after a network drop so an order is never charged twice.
  const checkoutKeyRef = useRef(newCheckoutKey());

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [sRes, salesRes] = await Promise.all([
        apiFetch('/vendor/stalls'),
        apiFetch('/vendor/sales'),
      ]);
      setStalls(sRes.stalls || []);
      setSales(salesRes.sales || []);
      if (!stallId && sRes.stalls?.[0]) setStallId(sRes.stalls[0].id);
    } catch (err) {
      setError(err.message);
    }
  }, [stallId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeStall = stalls.find((s) => s.id === stallId);

  function selectedItemsList() {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
  }

  function changeQty(itemId, delta) {
    setQuote(null);
    setError('');
    checkoutKeyRef.current = newCheckoutKey();
    setCart((prev) => ({
      ...prev,
      [itemId]: Math.min(50, Math.max(0, (prev[itemId] || 0) + delta)),
    }));
  }

  // Always refresh the authoritative price quote from the server when cart changes
  useEffect(() => {
    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (!stallId || items.length === 0) {
      setQuote(null);
      return undefined;
    }
    let active = true;
    apiFetch('/vendor/orders/quote', {
      method: 'POST',
      body: { stallId, items },
    })
      .then((res) => {
        if (active) setQuote(res);
      })
      .catch((err) => {
        if (active) {
          setQuote(null);
          setError(err.message);
        }
      });
    return () => { active = false; };
  }, [stallId, cart]);

  async function createBill() {
    setError('');
    setBusy(true);
    try {
      const result = await apiFetch('/vendor/bills', {
        method: 'POST',
        headers: { 'Idempotency-Key': checkoutKeyRef.current },
        body: { stallId, items: selectedItemsList() },
      });
      setBill(result.bill);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (bill?.status !== 'pending') return;
    let active = true;
    let timer;

    async function refreshBill() {
      try {
        const result = await apiFetch(`/vendor/bills/${bill.id}`);
        if (!active) return;
        if (result.bill.status !== 'pending') {
          setBill(result.bill);
          if (result.bill.status === 'paid') await loadAll();
          return;
        }
      } catch {
        // Keep waiting when the connection drops.
      }
      if (active) timer = window.setTimeout(refreshBill, 2000);
    }

    timer = window.setTimeout(refreshBill, 2000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bill, loadAll]);

  async function cancelBill() {
    setError('');
    setBusy(true);
    try {
      const result = await apiFetch(`/vendor/bills/${bill.id}`, { method: 'DELETE' });
      setBill(result.bill);
      if (result.bill.status === 'paid') await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function resetBill() {
    if (bill.status === 'paid') {
      setCart({});
      setQuote(null);
    }
    setBill(null);
    setError('');
    checkoutKeyRef.current = newCheckoutKey();
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Checkout"
          title="Accept Payment"
          subtitle="Build the order and show its QR to the attendee."
          tone="yellow"
        />
        <RoleTabs tabs={VENDOR_TABS} label="Vendor sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <div className="dash-cols">
          <section className="pearl-panel vrd-card">
            <h2 className="dash-section-title">1. Build order</h2>
            {stalls.length > 1 && (
              <select
                className="pearl-input"
                aria-label="Select stall"
                value={stallId}
                disabled={busy || Boolean(bill)}
                onChange={(e) => {
                  setStallId(e.target.value);
                  setCart({});
                  setQuote(null);
                  checkoutKeyRef.current = newCheckoutKey();
                }}
              >
                {stalls.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}

            {!activeStall ? (
              <EmptyState title="No stall linked" body="Ask an admin to link your stall account." />
            ) : (
              <ul className="vrd-menu-list">
                {activeStall.items.map((item) => (
                  <li key={item.id} className="vrd-menu-row">
                    <div>
                      <strong>{item.name}</strong>
                      <span className="vrd-price">
                        {formatRupees(item.price_paise)}
                        {!item.is_available ? ' · Sold out' : ''}
                      </span>
                    </div>
                    <div className="vrd-stepper">
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost vrd-step-btn"
                        disabled={busy || Boolean(bill) || (cart[item.id] || 0) <= 0}
                        onClick={() => changeQty(item.id, -1)}
                        aria-label={`Remove one ${item.name}`}
                      >
                        −
                      </button>
                      <span className="vrd-qty">{cart[item.id] || 0}</span>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-secondary vrd-step-btn"
                        disabled={busy || Boolean(bill) || !item.is_available || cart[item.id] >= 50}
                        onClick={() => changeQty(item.id, 1)}
                        aria-label={`Add one ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="vrd-quote">
              <div className="vrd-quote-row">
                <span>Order total</span>
                <strong className="vrd-total">
                  {quote ? formatRupees(quote.totalPaise) : '₹0'}
                </strong>
              </div>
              <p className="dash-meta">
                {quote
                  ? quote.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')
                  : 'Add items above to start an order.'}
              </p>
            </div>
          </section>

          <section className="pearl-panel vrd-card">
            <h2 className="dash-section-title">2. Show payment QR</h2>
            {!bill ? (
              <button type="button" className="pearl-btn pearl-btn-primary" onClick={createBill}
                disabled={busy || !quote || quote.totalPaise <= 0}>
                {busy ? 'Creating bill…' : 'Generate bill QR'}
              </button>
            ) : bill.status === 'pending' ? (
              <>
                <QrDisplay
                  qr={{ token: `stall-order:${bill.id}`, maxAmountPaise: bill.totalPaise }}
                  amountLabel="Order total"
                />
                <p className="dash-meta" role="status">Waiting for attendee payment.</p>
                <button type="button" className="pearl-btn pearl-btn-ghost" onClick={cancelBill} disabled={busy}>
                  Cancel bill
                </button>
              </>
            ) : (
              <>
                <p className={bill.status === 'paid' ? 'pearl-success' : 'dash-meta'} role="status">
                  {bill.status === 'paid'
                    ? `Payment received · ${formatRupees(bill.totalPaise)}`
                    : 'Bill cancelled.'}
                </p>
                <button type="button" className="pearl-btn pearl-btn-secondary" onClick={resetBill} disabled={busy}>
                  {bill.status === 'paid' ? 'New order' : 'Edit order'}
                </button>
              </>
            )}
          </section>
        </div>

        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Recent Sales ({sales.length})</h2>
          </div>
          {sales.length === 0 ? (
            <EmptyState title="No sales yet" body="Completed orders will appear here." />
          ) : (
            <ul className="dash-list">
              {sales.map((s) => (
                <li key={s.id} className="dash-list-row vrd-sale-row">
                  <div>
                    <strong>{s.buyer_name}</strong>
                    <p className="dash-meta">
                      {s.stall_name} · {formatDateIST(s.created_at)} {formatTimeIST(s.created_at)}
                    </p>
                  </div>
                  <strong className="vrd-total">{formatRupees(s.total_paise)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
