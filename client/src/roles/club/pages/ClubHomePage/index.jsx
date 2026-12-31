import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { HelpPriorityPanel } from '../../../../shared/components/HelpPriorityPanel.jsx';
import { CLUB_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatDateIST, formatSessionRange, formatTimeIST } from '../../../../shared/utils/time.js';
import './ClubHomePage.css';

export function ClubHomePage() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    try {
      const ovRes = await apiFetch('/club/overview');
      setEvents(ovRes.events || []);
      setBookings(ovRes.bookings || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const pendingCount = bookings.filter((b) => b.status === 'pending').length;
  const approvedCount = bookings.filter((b) => b.status === 'approved').length;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Club"
          title={`Hey, ${user.clubName || user.name}`}
          subtitle="Track upcoming events and room requests."
          tone="pink"
        />

        <RoleTabs tabs={CLUB_TABS} label="Club sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <HelpPriorityPanel apiPrefix="/club" />

        <section className="dash-stats-grid club-stats-3" aria-label="Club summary">
          <StatTile icon={DashIcons.spark} value={events.length} label="Scheduled Slots" tone="pink" />
          <StatTile icon={DashIcons.clock} value={pendingCount} label="Pending Requests" tone="yellow" />
          <StatTile icon={DashIcons.room} value={approvedCount} label="Approved Rooms" tone="cyan" />
        </section>

        {/* Full-width balanced grid of upcoming events */}
        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Upcoming Events</h2>
            <Link to="/club/events" className="pearl-btn pearl-btn-ghost club-mini-btn">
              Registrations
            </Link>
          </div>
          {events.length === 0 ? (
            <EmptyState icon="♪" title="No events yet" body="Published club events will appear here." />
          ) : (
            <div className="club-events-grid">
              {events.map((ev) => (
                <Link
                  key={`${ev.id}-${ev.starts_at}`}
                  to={`/events/${ev.slug}`}
                  className="club-ev-card"
                >
                  <img
                    src={ev.poster_url || `/posters/${ev.slug}.svg`}
                    alt=""
                    className="club-ev-poster"
                    loading="lazy"
                  />
                  <div className="club-ev-body">
                    <div className="dash-list-top">
                      <span className="pearl-chip pearl-chip-violet">Day {ev.display_day}</span>
                      {ev.is_overnight && <span className="pearl-chip pearl-chip-yellow">Overnight</span>}
                    </div>
                    <strong className="club-ev-title">{ev.title}</strong>
                    <span className="dash-meta">
                      {formatSessionRange(ev.starts_at, ev.ends_at, ev.is_overnight)} · {ev.venue_name}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Full-width clean divider list of recent room requests */}
        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Recent Room Requests</h2>
            <Link to="/club/bookings" className="pearl-btn pearl-btn-ghost club-mini-btn">
              Request a room
            </Link>
          </div>
          {bookings.length === 0 ? (
            <EmptyState icon="+" title="No requests yet" body="Open Bookings to request a room." />
          ) : (
            <div className="dash-scroll">
              <ul className="dash-list">
                {bookings.map((b) => (
                  <li key={b.id} className="dash-list-row">
                    <div className="dash-list-top">
                      <strong>{b.purpose}</strong>
                      <span
                        className={`pearl-chip ${
                          b.status === 'approved'
                            ? 'pearl-chip-cyan'
                            : b.status === 'pending'
                              ? 'pearl-chip-yellow'
                              : 'pearl-chip-pink'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                    <p className="dash-meta">
                      {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)}
                    </p>
                    {b.review_note && <p className="dash-meta">Note: {b.review_note}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
