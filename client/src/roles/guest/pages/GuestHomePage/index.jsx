import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  ActionCard,
  DashIcons,
  EmptyState,
  GreetingBanner,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import {
  formatConcertRange,
  formatDateIST,
  formatSessionRange,
  formatTimeIST,
  GOOGLE_MAPS_CAMPUS_URL,
} from '../../../../shared/utils/time.js';
import './GuestHomePage.css';

const CACHE_PREFIX = 'pearl_guest_invite_';

export function GuestHomePage() {
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite') || '';

  const [guests, setGuests] = useState([]);
  const [inviteGuest, setInviteGuest] = useState(null);
  const [qrUrl, setQrUrl] = useState('');
  const [offlineNote, setOfflineNote] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    setOfflineNote(false);

    if (inviteToken) {
      const cacheKey = `${CACHE_PREFIX}${inviteToken.slice(0, 12)}`;
      apiFetch(`/guest/invite/${encodeURIComponent(inviteToken)}`)
        .then(async (res) => {
          setInviteGuest(res.guest);
          try {
            localStorage.setItem(cacheKey, JSON.stringify(res.guest));
          } catch {
            // Ignore storage quota errors
          }
          if (res.guest?.pass_token) {
            const url = await QRCode.toDataURL(res.guest.pass_token, {
              margin: 2,
              width: 240,
              color: { dark: '#0B0A26', light: '#FFFFFF' },
            });
            setQrUrl(url);
          }
        })
        .catch(async (err) => {
          try {
            const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
            if (cached) {
              setInviteGuest(cached);
              setOfflineNote(true);
              if (cached.pass_token) {
                const url = await QRCode.toDataURL(cached.pass_token, {
                  margin: 2,
                  width: 240,
                  color: { dark: '#0B0A26', light: '#FFFFFF' },
                });
                setQrUrl(url);
              }
              return;
            }
          } catch {
            // Ignore parse errors
          }
          setError(err.message);
        })
        .finally(() => setLoading(false));
      return;
    }

    apiFetch('/guest/overview')
      .then((res) => setGuests(res.guests || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [inviteToken]);

  async function respond(status) {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const res = await apiFetch(`/guest/invite/${encodeURIComponent(inviteToken)}/respond`, {
        method: 'POST',
        body: { status },
      });
      setInviteGuest(res.guest);
      setSuccess(status === 'accepted' ? 'Invitation accepted. See you at PEARL 2027!' : 'Invitation marked declined.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Guest & Performer Corner"
          title={inviteGuest ? `Welcome, ${inviteGuest.full_name}` : 'Welcome to PEARL 2027'}
          subtitle={
            inviteGuest
              ? `${inviteGuest.role_label}${inviteGuest.organisation ? ` · ${inviteGuest.organisation}` : ''}`
              : 'Find your invitation status, assigned performance slot, and venue details.'
          }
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
        {success && <p className="pearl-success">{success}</p>}
        {offlineNote && (
          <p className="pearl-success">
            Showing your saved pass from this device while offline.
          </p>
        )}

        {loading ? (
          <div className="pearl-panel">Loading guest details…</div>
        ) : inviteToken && inviteGuest ? (
          <div className="dash-cols">
            <section className="pearl-panel guest-card">
              <div className="guest-body">
                <div className="dash-list-top">
                  <span
                    className={`pearl-chip ${
                      inviteGuest.invite_status === 'accepted'
                        ? 'pearl-chip-cyan'
                        : inviteGuest.invite_status === 'declined'
                          ? 'pearl-chip-pink'
                          : 'pearl-chip-yellow'
                    }`}
                  >
                    Invitation: {inviteGuest.invite_status}
                  </span>
                </div>
                <h2 className="guest-name">Your Digital QR Pass</h2>
                <p className="dash-meta">
                  Show this QR code at the venue gate for check-in. Saved automatically on this device for weak campus networks.
                </p>
                {qrUrl ? (
                  <div style={{ background: '#fff', padding: '0.65rem', borderRadius: 14, justifySelf: 'center' }}>
                    <img src={qrUrl} alt="Guest digital QR pass" style={{ width: 'min(220px, 68vw)', height: 'auto', display: 'block' }} />
                  </div>
                ) : (
                  <p className="dash-meta">Your QR pass will appear once issued by the fest team.</p>
                )}
                <div className="guest-actions">
                  {inviteGuest.invite_status !== 'accepted' && (
                    <button type="button" className="pearl-btn pearl-btn-secondary" disabled={busy} onClick={() => respond('accepted')}>
                      Accept invitation
                    </button>
                  )}
                  {inviteGuest.invite_status !== 'declined' && (
                    <button type="button" className="pearl-btn pearl-btn-ghost" disabled={busy} onClick={() => respond('declined')}>
                      Decline
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="pearl-panel guest-card">
              <div className="guest-body">
                <h2 className="guest-name">Schedule &amp; Logistics</h2>
                {inviteGuest.event_title && (
                  <div className="guest-slot-box">
                    <span className="pearl-label">Assigned Slot &amp; Venue</span>
                    <strong>{inviteGuest.event_title}</strong>
                    {(inviteGuest.sessions || []).map((s) => (
                      <p key={s.id} className="dash-meta">
                        Day {s.display_day} · {s.venue_name} ·{' '}
                        {inviteGuest.is_concert
                          ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                          : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                      </p>
                    ))}
                  </div>
                )}
                <p className="dash-meta">
                  <strong>Arrival:</strong>{' '}
                  {inviteGuest.arrival_at ? `${formatDateIST(inviteGuest.arrival_at)} ${formatTimeIST(inviteGuest.arrival_at)} IST` : 'TBA'}
                </p>
                <p className="dash-meta">
                  <strong>Departure:</strong>{' '}
                  {inviteGuest.departure_at ? `${formatDateIST(inviteGuest.departure_at)} ${formatTimeIST(inviteGuest.departure_at)} IST` : 'TBA'}
                </p>
                <p className="dash-meta">
                  <strong>Stay:</strong> {inviteGuest.accommodation || 'TBA'}
                </p>
                <p className="dash-meta">
                  <strong>Transport:</strong> {inviteGuest.transport_notes || 'TBA'}
                </p>
                {inviteGuest.rider_notes && (
                  <p className="dash-meta">
                    <strong>Rider / Green room:</strong> {inviteGuest.rider_notes}
                  </p>
                )}
                {(inviteGuest.checkins || []).length > 0 && (
                  <div>
                    <span className="pearl-label">Venue Check-ins</span>
                    {inviteGuest.checkins.map((c, idx) => (
                      <p key={idx} className="dash-meta">
                        Day {c.display_day} · {c.venue_name} ({formatTimeIST(c.checked_in_at)} IST)
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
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
                        {g.is_concert
                          ? ` · ${formatConcertRange(g.stage_starts_at || g.starts_at, g.ends_at)}`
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
