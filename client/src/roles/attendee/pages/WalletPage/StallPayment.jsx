import { useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { formatRupees } from '../../../../shared/utils/time.js';

export function StallPayment({ balancePaise, onPaid }) {
  const [code, setCode] = useState('');
  const [bill, setBill] = useState(null);
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reviewBill(event) {
    event.preventDefault();
    setError('');
    const match = /^stall-order:([\da-f-]{36})$/i.exec(code.trim());
    if (!match) {
      setError('Scan or paste the food stall’s bill code.');
      return;
    }
    setBusy(true);
    try {
      const result = await apiFetch('/attendee/wallet/stall-bill/preview', {
        method: 'POST', body: { billId: match[1] },
      });
      setBill(result.bill);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setError('');
    setBusy(true);
    try {
      const result = await apiFetch('/attendee/wallet/stall-bill/pay', {
        method: 'POST', body: { billId: bill.id },
      });
      setPaid(true);
      await onPaid(result.balancePaise);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCode('');
    setBill(null);
    setError('');
    setPaid(false);
  }

  return (
    <section className="pearl-panel wal-card">
      <h2 className="dash-section-title">Pay a food stall</h2>
      {error && <p className="pearl-error" role="alert">{error}</p>}
      {!bill ? (
        <form className="wal-picker" onSubmit={reviewBill}>
          <p className="dash-meta">Scan the QR shown by the stall, then review your order.</p>
          <QrScanner value={code} onChange={setCode} label="Stall bill code" />
          <button className="pearl-btn pearl-btn-secondary" disabled={busy || !code.trim()}>
            {busy ? 'Loading bill…' : 'Review bill'}
          </button>
        </form>
      ) : (
        <div className="wal-picker">
          <strong>{bill.stallName}</strong>
          <ul className="dash-list">
            {bill.items.map((item, index) => (
              <li key={index} className="dash-list-row">
                {item.quantity} × {item.name} — {formatRupees(item.quantity * item.unitPricePaise)}
              </li>
            ))}
          </ul>
          {paid ? (
            <p className="pearl-success" role="status">Paid {formatRupees(bill.totalPaise)} from your wallet.</p>
          ) : bill.status === 'pending' ? (
            <>
              <p className="dash-meta">Wallet balance {formatRupees(balancePaise)}</p>
              {balancePaise < bill.totalPaise && <p className="dash-meta">Top up above before paying this bill.</p>}
              <button type="button" className="pearl-btn pearl-btn-primary" onClick={pay}
                disabled={busy || balancePaise < bill.totalPaise}>
                {busy ? 'Confirming…' : `Pay ${formatRupees(bill.totalPaise)} from wallet`}
              </button>
            </>
          ) : (
            <p role="status">{bill.status === 'paid' ? 'This bill has already been paid.' : 'This bill was cancelled.'}</p>
          )}
          <button type="button" className="pearl-btn pearl-btn-ghost" onClick={reset} disabled={busy}>
            Scan another bill
          </button>
        </div>
      )}
    </section>
  );
}
