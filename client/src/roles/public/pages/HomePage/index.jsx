import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { ConcertLineup } from '../../../../shared/components/ConcertLineup.jsx';
import { EventCard } from '../../../../shared/components/EventCard.jsx';
import { useScrollReveal } from '../../../../shared/hooks/useScrollEffects.js';
import { useTabVisible } from '../../../../shared/hooks/useTabVisible.js';
import {
  formatCalendarDate,
  GOOGLE_MAPS_CAMPUS_URL,
} from '../../../../shared/utils/time.js';
import { useHeroDiscoCanvas } from './DiscoMirrorball.jsx';
import { FestCountdown } from './FestCountdown.jsx';
import { HappeningNowSection } from './HappeningNowSection.jsx';
import { MirrorPearl } from './MirrorPearl.jsx';
import './HomePage.css';

const HERO_SPARKLES = [
  { top: '16%', left: '12%', size: 4, delay: '0s', dur: '7s', color: '#E8ECFF' },
  { top: '24%', left: '84%', size: 5, delay: '1.4s', dur: '8.2s', color: '#35E6FF' },
  { top: '38%', left: '8%', size: 3, delay: '2.6s', dur: '6.8s', color: '#FF4FB8' },
  { top: '44%', left: '91%', size: 4, delay: '0.8s', dur: '9s', color: '#FFD84D' },
  { top: '62%', left: '16%', size: 3, delay: '3.2s', dur: '7.6s', color: '#B99EFF' },
  { top: '68%', left: '82%', size: 4, delay: '2.1s', dur: '8.6s', color: '#E8ECFF' },
  { top: '76%', left: '34%', size: 3, delay: '4.1s', dur: '7.4s', color: '#35E6FF' },
  { top: '79%', left: '67%', size: 3, delay: '1.1s', dur: '8.4s', color: '#FF4FB8' },
  { top: '20%', left: '30%', size: 3, delay: '2.9s', dur: '9.2s', color: '#FFD84D' },
  { top: '18%', left: '69%', size: 3, delay: '0.4s', dur: '7.8s', color: '#B99EFF' },
];

