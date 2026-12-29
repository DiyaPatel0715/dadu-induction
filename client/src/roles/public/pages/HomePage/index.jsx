import { useEffect, useState } from 'react';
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
import {
  formatCalendarDate,
  GOOGLE_MAPS_CAMPUS_URL,
} from '../../../../shared/utils/time.js';
import './HomePage.css';

export function HomePage() {
  const [fest, setFest] = useState(null);
  const [concerts, setConcerts] = useState([]);
  const [events, setEvents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const progress = useScrollProgress(580);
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
  }, []);

  // Scroll-driven GPU-only transforms (disabled automatically when reduced-motion is on)
  const ballDropY = Math.round(progress * 95);
  const ballRotate = (progress * 16).toFixed(1);
  const cdLeftY = Math.round(progress * -48);
  const cdRightY = Math.round(progress * 52);
  const spiralRotate = (progress * 60).toFixed(1);

  return (
    <main className="home-root">
      {/* Opening disco hero with centered huge PEARL treatment */}
      <section className="hero-stage" aria-label="PEARL 2027 opening banner">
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

        <div
          className="hero-mirrorball"
          style={{ transform: `translate3d(0, ${ballDropY}px, 0) rotate(${ballRotate}deg)` }}
        >
          <MirrorballIcon size={136} />
        </div>

        <div className="hero-content">
          <div className="hero-plate">
            <p className="hero-kicker">
              BITS Pilani Hyderabad ·{' '}
              {fest
                ? `${formatCalendarDate(fest.day1_date)} – ${formatCalendarDate(fest.day3_date)}`
                : '22–24 Jan 2027'}
            </p>
            <h1 className="hero-wordmark" aria-label="PEARL">
              <span className="hero-wordmark-inner">PEARL</span>
            </h1>
            <p className="hero-tagline">
              Three nights of disco, music, clubs, stalls, and overnight chaos — one platform.
            </p>
            <div className="hero-actions">
              <Link to="/schedule" className="pearl-btn pearl-btn-primary">
                Explore 3-Day Schedule
              </Link>
              <Link to="/map" className="pearl-btn pearl-btn-secondary">
                Interactive Campus Map
              </Link>
              <a
                href={GOOGLE_MAPS_CAMPUS_URL}
                target="_blank"
                rel="noreferrer"
                className="pearl-btn pearl-btn-ghost"
              >
                Google Maps ↗
              </a>
            </div>
          </div>
        </div>
      </section>

      <div className="pearl-shell home-sections">
        {/* Live announcements strip */}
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

        {/* Separate Concert Lineup with Day 3 headliner largest */}
        <ConcertLineup concerts={concerts} fest={fest} />

        {/* Scroll-revealed event spotlights */}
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

        {/* Map & stalls teaser */}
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
