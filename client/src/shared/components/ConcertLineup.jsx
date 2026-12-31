import { Link } from 'react-router-dom';
import { formatCalendarDate, formatConcertRange } from '../utils/time.js';
import './ConcertLineup.css';

/**
 * Separate Concert Lineup section for Lib Lawns (stage show 9 PM – midnight, lawns held from 6 PM).
 * Renders 3 concert cards in a single row (stacked on phones), Day 1 -> Day 2 -> Day 3,
 * with the Day 3 headliner prominently highlighted.
 */
export function ConcertLineup({ concerts, fest }) {
  if (!concerts?.length) return null;

  const dayDateMap = fest
    ? { 1: fest.day1_date, 2: fest.day2_date, 3: fest.day3_date }
    : {};

  const ordered = [...concerts].sort((a, b) => a.display_day - b.display_day);
  const headlinerId = (ordered.find((c) => c.billing_tier === 3) || ordered[ordered.length - 1])?.event_id;

  return (
    <section id="concerts" className="lineup-section" aria-labelledby="lineup-heading">
      <div className="lineup-header">
        <div>
          <p className="pearl-kicker">Main Stage · Lib Lawns · 9 PM – midnight</p>
          <h2 id="lineup-heading" className="lineup-title">Concert Lineup</h2>
          <p className="lineup-sub">Lawns close for soundcheck from 6 PM each evening.</p>
        </div>
        <Link to="/map?venue=venue-stage" className="pearl-btn pearl-btn-ghost lineup-map-btn">
          Stage on Map
        </Link>
      </div>

      <div className="lineup-row-3">
        {ordered.map((c) => {
          const isHeadliner = c.event_id === headlinerId;
          const displayTitle = isHeadliner && /tba/i.test(c.title) ? 'To be announced' : c.title;
          return (
            <article
              key={c.event_id}
              className={`lineup-card ${isHeadliner ? 'is-headliner' : ''}`}
            >
              <img
                src={c.poster_url || '/posters/headliner-tba.svg'}
                alt=""
                className="lineup-card-poster"
                loading="lazy"
              />
              <div className="lineup-card-body">
                <div className="lineup-badges">
                  <span className={`pearl-chip ${isHeadliner ? 'pearl-chip-yellow' : 'pearl-chip-cyan'}`}>
                    Day {c.display_day}
                  </span>
                  {isHeadliner && (
                    <span className="pearl-chip pearl-chip-pink">Headliner</span>
                  )}
                </div>
                <h3 className={`lineup-card-name ${isHeadliner ? 'is-headliner-name' : ''}`}>
                  {displayTitle}
                </h3>
                <p className="lineup-meta">
                  {dayDateMap[c.display_day]
                    ? `${formatCalendarDate(dayDateMap[c.display_day])} · `
                    : ''}
                  {formatConcertRange(c.stage_starts_at || c.starts_at, c.ends_at)}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
