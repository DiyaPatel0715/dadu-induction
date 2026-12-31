import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { HELP_TYPE_LABELS, notifyHelpUpdated } from '../hooks/useHelpRequestsLive.js';
import { formatDateIST, formatTimeIST } from '../utils/time.js';
import './NeedHelpButton.css';

export const ICC_STATEMENT =
  'The Internal Complaints Committee (ICC-BPHC) is a body committed to ensuring that the institute is a safe working and learning environment for all. The ICC works towards enforcing the basic human right of gender equality and prevention of sexual harassment and abuse. Everyone deserves to enjoy fest without fear of discomfort or harm. We prioritize creating a safe, respectful, and enjoyable atmosphere for everyone attending the fest. To uphold this, we want to remind you of our zero-tolerance policy against any form of sexual harassment.';

export function canUseHelpButton(user, offlineSession) {
  if (offlineSession) return false;
  if (!user) return true;
  return user.role === 'attendee' || user.role === 'club' || user.role === 'vendor';
}

function formatNeededAt(iso) {
  if (!iso) return null;
  return `${formatDateIST(iso)} · ${formatTimeIST(iso)} IST`;
}

function statusChipClass(status) {
  if (status === 'done') return 'pearl-chip-cyan';
  if (status === 'accepted') return 'pearl-chip-violet';
  if (status === 'declined') return 'pearl-chip-yellow';
  return 'pearl-chip-pink';
}

/**
 * Top-bar button:
 * - Attendees & logged-out visitors: "Safety & ICC" (ICC-BPHC info & 4 demo contacts ONLY — no help form)
 * - Clubs & departments: "I need help" (ask another department with type, venue, date/time & details; track sent status)
 */
