import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState } from '../../../../shared/components/DashboardKit.jsx';
import { formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';

function severityChip(sev) {
  if (sev === 'alert') return 'pearl-chip-pink';
  if (sev === 'warn') return 'pearl-chip-yellow';
  return 'pearl-chip-cyan';
}

function actionLabel(action) {
  return String(action || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

/**
 * Read-only Security & Audit view for Admins.
 * Displays automated alerts (repeated failed logins/scans, fast redemptions)
 * and the latest append-only audit trail. Passwords and tokens are never stored.
 */
export function SecurityAuditSection() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    apiFetch('/admin/audit')
      .then((res) => {
        if (alive) setReport(res);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return <p className="pearl-error" role="alert">{error}</p>;
  }
  if (!report) {
    return <section className="pearl-panel"><p className="pearl-muted">Loading security log…</p></section>;
  }

  const { flags = [], logs = [] } = report;

  return (
    <div className="dash-page">
      <section className="pearl-panel">
        <div className="dash-section-head">
          <h2 className="dash-section-title">Flagged Activity</h2>
          <span className={`pearl-chip ${flags.length > 0 ? 'pearl-chip-pink' : 'pearl-chip-cyan'}`}>
            {flags.length} {flags.length === 1 ? 'alert' : 'alerts'}
          </span>
        </div>
        {flags.length === 0 ? (
          <EmptyState
            icon="✓"
            title="No unusual activity"
            body="No repeated failed logins, failed scans, or unusually fast redemptions detected."
          />
        ) : (
          <ul className="dash-list">
            {flags.map((f, idx) => (
              <li key={`${f.type}-${idx}`} className="dash-list-row">
                <div className="dash-list-top">
                  <strong>{f.title}</strong>
                  <span className={`pearl-chip ${severityChip(f.severity)}`}>{f.severity}</span>
                </div>
                <p className="dash-meta">
                  {f.detail}
                  {f.lastAt ? ` · Last seen ${formatDateIST(f.lastAt)} ${formatTimeIST(f.lastAt)} IST` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pearl-panel">
        <div className="dash-section-head">
          <h2 className="dash-section-title">Audit Log (read-only)</h2>
          <span className="pearl-chip pearl-chip-violet">{logs.length} recent</span>
        </div>
        {logs.length === 0 ? (
          <EmptyState title="No events recorded yet" body="Sign-ins, payments, scans, and bookings appear here." />
        ) : (
          <div className="dash-scroll">
            <ul className="dash-list">
              {logs.map((entry) => (
                <li key={entry.id} className="dash-list-row">
                  <div className="dash-list-top">
                    <strong>{actionLabel(entry.action)}</strong>
                    <span className={`pearl-chip ${severityChip(entry.severity)}`}>{entry.severity}</span>
                  </div>
                  <p className="dash-meta">
                    {entry.actor_name ? `${entry.actor_name} (${entry.actor_role})` : (entry.meta?.email || 'System')}
                    {' · '}
                    {formatDateIST(entry.created_at)} {formatTimeIST(entry.created_at)} IST
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
