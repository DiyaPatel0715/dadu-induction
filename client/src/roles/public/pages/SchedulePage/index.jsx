import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { ConcertLineup } from '../../../../shared/components/ConcertLineup.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { EventCard } from '../../../../shared/components/EventCard.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import {
  formatCalendarDate,
  formatConcertRange,
  formatRupees,
  formatSessionRange,
  getIstHourValue,
} from '../../../../shared/utils/time.js';
import './SchedulePage.css';

const HOURS = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const TIMELINE_START = 10;
const TIMELINE_SPAN = 20; // 10:00 -> 30:00 (06:00 next day for overnight events)

function formatAxisHour(h) {
  if (h === 24) return '24:00';
  if (h > 24) return `+${String(h - 24).padStart(2, '0')}:00`;
  return `${String(h).padStart(2, '0')}:00`;
}

export function SchedulePage() {
  const { user } = useAuth();
  const isReadOnlyViewer = user?.role === 'admin' || user?.role === 'vendor';
  const [searchParams, setSearchParams] = useSearchParams();
  const { hash } = useLocation();
  const initialDay = Number(searchParams.get('day')) || 1;
  const initialClub = searchParams.get('club') || '';

  const [day, setDay] = useState([1, 2, 3].includes(initialDay) ? initialDay : 1);
  const [clubFilter, setClubFilter] = useState(initialClub);
  const [view, setView] = useState('timeline'); // 'timeline' | 'cards'
  const [fest, setFest] = useState(null);
  const [clubs, setClubs] = useState([]);
  const [concerts, setConcerts] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch('/fest'),
      apiFetch('/clubs'),
      apiFetch('/concerts'),
    ])
      .then(([f, c, con]) => {
        setFest(f.fest);
        setClubs(c.clubs || []);
        setConcerts(con.concerts || []);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ day: String(day) });
    if (clubFilter) qs.set('club', clubFilter);
    apiFetch(`/schedule?${qs.toString()}`)
      .then((res) => setSessions(res.sessions || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [day, clubFilter]);

  // Smoothly scroll to #concerts when linked from the hero Concerts button
  useEffect(() => {
    if (hash === '#concerts' && concerts.length > 0) {
      document.getElementById('concerts')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [hash, concerts.length]);

  function selectDay(nextDay) {
    setDay(nextDay);
    const next = new URLSearchParams(searchParams);
    next.set('day', String(nextDay));
    setSearchParams(next, { replace: true });
  }

  function selectClub(slug) {
    setClubFilter(slug);
    const next = new URLSearchParams(searchParams);
    if (slug) next.set('club', slug);
    else next.delete('club');
    setSearchParams(next, { replace: true });
  }

  const dayDates = useMemo(
    () => ({
      1: fest?.day1_date || '2027-01-22',
      2: fest?.day2_date || '2027-01-23',
      3: fest?.day3_date || '2027-01-24',
    }),
    [fest]
  );

  // Group sessions by venue row for the venue timeline
  const venueRows = useMemo(() => {
    const map = new Map();
    for (const s of sessions) {
      const key = s.venue_slug;
      if (!map.has(key)) {
        map.set(key, {
          venueSlug: s.venue_slug,
          venueName: s.venue_name,
          svgGroupId: s.svg_group_id,
          items: [],
        });
      }
      map.get(key).items.push(s);
    }
    return Array.from(map.values()).sort((a, b) => a.venueName.localeCompare(b.venueName));
  }, [sessions]);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell sched-page">
      <header className="pearl-panel sched-hero">
        <p className="pearl-kicker">3-Day Schedule · IST (Asia/Kolkata)</p>
        <h1 className="sched-title">What, When &amp; Where</h1>
        <p className="pearl-muted sched-sub">
          Overnight events appear once under their starting day, badged <strong>OVERNIGHT</strong>.
          Tap any event for details and map highlight.
        </p>

        {/* Day 1 / 2 / 3 tabs */}
        <div className="sched-tabs" role="tablist" aria-label="Select fest day">
          {[1, 2, 3].map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={day === d}
              className={`pearl-btn ${day === d ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
              onClick={() => selectDay(d)}
            >
              Day {d} · {formatCalendarDate(dayDates[d])}
            </button>
          ))}
        </div>

        {/* Filters & View toggle */}
        <div className="sched-controls">
          <div className="sched-filter">
            <label className="pearl-label" htmlFor="club-filter">Filter by club</label>
            <select
              id="club-filter"
              className="pearl-input"
              value={clubFilter}
              onChange={(e) => selectClub(e.target.value)}
            >
              <option value="">All clubs &amp; departments</option>
              {clubs.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="sched-view-toggle" role="group" aria-label="Schedule layout">
            <button
              type="button"
              className={`pearl-btn ${view === 'timeline' ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
              onClick={() => setView('timeline')}
              aria-pressed={view === 'timeline'}
            >
              Venue Timeline
            </button>
            <button
              type="button"
              className={`pearl-btn ${view === 'cards' ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
              onClick={() => setView('cards')}
              aria-pressed={view === 'cards'}
            >
              Cards
            </button>
          </div>
        </div>
      </header>

      {error && <p className="pearl-error" role="alert">{error}</p>}

      {loading ? (
        <div className="pearl-panel">Loading Day {day} schedule…</div>
      ) : sessions.length === 0 ? (
        <div className="pearl-panel">
          No events match this day &amp; club filter.{' '}
          <button type="button" className="pearl-btn pearl-btn-ghost" onClick={() => selectClub('')}>
            Clear club filter
          </button>
        </div>
      ) : view === 'timeline' ? (
        <section className="pearl-panel timeline-wrap" aria-label={`Day ${day} timeline by venue`}>
          <p className="pearl-muted timeline-hint">
            Scroll sideways on phones to browse 10:00 → 24:00 → +06:00 overnight slots.
          </p>
          <div className="timeline-scroll">
            <div className="timeline-canvas">
              <div className="timeline-axis">
                <div className="timeline-venue-col">Venue</div>
                <div className="timeline-track timeline-ticks">
                  {HOURS.map((h) => (
                    <span
                      key={h}
                      className="timeline-tick"
                      style={{ left: `${((h - TIMELINE_START) / TIMELINE_SPAN) * 100}%` }}
                    >
                      {formatAxisHour(h)}
                    </span>
                  ))}
                </div>
              </div>

              {venueRows.map((row) => (
                <div key={row.venueSlug} className="timeline-row">
                  <div className="timeline-venue-col">
                    <Link to={`/map?venue=${row.svgGroupId}`} className="timeline-venue-link">
                      {row.venueName}
                    </Link>
                  </div>
                  <div className="timeline-track">
                    {row.items.map((s) => {
                      const startH = Math.max(TIMELINE_START, getIstHourValue(s.starts_at, dayDates[day]));
                      const endH = Math.min(TIMELINE_START + TIMELINE_SPAN, getIstHourValue(s.ends_at, dayDates[day]));
                      const leftPct = ((startH - TIMELINE_START) / TIMELINE_SPAN) * 100;
                      const widthPct = Math.max(7, ((endH - startH) / TIMELINE_SPAN) * 100);
                      const tone = s.is_concert
                        ? 'bar-concert'
                        : s.is_overnight
                          ? 'bar-overnight'
                          : s.wallet_mode !== 'free'
                            ? 'bar-paid'
                            : 'bar-default';
                      return (
                        <button
                          key={s.session_id}
                          type="button"
                          className={`timeline-bar ${tone}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          onClick={() => setSelected(s)}
                          title={`${s.title} (${formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)})`}
                        >
                          <span className="timeline-bar-title">{s.title}</span>
                          <span className="timeline-bar-time">
                            {s.is_overnight ? 'OVERNIGHT · ' : ''}
                            {s.is_concert
                              ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                              : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="sched-cards-grid" aria-label={`Day ${day} events`}>
          {sessions.map((s) => (
            <EventCard key={s.session_id} session={s} onSelect={setSelected} />
          ))}
        </section>
      )}

      {/* Separate concert lineup section with Day 3 headliner largest */}
      <ConcertLineup concerts={concerts} fest={fest} />

      {/* Event detail modal on solid high-contrast panel */}
      {selected && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-event-title"
          onClick={() => setSelected(null)}
        >
          <div className="pearl-panel modal-panel" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost modal-close"
              onClick={() => setSelected(null)}
              aria-label="Close event details"
            >
              ✕
            </button>
            <img
              src={selected.poster_url || `/posters/${selected.event_slug}.svg`}
              alt=""
              className="modal-poster"
            />
            <div className="modal-badges">
              <span className="pearl-chip pearl-chip-violet">Day {selected.display_day}</span>
              {selected.is_overnight && (
                <span className="pearl-chip pearl-chip-yellow">Overnight</span>
              )}
              {selected.is_concert && (
                <span className="pearl-chip pearl-chip-pink">Lib Lawns Concert</span>
              )}
              {selected.wallet_mode === 'entry_fee' && (
                <span className="pearl-chip pearl-chip-cyan">
                  {formatRupees(selected.entry_fee_paise)} wallet entry
                </span>
              )}
              {selected.wallet_mode === 'play_coupons_no_cashout' && (
                <span className="pearl-chip pearl-chip-yellow">
                  Play coupons only — no cash-out
                </span>
              )}
            </div>
            <h2 id="modal-event-title" className="modal-title">{selected.title}</h2>
            <p className="modal-club">
              {selected.club_name}
              {selected.co_organiser ? ` × ${selected.co_organiser}` : ''}
            </p>
            <p className="pearl-muted modal-meta">
              {formatCalendarDate(dayDates[selected.display_day])} ·{' '}
              {selected.is_concert
                ? formatConcertRange(selected.stage_starts_at || selected.starts_at, selected.ends_at)
                : formatSessionRange(selected.starts_at, selected.ends_at, selected.is_overnight)}{' '}
              · {selected.venue_name}
            </p>
            {selected.is_concert && (
              <p className="pearl-success">
                Lawns reserved from 6 PM · Stage show {formatConcertRange(selected.stage_starts_at || selected.starts_at, selected.ends_at)}.
              </p>
            )}
            <p className="modal-desc">{selected.description}</p>
            <div className="modal-actions">
              <Link
                to={`/events/${selected.event_slug}`}
                className="pearl-btn pearl-btn-primary"
              >
                {isReadOnlyViewer ? 'View Details' : 'Register & Details'}
              </Link>
              <Link
                to={`/map?venue=${selected.is_concert ? 'venue-stage' : selected.svg_group_id}`}
                className="pearl-btn pearl-btn-secondary"
              >
                Highlight on Map
              </Link>
              <button
                type="button"
                className="pearl-btn pearl-btn-ghost"
                onClick={() => setSelected(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      </main>
    </>
  );
}
