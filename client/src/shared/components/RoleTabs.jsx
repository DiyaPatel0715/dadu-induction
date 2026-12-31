import { NavLink, useLocation } from 'react-router-dom';
import { useOpenHelpCount } from '../hooks/useHelpRequestsLive.js';
import './RoleTabs.css';

export const ADMIN_TABS = [
  { label: 'Overview', to: '/admin', match: (p, s) => p === '/admin' && s !== '?tab=accounts' && s !== '?tab=audit' },
  { label: 'Bookings', to: '/admin/bookings', match: (p) => p === '/admin/bookings' },
  { label: 'Events', to: '/admin/events', match: (p) => p === '/admin/events' || p === '/club/events' },
  { label: 'Guests', to: '/admin/guests', match: (p) => p === '/admin/guests' },
  { label: 'Sales', to: '/admin/sales', match: (p) => p === '/admin/sales' },
  { label: 'Accounts', to: '/admin?tab=accounts', match: (p, s) => p === '/admin' && s === '?tab=accounts' },
  { label: 'Help Desk', to: '/admin/help-desk', match: (p) => p === '/admin/help-desk' },
  { label: 'Security', to: '/admin?tab=audit', match: (p, s) => p === '/admin' && s === '?tab=audit' },
];

export const CLUB_TABS = [
  { label: 'Overview', to: '/club', match: (p) => p === '/club' },
  { label: 'Bookings', to: '/club/bookings', match: (p) => p === '/club/bookings' },
  { label: 'Events', to: '/club/events', match: (p) => p === '/club/events' || p === '/club/redeem' },
  { label: 'Help Desk', to: '/club/help-desk', match: (p) => p === '/club/help-desk' },
];

export const VENDOR_TABS = [
  { label: 'Stall & Dashboard', to: '/vendor', match: (p) => p === '/vendor' },
  { label: 'Accept Payment', to: '/vendor/redeem', match: (p) => p === '/vendor/redeem' },
  { label: 'Crowd Planner', to: '/vendor/crowd-planner', match: (p) => p === '/vendor/crowd-planner' },
];

export const ATTENDEE_TABS = [
  { label: 'Overview', to: '/attendee', match: (p) => p === '/attendee' },
  { label: 'My Schedule', to: '/attendee/my-schedule', match: (p) => p === '/attendee/my-schedule' },
  { label: 'My Passes', to: '/attendee/passes', match: (p) => p === '/attendee/passes' },
  { label: 'Wallet', to: '/attendee/wallet', match: (p) => p === '/attendee/wallet' },
];

/** Shared horizontal tab navigation synced with the URL so selections persist on refresh. */
export function RoleTabs({ tabs, label = 'Section navigation' }) {
  const { pathname, search } = useLocation();
  const helpPrefix =
    tabs === ADMIN_TABS ? '/admin' : tabs === CLUB_TABS ? '/club' : null;
  const openHelpCount = useOpenHelpCount(helpPrefix);

  return (
    <nav className="role-tabs" aria-label={label}>
      {tabs.map((tab) => {
        const active = tab.match(pathname, search);
        const showBadge = tab.label === 'Help Desk' && openHelpCount > 0;
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={`role-tab ${active ? 'is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            {tab.label}
            {showBadge && (
              <span className="role-tab-badge" aria-label={`${openHelpCount} open`}>
                {openHelpCount}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}
