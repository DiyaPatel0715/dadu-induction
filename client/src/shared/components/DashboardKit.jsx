import { Link } from 'react-router-dom';
import { MirrorballIcon, ReflectiveCd } from './DiscoMotifs.jsx';
import './DashboardKit.css';

/** Shared greeting banner with subtle disco art at the edge (text stays on clean solid navy). */
export function GreetingBanner({ kicker, title, subtitle, tone = 'cyan', actions }) {
  return (
    <header className={`dash-banner dash-banner-${tone}`}>
      <div className="dash-banner-content">
        <p className="pearl-kicker">{kicker}</p>
        <h1 className="dash-banner-title">{title}</h1>
        {subtitle && <p className="dash-banner-sub">{subtitle}</p>}
        {actions && <div className="dash-banner-actions">{actions}</div>}
      </div>
      <div className="dash-banner-art" aria-hidden="true">
        <div className="dash-art-cd">
          <ReflectiveCd size={92} />
        </div>
        <div className="dash-art-ball">
          <MirrorballIcon size={98} />
        </div>
      </div>
    </header>
  );
}

/** Shared stat tile displaying real database counts only. */
export function StatTile({ icon, value, label, tone = 'cyan' }) {
  return (
    <div className={`dash-stat dash-stat-${tone}`}>
      <span className="dash-stat-icon" aria-hidden="true">{icon}</span>
      <div>
        <div className="dash-stat-value">{value}</div>
        <div className="dash-stat-label">{label}</div>
      </div>
    </div>
  );
}

/** Shared colourful shortcut card. */
export function ActionCard({ to, href, icon, title, description, tone = 'violet' }) {
  const inner = (
    <>
      <span className="dash-action-icon" aria-hidden="true">{icon}</span>
      <span className="dash-action-title">{title}</span>
      <span className="dash-action-desc">{description}</span>
      <span className="dash-action-arrow" aria-hidden="true">Open →</span>
    </>
  );
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={`dash-action dash-action-${tone}`}>
        {inner}
      </a>
    );
  }
  return (
    <Link to={to} className={`dash-action dash-action-${tone}`}>
      {inner}
    </Link>
  );
}

/** Friendly empty state when no live records exist yet. */
export function EmptyState({ icon = '✦', title, body }) {
  return (
    <div className="dash-empty">
      <span className="dash-empty-icon" aria-hidden="true">{icon}</span>
      <p className="dash-empty-title">{title}</p>
      {body && <p className="dash-empty-body">{body}</p>}
    </div>
  );
}

/* Tiny inline icon set (sharp, zero extra dependency) */
export const DashIcons = {
  calendar: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  map: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
      <line x1="8" y1="2" x2="8" y2="18" />
      <line x1="16" y1="6" x2="16" y2="22" />
    </svg>
  ),
  music: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  ),
  users: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  clock: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  spark: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9 12 2" />
    </svg>
  ),
  room: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18" />
      <path d="M5 21V7l7-4 7 4v14" />
      <path d="M9 21v-6h6v6" />
    </svg>
  ),
  food: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11h18" />
      <path d="M5 11a7 7 0 0 1 14 0" />
      <path d="M4 15h16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    </svg>
  ),
  ticket: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <line x1="13" y1="5" x2="13" y2="19" strokeDasharray="3 3" />
    </svg>
  ),
};
