import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { ADMIN_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatRupees, formatSessionRange } from '../../../../shared/utils/time.js';
import './AdminEventsPage.css';

export function AdminEventsPage() {
  const [events, setEvents] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [search, setSearch] = useState('');
  const [clubFilter, setClubFilter] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const [sortDir, setSortDir] = useState('desc'); // sort by registrations ('desc' | 'asc')
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [scanSessionId, setScanSessionId] = useState('');
  const [qrToken, setQrToken] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanSuccess, setScanSuccess] = useState('');
  const [error, setError] = useState('');

  async function toggleFeatured(ev, nextValue) {
    setError('');
    setTogglingId(ev.id);
    try {
      await apiFetch(`/admin/events/${ev.id}/featured`, {
        method: 'PATCH',
        body: { isFeatured: nextValue },
      });
      setEvents((prev) =>
        prev.map((item) => (item.id === ev.id ? { ...item, is_featured: nextValue } : item))
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  }

  async function decideFeeChange(ev, decision) {
    setError('');
    setTogglingId(ev.id);
    try {
      await apiFetch(`/admin/events/${ev.id}/fee-change-decision`, {
        method: 'PATCH',
        body: { decision },
      });
      await loadEvents();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  }

  const loadEvents = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (clubFilter) qs.set('club', clubFilter);
      if (dayFilter) qs.set('day', dayFilter);
      if (search.trim()) qs.set('search', search.trim());
      const [evRes, cRes] = await Promise.all([
        apiFetch(`/admin/events?${qs.toString()}`),
        apiFetch('/clubs'),
      ]);
      setEvents(evRes.events || []);
      setClubs(cRes.clubs || []);
    } catch (err) {
      setError(err.message);
    }
  }, [clubFilter, dayFilter, search]);

  const loadDetail = useCallback(async (evId) => {
    if (!evId) return;
    try {
      const res = await apiFetch(`/admin/events/${evId}/registrations`);
      setDetail(res);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // Reset scanner state only when switching events (not on live SSE reloads).
  useEffect(() => {
    setScanSessionId('');
    setQrToken('');
    setScanError('');
    setScanSuccess('');
  }, [selectedId]);

  // Live SSE updates across all events
  useEffect(() => {
    const stream = new EventSource('/api/admin/events/stream', { withCredentials: true });
    stream.addEventListener('update', () => {
      loadEvents();
      if (selectedId) loadDetail(selectedId);
    });
    return () => stream.close();
  }, [loadEvents, loadDetail, selectedId]);

  const sortedEvents = useMemo(() => {
    const factor = sortDir === 'desc' ? -1 : 1;
    return [...events].sort((a, b) => {
      const diff = (a.confirmed_count - b.confirmed_count) * factor;
      if (diff !== 0) return diff;
      return a.title.localeCompare(b.title);
    });
  }, [events, sortDir]);

  const activeEvent = events.find((e) => e.id === selectedId);
  const activeSessions = activeEvent?.sessions || [];
  const activeScanSessionId = activeSessions.some((s) => s.id === scanSessionId)
    ? scanSessionId
    : activeSessions[0]?.id || '';

  async function handleCheckin(e) {
    e.preventDefault();
    setScanError('');
    setScanSuccess('');
    if (!activeScanSessionId) {
      setScanError('Pick a session or time slot first.');
      return;
    }
    if (!qrToken.trim()) {
      setScanError('Scan or paste an entry pass QR code first.');
      return;
    }
    setScanBusy(true);
    try {
      const res = await apiFetch('/admin/checkin', {
        method: 'POST',
        body: { qrToken: qrToken.trim(), sessionId: activeScanSessionId },
      });
      setScanSuccess(
        `Admitted ${res.attendeeName}${res.teamName ? ` (${res.teamName})` : ''} for Day ${res.day}${
          res.slotLabel ? ` · ${res.slotLabel}` : ''
        }.`
      );
      setQrToken('');
      await Promise.all([loadEvents(), loadDetail(selectedId)]);
    } catch (err) {
      setScanError(err.message);
    } finally {
      setScanBusy(false);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Events"
          title="Events & Registrations"
          subtitle="Live registration and check-in counts across campus."
          tone="cyan"
        />
        <RoleTabs tabs={ADMIN_TABS} label="Admin sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        {/* Filters */}
        <section className="pearl-panel aev-filters">
          <input
            type="search"
            className="pearl-input aev-search"
            placeholder="Search event or club…"
            aria-label="Search events"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="pearl-input aev-select"
            aria-label="Filter by club"
            value={clubFilter}
            onChange={(e) => setClubFilter(e.target.value)}
          >
            <option value="">All clubs</option>
            {clubs.map((c) => (
              <option key={c.slug} value={c.slug}>{c.name}</option>
            ))}
          </select>
          <select
            className="pearl-input aev-select"
            aria-label="Filter by day"
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
          >
            <option value="">All days</option>
            <option value="1">Day 1</option>
            <option value="2">Day 2</option>
            <option value="3">Day 3</option>
          </select>
          <button
            type="button"
            className="pearl-btn pearl-btn-secondary aev-sort-btn"
            onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
          >
            Registrations {sortDir === 'desc' ? '▼' : '▲'}
          </button>
          <Link to="/club/events" className="pearl-btn pearl-btn-yellow aev-sort-btn">
            Door scan
          </Link>
        </section>

        <div className="aev-layout">
          <section className="pearl-panel aev-list-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Events ({sortedEvents.length})</h2>
            </div>

            {sortedEvents.length === 0 ? (
              <EmptyState title="No matching events" body="Try clearing one of the filters." />
            ) : (
              <div className="aev-scroll-box">
                <ul className="aev-list">
                  {sortedEvents.map((ev) => {
                    const first = ev.sessions?.[0];
                    const daysLabel = Array.from(new Set((ev.sessions || []).map((s) => `D${s.display_day}`))).join(', ');
                    return (
                      <li key={ev.id}>
                        <button
                          type="button"
                          className={`aev-row-btn ${selectedId === ev.id ? 'is-active' : ''}`}
                          onClick={() => setSelectedId(ev.id)}
                        >
                          <div className="aev-row-top">
                            <strong>{ev.title}</strong>
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              {ev.is_featured && !ev.is_concert && (
                                <span className="pearl-chip pearl-chip-yellow">Featured</span>
                              )}
                              <span className="pearl-chip pearl-chip-violet">{daysLabel || 'TBA'}</span>
                            </div>
                          </div>
                          <p className="dash-meta">
                            {ev.club_name}
                            {first ? ` · ${formatSessionRange(first.starts_at, first.ends_at, first.is_overnight)} · ${first.venue_name}` : ''}
                          </p>
                          <div className="aev-metrics">
                            <span className="pearl-chip pearl-chip-cyan">
                              {ev.confirmed_count} / {ev.capacity}
                            </span>
                            {ev.confirmed_count >= ev.capacity && (
                              <span className="pearl-chip pearl-chip-pink">Closed</span>
                            )}
                            <span className="pearl-chip pearl-chip-yellow">
                              {ev.checked_in_count} checked in
                            </span>
                            {ev.is_team_event && (
                              <span className="dash-meta">
                                {ev.teams_count} teams · {ev.total_people_count} people
                              </span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>

          <section className="pearl-panel aev-detail-panel">
            {!activeEvent ? (
              <EmptyState
                icon="←"
                title="Pick an event"
                body="Tap any event to inspect who registered and download the CSV."
              />
            ) : (
              <>
                <div className="dash-section-head">
                  <div>
                    <h2 className="dash-section-title">{activeEvent.title}</h2>
                    <p className="dash-meta">{activeEvent.club_name}</p>
                    {!activeEvent.is_concert && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          marginTop: '0.45rem',
                          fontSize: '0.86rem',
                          color: '#ffd84d',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(activeEvent.is_featured)}
                          disabled={togglingId === activeEvent.id}
                          onChange={(e) => toggleFeatured(activeEvent, e.target.checked)}
                        />
                        Featured on opening page (&ldquo;Coming to PEARL 2027&rdquo;)
                      </label>
                    )}
                  </div>
                  <a
                    href={`/api/admin/events/${activeEvent.id}/registrations?format=csv`}
                    className="pearl-btn pearl-btn-yellow aev-csv-btn"
                  >
                    Export CSV
                  </a>
                </div>

                {(activeEvent.sessions || []).some((s) => s.slot_capacity != null) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                    {activeEvent.sessions.map((s) => (
                      <span key={s.id} className="pearl-chip pearl-chip-violet">
                        {s.label}: {s.confirmed_count || 0}/{s.slot_capacity} ({s.checked_in_count || 0} in)
                      </span>
                    ))}
                  </div>
                )}

                {activeEvent.pending_fee_paise !== null && activeEvent.pending_fee_paise !== undefined && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      alignItems: 'center',
                      marginBottom: '0.75rem',
                      padding: '0.55rem 0.75rem',
                      borderRadius: '0.65rem',
                      border: '1px solid rgba(255, 216, 77, 0.45)',
                    }}
                  >
                    <span className="dash-meta">
                      Fee change requested:{' '}
                      <strong>
                        {activeEvent.entry_fee_paise > 0 ? formatRupees(activeEvent.entry_fee_paise) : 'Free'}
                      </strong>{' '}
                      →{' '}
                      <strong>
                        {activeEvent.pending_fee_paise > 0 ? formatRupees(activeEvent.pending_fee_paise) : 'Free'}
                      </strong>
                      {' '}(past payments unchanged)
                    </span>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-secondary aev-csv-btn"
                      disabled={togglingId === activeEvent.id}
                      onClick={() => decideFeeChange(activeEvent, 'approved')}
                    >
                      Approve fee
                    </button>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost aev-csv-btn"
                      disabled={togglingId === activeEvent.id}
                      onClick={() => decideFeeChange(activeEvent, 'rejected')}
                    >
                      Reject
                    </button>
                  </div>
                )}

                {activeSessions.length > 0 && (
                  <form className="aev-scan-form" onSubmit={handleCheckin}>
                    <h3 className="aev-scan-title">Scan entry pass</h3>
                    {scanError && <p className="pearl-error" role="alert">{scanError}</p>}
                    {scanSuccess && <p className="pearl-success" role="status">{scanSuccess}</p>}
                    <div>
                      <label className="pearl-label" htmlFor="aev-ci-sess">Session / slot</label>
                      <select
                        id="aev-ci-sess"
                        className="pearl-input"
                        value={activeScanSessionId}
                        onChange={(e) => setScanSessionId(e.target.value)}
                      >
                        {activeSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            Day {s.display_day} · {formatDateIST(s.starts_at)}{' '}
                            {s.label || formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)} · {s.venue_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <QrScanner value={qrToken} onChange={setQrToken} label="Entry pass QR" />
                    <button
                      type="submit"
                      className="pearl-btn pearl-btn-primary"
                      disabled={scanBusy || !activeScanSessionId}
                    >
                      {scanBusy ? 'Checking…' : 'Verify & Admit'}
                    </button>
                  </form>
                )}

                {!detail || detail.registrations.length === 0 ? (
                  <EmptyState title="No registrations yet" body="New sign-ups will appear here live." />
                ) : (
                  <div className="aev-scroll-box">
                    <ul className="dash-list">
                      {detail.registrations.map((r) => (
                        <li key={r.id} className="dash-list-row">
                          <div className="dash-list-top">
                            <strong>
                              {r.full_name}
                              {r.team_name ? ` — ${r.team_name}` : ''}
                            </strong>
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              {r.slot_label && (
                                <span className="pearl-chip pearl-chip-violet">{r.slot_label}</span>
                              )}
                              <span className="pearl-chip pearl-chip-cyan">{r.status}</span>
                              {r.payment_status === 'paid' && (
                                <span className="pearl-chip pearl-chip-cyan">Paid</span>
                              )}
                              {r.payment_status === 'refunded' && (
                                <span className="pearl-chip pearl-chip-violet">Refunded</span>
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
                          <p className="dash-meta">
                            Checked-in sessions: {r.checkin_count || 0}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
