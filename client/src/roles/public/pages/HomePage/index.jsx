import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { ConcertLineup } from '../../../../shared/components/ConcertLineup.jsx';
import {
  MirrorballIcon,
  NeonSpiral,
  ReflectiveCd,
} from '../../../../shared/components/DiscoMotifs.jsx';
import { EventCard } from '../../../../shared/components/EventCard.jsx';
import { useScrollProgress } from '../../../../shared/hooks/useScrollEffects.js';
import { useTabVisible } from '../../../../shared/hooks/useTabVisible.js';
import {
  formatCalendarDate,
  GOOGLE_MAPS_CAMPUS_URL,
} from '../../../../shared/utils/time.js';
import { FestCountdown } from './FestCountdown.jsx';
import { MirrorPearl } from './MirrorPearl.jsx';
import './HomePage.css';

export function HomePage() {
  const [fest, setFest] = useState(null);
  const [concerts, setConcerts] = useState([]);
  const [events, setEvents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [spinPulse, setSpinPulse] = useState(false);

  const heroRef = useRef(null);
  const pointerRaf = useRef(0);
  const spinTimer = useRef(0);

  const progress = useScrollProgress(580);
  const tabVisible = useTabVisible();
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([
      apiFetch('/fest').catch(() => ({ fest: null })),
      apiFetch('/concerts').catch(() => ({ concerts: [] })),
      apiFetch('/events').catch(() => ({ events: [] })),
      apiFetch('/announcements').catch(() => ({ announcements: [] })),
    ]).then(([f, c, e, a]) => {
      setFest(f.fest);
      setConcerts(c.concerts || []);
      setEvents((e.events || []).filter((ev) => !ev.is_concert).slice(0, 6));
      setAnnouncements((a.announcements || []).slice(0, 3));
    });
    return () => {
      window.clearTimeout(spinTimer.current);
      window.cancelAnimationFrame(pointerRaf.current);
    };
  }, []);

  // Track mouse or finger drag to move mirror-tile light sheen smoothly (no React re-render per frame)
  function updateLightPosition(clientX, clientY) {
    const el = heroRef.current;
    if (!el) return;
    window.cancelAnimationFrame(pointerRaf.current);
    pointerRaf.current = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const xPct = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
      const yPct = Math.min(100, Math.max(0, ((clientY - rect.top) / rect.height) * 100));
      el.style.setProperty('--lx', `${xPct.toFixed(1)}%`);
      el.style.setProperty('--ly', `${yPct.toFixed(1)}%`);
    });
  }

  function handlePointerMove(e) {
    updateLightPosition(e.clientX, e.clientY);
  }

  function handleTouchMove(e) {
    if (e.touches[0]) {
      updateLightPosition(e.touches[0].clientX, e.touches[0].clientY);
    }
  }

  function handleSpinBall() {
    window.clearTimeout(spinTimer.current);
    setSpinPulse(false);
    window.requestAnimationFrame(() => {
      setSpinPulse(true);
      spinTimer.current = window.setTimeout(() => setSpinPulse(false), 4500);
    });
  }

  // Scroll-driven GPU-only transforms (disabled automatically when reduced-motion is on)
  const ballDropY = Math.round(progress * 90);
  const ballRotate = (progress * 16).toFixed(1);
  const cdLeftY = Math.round(progress * -48);
  const cdRightY = Math.round(progress * 52);
  const spiralRotate = (progress * 60).toFixed(1);

  return (
    <main className="home-root">
      {/* Interactive disco opening screen */}
      <section
        ref={heroRef}
        className={`hero-stage ${spinPulse ? 'is-throwing-light' : ''} ${tabVisible ? '' : 'is-paused'}`}
        aria-label="PEARL 2027 opening banner"
        onPointerMove={handlePointerMove}
        onTouchMove={handleTouchMove}
      >
        {/* Gentle slow-sweeping coloured lights triggered by tapping the mirrorball */}
        <div className="hero-light-beams" aria-hidden="true">
          <span className="beam beam-cyan" />
          <span className="beam beam-pink" />
          <span className="beam beam-yellow" />
          <span className="beam beam-violet" />
        </div>

        {/* Cursor / finger glow behind panel */}
        <div className="hero-pointer-glow" aria-hidden="true" />

        <div
          className="hero-decor hero-cd-left"
          style={{ transform: `translate3d(0, ${cdLeftY}px, 0) rotate(${ballRotate}deg)` }}
          aria-hidden="true"
        >
          <ReflectiveCd size={118} />
        </div>
        <div
          className="hero-decor hero-spiral-right"
          style={{ transform: `translate3d(0, ${cdRightY}px, 0) rotate(${spiralRotate}deg)` }}
          aria-hidden="true"
        >
          <NeonSpiral size={150} color="#FF4FB8" />
        </div>
        <div
          className="hero-decor hero-spiral-left"
          style={{ transform: `translate3d(0, ${cdRightY * 0.5}px, 0) rotate(-${spiralRotate}deg)` }}
          aria-hidden="true"
        >
          <NeonSpiral size={110} color="#35E6FF" />
        </div>

        {/* Tappable mirrorball: spins and throws gentle coloured light across screen */}
        <button
          type="button"
          className={`hero-mirrorball-btn ${spinPulse ? 'is-spinning' : ''}`}
          style={{ transform: `translate3d(0, ${ballDropY}px, 0) rotate(${ballRotate}deg)` }}
          onClick={handleSpinBall}
          aria-label="Spin the mirrorball to cast coloured lights"
          title="Tap to spin mirrorball"
        >
          <MirrorballIcon size={126} className="hero-mirrorball-svg" />
          <span className="hero-ball-hint" aria-hidden="true">Tap ball</span>
        </button>

        <div className="hero-content">
          <div className="hero-plate">
            <p className="hero-kicker">
              BITS Pilani Hyderabad ·{' '}
              {fest
                ? `${formatCalendarDate(fest.day1_date)} – ${formatCalendarDate(fest.day3_date)}`
                : '22–24 Jan 2027'}
            </p>

            {/* Interactive mirror-tile letters */}
            <MirrorPearl />
            <p className="hero-interact-hint">
              Move pointer or drag to catch the light · Tap a letter or the mirrorball
            </p>

            {/* Live countdown to DB fest dates */}
            <FestCountdown fest={fest} />

            {/* Immediately usable navigation buttons */}
            <div className="hero-actions">
              <Link to="/schedule" className="pearl-btn pearl-btn-primary">
                Schedule
              </Link>
              <Link to="/map" className="pearl-btn pearl-btn-secondary">
                Map
              </Link>
              <Link to="/schedule#concerts" className="pearl-btn pearl-btn-yellow">
                Concerts
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="pearl-shell home-sections">
        {announcements.length > 0 && (
          <section className="pearl-panel ann-strip" aria-label="Announcements">
            <p className="pearl-kicker">Latest Updates</p>
            <div className="ann-grid">
              {announcements.map((a) => (
                <article key={a.id} className={`ann-item ann-${a.severity}`}>
                  <h2 className="ann-title">{a.title}</h2>
                  <p className="ann-body">{a.body}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        <ConcertLineup concerts={concerts} fest={fest} />

        {events.length > 0 && (
          <section aria-labelledby="spotlight-heading" className="spotlight-section">
            <div className="spotlight-head">
              <div>
                <p className="pearl-kicker">Across Campus · 19 Clubs &amp; Depts</p>
                <h2 id="spotlight-heading" className="spotlight-title">Event Spotlights</h2>
              </div>
              <Link to="/schedule" className="pearl-btn pearl-btn-ghost">
                Full Schedule →
              </Link>
            </div>
            <div className="spotlight-grid">
              {events.map((ev) => (
                <EventCard
                  key={ev.id}
                  event={ev}
                  reveal
                  onSelect={() => navigate(`/schedule?club=${ev.club_slug || ''}`)}
                />
              ))}
            </div>
          </section>
        )}

        <section className="pearl-panel map-teaser">
          <div>
            <p className="pearl-kicker">Not to scale · Keyboard &amp; Touch Friendly</p>
            <h2 className="map-teaser-title">Find every stage, block &amp; food stall</h2>
            <p className="pearl-muted map-teaser-copy">
              Tap any venue on the interactive PEARL map to see events by day, or tap any of the 6 food stalls for menus and ₹ prices.
            </p>
          </div>
          <div className="map-teaser-actions">
            <Link to="/map" className="pearl-btn pearl-btn-yellow">
              Open Campus Map
            </Link>
            <a
              href={GOOGLE_MAPS_CAMPUS_URL}
              target="_blank"
              rel="noreferrer"
              className="pearl-btn pearl-btn-ghost"
            >
              Directions ↗
            </a>
          </div>
        </section>
      </div>
    </main>
  );
}
