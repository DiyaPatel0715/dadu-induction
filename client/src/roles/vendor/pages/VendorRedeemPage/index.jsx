import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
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
  const [qrToken, setQrToken] = useState('');
  const [sales, setSales] = useState([]);

  // Same key is reused on retries after a network drop so an order is never charged twice.
  const checkoutKeyRef = useRef(newCheckoutKey());

  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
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
    setReceipt(null);
    setError('');
    checkoutKeyRef.current = newCheckoutKey();
    setCart((prev) => ({
      ...prev,
      [itemId]: Math.max(0, (prev[itemId] || 0) + delta),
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

  async function handleRedeem(e) {
    e.preventDefault();
    setError('');
    setReceipt(null);
    const items = selectedItemsList();
    if (items.length === 0) {
      setError('Add at least one item before redeeming.');
      return;
    }
    if (!qrToken.trim()) {
      setError('Scan or paste the guest payment code.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/vendor/redeem', {
        method: 'POST',
        headers: { 'Idempotency-Key': checkoutKeyRef.current },
        body: { stallId, items, qrToken: qrToken.trim() },
      });
      setReceipt(res);
      setCart({});
      setQuote(null);
      setQrToken('');
      checkoutKeyRef.current = newCheckoutKey();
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
          kicker="Checkout"
          title="Accept Payment"
          subtitle="Build an order and scan the guest's payment code."
          tone="yellow"
        />
        <RoleTabs tabs={VENDOR_TABS} label="Vendor sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {receipt && (
          <section className="pearl-panel vrd-receipt" role="status">
            <p className="pearl-kicker">
              {receipt.replayed ? 'Payment already recorded' : 'Payment received'}
            </p>
            <h2 className="vrd-receipt-total">
              {formatRupees(receipt.order.total_paise)}
            </h2>
            <ul className="vrd-receipt-items">
              {(receipt.items || []).map((it) => (
                <li key={it.menuItemId}>
                  {it.quantity}× {it.name} — {formatRupees(it.unitPricePaise * it.quantity)}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="dash-cols">
          <section className="pearl-panel vrd-card">
            <h2 className="dash-section-title">1. Build order</h2>
            {stalls.length > 1 && (
              <select
                className="pearl-input"
                aria-label="Select stall"
                value={stallId}
                onChange={(e) => {
                  setStallId(e.target.value);
                  setCart({});
                  setQuote(null);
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
                        onClick={() => changeQty(item.id, -1)}
                        aria-label={`Remove one ${item.name}`}
                      >
                        −
                      </button>
                      <span className="vrd-qty">{cart[item.id] || 0}</span>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-secondary vrd-step-btn"
                        disabled={!item.is_available}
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

          <form onSubmit={handleRedeem} className="pearl-panel vrd-card">
            <h2 className="dash-section-title">2. Scan &amp; redeem</h2>
            <QrScanner value={qrToken} onChange={setQrToken} />
            <button
              type="submit"
              className="pearl-btn pearl-btn-primary"
              disabled={busy || !quote || quote.totalPaise <= 0}
            >
              {busy
                ? 'Processing…'
                : quote && quote.totalPaise > 0
                  ? `Charge ${formatRupees(quote.totalPaise)}`
                  : 'Charge ₹0'}
            </button>
          </form>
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
