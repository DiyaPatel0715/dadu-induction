import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { CLUB_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatSessionRange } from '../../../../shared/utils/time.js';
import './ClubEventsPage.css';

export function ClubEventsPage() {
  const [events, setEvents] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [sessionId, setSessionId] = useState('');
  const [qrToken, setQrToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      const res = await apiFetch('/club/events');
      const list = res.events || [];
      setEvents(list);
      setSelectedId((prev) => prev || list[0]?.id || '');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const loadDetail = useCallback(async (evId) => {
    if (!evId) return;
    try {
      const res = await apiFetch(`/club/events/${evId}/registrations`);
      setDetail(res);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    loadDetail(selectedId);
    const ev = events.find((e) => e.id === selectedId);
    if (ev?.sessions?.[0]) setSessionId(ev.sessions[0].id);
  }, [selectedId, events, loadDetail]);

  // Live updates as registrations or check-ins arrive
  useEffect(() => {
    const stream = new EventSource('/api/club/events/stream', { withCredentials: true });
    stream.addEventListener('update', () => {
      loadEvents();
      if (selectedId) loadDetail(selectedId);
    });
    return () => stream.close();
  }, [loadEvents, loadDetail, selectedId]);

  const activeEvent = events.find((e) => e.id === selectedId);

  async function handleCheckin(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!qrToken.trim() || !sessionId) {
      setError('Pick a session and scan or paste the entry pass.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/club/checkin', {
        method: 'POST',
        body: { qrToken: qrToken.trim(), sessionId },
      });
      setSuccess(
        `Checked in ${res.attendeeName}${res.teamName ? ` (${res.teamName})` : ''} for Day ${res.day}.`
      );
      setQrToken('');
      await Promise.all([loadEvents(), loadDetail(selectedId)]);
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
          kicker="Events"
          title="Registrations & Check-in"
          subtitle="Live sign-ups, CSV exports, and session check-in."
          tone="pink"
        />
        <RoleTabs tabs={CLUB_TABS} label="Club sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {events.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState title="No events yet" body="Your club's published events will appear here." />
          </section>
        ) : (
          <>
            <section className="ce-events-grid">
              {events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className={`pearl-panel ce-ev-btn ${selectedId === ev.id ? 'is-active' : ''}`}
                  onClick={() => setSelectedId(ev.id)}
                >
                  <strong className="ce-ev-title">{ev.title}</strong>
                  <div className="ce-ev-stats">
                    <span className="pearl-chip pearl-chip-cyan">
                      {ev.confirmed_count}/{ev.capacity}
                    </span>
                    <span className="pearl-chip pearl-chip-yellow">
                      {ev.waitlisted_count} waitlist
                    </span>
                    <span className="pearl-chip pearl-chip-violet">
                      {ev.checked_in_count} in
                    </span>
                  </div>
                  {ev.is_team_event && (
                    <span className="dash-meta">
                      {ev.teams_count} teams · {ev.total_people_count} people
                    </span>
                  )}
                </button>
              ))}
            </section>

            {activeEvent && (
              <div className="dash-cols">
                <section className="pearl-panel ce-panel">
                  <div className="dash-section-head">
                    <h2 className="dash-section-title">{activeEvent.title} Registrations</h2>
                    <a
                      href={`/api/club/events/${activeEvent.id}/registrations?format=csv`}
                      className="pearl-btn pearl-btn-yellow ce-sm-btn"
                    >
                      Export CSV
                    </a>
                  </div>

                  {!detail || detail.registrations.length === 0 ? (
                    <EmptyState title="No registrations yet" body="New sign-ups will appear here live." />
                  ) : (
                    <div className="ce-scroll-box">
                      <ul className="dash-list">
                        {detail.registrations.map((r) => (
                          <li key={r.id} className="dash-list-row">
                            <div className="dash-list-top">
                              <strong>
                                {r.full_name}
                                {r.team_name ? ` — ${r.team_name}` : ''}
                              </strong>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <span className={`pearl-chip ${r.status === 'confirmed' ? 'pearl-chip-cyan' : 'pearl-chip-yellow'}`}>
                                  {r.status}
                                </span>
                                {r.payment_status === 'paid' && (
                                  <span className="pearl-chip pearl-chip-cyan">Paid</span>
                                )}
                                {r.payment_status === 'unpaid' && (
                                  <span className="pearl-chip pearl-chip-pink">Unpaid</span>
                                )}
                              </div>
                            </div>
                            <p className="dash-meta">
                              {r.bits_id || r.email} · {r.phone} · {r.college}
                            </p>
                            {Array.isArray(r.team_members) && r.team_members.length > 0 && (
                              <p className="dash-meta">Members: {r.team_members.join(', ')}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                <form onSubmit={handleCheckin} className="pearl-panel ce-panel">
                  <h2 className="dash-section-title">Session Check-in</h2>
                  <div>
                    <label className="pearl-label" htmlFor="ci-sess">Session</label>
                    <select
                      id="ci-sess"
                      className="pearl-input"
                      value={sessionId}
                      onChange={(e) => setSessionId(e.target.value)}
                    >
                      {(activeEvent.sessions || []).map((s) => (
                        <option key={s.id} value={s.id}>
                          Day {s.display_day} · {formatDateIST(s.starts_at)} {formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)} · {s.venue_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <QrScanner value={qrToken} onChange={setQrToken} label="Entry pass QR" />
                  <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                    {busy ? 'Checking in…' : 'Check in guest'}
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}
