import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { ConcertLineup } from '../../../../shared/components/ConcertLineup.jsx';
import {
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
import { useHeroDiscoCanvas } from './DiscoMirrorball.jsx';
import { FestCountdown } from './FestCountdown.jsx';
import { MirrorPearl } from './MirrorPearl.jsx';
import './HomePage.css';

export function HomePage() {
  const [fest, setFest] = useState(null);
  const [concerts, setConcerts] = useState([]);
  const [events, setEvents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);

  const heroRef = useRef(null);
  const ballCanvasRef = useRef(null);
  const beamsCanvasRef = useRef(null);
  const flecksCanvasRef = useRef(null);
  const pointerRaf = useRef(0);

  const progress = useScrollProgress(580);
  const tabVisible = useTabVisible();
  const navigate = useNavigate();

  const { setPointerNormalized } = useHeroDiscoCanvas({
    heroRef,
    ballCanvasRef,
    beamsCanvasRef,
    flecksCanvasRef,
    tabVisible,
  });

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
      window.cancelAnimationFrame(pointerRaf.current);
    };
  }, []);

  // Track mouse or finger drag to shift light gently on letters and mirrorball (no sudden spins)
  function updateLightPosition(clientX, clientY) {
    const el = heroRef.current;
    if (!el) return;
    window.cancelAnimationFrame(pointerRaf.current);
    pointerRaf.current = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const nx = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const ny = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      el.style.setProperty('--lx', `${(nx * 100).toFixed(1)}%`);
      el.style.setProperty('--ly', `${(ny * 100).toFixed(1)}%`);
      setPointerNormalized(nx * 2 - 1, ny * 2 - 1);
    });
  }

  function handlePointerMove(e) {
    updateLightPosition(e.clientX, e.clientY);
  }

  function handlePointerLeave() {
    setPointerNormalized(0, 0);
  }

  function handleTouchMove(e) {
    if (e.touches[0]) {
      updateLightPosition(e.touches[0].clientX, e.touches[0].clientY);
    }
  }

  // Scroll-driven GPU-only transforms (disabled automatically when reduced-motion is on)
  const ballRotate = (progress * 16).toFixed(1);
  const cdLeftY = Math.round(progress * -48);
  const cdRightY = Math.round(progress * 52);
  const spiralRotate = (progress * 60).toFixed(1);

  return (
    <main className="home-root">
      {/* Interactive disco opening screen */}
      <section
        ref={heroRef}
        className={`hero-stage ${tabVisible ? '' : 'is-paused'}`}
        aria-label="PEARL 2027 opening banner"
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onTouchMove={handleTouchMove}
      >
        {/* Faint volumetric beams radiated behind the PEARL panel */}
        <canvas ref={beamsCanvasRef} className="hero-beams-canvas" aria-hidden="true" />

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

        {/* Continuous slow-turning 3D hanging mirrorball */}
        <div className="hero-mirrorball-wrap" aria-hidden="true">
          <canvas ref={ballCanvasRef} className="hero-mirrorball-canvas" />
        </div>

        {/* Soft flecks of reflected light drifting slowly across the whole hero (incl. over PEARL) */}
        <canvas ref={flecksCanvasRef} className="hero-flecks-canvas" aria-hidden="true" />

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
              Move pointer or drag to catch the light · Tap a letter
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