function SectionReveal({ children, className = '' }) {
  const [ref, visible] = useScrollReveal();
  return (
    <div ref={ref} className={`home-reveal ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

function RibbonSwish({ variant = 'a' }) {
  return (
    <div className={`home-ribbon home-ribbon-${variant}`} aria-hidden="true">
      <svg viewBox="0 0 1200 96" preserveAspectRatio="none" className="home-ribbon-svg">
        {variant === 'a' && (
          <>
            <path d="M-20,58 C220,10 460,92 740,42 C960,4 1100,56 1220,30" className="rib-pink" />
            <path d="M-20,70 C260,30 500,82 780,52 C980,30 1120,72 1220,48" className="rib-cyan" />
          </>
        )}
        {variant === 'b' && (
          <>
            <path d="M-20,34 C240,84 480,14 760,58 C980,92 1100,24 1220,46" className="rib-violet" />
            <path d="M-20,50 C200,72 440,26 720,66 C940,94 1100,44 1220,60" className="rib-yellow" />
          </>
        )}
        {variant === 'c' && (
          <>
            <path d="M-20,62 C260,22 520,86 800,34 C990,6 1120,60 1220,40" className="rib-cyan" />
            <path d="M-20,44 C220,78 490,18 760,56 C960,82 1100,34 1220,52" className="rib-pink" />
          </>
        )}
      </svg>
    </div>
  );
}

export function HomePage() {
  const [fest, setFest] = useState(null);
  const [concerts, setConcerts] = useState([]);
  const [events, setEvents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [liveData, setLiveData] = useState(null);
  const [previewIso, setPreviewIso] = useState('');
  const [previewInput, setPreviewInput] = useState('2027-01-22T21:30');

  const heroRef = useRef(null);
  const ballCanvasRef = useRef(null);
  const beamsCanvasRef = useRef(null);
  const flecksCanvasRef = useRef(null);
  const pointerRaf = useRef(0);

  const tabVisible = useTabVisible();
  const navigate = useNavigate();

  const { setPointerNormalized } = useHeroDiscoCanvas({
    heroRef,
    ballCanvasRef,
    beamsCanvasRef,
    flecksCanvasRef,
    tabVisible,
  });

  const loadHomeLive = useCallback(async (isoOverride = previewIso) => {
    const qs = isoOverride ? `?previewAt=${encodeURIComponent(isoOverride)}` : '';
    try {
      const data = await apiFetch(`/home/live${qs}`);
      setLiveData(data);
      if (data.fest) setFest(data.fest);
      if (data.concerts) setConcerts(data.concerts);
    } catch {
      // Keep last valid live state on transient errors
    }
  }, [previewIso]);

  useEffect(() => {
    Promise.all([
      apiFetch('/fest').catch(() => ({ fest: null })),
      apiFetch('/concerts').catch(() => ({ concerts: [] })),
      apiFetch('/events').catch(() => ({ events: [] })),
      apiFetch('/announcements').catch(() => ({ announcements: [] })),
    ]).then(([f, c, e, a]) => {
      setFest(f.fest);
      setConcerts(c.concerts || []);
      setEvents((e.events || []).filter((ev) => !ev.is_concert).slice(0, 3));
      setAnnouncements((a.announcements || []).slice(0, 3));
    });
    loadHomeLive('');
    return () => {
      window.cancelAnimationFrame(pointerRaf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch when admin changes preview time
  useEffect(() => {
    loadHomeLive(previewIso);
  }, [previewIso, loadHomeLive]);

  // Live SSE updates for schedule changes, orders, stalls & featured toggles (no page reload needed)
  useEffect(() => {
    const stream = new EventSource('/api/home/stream');
    stream.addEventListener('updated', () => {
      loadHomeLive(previewIso);
      apiFetch('/events')
        .then((e) => setEvents((e.events || []).filter((ev) => !ev.is_concert).slice(0, 3)))
        .catch(() => {});
    });
    return () => stream.close();
  }, [loadHomeLive, previewIso]);

  // Periodic minute refresh when live & tab visible so "starts in X min" stays accurate
  useEffect(() => {
    if (previewIso || !tabVisible) return undefined;
    const id = window.setInterval(() => loadHomeLive(''), 30_000);
    return () => window.clearInterval(id);
  }, [previewIso, tabVisible, loadHomeLive]);

  function handleSetPreview(localDt) {
    if (!localDt) return;
    setPreviewInput(localDt);
    // Treat admin datetime-local input explicitly as IST (+05:30)
    const withTz = localDt.length === 16 ? `${localDt}:00+05:30` : localDt;
    setPreviewIso(withTz);
  }

  function handleClearPreview() {
    setPreviewIso('');
  }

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
        {/* Subtle dance-floor perspective grid fading into the distance */}
        <div className="hero-floor-grid" aria-hidden="true" />

        {/* Slim ambient light beams flanking the hero */}
        <div className="hero-slim-beams" aria-hidden="true">
          <span className="slim-beam slim-beam-1" />
          <span className="slim-beam slim-beam-2" />
          <span className="slim-beam slim-beam-3" />
          <span className="slim-beam slim-beam-4" />
        </div>

        {/* Small slow-drifting sparkles */}
        <div className="hero-sparkles" aria-hidden="true">
          {HERO_SPARKLES.map((s, idx) => (
            <span
              key={idx}
              className="hero-sparkle"
              style={{
                top: s.top,
                left: s.left,
                width: `${s.size}px`,
                height: `${s.size}px`,
                backgroundColor: s.color,
                animationDelay: s.delay,
                animationDuration: s.dur,
              }}
            />
          ))}
        </div>

        {/* Faint volumetric beams radiated behind the PEARL panel */}
        <canvas ref={beamsCanvasRef} className="hero-beams-canvas" aria-hidden="true" />

        {/* Very subtle cursor / finger glow behind panel */}
        <div className="hero-pointer-glow" aria-hidden="true" />

        {/* Continuous slow-turning 3D hanging mirrorball (untouched) */}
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

      <div className="home-below-bg">
        <div className="pearl-shell home-sections">
          {/* 1. Happening Now (or Coming to PEARL 2027 before fest starts) */}
          <SectionReveal>
            <HappeningNowSection
              liveData={liveData}
              previewInput={previewInput}
              onSetPreview={handleSetPreview}
              onClearPreview={handleClearPreview}
            />
          </SectionReveal>

          {/* 2. Announcements (single column, solid background, thin dividers) */}
          {announcements.length > 0 && (
            <>
              <RibbonSwish variant="a" />
              <SectionReveal>
                <section className="home-clean-section ann-section" aria-labelledby="ann-heading">
                  <p className="pearl-kicker">Latest Updates</p>
                  <h2 id="ann-heading" className="home-section-heading">Announcements</h2>
                  <ul className="ann-list">
                    {announcements.map((a) => (
                      <li key={a.id} className={`ann-row ann-${a.severity}`}>
                        <h3 className="ann-title">{a.title}</h3>
                        <p className="ann-body">{a.body}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              </SectionReveal>
            </>
          )}

          {/* 3. Concert Lineup (3 cards in a row, stacked on phones, Day 3 highlighted) */}
          <RibbonSwish variant="b" />
          <SectionReveal>
            <ConcertLineup concerts={concerts} fest={fest} />
          </SectionReveal>

          {/* 4. Event Highlights (fewer cards + See full schedule CTA) */}
          {events.length > 0 && (
            <>
              <RibbonSwish variant="c" />
              <SectionReveal>
                <section aria-labelledby="spotlight-heading" className="home-clean-section highlights-section">
                  <div className="highlights-head">
                    <div>
                      <p className="pearl-kicker">Across Campus · 19 Clubs &amp; Depts</p>
                      <h2 id="spotlight-heading" className="home-section-heading">Event Highlights</h2>
                    </div>
                    <Link to="/schedule" className="pearl-btn pearl-btn-yellow">
                      See full schedule
                    </Link>
                  </div>
                  <div className="spotlight-grid">
                    {events.map((ev) => (
                      <EventCard
                        key={ev.id}
                        event={ev}
                        reveal
                        onSelect={() => navigate(`/events/${ev.slug}`)}
                      />
                    ))}
                  </div>
                </section>
              </SectionReveal>
            </>
          )}

          <SectionReveal>
            <section className="home-clean-section map-teaser">
              <div>
                <p className="pearl-kicker">Not to scale · Keyboard &amp; Touch Friendly</p>
                <h2 className="map-teaser-title">Find every stage, block &amp; food stall</h2>
                <p className="home-high-contrast-copy map-teaser-copy">
                  Tap any venue for events by day, or tap any of the 6 food stalls for menus and ₹ prices.
                </p>
              </div>
              <div className="map-teaser-actions">
                <Link to="/map" className="pearl-btn pearl-btn-secondary">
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
          </SectionReveal>
        </div>
      </div>
    </main>
  );
}
