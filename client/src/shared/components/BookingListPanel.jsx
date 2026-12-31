import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDateIST, formatRupees, formatTimeIST } from '../utils/time.js';
import { EmptyState } from './DashboardKit.jsx';
import './BookingListPanel.css';

const TABS = [
  ['all', 'All'],
  ['pending', 'Pending'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['cancelled', 'Cancelled'],
];

/**
 * Shared booking list with live-count tabs, newest-first ordering,
 * fixed-height scrollable box (does NOT trap mobile page scroll),
 * and clear rejection reasons.
 */
export function BookingListPanel({
  title,
  bookings,
  defaultTab = 'all',
  emptyText = 'No bookings match this filter.',
  renderActions,
  showClub = true,
  showCapacity = true,
}) {
  const [statusFilter, setStatusFilter] = useState(defaultTab);

  const counts = useMemo(() => {
    const c = { all: bookings.length, pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    for (const b of bookings) {
      if (c[b.status] !== undefined) c[b.status] += 1;
    }
    return c;
  }, [bookings]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return bookings;
    return bookings.filter((b) => b.status === statusFilter);
  }, [bookings, statusFilter]);

  return (
    <section className="pearl-panel blp-panel">
      <div className="dash-section-head">
        <h2 className="dash-section-title">{title}</h2>
      </div>

      <div className="blp-tabs" role="tablist" aria-label="Filter bookings by status">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={statusFilter === key}
            className={`pearl-btn blp-tab ${statusFilter === key ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
            onClick={() => setStatusFilter(key)}
          >
            <span>{label}</span>
            <span className="blp-count">{counts[key]}</span>
          </button>
        ))}
      </div>

      <div className="blp-scroll-box">
        {filtered.length === 0 ? (
          <EmptyState icon="☾" title="Nothing here" body={emptyText} />
        ) : (
          <ul className="blp-list">
            {filtered.map((b) => (
              <li
                key={b.id}
                className={`blp-item ${b.has_approved_clash && b.status === 'pending' ? 'has-clash' : ''}`}
              >
                <div className="blp-item-head">
                  <div>
                    <strong>{b.purpose}</strong>
                    <p className="pearl-muted blp-meta">
                      {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)} IST
                      {showCapacity ? ` · ${b.headcount}/${b.venue_capacity}` : ` · ${b.headcount}`}
                      {showClub && b.club_name ? ` · ${b.club_name}` : ''}
                    </p>
                    {b.requirements && <p className="blp-meta">Requirements: {b.requirements}</p>}
                    {b.is_public_event && (
                      <p className="blp-meta">
                        <strong>Public event:</strong> {b.event_title || b.purpose} ·{' '}
                        {b.event_fee_paise > 0
                          ? `Fee: ${formatRupees(b.event_fee_paise)}`
                          : 'Free registration'}{' '}
                        · Cap: {b.event_capacity || b.headcount}
                        {b.event_is_team ? ` · Team (max ${b.event_max_team_size})` : ''}
                        {b.event_description ? ` — ${b.event_description}` : ''}
                        {b.status === 'approved' && b.published_event_slug && (
                          <>
                            {' · '}
                            <Link to={`/events/${b.published_event_slug}`} style={{ color: 'var(--cyan)' }}>
                              View event
                            </Link>
                          </>
                        )}
                      </p>
                    )}
                    {b.review_note && (
                      <p className={`blp-meta ${b.status === 'rejected' ? 'blp-reject-note' : 'pearl-muted'}`}>
                        {b.status === 'rejected' ? 'Reason: ' : 'Note: '}
                        {b.review_note}
                      </p>
                    )}
                  </div>
                  <div className="blp-badges">
                    {b.has_approved_clash && b.status === 'pending' && (
                      <span className="pearl-chip pearl-chip-pink">Clash</span>
                    )}
                    <span
                      className={`pearl-chip ${
                        b.status === 'approved'
                          ? 'pearl-chip-cyan'
                          : b.status === 'pending'
                            ? 'pearl-chip-yellow'
                            : b.status === 'rejected'
                              ? 'pearl-chip-pink'
                              : 'pearl-chip-violet'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>
                </div>
                {renderActions?.(b)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
