import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { notifyHelpUpdated } from '../hooks/useHelpRequestsLive.js';
import { formatTimeIST } from '../utils/time.js';
import './NeedHelpButton.css';

export const ICC_STATEMENT =
  'The Internal Complaints Committee (ICC-BPHC) is a body committed to ensuring that the institute is a safe working and learning environment for all. The ICC works towards enforcing the basic human right of gender equality and prevention of sexual harassment and abuse. Everyone deserves to enjoy fest without fear of discomfort or harm. We prioritize creating a safe, respectful, and enjoyable atmosphere for everyone attending the fest. To uphold this, we want to remind you of our zero-tolerance policy against any form of sexual harassment.';

export function canUseHelpButton(user, offlineSession) {
  if (offlineSession) return false;
  if (!user) return true;
  return user.role === 'attendee' || user.role === 'club';
}

/**
 * Top-bar "I need help" button for attendees, logged-out visitors, clubs, and departments.
 * - Attendees & visitors: route issue to G Block Help Desk + see separate ICC-BPHC section.
 * - Clubs & departments: ask another department + see live status of sent requests.
 */
export function NeedHelpButton() {
  const { user, offlineSession } = useAuth();
  const isClub = user?.role === 'club';

  const [open, setOpen] = useState(false);
  const [clubTab, setClubTab] = useState('send'); // 'send' | 'sent'

  // Shared options
  const [venues, setVenues] = useState([]);
  const [categories, setCategories] = useState([]);
  const [iccMembers, setIccMembers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);

  // Attendee/public form state
  const [venueId, setVenueId] = useState('');
  const [problemCategory, setProblemCategory] = useState('av_sound');
  const [description, setDescription] = useState('');
  const [reporterName, setReporterName] = useState('');

  // Club/department form state
  const [targetDepartmentId, setTargetDepartmentId] = useState('');
  const [clubMessage, setClubMessage] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const loadClubData = useCallback(async () => {
    try {
      const [opts, list] = await Promise.all([
        apiFetch('/club/help-requests/options'),
        apiFetch('/club/help-requests'),
      ]);
      const vList = opts.venues || [];
      const dList = (opts.departments || []).filter((d) => !d.is_own);
      setVenues(vList);
      setDepartments(dList);
      setSentRequests(list.sentRequests || []);
      setVenueId((prev) => prev || vList[0]?.id || '');
      setTargetDepartmentId((prev) => prev || dList[0]?.id || '');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (isClub) {
      loadClubData();
    } else {
      apiFetch('/help-requests/options')
        .then((res) => {
          const vList = res.venues || [];
          const cList = res.categories || [];
          setVenues(vList);
          setCategories(cList);
          setIccMembers(res.iccMembers || []);
          setVenueId((prev) => prev || vList[0]?.id || '');
          setProblemCategory((prev) => prev || cList[0]?.key || 'av_sound');
        })
        .catch((err) => setError(err.message));
    }
  }, [open, isClub, loadClubData]);

  useEffect(() => {
    if (user?.name && !reporterName) setReporterName(user.name);
  }, [user, reporterName]);

  if (!canUseHelpButton(user, offlineSession)) return null;

  function closeModal() {
    setOpen(false);
    setError('');
    setResult(null);
    setClubTab('send');
  }

  async function handlePublicSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch('/help-requests', {
        method: 'POST',
        body: {
          venueId: venueId || null,
          problemCategory,
          description,
          reporterName: reporterName.trim() || user?.name || 'Attendee',
        },
      });
      setResult(res.routedTo);
      setDescription('');
      notifyHelpUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleClubSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch('/club/help-requests', {
        method: 'POST',
        body: {
          targetDepartmentId,
          venueId: venueId || null,
          message: clubMessage,
        },
      });
      setResult(res.routedTo);
      setClubMessage('');
      await loadClubData();
      notifyHelpUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="pearl-btn pearl-btn-yellow need-help-top-btn"
        onClick={() => setOpen(true)}
        aria-label="I need help"
      >
        I need help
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
              aria-label="Close help dialog"
            >
              ✕
            </button>
            <p className="pearl-kicker">G Block Help Desk</p>
            <h2 id="nh-title" className="nh-title">
              {isClub ? 'Ask another department' : 'I need help'}
            </h2>

            {isClub ? (
              <>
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
                        {sentRequests.map((r) => (
                          <li key={r.id} className="nh-sent-row">
                            <div className="nh-sent-top">
                              <strong>To {r.department_code} · {r.venue_name || 'Campus'}</strong>
                              <span
                                className={`pearl-chip ${
                                  r.status === 'resolved'
                                    ? 'pearl-chip-cyan'
                                    : r.status === 'acknowledged'
                                      ? 'pearl-chip-violet'
                                      : 'pearl-chip-pink'
                                }`}
                              >
                                {r.status}
                              </span>
                            </div>
                            <p className="dash-meta">
                              {formatTimeIST(r.created_at)} IST
                              {r.description ? ` — ${r.description}` : ''}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : result ? (
                  <div className="nh-done" role="status">
                    <span className="pearl-chip pearl-chip-cyan">Sent to {result.code}</span>
                    <p className="nh-done-msg">
                      Your request for <strong>{result.venueName}</strong> has been sent to{' '}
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
                      <label className="pearl-label" htmlFor="nh-dept">Which department do you need?</label>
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
                      <label className="pearl-label" htmlFor="nh-club-msg">Message</label>
                      <textarea
                        id="nh-club-msg"
                        rows={3}
                        required
                        className="pearl-input"
                        placeholder="Describe what you need help with…"
                        value={clubMessage}
                        onChange={(e) => setClubMessage(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy || !targetDepartmentId}>
                      {busy ? 'Sending…' : 'Send Request'}
                    </button>
                  </form>
                )}
              </>
            ) : (
              <>
                {result ? (
                  <div className="nh-done" role="status">
                    <span className="pearl-chip pearl-chip-cyan">Sent to {result.code}</span>
                    <p className="nh-done-msg">
                      Your request for <strong>{result.venueName}</strong> ({result.problemLabel}) has been routed to{' '}
                      <strong>{result.fullName || result.code}</strong> ({result.gBlockRoom}).
                    </p>
                    {result.handledByAdmin && (
                      <p className="dash-meta">
                        Note: {result.code} does not have its own login yet, so fest admins receive and handle this request.
                      </p>
                    )}
                    <button type="button" className="pearl-btn pearl-btn-secondary" onClick={closeModal}>
                      Done
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handlePublicSubmit} className="nh-form">
                    <p className="nh-privacy-note">
                      For harassment or sexual safety complaints, do <strong>not</strong> use this Help Desk form — contact the confidential ICC-BPHC section below.
                    </p>
                    {error && <p className="pearl-error" role="alert">{error}</p>}
                    <div>
                      <label className="pearl-label" htmlFor="nh-venue">Where are you?</label>
                      <select
                        id="nh-venue"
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
                      <label className="pearl-label" htmlFor="nh-cat">What do you need help with?</label>
                      <select
                        id="nh-cat"
                        className="pearl-input"
                        value={problemCategory}
                        onChange={(e) => setProblemCategory(e.target.value)}
                      >
                        {categories.map((c) => (
                          <option key={c.key} value={c.key}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-name">Your name (optional)</label>
                      <input
                        id="nh-name"
                        className="pearl-input"
                        placeholder="Attendee"
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="nh-desc">Short note (optional)</label>
                      <textarea
                        id="nh-desc"
                        rows={2}
                        className="pearl-input"
                        placeholder="Tell us quickly what's wrong…"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                      {busy ? 'Sending…' : 'Send to Help Desk'}
                    </button>
                  </form>
                )}

                {/* Separate confidential ICC-BPHC section (attendees & visitors only) */}
                <section className="nh-icc" aria-labelledby="nh-icc-title">
                  <div className="nh-icc-head">
                    <h3 id="nh-icc-title" className="nh-icc-title">
                      Internal Complaints Committee (ICC-BPHC)
                    </h3>
                    <p className="nh-icc-emergency">In immediate danger, call 112</p>
                  </div>
                  <p className="nh-icc-text">{ICC_STATEMENT}</p>
                  <p className="nh-icc-privacy">
                    Harassment complaints stay outside the campus Help Desk queue. Contact an ICC member directly (demo placeholders below — call and email links are disabled).
                  </p>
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
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
