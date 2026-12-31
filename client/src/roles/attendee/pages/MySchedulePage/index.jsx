import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { ATTENDEE_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatConcertRange, formatDateIST, formatSessionRange } from '../../../../shared/utils/time.js';
import './MySchedulePage.css';

export function MySchedulePage() {
  const [items, setItems] = useState([]);
  const [clashes, setClashes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/attendee/my-schedule');
      setItems(res.items || []);
      setClashes(res.clashes || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(sessionId) {
    setError('');
    try {
      const res = await apiFetch(`/attendee/my-schedule/${sessionId}`, { method: 'DELETE' });
      setItems(res.items || []);
      setClashes(res.clashes || []);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Personal Lineup"
          title="My Schedule"
          subtitle="Spot clashes across midnight and export to your calendar."
          tone="cyan"
          actions={
            <div className="ms-export-wrap">
              <a
                href="/api/attendee/my-schedule/export.ics"
                className="pearl-btn pearl-btn-yellow"
                download="pearl-2027-schedule.ics"
              >
                Add to my calendar
              </a>
              <p className="ms-export-note">
                Downloads a file for Google, Apple or Outlook calendar.
              </p>
            </div>
          }
        />
        <RoleTabs tabs={ATTENDEE_TABS} label="Attendee sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {clashes.length > 0 && (
          <section className="pearl-panel ms-clash-box" role="alert">
            <p className="pearl-kicker">Time Clash Warning</p>
            <ul className="ms-clash-list">
              {clashes.map((c, idx) => (
                <li key={idx}>
                  <strong>{c.titleA}</strong> overlaps with <strong>{c.titleB}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="pearl-panel">
          {loading ? (
            <p className="pearl-muted">Loading your schedule…</p>
          ) : items.length === 0 ? (
            <EmptyState
              icon="♪"
              title="Nothing saved yet"
              body="Open any event from the schedule and tap + My Schedule to add it here."
            />
          ) : (
            <ul className="dash-list">
              {items.map((s) => (
                <li key={s.session_id} className="dash-list-row ms-row">
                  <div>
                    <div className="ms-badges">
                      <span className="pearl-chip pearl-chip-violet">Day {s.display_day}</span>
                      {s.is_overnight && <span className="pearl-chip pearl-chip-yellow">Overnight</span>}
                    </div>
                    <Link to={`/events/${s.event_slug}`} className="ms-title">
                      {s.title}
                    </Link>
                    <p className="dash-meta">
                      {formatDateIST(s.starts_at)} ·{' '}
                      {s.is_concert
                        ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                        : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}{' '}
                      · {s.venue_name}
                    </p>
                  </div>
                  <div className="ms-actions">
                    <Link
                      to={`/map?venue=${s.is_concert ? 'venue-stage' : s.svg_group_id}`}
                      className="pearl-btn pearl-btn-ghost ms-btn"
                    >
                      Map
                    </Link>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-primary ms-btn"
                      onClick={() => remove(s.session_id)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