export function NeedHelpButton() {
  const { user, offlineSession } = useAuth();
  const isStaffRequester = user?.role === 'club' || user?.role === 'vendor';
  const helpApiPrefix = user?.role === 'vendor' ? '/vendor' : '/club';

  const [open, setOpen] = useState(false);
  const [clubTab, setClubTab] = useState('send'); // 'send' | 'sent'

  // Attendee / visitor ICC state
  const [iccMembers, setIccMembers] = useState([]);

  // Club / department state
  const [venues, setVenues] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [helpTypes, setHelpTypes] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);

  const [targetDepartmentId, setTargetDepartmentId] = useState('');
  const [helpType, setHelpType] = useState('photography');
  const [venueId, setVenueId] = useState('');
  const [neededAtLocal, setNeededAtLocal] = useState('');
  const [details, setDetails] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const loadClubData = useCallback(async () => {
    try {
      const [opts, list] = await Promise.all([
        apiFetch(`${helpApiPrefix}/help-requests/options`),
        apiFetch(`${helpApiPrefix}/help-requests`),
      ]);
      const vList = opts.venues || [];
      const dList = (opts.departments || []).filter((d) => !d.is_own);
      const tList = opts.helpTypes || [];
      setVenues(vList);
      setDepartments(dList);
      setHelpTypes(tList);
      setSentRequests(list.sentRequests || []);
      setVenueId((prev) => prev || vList[0]?.id || '');
      setTargetDepartmentId((prev) => prev || dList[0]?.id || '');
      setHelpType((prev) => prev || tList[0]?.key || 'photography');
    } catch (err) {
      setError(err.message);
    }
  }, [helpApiPrefix]);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (isStaffRequester) {
      loadClubData();
    } else {
      apiFetch('/help-requests/options')
        .then((res) => setIccMembers(res.iccMembers || []))
        .catch((err) => setError(err.message));
    }
  }, [open, isStaffRequester, loadClubData]);

  if (!canUseHelpButton(user, offlineSession)) return null;

  function closeModal() {
    setOpen(false);
    setError('');
    setResult(null);
    setClubTab('send');
  }

  async function handleClubSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const neededAt = neededAtLocal ? `${neededAtLocal}:00+05:30` : null;
      const res = await apiFetch(`${helpApiPrefix}/help-requests`, {
        method: 'POST',
        body: {
          targetDepartmentId,
          helpType,
          venueId: venueId || null,
          neededAt,
          message: details,
        },
      });
      setResult(res.routedTo);
      setDetails('');
      setNeededAtLocal('');
      await loadClubData();
      notifyHelpUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const buttonLabel = isStaffRequester ? 'I need help' : 'Safety & ICC';

  return (
    <>
      <button
        type="button"
        className="pearl-btn pearl-btn-yellow need-help-top-btn"
        onClick={() => setOpen(true)}
        aria-label={buttonLabel}
      >
        {buttonLabel}
      </button>

      {open && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nh-title"
          onClick={closeModal}
        >
          <div className="pearl-panel modal-panel nh-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost modal-close"
              onClick={closeModal}
              aria-label="Close dialog"
            >
              ✕
            </button>

            {isStaffRequester ? (
              <>
                <p className="pearl-kicker">G Block Help Desk</p>
                <h2 id="nh-title" className="nh-title">
                  {user?.role === 'vendor' ? 'Ask a department' : 'Ask another department'}
                </h2>

                <div className="nh-tabs" role="tablist" aria-label="Department help options">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={clubTab === 'send'}
                    className={`pearl-btn nh-tab-btn ${clubTab === 'send' ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                    onClick={() => { setClubTab('send'); setResult(null); setError(''); }}
                  >
                    Ask a department
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={clubTab === 'sent'}
                    className={`pearl-btn nh-tab-btn ${clubTab === 'sent' ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                    onClick={() => { setClubTab('sent'); setResult(null); setError(''); loadClubData(); }}
                  >
                    Sent ({sentRequests.length})
                  </button>
                </div>

                {clubTab === 'sent' ? (
                  <div className="nh-sent-wrap">
                    {sentRequests.length === 0 ? (
                      <p className="dash-meta">You haven&apos;t sent any department help requests yet.</p>
                    ) : (
                      <ul className="nh-sent-list">
                        {sentRequests.map((r) => {
                          const needed = formatNeededAt(r.needed_at);
                          return (
                            <li key={r.id} className="nh-sent-row">
                              <div className="nh-sent-top">
                                <strong>
                                  To {r.department_code} · {HELP_TYPE_LABELS[r.help_type] || r.help_type}
                                </strong>
                                <span className={`pearl-chip ${statusChipClass(r.status)}`}>
                                  {r.status}
                                </span>
                              </div>
                              <p className="dash-meta">
                                {r.venue_name || 'Campus'}
                                {needed ? ` · Needed ${needed}` : ''}
                                {r.description ? ` — ${r.description}` : ''}
                              </p>
                              {r.status === 'declined' && r.response_note && (
                                <p className="nh-decline-note">
                                  Decline reason: {r.response_note}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : result ? (
                  <div className="nh-done" role="status">
                    <span className="pearl-chip pearl-chip-cyan">Sent to {result.code}</span>
                    <p className="nh-done-msg">
                      Your request for <strong>{result.helpTypeLabel}</strong> at <strong>{result.venueName}</strong> has been sent to{' '}
                      <strong>{result.fullName || result.code}</strong> ({result.gBlockRoom}).
                    </p>
                    <div className="nh-done-actions">
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost"
                        onClick={() => { setResult(null); setClubTab('sent'); }}
                      >
                        View status
                      </button>
                      <button type="button" className="pearl-btn pearl-btn-secondary" onClick={closeModal}>
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleClubSubmit} className="nh-form">
                    {error && <p className="pearl-error" role="alert">{error}</p>}
                    <div>
                      <label className="pearl-label" htmlFor="nh-dept">Department</label>
                      <select
                        id="nh-dept"
                        className="pearl-input"
                        required
                        value={targetDepartmentId}
                        onChange={(e) => setTargetDepartmentId(e.target.value)}
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code}{d.full_name && d.full_name !== d.code ? ` — ${d.full_name}` : ''}
                            {d.g_block_room ? ` (${d.g_block_room})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-type">Type of help</label>
                      <select
                        id="nh-type"
                        className="pearl-input"
                        required
                        value={helpType}
                        onChange={(e) => setHelpType(e.target.value)}
                      >
                        {helpTypes.map((t) => (
                          <option key={t.key} value={t.key}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-club-venue">Venue</label>
                      <select
                        id="nh-club-venue"
                        className="pearl-input"
                        value={venueId}
                        onChange={(e) => setVenueId(e.target.value)}
                      >
                        {venues.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-needed">Date and time needed (IST)</label>
                      <input
                        id="nh-needed"
                        type="datetime-local"
                        className="pearl-input"
                        value={neededAtLocal}
                        onChange={(e) => setNeededAtLocal(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-club-msg">Details</label>
                      <textarea
                        id="nh-club-msg"
                        rows={3}
                        required
                        className="pearl-input"
                        placeholder="e.g. Need 2 photographers for the opening set…"
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy || !targetDepartmentId}>
                      {busy ? 'Sending…' : 'Send Request'}
                    </button>
                  </form>
                )}
              </>
            ) : (
              /* Attendees & logged-out visitors: Safety & ICC-BPHC ONLY (no help request form) */
              <section className="nh-icc-only" aria-labelledby="nh-title">
                <p className="pearl-kicker">Campus Safety</p>
                <h2 id="nh-title" className="nh-icc-title">
                  Internal Complaints Committee (ICC-BPHC)
                </h2>
                <p className="nh-icc-emergency">In immediate danger, call 112</p>
                {error && <p className="pearl-error" role="alert">{error}</p>}
                <p className="nh-icc-text">{ICC_STATEMENT}</p>
                <ul className="nh-icc-list">
                  {iccMembers.map((m) => (
                    <li key={m.id || m.sort_order} className="nh-icc-member">
                      <div className="nh-icc-member-top">
                        <strong>{m.full_name}</strong>
                        {m.is_demo && (
                          <span className="pearl-chip pearl-chip-yellow">Demo contact, not real</span>
                        )}
                      </div>
                      <div className="nh-icc-contact-lines">
                        <span>Phone: {m.phone}</span>
                        <span>Email: {m.email}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}
