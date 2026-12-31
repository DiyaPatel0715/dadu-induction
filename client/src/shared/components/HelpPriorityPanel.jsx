import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HELP_TYPE_LABELS, useHelpRequestsLive } from '../hooks/useHelpRequestsLive.js';
import { formatDateIST, formatTimeIST } from '../utils/time.js';
import './HelpPriorityPanel.css';

function formatNeeded(iso) {
  if (!iso) return null;
  return `${formatDateIST(iso)} ${formatTimeIST(iso)} IST`;
}

/**
 * Priority alert panel shown at the very top of the Admin and Club/Department dashboards
 * whenever there are open or accepted help requests. Updates live via SSE.
 */
export function HelpPriorityPanel({ apiPrefix = '/club' }) {
  const { requests, openCount, busyId, error, setStatus } = useHelpRequestsLive(apiPrefix);
  const [declineReasons, setDeclineReasons] = useState({});
  const active = requests.filter((r) => r.status === 'open' || r.status === 'accepted');

  if (active.length === 0) return null;

  const deskPath = apiPrefix === '/admin' ? '/admin/help-desk' : '/club/help-desk';

  async function handleDecline(id) {
    const ok = await setStatus(id, 'declined', declineReasons[id] || '');
    if (ok) setDeclineReasons((prev) => ({ ...prev, [id]: '' }));
  }

  return (
    <section
      className="pearl-panel help-priority"
      role="alert"
      aria-live="polite"
      aria-label="Open help requests"
    >
      <div className="help-priority-head">
        <div className="help-priority-title-wrap">
          <span className="help-priority-kicker">Priority Help Alerts</span>
          <h2 className="help-priority-title">
            {openCount > 0
              ? `${openCount} open help request${openCount === 1 ? '' : 's'}`
              : `${active.length} accepted request${active.length === 1 ? '' : 's'}`}
          </h2>
        </div>
        <div className="help-priority-head-actions">
          {openCount > 0 && (
            <span className="help-count-badge" aria-label={`${openCount} open`}>
              {openCount}
            </span>
          )}
          <Link to={deskPath} className="pearl-btn pearl-btn-ghost help-priority-btn">
            Open Help Desk
          </Link>
        </div>
      </div>

      {error && <p className="pearl-error" role="alert">{error}</p>}

      <div className="help-priority-scroll">
        <ul className="help-priority-list">
          {active.map((r) => {
            const needed = formatNeeded(r.needed_at);
            return (
              <li key={r.id} className="help-priority-row">
                <div className="help-priority-main">
                  <div className="help-priority-top">
                    <strong>
                      {HELP_TYPE_LABELS[r.help_type] || r.help_type} · {r.venue_name || 'Campus'}
                    </strong>
                    <div className="help-priority-chips">
                      <span className="pearl-chip pearl-chip-yellow">To {r.department_code}</span>
                      {r.sender_label && (
                        <span className="pearl-chip pearl-chip-cyan">From {r.sender_label}</span>
                      )}
                      <span className={`pearl-chip ${r.status === 'open' ? 'pearl-chip-pink' : 'pearl-chip-violet'}`}>
                        {r.status}
                      </span>
                    </div>
                  </div>
                  <p className="dash-meta help-priority-meta">
                    {needed ? `Needed ${needed} · ` : ''}
                    Sent {formatTimeIST(r.created_at)} IST
                    {r.description ? ` — ${r.description}` : ''}
                  </p>
                </div>
                <div className="help-priority-actions">
                  {r.status === 'open' && (
                    <>
                      <input
                        className="pearl-input"
                        style={{ minHeight: 36, minWidth: 165, flex: '1 1 165px', fontSize: '0.8rem', padding: '0.25rem 0.6rem' }}
                        placeholder="Reason (to decline)"
                        aria-label="Decline reason"
                        value={declineReasons[r.id] || ''}
                        onChange={(e) => setDeclineReasons((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-secondary help-priority-btn"
                        disabled={busyId === r.id}
                        onClick={() => setStatus(r.id, 'accepted')}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-primary help-priority-btn"
                        disabled={busyId === r.id}
                        onClick={() => handleDecline(r.id)}
                      >
                        Decline
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="pearl-btn pearl-btn-ghost help-priority-btn"
                    disabled={busyId === r.id}
                    onClick={() => setStatus(r.id, 'done')}
                  >
                    Mark done
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
