import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  ActionCard,
  DashIcons,
  EmptyState,
  GreetingBanner,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { EventCard } from '../../../../shared/components/EventCard.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatCalendarDate, GOOGLE_MAPS_CAMPUS_URL } from '../../../../shared/utils/time.js';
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
              ? `PEARL · ${formatCalendarDate(fest.day1_date)} – ${formatCalendarDate(fest.day3_date)}`
              : 'Your Fest Hub'
          }
          title={`Ready for PEARL, ${user.name.split(' ')[0]}?`}
          subtitle="Plan your three nights across campus — concerts, club showcases, food stalls, and overnight chaos."
          tone="violet"
          actions={
            <>
              <Link to="/attendee/wallet" className="pearl-btn pearl-btn-yellow">
                Coupon Wallet
              </Link>
              <Link to="/attendee/my-schedule" className="pearl-btn pearl-btn-primary">
                My Schedule
              </Link>
              <Link to="/attendee/passes" className="pearl-btn pearl-btn-secondary">
                My Passes
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {/* Live countdown straight from fest dates */}
        <section className="pearl-panel att-countdown-card">
          <p className="pearl-kicker">Countdown to Opening</p>
          <FestCountdown fest={fest} />
        </section>

        <section className="dash-actions-grid" aria-label="Quick shortcuts">
          <ActionCard
            to="/schedule"
            icon={DashIcons.calendar}
            title="3-Day Schedule"
            description="Filter Day 1–3 by club or browse the venue timeline."
            tone="cyan"
          />
          <ActionCard
            to="/schedule#concerts"
            icon={DashIcons.music}
            title="Concert Lineup"
            description="Catch all three Lib Lawns nights starting at 21:00."
            tone="pink"
          />
          <ActionCard
            to="/map"
            icon={DashIcons.map}
            title="Campus Map & Food"
            description="Tap venues for events or stalls for ₹ menus."
            tone="yellow"
          />
        </section>

        <div className="dash-cols">
          <section className="pearl-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Coming Up First</h2>
              <Link to="/schedule" className="pearl-btn pearl-btn-ghost att-mini-btn">
                See all
              </Link>
            </div>
            {nextSessions.length === 0 ? (
              <EmptyState
                icon="✦"
                title="No events lined up yet"
                body="Check back soon for the full PEARL schedule."
              />
            ) : (
              <div className="att-events-grid">
                {nextSessions.map((s) => (
                  <EventCard
                    key={s.session_id}
                    session={s}
                    onSelect={() => navigate(`/map?venue=${s.is_concert ? 'venue-stage' : s.svg_group_id}`)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="pearl-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Announcements</h2>
            </div>
            {announcements.length === 0 ? (
              <EmptyState
                icon="!"
                title="Quiet right now"
                body="Festival updates and venue notices will show up here."
              />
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
            <a
              href={GOOGLE_MAPS_CAMPUS_URL}
              target="_blank"
              rel="noreferrer"
              className="pearl-btn pearl-btn-ghost att-directions-btn"
            >
              Campus Directions ↗
            </a>
          </section>
        </div>
      </main>
    </>
  );
}
