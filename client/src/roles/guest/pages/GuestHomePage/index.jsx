import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  ActionCard,
  DashIcons,
  EmptyState,
  GreetingBanner,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { formatDateIST, formatTimeIST, GOOGLE_MAPS_CAMPUS_URL } from '../../../../shared/utils/time.js';
import './GuestHomePage.css';

export function GuestHomePage() {
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/guest/overview')
      .then((res) => setGuests(res.guests || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Guest & Performer Corner"
          title="Welcome to PEARL 2027"
          subtitle="Find your invitation status, assigned performance slot, and venue details."
          tone="yellow"
          actions={
            <>
              <Link to="/schedule#concerts" className="pearl-btn pearl-btn-primary">
                Concert Lineup
              </Link>
              <Link to="/map" className="pearl-btn pearl-btn-secondary">
                Campus Map
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {loading ? (
          <div className="pearl-panel">Loading guest schedule…</div>
        ) : guests.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="♪"
              title="No invitations listed yet"
              body="Confirmed guest artists and speakers will appear here with their slot and venue."
            />
          </section>
        ) : (
          <div className="guest-grid">
            {guests.map((g) => (
              <article key={g.id} className="pearl-panel guest-card">
                {g.event_poster && (
                  <img src={g.event_poster} alt="" className="guest-poster" loading="lazy" />
                )}
                <div className="guest-body">
                  <div className="dash-list-top">
                    <span
                      className={`pearl-chip ${
                        g.invite_status === 'accepted'
                          ? 'pearl-chip-cyan'
                          : g.invite_status === 'declined'
                            ? 'pearl-chip-pink'
                            : 'pearl-chip-yellow'
                      }`}
                    >
                      Invitation: {g.invite_status}
                    </span>
                    {g.display_day && (
                      <span className="pearl-chip pearl-chip-violet">Day {g.display_day}</span>
                    )}
                  </div>
                  <h2 className="guest-name">{g.full_name}</h2>
                  <p className="guest-role">
                    {g.role_label}
                    {g.organisation ? ` · ${g.organisation}` : ''}
                  </p>

                  {g.event_title && (
                    <div className="guest-slot-box">
                      <span className="pearl-label">Assigned Slot &amp; Venue</span>
                      <strong>{g.event_title}</strong>
                      <p className="dash-meta">
                        {g.venue_name || 'Venue TBA'}
                        {g.stage_starts_at
                          ? ` · Stage ${formatTimeIST(g.stage_starts_at)}–${formatTimeIST(g.ends_at)}`
                          : g.starts_at
                            ? ` · ${formatDateIST(g.starts_at)} ${formatTimeIST(g.starts_at)}–${formatTimeIST(g.ends_at)}`
                            : ''}
                      </p>
                    </div>
                  )}

                  {g.accommodation && (
                    <p className="dash-meta">Stay: {g.accommodation}</p>
                  )}

                  <div className="guest-actions">
                    {g.svg_group_id && (
                      <Link
                        to={`/map?venue=${g.svg_group_id === 'venue-lib-lawns' ? 'venue-stage' : g.svg_group_id}`}
                        className="pearl-btn pearl-btn-secondary guest-btn"
                      >
                        See Venue on Map
                      </Link>
                    )}
                    <a
                      href={GOOGLE_MAPS_CAMPUS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="pearl-btn pearl-btn-ghost guest-btn"
                    >
                      Directions ↗
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <section className="dash-actions-grid" aria-label="Guest shortcuts">
          <ActionCard
            to="/schedule"
            icon={DashIcons.calendar}
            title="3-Day Schedule"
            description="See every performance and club event across campus."
            tone="cyan"
          />
          <ActionCard
            to="/map"
            icon={DashIcons.map}
            title="Interactive Map"
            description="Locate stages, green rooms, blocks, and food stalls."
            tone="yellow"
          />
          <ActionCard
            href={GOOGLE_MAPS_CAMPUS_URL}
            icon={DashIcons.ticket}
            title="Google Maps"
            description="Get campus entry directions to BITS Pilani Hyderabad."
            tone="pink"
          />
        </section>
      </main>
    </>
  );
}
