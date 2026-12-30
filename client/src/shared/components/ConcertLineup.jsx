import { Link } from 'react-router-dom';
import { formatCalendarDate, formatTimeIST } from '../utils/time.js';
import './ConcertLineup.css';

/**
 * Separate Concert Lineup section for Lib Lawns (stage show 21:00–24:00, lawns held from 18:00).
 * Orders Day 1 -> Day 2 -> Day 3 with Day 3 headliner visually LARGEST.
 */
export function ConcertLineup({ concerts, fest }) {
  if (!concerts?.length) return null;

  const dayDateMap = fest
    ? { 1: fest.day1_date, 2: fest.day2_date, 3: fest.day3_date }
    : {};

  // Render Day 3 headliner first & largest on mobile, centered/featured on desktop
  const headliner = concerts.find((c) => c.billing_tier === 3) || concerts[concerts.length - 1];
  const others = concerts.filter((c) => c.event_id !== headliner?.event_id);

  return (
    <section id="concerts" className="lineup-section" aria-labelledby="lineup-heading">
      <div className="lineup-header">
        <p className="pearl-kicker">Main Stage · Lib Lawns · Show 21:00–24:00</p>
        <h2 id="lineup-heading" className="lineup-title">Concert Lineup</h2>
        <p className="pearl-muted lineup-sub">
          Lawns close for soundcheck from 18:00 each evening.
        </p>
      </div>

      {headliner && (
        <article className="lineup-headliner">
          <div className="lineup-poster-wrap">
            <img
              src={headliner.poster_url || '/posters/headliner-tba.svg'}
              alt=""
              className="lineup-poster"
              loading="lazy"
            />
          </div>
          <div className="lineup-body">
            <div className="lineup-badges">
              <span className="pearl-chip pearl-chip-yellow">Day {headliner.display_day} Finale</span>
              <span className="pearl-chip pearl-chip-pink">Headliner</span>
            </div>
            <h3 className="lineup-headliner-name">{headliner.title}</h3>
            <p className="pearl-muted lineup-meta">
              {dayDateMap[headliner.display_day]
                ? `${formatCalendarDate(dayDateMap[headliner.display_day])} · `
                : ''}
              Stage {formatTimeIST(headliner.stage_starts_at || headliner.starts_at)}–24:00 · Lib Lawns
            </p>
            <p className="lineup-desc">{headliner.description}</p>
            <Link to="/map?venue=venue-stage" className="pearl-btn pearl-btn-yellow">
              See Stage on Map
            </Link>
          </div>
        </article>
      )}

      <div className="lineup-grid">
        {others.map((c) => (
          <article key={c.event_id} className="lineup-card">
            <img
              src={c.poster_url || '/posters/dj-neon-monsoon.svg'}
              alt=""
              className="lineup-card-poster"
              loading="lazy"
            />
            <div className="lineup-card-body">
              <div className="lineup-badges">
                <span className="pearl-chip pearl-chip-cyan">Day {c.display_day}</span>
                {c.billing_tier === 2 && (
                  <span className="pearl-chip pearl-chip-violet">Night 2</span>
                )}
              </div>
              <h3 className="lineup-card-name">{c.title}</h3>
              <p className="pearl-muted lineup-meta">
                {dayDateMap[c.display_day]
                  ? `${formatCalendarDate(dayDateMap[c.display_day])} · `
                  : ''}
                {formatTimeIST(c.stage_starts_at || c.starts_at)}–24:00
              </p>
              <Link to="/map?venue=venue-stage" className="lineup-link">
                Lib Lawns Stage →
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
