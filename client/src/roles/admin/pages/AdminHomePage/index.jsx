import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { HelpPriorityPanel } from '../../../../shared/components/HelpPriorityPanel.jsx';
import { ADMIN_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatCalendarDate, formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import { AccountsSection } from './AccountsSection.jsx';
import { SecurityAuditSection } from './SecurityAuditSection.jsx';
import './AdminHomePage.css';

export function AdminHomePage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const activeTab = searchParams.get('tab');
  const isAccountsTab = activeTab === 'accounts';
  const isAuditTab = activeTab === 'audit';

  const [overview, setOverview] = useState(null);
  const [live, setLive] = useState(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [users, setUsers] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [reasons, setReasons] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'vendor',
    clubId: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [ovRes, uRes, cRes] = await Promise.all([
        apiFetch('/admin/overview'),
        apiFetch('/admin/users'),
        apiFetch('/clubs'),
      ]);
      setOverview(ovRes);
      setUsers(uRes.users || []);
      setClubs(cRes.clubs || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live SSE updates for bookings, sales, footfall, and pending approvals (no refresh needed)
  useEffect(() => {
    const stream = new EventSource('/api/admin/live/stream', { withCredentials: true });
    stream.onopen = () => setLiveConnected(true);
    stream.onerror = () => setLiveConnected(false);
    stream.addEventListener('metrics', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        setLive(data);
        if (data.trigger === 'booking') {
          loadData();
        }
      } catch {
        // Ignore malformed event frame
      }
    });
    return () => {
      stream.close();
      setLiveConnected(false);
    };
  }, [loadData]);

  async function decide(id, decision) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      await apiFetch(`/admin/bookings/${id}/decision`, {
        method: 'PATCH',
        body: { decision, reviewNote: (reasons[id] || '').trim() },
      });
      setSuccess(decision === 'approved' ? 'Booking approved.' : 'Booking rejected.');
      setReasons((prev) => ({ ...prev, [id]: '' }));
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/users', {
        method: 'POST',
        body: {
          name: form.name,
          email: form.email,
          password: form.password,
          role: form.role,
          clubId: form.role === 'club' ? form.clubId : null,
        },
      });
      setSuccess(`Account created for ${res.user.name}.`);
      setForm({ name: '', email: '', password: '', role: 'vendor', clubId: '' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  const counts = overview?.counts;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Admin"
          title={`Welcome back, ${user.name.split(' ')[0]}`}
          subtitle={
            isAccountsTab
              ? 'Manage fest accounts and add organisers, vendors, or admins.'
              : isAuditTab
                ? 'Read-only security audit trail and unusual activity alerts.'
                : 'At-a-glance status across rooms, events, and campus announcements.'
          }
          tone="cyan"
        />

        <RoleTabs tabs={ADMIN_TABS} label="Admin sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {isAccountsTab ? (
          <AccountsSection
            users={users}
            clubs={clubs}
            form={form}
            setForm={setForm}
            onCreateUser={handleCreateUser}
          />
        ) : isAuditTab ? (
          <SecurityAuditSection />
        ) : (
          <>
            <HelpPriorityPanel apiPrefix="/admin" />

            <section className="dash-stats-grid" aria-label="Live fest metrics">
              <StatTile
                icon={DashIcons.clock}
                value={live ? live.bookings.pending : counts ? counts.pending_bookings_count : '—'}
                label="Pending Approvals"
                tone="pink"
              />
              <StatTile
                icon={DashIcons.check}
                value={live ? live.bookings.approved : '—'}
                label="Approved Bookings"
                tone="violet"
              />
              <StatTile
                icon={DashIcons.spark}
                value={
                  live
                    ? live.sales.total_sales_paise > 0
                      ? formatRupees(live.sales.total_sales_paise)
                      : '₹0'
                    : '—'
                }
                label={liveConnected ? 'Live Sales (Wallet)' : 'Sales (Wallet)'}
                tone="yellow"
              />
              <StatTile
                icon={DashIcons.users}
                value={live ? live.footfall.total_checkins : '—'}
                label={liveConnected ? 'Live Footfall (Check-ins)' : 'Footfall (Check-ins)'}
                tone="cyan"
              />
            </section>

            {live && (
              <p className="dash-meta" style={{ margin: '-0.5rem 0 0', textAlign: 'right' }}>
                {liveConnected ? '● Live updates active' : 'Reconnecting live feed…'} ·{' '}
                {live.guests.accepted}/{live.guests.total} guests accepted ·{' '}
                {live.registrations.confirmed} confirmed registrations
                {live.updatedAt ? ` · Updated ${formatTimeIST(live.updatedAt)} IST` : ''}
              </p>
            )}

            {/* Full-width pending approvals (no awkward short/tall side pairing) */}
            <section className="pearl-panel">
              <div className="dash-section-head">
                <h2 className="dash-section-title">Pending Approvals</h2>
                <Link to="/admin/bookings" className="pearl-btn pearl-btn-ghost admin-small-btn">
                  Open calendar
                </Link>
              </div>
              {!overview ? (
                <p className="pearl-muted">Loading requests…</p>
              ) : overview.pendingBookings.length === 0 ? (
                <EmptyState
                  icon="✓"
                  title="All caught up"
                  body="No room requests are waiting."
                />
              ) : (
                <div className="dash-scroll">
                  <ul className="dash-list">
                    {overview.pendingBookings.map((b) => (
                      <li key={b.id} className="dash-list-row">
                        <div className="dash-list-top">
                          <strong>{b.purpose}</strong>
                          <div className="adm-badges">
                            {b.has_approved_clash && (
                              <span className="pearl-chip pearl-chip-pink">Clash</span>
                            )}
                            <span className="pearl-chip pearl-chip-yellow">Pending</span>
                          </div>
                        </div>
                        <p className="dash-meta">
                          {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)} · {b.headcount}/{b.venue_capacity}
                          {b.club_name ? ` · ${b.club_name}` : ''}
                        </p>
                        {b.is_public_event && (
                          <p className="dash-meta">
                            <strong>Public event:</strong> {b.event_title || b.purpose} ·{' '}
                            {b.event_fee_paise > 0
                              ? `Fee: ${formatRupees(b.event_fee_paise)}`
                              : 'Free registration'}{' '}
                            · Cap: {b.event_capacity || b.headcount}
                            {b.event_is_team ? ` · Team (max ${b.event_max_team_size})` : ''}
                          </p>
                        )}
                        <div className="adm-quick-actions">
                          <input
                            className="pearl-input adm-note-input"
                            placeholder="Reason (required to reject)"
                            aria-label={`Reason for ${b.purpose}`}
                            value={reasons[b.id] || ''}
                            onChange={(e) => setReasons((prev) => ({ ...prev, [b.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-secondary admin-small-btn"
                            disabled={busyId === b.id}
                            onClick={() => decide(b.id, 'approved')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-primary admin-small-btn"
                            disabled={busyId === b.id}
                            onClick={() => decide(b.id, 'rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Balanced equal-height bottom pair */}
            <div className="dash-cols-equal">
              <section className="pearl-panel">
                <div className="dash-section-head">
                  <h2 className="dash-section-title">Today&apos;s Bookings</h2>
                  {overview?.todayDate && (
                    <span className="pearl-chip pearl-chip-cyan">
                      {formatCalendarDate(overview.todayDate)}
                    </span>
                  )}
                </div>
                {!overview ? (
                  <p className="pearl-muted">Loading…</p>
                ) : overview.todayBookings.length === 0 ? (
                  <EmptyState
                    icon="☾"
                    title="Quiet day today"
                    body="No rooms booked for today."
                  />
                ) : (
                  <div className="dash-scroll">
                    <ul className="dash-list">
                      {overview.todayBookings.map((b) => (
                        <li key={b.id} className="dash-list-row">
                          <div className="dash-list-top">
                            <strong>{b.purpose}</strong>
                            <span className={`pearl-chip ${b.status === 'approved' ? 'pearl-chip-cyan' : 'pearl-chip-yellow'}`}>
                              {b.status}
                            </span>
                          </div>
                          <p className="dash-meta">
                            {b.venue_name} · {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="pearl-panel">
                <div className="dash-section-head">
                  <h2 className="dash-section-title">Announcements</h2>
                </div>
                {!overview || overview.announcements.length === 0 ? (
                  <EmptyState title="No announcements" body="Updates will appear here." />
                ) : (
                  <div className="dash-scroll">
                    <ul className="dash-list">
                      {overview.announcements.map((a) => (
                        <li key={a.id} className="dash-list-row">
                          <div className="dash-list-top">
                            <strong>{a.title}</strong>
                            <span className={`pearl-chip ${a.severity === 'alert' ? 'pearl-chip-yellow' : a.severity === 'highlight' ? 'pearl-chip-pink' : 'pearl-chip-violet'}`}>
                              {a.severity}
                            </span>
                          </div>
                          <p className="dash-meta">{a.body}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
