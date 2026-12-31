import { Link } from 'react-router-dom';
import { HELP_PROBLEM_LABELS, useHelpRequestsLive } from '../hooks/useHelpRequestsLive.js';
import { formatTimeIST } from '../utils/time.js';
import './HelpPriorityPanel.css';

/**
 * Priority alert panel shown at the very top of the Admin and Club/Department dashboards
 * whenever there are open or in-progress help requests. Updates live via SSE.
 */
export function HelpPriorityPanel({ apiPrefix = '/club' }) {
  const { requests, openCount, busyId, error, setStatus } = useHelpRequestsLive(apiPrefix);
  const active = requests.filter((r) => r.status === 'open' || r.status === 'acknowledged');

  if (active.length === 0) return null;

  const deskPath = apiPrefix === '/admin' ? '/admin/help-desk' : '/club/help-desk';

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
              : `${active.length} help request${active.length === 1 ? '' : 's'} in progress`}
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
          {active.map((r) => (
            <li key={r.id} className="help-priority-row">
              <div className="help-priority-main">
                <div className="help-priority-top">
                  <strong>
                    {HELP_PROBLEM_LABELS[r.problem_category] || r.problem_category} · {r.venue_name || 'Campus'}
                  </strong>
                  <div className="help-priority-chips">
                    <span className="pearl-chip pearl-chip-yellow">{r.department_code}</span>
                    {r.is_inter_department && r.sender_label && (
                      <span className="pearl-chip pearl-chip-cyan">From {r.sender_label}</span>
                    )}
                    <span className={`pearl-chip ${r.status === 'open' ? 'pearl-chip-pink' : 'pearl-chip-violet'}`}>
                      {r.status}
                    </span>
                  </div>
                </div>
                <p className="dash-meta help-priority-meta">
                  {formatTimeIST(r.created_at)} IST
                  {!r.is_inter_department && r.reporter_name ? ` · ${r.reporter_name}` : ''}
                  {r.description ? ` — ${r.description}` : ''}
                </p>
              </div>
              <div className="help-priority-actions">
                {r.status === 'open' && (
                  <button
                    type="button"
                    className="pearl-btn pearl-btn-ghost help-priority-btn"
                    disabled={busyId === r.id}
                    onClick={() => setStatus(r.id, 'acknowledged')}
                  >
                    Acknowledge
                  </button>
                )}
                <button
                  type="button"
                  className="pearl-btn pearl-btn-secondary help-priority-btn"
                  disabled={busyId === r.id}
                  onClick={() => setStatus(r.id, 'resolved')}
                >
                  Resolve
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
