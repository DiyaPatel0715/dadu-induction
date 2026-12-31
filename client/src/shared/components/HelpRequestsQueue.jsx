import { useState } from 'react';
import { HELP_TYPE_LABELS, useHelpRequestsLive } from '../hooks/useHelpRequestsLive.js';
import { formatDateIST, formatTimeIST } from '../utils/time.js';
import { EmptyState } from './DashboardKit.jsx';

function formatNeeded(iso) {
  if (!iso) return null;
  return `${formatDateIST(iso)} ${formatTimeIST(iso)} IST`;
}

function statusChip(status) {
  if (status === 'done') return 'pearl-chip-cyan';
  if (status === 'accepted') return 'pearl-chip-violet';
  if (status === 'declined') return 'pearl-chip-yellow';
  return 'pearl-chip-pink';
}

/** Shared live incoming queue of inter-department help requests for Club/Department & Admin Help Desk pages. */
export function HelpRequestsQueue({ apiPrefix = '/club' }) {
  const { requests, openCount, busyId, error, setStatus } = useHelpRequestsLive(apiPrefix);
  const [reasons, setReasons] = useState({});

  async function handleDecline(id) {
    const ok = await setStatus(id, 'declined', reasons[id] || '');
    if (ok) setReasons((prev) => ({ ...prev, [id]: '' }));
  }

  return (
    <section className="pearl-panel" aria-label="Incoming help requests">
      <div className="dash-section-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          <h2 className="dash-section-title" style={{ margin: 0 }}>Incoming Help Requests</h2>
          {openCount > 0 && (
            <span className="pearl-chip pearl-chip-pink" aria-label={`${openCount} open`}>
              {openCount} open
            </span>
          )}
        </div>
      </div>
      <p className="dash-meta" style={{ margin: '0 0 0.65rem' }}>
        {apiPrefix === '/admin'
          ? 'Live view of all inter-department requests across campus.'
          : 'Live requests sent to your department by other clubs and departments.'}
      </p>
      {error && <p className="pearl-error" role="alert">{error}</p>}
      {requests.length === 0 ? (
        <EmptyState
          title="No help requests right now"
          body={
            apiPrefix === '/admin'
              ? 'Club and department requests appear here live.'
              : 'No requests for your department right now.'
          }
        />
      ) : (
        <div className="dash-scroll">
          <ul className="dash-list">
            {requests.map((r) => {
              const needed = formatNeeded(r.needed_at);
              return (
                <li key={r.id} className="dash-list-row">
                  <div className="dash-list-top">
                    <strong>
                      {HELP_TYPE_LABELS[r.help_type] || r.help_type} · {r.venue_name || 'Campus'}
                    </strong>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <span className="pearl-chip pearl-chip-yellow">To {r.department_code}</span>
                      {r.sender_label && (
                        <span className="pearl-chip pearl-chip-cyan">From {r.sender_label}</span>
                      )}
                      <span className={`pearl-chip ${statusChip(r.status)}`}>
                        {r.status}
                      </span>
                    </div>
                  </div>
                  <p className="dash-meta">
                    {needed ? `Needed ${needed} · ` : ''}
                    Sent {formatTimeIST(r.created_at)} IST
                    {r.description ? ` — ${r.description}` : ''}
                  </p>
                  {r.status === 'declined' && r.response_note && (
                    <p className="dash-meta" style={{ color: 'var(--yellow)' }}>
                      Decline reason: {r.response_note}
                    </p>
                  )}
                  {(r.status === 'open' || r.status === 'accepted') && (
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.35rem', alignItems: 'center' }}>
                      {r.status === 'open' && (
                        <>
                          <input
                            className="pearl-input"
                            style={{ minHeight: 34, minWidth: 165, flex: '1 1 165px', fontSize: '0.78rem', padding: '0.2rem 0.55rem' }}
                            placeholder="Reason (required to decline)"
                            aria-label="Decline reason"
                            value={reasons[r.id] || ''}
                            onChange={(e) => setReasons((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-secondary"
                            style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.78rem' }}
                            disabled={busyId === r.id}
                            onClick={() => setStatus(r.id, 'accepted')}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-primary"
                            style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.78rem' }}
                            disabled={busyId === r.id}
                            onClick={() => handleDecline(r.id)}
                          >
                            Decline
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost"
                        style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.78rem' }}
                        disabled={busyId === r.id}
                        onClick={() => setStatus(r.id, 'done')}
                      >
                        Mark done
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
