import { useScrollReveal } from '../hooks/useScrollEffects.js';
import { formatConcertRange, formatRupees, formatSessionRange } from '../utils/time.js';
import './EventCard.css';

/**
 * Reusable solid-panel event card — text ALWAYS sits on solid #131138 below the poster,
 * never overlaid on busy artwork (WCAG AA compliant).
 */
export function EventCard({ session, event, onSelect, reveal = false }) {
  const [ref, visible] = useScrollReveal();
  const data = session || event;
  const title = data.title;
  const poster = data.poster_url || `/posters/${data.event_slug || data.slug}.svg`;
  const clubLabel = data.club_name
    ? data.co_organiser
      ? `${data.club_name} × ${data.co_organiser}`
      : data.club_name
    : '';

  return (
    <article
      ref={reveal ? ref : undefined}
      className={`event-card ${reveal ? `pearl-reveal ${visible ? 'is-visible' : ''}` : ''}`}
    >
      <button
        type="button"
        className="event-card-hit"
        onClick={() => onSelect?.(data)}
        aria-label={`View details for ${title}`}
      >
        <img src={poster} alt="" className="event-card-img" loading="lazy" />
        <div className="event-card-panel">
          <div className="event-card-badges">
            {data.is_overnight && (
              <span className="pearl-chip pearl-chip-yellow">Overnight</span>
            )}
            {data.is_concert && (
              <span className="pearl-chip pearl-chip-pink">Concert</span>
            )}
            {data.wallet_mode === 'entry_fee' && (
              <span className="pearl-chip pearl-chip-cyan">
                {formatRupees(data.entry_fee_paise)} entry
              </span>
            )}
            {data.wallet_mode === 'play_coupons_no_cashout' && (
              <span className="pearl-chip pearl-chip-yellow">Play coupons only</span>
            )}
            {data.is_team_event && (
              <span className="pearl-chip pearl-chip-violet">Team</span>
            )}
          </div>
          <h3 className="event-card-title">{title}</h3>
          {clubLabel && <p className="event-card-club">{clubLabel}</p>}
          {session && (
            <p className="event-card-meta">
              {session.is_concert
                ? formatConcertRange(session.stage_starts_at || session.starts_at, session.ends_at)
                : formatSessionRange(session.starts_at, session.ends_at, session.is_overnight)}{' '}
              · {session.venue_name}
            </p>
          )}
        </div>
      </button>
    </article>
  );
}
