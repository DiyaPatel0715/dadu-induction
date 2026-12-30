import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import './AdminSalesPage.css';

export function AdminSalesPage() {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'topup' | 'stall' | 'event' | 'casino_chips'
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/admin/sales')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.transactions || []).filter((tx) => {
      if (filter !== 'all' && tx.target_type !== filter) return false;
      if (!q) return true;
      return [tx.buyer_name, tx.stall_name, tx.event_title, tx.note]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [data, filter, search]);

  const totals = data?.totals;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Wallet & Stall Ledger"
          title="Transactions & Sales"
          subtitle="Live totals across mock top-ups, food stalls, paid events, and casino play chips."
          tone="cyan"
          actions={
            <Link to="/admin" className="pearl-btn pearl-btn-ghost">
              ← Admin Home
            </Link>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="dash-stats-grid">
          <StatTile
            icon={DashIcons.ticket}
            value={totals ? formatRupees(totals.total_topups_paise) : '—'}
            label="Mock Top-ups"
            tone="cyan"
          />
          <StatTile
            icon={DashIcons.food}
            value={totals ? formatRupees(totals.stall_sales_paise) : '—'}
            label="Stall Sales"
            tone="yellow"
          />
          <StatTile
            icon={DashIcons.music}
            value={totals ? formatRupees(totals.event_sales_paise) : '—'}
            label="Event & Chip Sales"
            tone="pink"
          />
          <StatTile
            icon={DashIcons.spark}
            value={totals ? totals.total_transactions : '—'}
            label="Transactions"
            tone="violet"
          />
        </section>

        <div className="dash-cols-equal">
          <section className="pearl-panel">
            <h2 className="dash-section-title">Sales by Stall</h2>
            <ul className="dash-list asl-list">
              {(data?.byStall || []).map((s) => (
                <li key={s.id} className="dash-list-row asl-row">
                  <div>
                    <strong>{s.name}</strong>
                    <p className="dash-meta">{s.orders_count} orders</p>
                  </div>
                  <strong className="asl-amt">{formatRupees(s.sales_paise)}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="pearl-panel">
            <h2 className="dash-section-title">Sales by Paid Event</h2>
            <ul className="dash-list asl-list">
              {(data?.byEvent || []).map((ev) => (
                <li key={ev.id} className="dash-list-row asl-row">
                  <div>
                    <strong>{ev.title}</strong>
                    <p className="dash-meta">
                      {ev.payments_count} payments
                      {ev.wallet_mode === 'play_coupons_no_cashout' ? ' · Play chips only' : ''}
                    </p>
                  </div>
                  <strong className="asl-amt">{formatRupees(ev.sales_paise)}</strong>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="pearl-panel asl-tx-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">All Transactions</h2>
            <span className="pearl-chip pearl-chip-violet">{filteredTx.length} shown</span>
          </div>

          <div className="asl-controls">
            <div className="asl-tabs">
              {[
                ['all', 'All'],
                ['topup', 'Top-ups'],
                ['stall', 'Stalls'],
                ['event', 'Events'],
                ['casino_chips', 'Casino Chips'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`pearl-btn asl-tab ${filter === key ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="pearl-input asl-search"
              placeholder="Search guest, stall, or event…"
              aria-label="Search transactions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {filteredTx.length === 0 ? (
            <EmptyState title="No matching transactions" body="Try a different filter or search." />
          ) : (
            <ul className="dash-list">
              {filteredTx.map((tx) => {
                const isCredit = tx.amount_paise > 0;
                return (
                  <li key={tx.id} className="dash-list-row asl-row">
                    <div>
                      <strong>{tx.buyer_name} — {tx.note || tx.stall_name || tx.event_title || tx.entry_type}</strong>
                      <p className="dash-meta">
                        {formatDateIST(tx.created_at)} {formatTimeIST(tx.created_at)} · Balance after {formatRupees(tx.balance_after)}
                      </p>
                    </div>
                    <strong className={isCredit ? 'asl-credit' : 'asl-debit'}>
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
