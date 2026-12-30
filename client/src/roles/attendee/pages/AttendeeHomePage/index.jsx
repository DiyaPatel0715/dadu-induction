import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  EmptyState,
  GreetingBanner,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { EventCard } from '../../../../shared/components/EventCard.jsx';
import { ATTENDEE_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatCalendarDate } from '../../../../shared/utils/time.js';
import { FestCountdown } from '../../../public/pages/HomePage/FestCountdown.jsx';
import './AttendeeHomePage.css';

export function AttendeeHomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [fest, setFest] = useState(null);
  const [nextSessions, setNextSessions] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch('/fest'),
      apiFetch('/schedule?day=1'),
      apiFetch('/announcements'),
    ])
      .then(([f, s, a]) => {
        setFest(f.fest);
        setNextSessions((s.sessions || []).slice(0, 6));
        setAnnouncements((a.announcements || []).slice(0, 4));
      })
      .catch((err) => setError(err.message));
  }, []);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker={
            fest
              ? `${formatCalendarDate(fest.day1_date)} – ${formatCalendarDate(fest.day3_date)}`
              : 'PEARL 2027'
          }
          title={`Ready for PEARL, ${user.name.split(' ')[0]}?`}
          subtitle="Plan your lineup, keep passes handy, and pay at stalls."
          tone="violet"
        />

        <RoleTabs tabs={ATTENDEE_TABS} label="Attendee sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="pearl-panel att-countdown-card">
          <p className="pearl-kicker">Countdown to Opening</p>
          <FestCountdown fest={fest} />
        </section>

        {/* Full-width balanced 3-up event posters */}
        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Coming Up First</h2>
            <Link to="/schedule" className="pearl-btn pearl-btn-ghost att-mini-btn">
              Full schedule
            </Link>
          </div>
          {nextSessions.length === 0 ? (
            <EmptyState icon="✦" title="No events yet" body="The schedule will appear here soon." />
          ) : (
            <div className="att-events-grid">
              {nextSessions.map((s) => (
                <EventCard
                  key={s.session_id}
                  session={s}
                  onSelect={() => navigate(`/events/${s.event_slug}`)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Full-width clean divider announcements */}
        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Announcements</h2>
          </div>
          {announcements.length === 0 ? (
            <EmptyState icon="!" title="No announcements" body="Updates will appear here." />
          ) : (
            <ul className="dash-list">
              {announcements.map((a) => (
                <li key={a.id} className="dash-list-row">
                  <div className="dash-list-top">
                    <strong>{a.title}</strong>
                    <span className={`pearl-chip ${a.severity === 'alert' ? 'pearl-chip-yellow' : a.severity === 'highlight' ? 'pearl-chip-pink' : 'pearl-chip-violet'}`}>
                      {a.severity}
                    </span>
                  </div>
                  <p className="dash-meta">{a.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
