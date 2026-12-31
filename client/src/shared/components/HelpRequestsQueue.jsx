import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';
import { formatTimeIST } from '../utils/time.js';
import { EmptyState } from './DashboardKit.jsx';

const PROBLEM_LABELS = {
  av_sound: 'Sound / mic / AV issue',
  lights_power: 'Lights / power issue',
  crowd_safety: 'Crowd / safety concern',
  stage_ops: 'Stage / setup help',
  tickets_entry: 'Entry / pass issue',
  cleanliness_water: 'Cleanliness / water',
  lost_found: 'Lost & found / directions',
  other: 'Something else',
};

/** Shared live incoming queue of attendee "I need help" reports for Club & Admin Help Desk pages. */
export function HelpRequestsQueue({ apiPrefix = '/club' }) {
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`${apiPrefix}/help-requests`);
      setRequests(res.requests || []);
    } catch (err) {
      setError(err.message);
    }
  }, [apiPrefix]);

  useEffect(() => {
    load();
  }, [load]);

  async function setStatus(id, status) {
    setError('');
    setBusyId(id);
    try {
      await apiFetch(`${apiPrefix}/help-requests/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const openCount = requests.filter((r) => r.status === 'open').length;

  return (
    <section className="pearl-panel" aria-label="Incoming help requests">
      <div className="dash-section-head">
        <h2 className="dash-section-title">Incoming Help Requests</h2>
        <span className={`pearl-chip ${openCount > 0 ? 'pearl-chip-pink' : 'pearl-chip-cyan'}`}>
          {openCount} open
        </span>
      </div>
      <p className="dash-meta" style={{ margin: '0 0 0.65rem' }}>
        {apiPrefix === '/admin'
          ? 'Showing all requests, including departments without their own login.'
          : 'Showing only requests routed to your department. Requests for departments without a login go to fest admins.'}
      </p>
      {error && <p className="pearl-error" role="alert">{error}</p>}
      {requests.length === 0 ? (
        <EmptyState
          title="No help requests right now"
          body={
            apiPrefix === '/admin'
              ? 'Attendee "I need help" reports appear here routed by department.'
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
                    {PROBLEM_LABELS[r.problem_category] || r.problem_category} · {r.venue_name || 'Campus'}
                  </strong>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <span className="pearl-chip pearl-chip-yellow">{r.department_code}</span>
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
                      Mark resolved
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
