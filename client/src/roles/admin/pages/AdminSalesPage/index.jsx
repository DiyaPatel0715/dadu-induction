import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { ADMIN_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import './AdminSalesPage.css';

const SLICE_COLORS = [
  '#35E6FF',
  '#FF4FB8',
  '#FFD84D',
  '#7B4DFF',
  '#4DFF9B',
  '#FF8A4C',
  '#B89CFF',
  '#64F4D0',
];

function polar(cx, cy, r, angleRad) {
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

function arcPath(cx, cy, r, startRad, endRad) {
  if (endRad - startRad >= Math.PI * 2 - 0.0001) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  }
  const s = polar(cx, cy, r, startRad);
  const e = polar(cx, cy, r, endRad);
  const largeArc = endRad - startRad > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${s.x} ${s.y} A ${r} ${r} 0 ${largeArc} 1 ${e.x} ${e.y} Z`;
}

export function AdminSalesPage() {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'topup' | 'stall' | 'event' | 'casino_chips'
  const [sliceFilter, setSliceFilter] = useState(null); // { kind: 'stall'|'event', id, label }
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/admin/sales')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  const pieSlices = useMemo(() => {
    const raw = [];
    for (const s of data?.byStall || []) {
      if (s.sales_paise > 0) raw.push({ key: `stall:${s.id}`, kind: 'stall', id: s.id, label: s.name, value: s.sales_paise });
    }
    for (const ev of data?.byEvent || []) {
      if (ev.sales_paise > 0) raw.push({ key: `event:${ev.id}`, kind: 'event', id: ev.id, label: ev.title, value: ev.sales_paise });
    }
    raw.sort((a, b) => b.value - a.value);
    const total = raw.reduce((sum, x) => sum + x.value, 0);
    let angle = -Math.PI / 2;
    return raw.map((item, idx) => {
      const frac = total > 0 ? item.value / total : 0;
      const start = angle;
      const end = angle + frac * Math.PI * 2;
      angle = end;
      return {
        ...item,
        color: SLICE_COLORS[idx % SLICE_COLORS.length],
        pct: total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0',
        path: arcPath(100, 100, 88, start, end),
      };
    });
  }, [data]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.transactions || []).filter((tx) => {
      if (sliceFilter) {
        if (sliceFilter.kind === 'stall' && tx.stall_id !== sliceFilter.id) return false;
        if (sliceFilter.kind === 'event' && tx.event_id !== sliceFilter.id) return false;
      } else if (filter !== 'all' && tx.target_type !== filter) {
        return false;
      }
      if (!q) return true;
      return [tx.buyer_name, tx.stall_name, tx.event_title, tx.note]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [data, filter, sliceFilter, search]);

  const totals = data?.totals;
  const activity = data?.activity;
  const totalIncomePaise = totals
    ? totals.total_income_paise ?? (totals.stall_sales_paise + totals.event_sales_paise)
    : 0;

  function toggleSlice(slice) {
    setSliceFilter((prev) => (prev?.key === slice.key ? null : slice));
    setFilter('all');
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Sales"
          title="Transactions & Sales"
          subtitle="Income by stall and event (top-ups are not income), plus separate activity counts."
          tone="cyan"
        />
        <RoleTabs tabs={ADMIN_TABS} label="Admin sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="dash-stats-grid">
          <StatTile
            icon={DashIcons.spark}
            value={totals ? formatRupees(totalIncomePaise) : '—'}
            label="Total Income (excl. top-ups)"
            tone="yellow"
          />
          <StatTile
            icon={DashIcons.ticket}
            value={totals ? formatRupees(totals.total_topups_paise) : '—'}
            label="Mock Top-ups (not income)"
            tone="cyan"
          />
          <StatTile
            icon={DashIcons.users}
            value={activity ? activity.confirmed_registrations : '—'}
            label="Confirmed Registrations"
            tone="violet"
          />
          <StatTile
            icon={DashIcons.check}
            value={activity ? activity.total_checkins : '—'}
            label="Check-ins"
            tone="pink"
          />
        </section>

        {/* Income pie chart (stalls + paid events; click slice or legend to filter transactions) */}
        <section className="pearl-panel" aria-labelledby="income-pie-heading">
          <div className="dash-section-head">
            <div>
              <h2 id="income-pie-heading" className="dash-section-title" style={{ margin: 0 }}>
                Income Breakdown
              </h2>
              <p className="dash-meta" style={{ margin: '0.2rem 0 0' }}>
                Click a slice or legend item to filter the transactions list below.
              </p>
            </div>
            {sliceFilter && (
              <button
                type="button"
                className="pearl-btn pearl-btn-ghost"
                style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.8rem' }}
                onClick={() => setSliceFilter(null)}
              >
                Clear: {sliceFilter.label} ×
              </button>
            )}
          </div>

          {pieSlices.length === 0 ? (
            <EmptyState
              title="No income recorded yet"
              body="Stall and paid-event sales will appear here. Top-ups are excluded."
            />
          ) : (
            <div className="asl-pie-layout">
              <svg viewBox="0 0 200 200" className="asl-pie-svg" role="img" aria-label="Pie chart of income by stall and event">
                {pieSlices.map((s) => {
                  const active = sliceFilter?.key === s.key;
                  return (
                    <path
                      key={s.key}
                      d={s.path}
                      fill={s.color}
                      stroke="#0B0A26"
                      strokeWidth={active ? 3 : 1.5}
                      opacity={sliceFilter && !active ? 0.35 : 1}
                      style={{ cursor: 'pointer', transition: 'opacity 0.15s ease' }}
                      onClick={() => toggleSlice(s)}
                    >
                      <title>{`${s.label}: ${formatRupees(s.value)} (${s.pct}%)`}</title>
                    </path>
                  );
                })}
                <circle cx="100" cy="100" r="46" fill="#14123a" />
                <text x="100" y="96" textAnchor="middle" fill="#b8b2d6" fontSize="10">Total Income</text>
                <text x="100" y="114" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                  {formatRupees(totalIncomePaise)}
                </text>
              </svg>

              <ul className="asl-pie-legend">
                {pieSlices.map((s) => {
                  const active = sliceFilter?.key === s.key;
                  return (
                    <li key={s.key}>
                      <button
                        type="button"
                        className={`asl-legend-btn ${active ? 'is-active' : ''}`}
                        onClick={() => toggleSlice(s)}
                        aria-pressed={active}
                      >
                        <span className="asl-legend-dot" style={{ background: s.color }} aria-hidden="true" />
                        <span className="asl-legend-name">
                          {s.label} <small className="pearl-muted">({s.kind === 'stall' ? 'Stall' : 'Event'})</small>
                        </span>
                        <span className="asl-legend-val">
                          {formatRupees(s.value)} · {s.pct}%
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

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
                  className={`pearl-btn asl-tab ${!sliceFilter && filter === key ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                  onClick={() => { setSliceFilter(null); setFilter(key); }}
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
