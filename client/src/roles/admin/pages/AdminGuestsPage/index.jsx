import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { ADMIN_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';
import './AdminGuestsPage.css';

const EMPTY_FORM = {
  fullName: '',
  roleLabel: 'Guest Performer',
  email: '',
  phone: '',
  organisation: '',
  assignedEventId: '',
  arrivalAt: '',
  departureAt: '',
  accommodation: '',
  transportNotes: '',
  riderNotes: '',
};

function toIstIso(localDt) {
  if (!localDt) return null;
  return localDt.length === 16 ? `${localDt}:00+05:30` : localDt;
}

export function AdminGuestsPage() {
  const [guests, setGuests] = useState([]);
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [lastInviteLink, setLastInviteLink] = useState('');
  const [lastInviteName, setLastInviteName] = useState('');
  const [activePass, setActivePass] = useState(null);
  const [passQrUrl, setPassQrUrl] = useState('');

  const [sessionId, setSessionId] = useState('');
  const [qrToken, setQrToken] = useState('');

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const res = await apiFetch('/admin/guests');
      setGuests(res.guests || []);
      setEvents(res.events || []);
      setSessions(res.sessions || []);
      setSessionId((prev) => prev || res.sessions?.[0]?.id || '');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function showPass(guest) {
    setActivePass(guest);
    if (guest.pass_token) {
      const url = await QRCode.toDataURL(guest.pass_token, {
        margin: 2,
        width: 240,
        color: { dark: '#0B0A26', light: '#FFFFFF' },
      });
      setPassQrUrl(url);
    } else {
      setPassQrUrl('');
    }
  }

  function startEdit(g) {
    setEditingId(g.id);
    setForm({
      fullName: g.full_name || '',
      roleLabel: g.role_label || 'Guest',
      email: g.email || '',
      phone: g.phone || '',
      organisation: g.organisation || '',
      assignedEventId: g.assigned_event_id || '',
      arrivalAt: g.arrival_at ? new Date(g.arrival_at).toISOString().slice(0, 16) : '',
      departureAt: g.departure_at ? new Date(g.departure_at).toISOString().slice(0, 16) : '',
      accommodation: g.accommodation || '',
      transportNotes: g.transport_notes || '',
      riderNotes: g.rider_notes || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const body = {
        ...form,
        assignedEventId: form.assignedEventId || null,
        arrivalAt: toIstIso(form.arrivalAt),
        departureAt: toIstIso(form.departureAt),
      };
      if (editingId) {
        await apiFetch(`/admin/guests/${editingId}`, { method: 'PATCH', body });
        setSuccess(`Updated guest "${form.fullName}".`);
        setEditingId(null);
        setForm(EMPTY_FORM);
      } else {
        const res = await apiFetch('/admin/guests', { method: 'POST', body });
        const link = `${window.location.origin}/guest?invite=${res.inviteToken}`;
        setLastInviteLink(link);
        setLastInviteName(res.guest.full_name);
        setSuccess(`Registered "${res.guest.full_name}" and created their QR pass.`);
        setForm(EMPTY_FORM);
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate(guest) {
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/admin/guests/${guest.id}/invite`, { method: 'POST' });
      const link = `${window.location.origin}/guest?invite=${res.inviteToken}`;
      setLastInviteLink(link);
      setLastInviteName(guest.full_name);
      setSuccess(`Generated a fresh invite link for "${guest.full_name}".`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function copyLink() {
    if (!lastInviteLink) return;
    try {
      await navigator.clipboard.writeText(lastInviteLink);
      setSuccess('Invite link copied to clipboard.');
    } catch {
      setError('Could not copy automatically — select and copy the link manually.');
    }
  }

  async function handleCheckin(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!qrToken.trim() || !sessionId) {
      setError('Select a session and scan or paste the guest QR pass.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/admin/guests/checkin', {
        method: 'POST',
        body: { qrToken: qrToken.trim(), sessionId },
      });
      setSuccess(`Checked in ${res.guestName} (${res.roleLabel}) at ${res.venueName}.`);
      setQrToken('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Admin · Guests & Performers"
          title="Guest Passes & Logistics"
          subtitle="Register guests, send invite links, manage stay and travel, and check in QR passes."
          tone="yellow"
        />
        <RoleTabs tabs={ADMIN_TABS} label="Admin sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {lastInviteLink && (
          <section className="pearl-panel ag-invite-box" role="status">
            <div>
              <strong>Invite link ready for {lastInviteName}:</strong>
              <p className="ag-invite-url">{lastInviteLink}</p>
            </div>
            <div className="ag-invite-actions">
              <button type="button" className="pearl-btn pearl-btn-yellow ag-sm-btn" onClick={copyLink}>
                Copy link
              </button>
              <a href={lastInviteLink} className="pearl-btn pearl-btn-ghost ag-sm-btn">
                Open invite
              </a>
            </div>
          </section>
        )}

        <div className="dash-cols">
          <section className="pearl-panel">
            <h2 className="dash-section-title">
              {editingId ? 'Edit Guest & Logistics' : 'Register & Invite Guest'}
            </h2>
            <form onSubmit={handleSubmit} className="ag-form">
              <div className="ag-row">
                <div>
                  <label className="pearl-label" htmlFor="g-name">Full name</label>
                  <input
                    id="g-name"
                    className="pearl-input"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="g-role">Role label</label>
                  <input
                    id="g-role"
                    className="pearl-input"
                    required
                    placeholder="Headliner, Judge, Speaker…"
                    value={form.roleLabel}
                    onChange={(e) => setForm({ ...form, roleLabel: e.target.value })}
                  />
                </div>
              </div>
              <div className="ag-row">
                <div>
                  <label className="pearl-label" htmlFor="g-email">Email</label>
                  <input
                    id="g-email"
                    type="email"
                    className="pearl-input"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="g-phone">Phone (demo)</label>
                  <input
                    id="g-phone"
                    className="pearl-input"
                    placeholder="9000000099"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
              </div>
              <div className="ag-row">
                <div>
                  <label className="pearl-label" htmlFor="g-org">Organisation / Band</label>
                  <input
                    id="g-org"
                    className="pearl-input"
                    value={form.organisation}
                    onChange={(e) => setForm({ ...form, organisation: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="g-ev">Assigned event / slot</label>
                  <select
                    id="g-ev"
                    className="pearl-input"
                    value={form.assignedEventId}
                    onChange={(e) => setForm({ ...form, assignedEventId: e.target.value })}
                  >
                    <option value="">None yet</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}{ev.is_concert ? ' (Concert)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="ag-row">
                <div>
                  <label className="pearl-label" htmlFor="g-arr">Arrival</label>
                  <input
                    id="g-arr"
                    type="datetime-local"
                    className="pearl-input"
                    value={form.arrivalAt}
                    onChange={(e) => setForm({ ...form, arrivalAt: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="g-dep">Departure</label>
                  <input
                    id="g-dep"
                    type="datetime-local"
                    className="pearl-input"
                    value={form.departureAt}
                    onChange={(e) => setForm({ ...form, departureAt: e.target.value })}
                  />
                </div>
              </div>
              <div className="ag-row">
                <div>
                  <label className="pearl-label" htmlFor="g-acc">Accommodation</label>
                  <input
                    id="g-acc"
                    className="pearl-input"
                    placeholder="Guest House Room 12"
                    value={form.accommodation}
                    onChange={(e) => setForm({ ...form, accommodation: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="g-tr">Transport notes</label>
                  <input
                    id="g-tr"
                    className="pearl-input"
                    placeholder="Airport pickup at 2 PM"
                    value={form.transportNotes}
                    onChange={(e) => setForm({ ...form, transportNotes: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="pearl-label" htmlFor="g-rider">Green room / rider notes</label>
                <textarea
                  id="g-rider"
                  rows={2}
                  className="pearl-input"
                  placeholder="Soundcheck, water, mics…"
                  value={form.riderNotes}
                  onChange={(e) => setForm({ ...form, riderNotes: e.target.value })}
                />
              </div>
              <div className="ag-actions">
                <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                  {editingId ? 'Save changes' : 'Register & create invite'}
                </button>
                {editingId && (
                  <button type="button" className="pearl-btn pearl-btn-ghost" onClick={cancelEdit}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <form onSubmit={handleCheckin} className="pearl-panel ag-checkin-panel">
            <h2 className="dash-section-title">Guest Venue Check-in</h2>
            <p className="dash-meta">Scan a guest or performer QR pass. Multi-day check-in works per session.</p>
            <div>
              <label className="pearl-label" htmlFor="gc-sess">Session</label>
              <select
                id="gc-sess"
                className="pearl-input"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    Day {s.display_day} · {s.event_title} · {s.venue_name}
                  </option>
                ))}
              </select>
            </div>
            <QrScanner value={qrToken} onChange={setQrToken} label="Guest pass QR" />
            <button type="submit" className="pearl-btn pearl-btn-secondary" disabled={busy}>
              Check in guest
            </button>
          </form>
        </div>

        <section className="pearl-panel">
          <div className="dash-section-head">
            <h2 className="dash-section-title">Guest Directory ({guests.length})</h2>
          </div>
          {guests.length === 0 ? (
            <EmptyState title="No guests yet" body="Add performers, judges, or speakers above." />
          ) : (
            <div className="dash-scroll ag-scroll">
              <ul className="dash-list">
                {guests.map((g) => (
                  <li key={g.id} className="dash-list-row ag-item">
                    <div>
                      <div className="dash-list-top">
                        <strong>{g.full_name}</strong>
                        <div className="ag-badges">
                          <span className={`pearl-chip ${g.invite_status === 'accepted' ? 'pearl-chip-cyan' : g.invite_status === 'declined' ? 'pearl-chip-pink' : 'pearl-chip-yellow'}`}>
                            {g.invite_status}
                          </span>
                          <span className="pearl-chip pearl-chip-violet">
                            {g.checkin_count} check-ins
                          </span>
                        </div>
                      </div>
                      <p className="dash-meta">
                        {g.role_label}{g.organisation ? ` · ${g.organisation}` : ''}
                        {g.event_title ? ` · ${g.event_title}` : ''}
                        {g.venue_name ? ` (${g.venue_name})` : ''}
                      </p>
                      <p className="dash-meta">
                        {g.arrival_at ? `Arr: ${formatDateIST(g.arrival_at)} ${formatTimeIST(g.arrival_at)}` : 'Arrival TBA'}
                        {g.accommodation ? ` · Stay: ${g.accommodation}` : ''}
                        {g.transport_notes ? ` · ${g.transport_notes}` : ''}
                      </p>
                    </div>
                    <div className="ag-actions">
                      <button type="button" className="pearl-btn pearl-btn-secondary ag-sm-btn" onClick={() => showPass(g)}>
                        QR pass
                      </button>
                      <button type="button" className="pearl-btn pearl-btn-ghost ag-sm-btn" onClick={() => handleRegenerate(g)}>
                        Invite link
                      </button>
                      <button type="button" className="pearl-btn pearl-btn-ghost ag-sm-btn" onClick={() => startEdit(g)}>
                        Edit
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {activePass && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setActivePass(null)}>
            <div className="pearl-panel modal-panel ag-pass-modal" onClick={(e) => e.stopPropagation()}>
              <h2 className="dash-section-title">{activePass.full_name}</h2>
              <p className="dash-meta">{activePass.role_label}</p>
              {passQrUrl ? (
                <div className="ag-qr-wrap">
                  <img src={passQrUrl} alt={`QR pass for ${activePass.full_name}`} className="ag-qr-img" />
                </div>
              ) : (
                <p className="dash-meta">Click “Invite link” on this guest to issue their QR pass.</p>
              )}
              {activePass.pass_token && (
                <p className="dash-meta ag-token-text">{activePass.pass_token}</p>
              )}
              <button type="button" className="pearl-btn pearl-btn-ghost" onClick={() => setActivePass(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
