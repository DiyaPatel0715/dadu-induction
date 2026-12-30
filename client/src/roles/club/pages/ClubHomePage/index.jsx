import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { BookingCalendar } from '../../../../shared/components/BookingCalendar.jsx';
import {
  ActionCard,
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatDateIST, formatSessionRange, formatTimeIST } from '../../../../shared/utils/time.js';
import './ClubHomePage.css';

export function ClubHomePage() {
  const { user } = useAuth();
  const [fest, setFest] = useState(null);
  const [venues, setVenues] = useState([]);
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [calBookings, setCalBookings] = useState([]);
  const [calDate, setCalDate] = useState('2027-01-22');
  const [error, setError] = useState('');

  const loadData = useCallback(async (activeDate) => {
    try {
      const from = `${activeDate}T00:00:00+05:30`;
      const to = `${activeDate}T23:59:59+05:30`;
      const [fRes, vRes, ovRes, calRes] = await Promise.all([
        apiFetch('/fest'),
        apiFetch('/club/venues'),
        apiFetch('/club/overview'),
        apiFetch(`/club/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
      ]);
      setFest(fRes.fest);
      setVenues(vRes.venues || []);
      setEvents(ovRes.events || []);
      setBookings(ovRes.bookings || []);
      setCalBookings(calRes.bookings || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData(calDate);
  }, [calDate, loadData]);

  const pendingCount = bookings.filter((b) => b.status === 'pending').length;
  const approvedCount = bookings.filter((b) => b.status === 'approved').length;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Club Dashboard"
          title={`Hey, ${user.clubName || user.name}`}
          subtitle="Track your upcoming events, check open rooms, and manage booking requests."
          tone="pink"
          actions={
            <>
              <Link to="/club/events" className="pearl-btn pearl-btn-primary">
                Registrations &amp; Check-in
              </Link>
              <Link to="/club/bookings" className="pearl-btn pearl-btn-secondary">
                Request a room
              </Link>
              <Link to="/club/redeem" className="pearl-btn pearl-btn-yellow">
                Accept Payments
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="dash-stats-grid club-stats-3" aria-label="Club summary">
          <StatTile icon={DashIcons.spark} value={events.length} label="Scheduled Slots" tone="pink" />
          <StatTile icon={DashIcons.clock} value={pendingCount} label="Pending Requests" tone="yellow" />
          <StatTile icon={DashIcons.room} value={approvedCount} label="Approved Rooms" tone="cyan" />
        </section>

        <section className="dash-actions-grid" aria-label="Club shortcuts">
          <ActionCard
            to="/club/bookings"
            icon={DashIcons.room}
            title="Request a room"
            description="Check availability and submit a new slot."
            tone="pink"
          />
          <ActionCard
            to="/club/help-desk"
            icon={DashIcons.users}
            title="Help Desk (G Block)"
            description="StuCCAN rooms, phone numbers, and quick call."
            tone="cyan"
          />
          <ActionCard
            to="/schedule"
            icon={DashIcons.calendar}
            title="Fest Schedule"
            description="See Day 1–3 slots across every venue."
            tone="yellow"
          />
        </section>

        <div className="dash-cols">
          <section className="pearl-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Upcoming Events</h2>
            </div>
            {events.length === 0 ? (
              <EmptyState
                icon="♪"
                title="No events scheduled yet"
                body="Your club's upcoming slots will show up here once published."
              />
            ) : (
              <div className="club-events-grid">
                {events.map((ev) => (
                  <Link
                    key={`${ev.id}-${ev.starts_at}`}
                    to={`/map?venue=${ev.svg_group_id}`}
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
                        {ev.is_overnight && (
                          <span className="pearl-chip pearl-chip-yellow">Overnight</span>
                        )}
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

          <section className="pearl-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Booking Requests</h2>
              <Link to="/club/bookings" className="pearl-btn pearl-btn-ghost club-mini-btn">
                Manage
              </Link>
            </div>
            {bookings.length === 0 ? (
              <EmptyState
                icon="+"
                title="No room requests yet"
                body="Need a hall for rehearsal or soundcheck? Send a request anytime."
              />
            ) : (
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
            )}
          </section>
        </div>

        {/* Mini live availability calendar */}
        <BookingCalendar
          venues={venues}
          bookings={calBookings}
          date={calDate}
          onDateChange={setCalDate}
          fest={fest}
        />
      </main>
    </>
  );
}
