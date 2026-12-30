import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  ActionCard,
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatCalendarDate, formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';
import { AccountsSection } from './AccountsSection.jsx';
import './AdminHomePage.css';

export function AdminHomePage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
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

  async function decide(id, decision) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      await apiFetch(`/admin/bookings/${id}/decision`, {
        method: 'PATCH',
        body: { decision, reviewNote: (reasons[id] || '').trim() },
      });
      setSuccess(decision === 'approved' ? 'Booking approved.' : 'Booking declined.');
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
          kicker="Organising Control Desk"
          title={`Welcome back, ${user.name.split(' ')[0]}`}
          subtitle="Keep rooms moving, review pending requests, and manage fest accounts in one place."
          tone="cyan"
          actions={
            <>
              <Link to="/admin/events" className="pearl-btn pearl-btn-primary">
                Events &amp; Registrations
              </Link>
              <Link to="/admin/bookings" className="pearl-btn pearl-btn-secondary">
                Booking Calendar
              </Link>
              <Link to="/admin/sales" className="pearl-btn pearl-btn-yellow">
                Transactions &amp; Sales
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {/* Live counts straight from the database */}
        <section className="dash-stats-grid" aria-label="Fest totals">
          <StatTile
            icon={DashIcons.clock}
            value={counts ? counts.pending_bookings_count : '—'}
            label="Pending Approvals"
            tone="pink"
          />
          <StatTile
            icon={DashIcons.spark}
            value={counts ? counts.events_count : '—'}
            label="Events"
            tone="yellow"
          />
          <StatTile
            icon={DashIcons.music}
            value={counts ? counts.clubs_count : '—'}
            label="Clubs & Depts"
            tone="violet"
          />
          <StatTile
            icon={DashIcons.users}
            value={counts ? counts.users_count : '—'}
            label="Accounts"
            tone="cyan"
          />
        </section>

        {/* Shortcuts */}
        <section className="dash-actions-grid" aria-label="Quick actions">
          <ActionCard
            to="/admin/bookings"
            icon={DashIcons.room}
            title="Room Approvals"
            description="Calendar view, clash checks, and booking decisions."
            tone="pink"
          />
          <ActionCard
            to="/admin/help-desk"
            icon={DashIcons.users}
            title="Help Desk (G Block)"
            description="Assign rooms and edit StuCCAN contacts."
            tone="cyan"
          />
          <ActionCard
            to="/schedule"
            icon={DashIcons.calendar}
            title="3-Day Schedule"
            description="Browse Day 1–3 timeline and headline concerts."
            tone="yellow"
          />
        </section>

        <div className="dash-cols">
          {/* Quick approve / reject queue */}
          <section className="pearl-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Pending Room Approvals</h2>
              <Link to="/admin/bookings" className="pearl-btn pearl-btn-ghost admin-small-btn">
                View all
              </Link>
            </div>
            {!overview ? (
              <p className="pearl-muted">Loading requests…</p>
            ) : overview.pendingBookings.length === 0 ? (
              <EmptyState
                icon="✓"
                title="All caught up"
                body="There are no room requests waiting right now."
              />
            ) : (
              <ul className="dash-list">
                {overview.pendingBookings.map((b) => (
                  <li key={b.id} className={`dash-list-row ${b.has_approved_clash ? 'adm-clash-row' : ''}`}>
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
                      {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)} · {b.headcount}/{b.venue_capacity} guests
                      {b.club_name ? ` · ${b.club_name}` : ''}
                    </p>
                    <div className="adm-quick-actions">
                      <input
                        className="pearl-input adm-note-input"
                        placeholder="Note (required to decline)"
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
            )}
          </section>

          {/* Today's bookings + Announcements */}
          <div className="adm-side-stack">
            <section className="pearl-panel">
              <div className="dash-section-head">
                <h2 className="dash-section-title">
                  Today&apos;s Bookings
                </h2>
                {overview?.todayDate && (
                  <span className="pearl-chip pearl-chip-cyan">
                    {formatCalendarDate(overview.todayDate)}
                  </span>
                )}
              </div>
              {!overview ? (
                <p className="pearl-muted">Loading today&apos;s calendar…</p>
              ) : overview.todayBookings.length === 0 ? (
                <EmptyState
                  icon="☾"
                  title="Quiet day today"
                  body="No rooms are booked for today. Check Day 1–3 on the calendar."
                />
              ) : (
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
              )}
            </section>

            <section className="pearl-panel">
              <div className="dash-section-head">
                <h2 className="dash-section-title">Announcements</h2>
              </div>
              {!overview || overview.announcements.length === 0 ? (
                <EmptyState title="No announcements yet" body="Fest updates will appear here." />
              ) : (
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
              )}
            </section>
          </div>
        </div>

        <AccountsSection
          users={users}
          clubs={clubs}
          form={form}
          setForm={setForm}
          onCreateUser={handleCreateUser}
        />
      </main>
    </>
  );
}
