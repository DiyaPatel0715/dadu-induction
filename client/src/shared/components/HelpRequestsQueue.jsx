import { HELP_PROBLEM_LABELS, useHelpRequestsLive } from '../hooks/useHelpRequestsLive.js';
import { formatTimeIST } from '../utils/time.js';
import { EmptyState } from './DashboardKit.jsx';

/** Shared live incoming queue of help requests for Club/Department & Admin Help Desk pages. */
export function HelpRequestsQueue({ apiPrefix = '/club' }) {
  const { requests, openCount, busyId, error, setStatus } = useHelpRequestsLive(apiPrefix);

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
          ? 'Live view of all requests across departments. Harassment complaints are routed privately to ICC-BPHC and never appear here.'
          : 'Live view of requests routed to your department. Requests update automatically without refreshing.'}
      </p>
      {error && <p className="pearl-error" role="alert">{error}</p>}
      {requests.length === 0 ? (
        <EmptyState
          title="No help requests right now"
          body={
            apiPrefix === '/admin'
              ? 'Attendee and inter-department help requests appear here live.'
              : 'No requests for your department right now.'
          }
        />
      ) : (
        <div className="dash-scroll">
          <ul className="dash-list">
            {requests.map((r) => (
              <li key={r.id} className="dash-list-row">
                <div className="dash-list-top">
                  <strong>
                    {HELP_PROBLEM_LABELS[r.problem_category] || r.problem_category} · {r.venue_name || 'Campus'}
                  </strong>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <span className="pearl-chip pearl-chip-yellow">{r.department_code}</span>
                    {r.is_inter_department && r.sender_label && (
                      <span className="pearl-chip pearl-chip-cyan">From {r.sender_label}</span>
                    )}
                    {r.handled_by_admin && apiPrefix === '/admin' && (
                      <span className="pearl-chip pearl-chip-violet">Admin handles</span>
                    )}
                    <span
                      className={`pearl-chip ${
                        r.status === 'resolved'
                          ? 'pearl-chip-cyan'
                          : r.status === 'acknowledged'
                            ? 'pearl-chip-violet'
                            : 'pearl-chip-pink'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>
                <p className="dash-meta">
                  {r.reporter_name} · {formatTimeIST(r.created_at)} IST
                  {r.description ? ` — ${r.description}` : ''}
                </p>
                {r.status !== 'resolved' && (
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.3rem' }}>
                    {r.status === 'open' && (
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost"
                        style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.78rem' }}
                        disabled={busyId === r.id}
                        onClick={() => setStatus(r.id, 'acknowledged')}
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-secondary"
                      style={{ minHeight: 34, padding: '0.2rem 0.7rem', fontSize: '0.78rem' }}
                      disabled={busyId === r.id}
                      onClick={() => setStatus(r.id, 'resolved')}
                    >
                      Resolve
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
