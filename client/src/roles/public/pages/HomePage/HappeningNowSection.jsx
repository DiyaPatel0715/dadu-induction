import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { useTabVisible } from '../../../../shared/hooks/useTabVisible.js';
import {
  formatCalendarDate,
  formatConcertRange,
  formatSessionRange,
  formatTimeIST,
  formatWaitEstimate,
} from '../../../../shared/utils/time.js';
import { FestCountdown } from './FestCountdown.jsx';
import './HappeningNowSection.css';

function formatStartsIn(mins) {
  if (!mins || mins <= 1) return 'starts in 1 min';
  if (mins < 60) return `starts in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `starts in ${h}h ${m}m` : `starts in ${h}h`;
}

function teaserLine(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const firstSentence = s.split(/(?<=\.)\s+/)[0];
  return firstSentence.length > 96 ? `${firstSentence.slice(0, 93).trim()}…` : firstSentence;
}

function formatPreviewIST(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

export function HappeningNowSection({
  liveData,
  previewInput,
  onSetPreview,
  onClearPreview,
}) {
  const { user } = useAuth();
  const tabVisible = useTabVisible();
  const reducedMotion = usePrefersReducedMotion();

  const isAdmin = user?.role === 'admin';
  const canRegister = !user || user.role === 'attendee' || user.role === 'club';

  const [draftDateTime, setDraftDateTime] = useState(previewInput || '2027-01-22T21:30');
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  const attractions = liveData?.featuredAttractions || [];
  const totalAttr = attractions.length;

  useEffect(() => {
    if (carouselIdx >= totalAttr && totalAttr > 0) setCarouselIdx(0);
  }, [carouselIdx, totalAttr]);

  // Gentle auto-rotation before fest (stops for reduced motion, hover/focus, or hidden tab)
  useEffect(() => {
    if (liveData?.phase !== 'before' || totalAttr <= 1 || reducedMotion || paused || !tabVisible) {
      return undefined;
    }
    const id = window.setInterval(() => {
      setCarouselIdx((i) => (i + 1) % totalAttr);
    }, 5500);
    return () => window.clearInterval(id);
  }, [liveData?.phase, totalAttr, reducedMotion, paused, tabVisible]);

  const visibleAttractions = useMemo(() => {
    if (totalAttr === 0) return [];
    const count = Math.min(3, totalAttr);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push(attractions[(carouselIdx + i) % totalAttr]);
    }
    return out;
  }, [attractions, carouselIdx, totalAttr]);

  if (!liveData) return null;

  const {
    phase,
    isPreview,
    referenceTime,
    fest,
    concerts = [],
    liveNow = [],
    upNext = [],
    trendingStalls = [],
    openingDayHighlights = [],
  } = liveData;

  const day1 = fest?.day1_date || '2027-01-22';
  const day2 = fest?.day2_date || '2027-01-23';
  const day3 = fest?.day3_date || '2027-01-24';

  const headliner = concerts.find((c) => c.billing_tier === 3) || concerts[concerts.length - 1];

  function applyPreset(localStr) {
    setDraftDateTime(localStr);
    onSetPreview?.(localStr);
  }

  return (
    <section className="hn-section" aria-labelledby="hn-heading">
      {/* Admin-only Demo Time Preview control (never changes server or other visitors) */}
      {isAdmin && (
        <div className="hn-preview-bar" role="region" aria-label="Admin demo time preview">
          <div className="hn-preview-top">
            <span className="hn-preview-label">Admin Time Preview</span>
            {isPreview && (
              <span className="pearl-chip pearl-chip-yellow">
                Preview · {formatPreviewIST(referenceTime)} IST
              </span>
            )}
          </div>
          <div className="hn-preview-controls">
            <input
              type="datetime-local"
              aria-label="Preview fest date and time (IST)"
              className="pearl-input hn-dt-input"
              value={draftDateTime}
              onChange={(e) => setDraftDateTime(e.target.value)}
            />
            <button
              type="button"
              className="pearl-btn pearl-btn-yellow hn-mini-btn"
              onClick={() => onSetPreview?.(draftDateTime)}
            >
              Preview
            </button>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost hn-mini-btn"
              onClick={() => applyPreset(`${day1}T10:30`)}
            >
              Day 1 10:30
            </button>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost hn-mini-btn"
              onClick={() => applyPreset(`${day1}T19:30`)}
            >
              Soundcheck
            </button>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost hn-mini-btn"
              onClick={() => applyPreset(`${day1}T21:30`)}
            >
              Concert Live
            </button>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost hn-mini-btn"
              onClick={() => applyPreset(`${day2}T02:00`)}
            >
              Overnight 02:00
            </button>
            {isPreview && (
              <button
                type="button"
                className="pearl-btn pearl-btn-primary hn-mini-btn"
                onClick={onClearPreview}
              >
                Reset to Live
              </button>
            )}
          </div>
          {isPreview && (
            <p className="hn-preview-disclaimer">
              Preview only — other visitors still see real IST time. Payments, bookings, and check-ins are unaffected.
            </p>
          )}
        </div>
      )}

      {phase === 'before' ? (
        <div className="hn-solid-surface">
          <div className="hn-head">
            <div>
              <p className="pearl-kicker">
                {formatCalendarDate(day1)} – {formatCalendarDate(day3)}
              </p>
              <h2 id="hn-heading" className="hn-heading">Coming to PEARL 2027</h2>
            </div>
            {isPreview && <span className="pearl-chip pearl-chip-yellow">Preview</span>}
          </div>

          {/* Countdown to opening day */}
          <div className="hn-countdown-wrap">
            <FestCountdown fest={fest} />
          </div>

          {/* Featured banner for the three concert nights */}
          <div className="hn-concert-banner">
            <div className="hn-cb-copy">
              <span className="pearl-chip pearl-chip-pink">Main Stage · Lib Lawns · 9 PM</span>
              <h3 className="hn-cb-title">Three Concert Nights</h3>
              <p className="hn-cb-meta">
                {formatCalendarDate(day1)} – {formatCalendarDate(day3)} · 9 PM – midnight
              </p>
              {concerts.length > 0 && (
                <ul className="hn-cb-list">
                  {concerts.map((c) => {
                    const isHeadliner = headliner && c.event_id === headliner.event_id;
                    return (
                      <li key={c.event_id} className={isHeadliner ? 'is-headliner' : ''}>
                        <span className="hn-cb-day">Day {c.display_day}</span>
                        <strong>{isHeadliner && /tba/i.test(c.title) ? 'To be announced' : c.title}</strong>
                        {isHeadliner && <span className="pearl-chip pearl-chip-yellow">Headliner</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="hn-cb-cta">
              <a href="#concerts" className="pearl-btn pearl-btn-yellow">
                See Lineup
              </a>
            </div>
          </div>

          {/* Gently rotating Featured Attractions from the real schedule */}
          {visibleAttractions.length > 0 && (
            <div
              className="hn-attr-block"
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
              onFocus={() => setPaused(true)}
              onBlur={() => setPaused(false)}
            >
              <div className="hn-subhead-row">
                <h3 className="hn-subhead">Featured Attractions</h3>
                {totalAttr > 1 && (
                  <div className="hn-carousel-controls">
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost hn-arrow-btn"
                      aria-label="Previous featured events"
                      onClick={() => setCarouselIdx((i) => (i - 1 + totalAttr) % totalAttr)}
                    >
                      ←
                    </button>
                    <span className="hn-carousel-count" aria-live="polite">
                      {carouselIdx + 1} / {totalAttr}
                    </span>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost hn-arrow-btn"
                      aria-label="Next featured events"
                      onClick={() => setCarouselIdx((i) => (i + 1) % totalAttr)}
                    >
                      →
                    </button>
                  </div>
                )}
              </div>

              <div className="hn-attr-grid">
                {visibleAttractions.map((ev) => {
                  const first = ev.sessions?.[0];
                  return (
                    <article key={ev.id} className="hn-attr-card">
                      <img
                        src={ev.poster_url || `/posters/${ev.slug}.svg`}
                        alt=""
                        className="hn-attr-poster"
                        loading="lazy"
                      />
                      <div className="hn-attr-body">
                        <div className="hn-attr-chips">
                          {first && (
                            <span className="pearl-chip pearl-chip-violet">Day {first.display_day}</span>
                          )}
                          {first?.is_overnight && (
                            <span className="pearl-chip pearl-chip-yellow">Overnight</span>
                          )}
                        </div>
                        <h4 className="hn-attr-title">{ev.title}</h4>
                        <p className="hn-attr-teaser">{teaserLine(ev.description)}</p>
                        {first && (
                          <p className="hn-attr-meta">
                            {formatSessionRange(first.starts_at, first.ends_at, first.is_overnight)} · {first.venue_name}
                          </p>
                        )}
                        <div className="hn-attr-actions">
                          <Link to={`/events/${ev.slug}`} className="pearl-btn pearl-btn-ghost hn-mini-btn">
                            View
                          </Link>
                          {canRegister && (
                            <Link to={`/events/${ev.slug}#register`} className="pearl-btn pearl-btn-primary hn-mini-btn">
                              Register
                            </Link>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Opening day highlights (real Day 1 entries, thin dividers) */}
          {openingDayHighlights.length > 0 && (
            <div className="hn-group">
              <h3 className="hn-subhead">Opening day highlights</h3>
              <ul className="hn-rows">
                {openingDayHighlights.map((s) => (
                  <li key={s.session_id} className="hn-row">
                    <div>
                      <Link to={`/events/${s.event_slug}`} className="hn-row-title">
                        {s.title}
                      </Link>
                      <p className="hn-row-meta">{s.venue_name}</p>
                    </div>
                    <span className="hn-row-time">
                      {formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="hn-solid-surface">
          <div className="hn-head">
            <div>
              <p className="pearl-kicker">
                {phase === 'after' ? 'PEARL 2027' : 'Live from Campus · IST'}
              </p>
              <h2 id="hn-heading" className="hn-heading">Happening Now</h2>
            </div>
            {isPreview && <span className="pearl-chip pearl-chip-yellow">Preview</span>}
          </div>

          {phase === 'after' ? (
            <div className="hn-after">
              <p className="hn-empty-copy">
                PEARL 2027 has wrapped. Browse the full 3-day schedule and campus map anytime.
              </p>
              <Link to="/schedule" className="pearl-btn pearl-btn-secondary">
                See full schedule
              </Link>
            </div>
          ) : (
            <>
              {/* Live Now */}
              <div className="hn-group">
                <div className="hn-subhead-row">
                  <h3 className="hn-subhead">Live now</h3>
                  {liveNow.length > 0 && (
                    <span className="pearl-chip pearl-chip-pink">{liveNow.length} live</span>
                  )}
                </div>
                {liveNow.length === 0 ? (
                  <p className="hn-empty-copy">Nothing is in progress right now. Check what&apos;s up next below.</p>
                ) : (
                  <ul className="hn-rows">
                    {liveNow.map((s) => (
                      <li key={s.session_id} className="hn-row">
                        <div className="hn-row-main">
                          <div className="hn-row-title-wrap">
                            <Link to={`/events/${s.event_slug}`} className="hn-row-title">
                              {s.title}
                            </Link>
                            {s.is_overnight && <span className="pearl-chip pearl-chip-yellow">Overnight</span>}
                            {s.is_concert && <span className="pearl-chip pearl-chip-pink">Concert</span>}
                          </div>
                          <p className="hn-row-meta">{s.venue_name}</p>
                        </div>
                        <span className="hn-row-time">until {formatTimeIST(s.ends_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Up Next */}
              <div className="hn-group">
                <h3 className="hn-subhead">Up next</h3>
                {upNext.length === 0 ? (
                  <p className="hn-empty-copy">No more scheduled events remaining.</p>
                ) : (
                  <ul className="hn-rows">
                    {upNext.map((s) => (
                      <li key={s.session_id} className="hn-row">
                        <div className="hn-row-main">
                          <div className="hn-row-title-wrap">
                            <Link to={`/events/${s.event_slug}`} className="hn-row-title">
                              {s.title}
                            </Link>
                            {s.is_soundcheck && (
                              <span className="pearl-chip pearl-chip-violet">Soundcheck underway</span>
                            )}
                            {s.is_overnight && <span className="pearl-chip pearl-chip-yellow">Overnight</span>}
                          </div>
                          <p className="hn-row-meta">
                            {s.venue_name} ·{' '}
                            {s.is_concert
                              ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                              : formatTimeIST(s.starts_at)}
                          </p>
                        </div>
                        <span className="hn-row-eta">{formatStartsIn(s.starts_in_min)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Trending Stalls (hidden completely when zero orders in last hour; ZERO sales figures or buyer details) */}
              {trendingStalls.length > 0 && (
                <div className="hn-group">
                  <h3 className="hn-subhead">Trending stalls</h3>
                  <ul className="hn-rows">
                    {trendingStalls.map((st) => {
                      const wait = formatWaitEstimate(st.shortest_wait_min);
                      return (
                        <li key={st.id} className="hn-row">
                          <div className="hn-row-main">
                            <Link to={`/map?stall=${st.svg_group_id}`} className="hn-row-title">
                              {st.name}
                            </Link>
                            <p className="hn-row-meta">
                              {st.order_count} {st.order_count === 1 ? 'order' : 'orders'} in the last hour
                            </p>
                          </div>
                          {wait && <span className="pearl-chip pearl-chip-yellow">{wait}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
