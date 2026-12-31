import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import './NeedHelpButton.css';

/**
 * Floating "I need help" button for attendees (and public visitors).
 * Picks a venue + problem and routes it straight to the matching Help Desk department.
 */
export function NeedHelpButton() {
  const { user, offlineSession } = useAuth();
  const [open, setOpen] = useState(false);
  const [venues, setVenues] = useState([]);
  const [categories, setCategories] = useState([]);
  const [venueId, setVenueId] = useState('');
  const [problemCategory, setProblemCategory] = useState('av_sound');
  const [description, setDescription] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open || venues.length > 0) return;
    apiFetch('/help-requests/options')
      .then((res) => {
        setVenues(res.venues || []);
        setCategories(res.categories || []);
        if (res.venues?.[0]) setVenueId(res.venues[0].id);
        if (res.categories?.[0]) setProblemCategory(res.categories[0].key);
      })
      .catch((err) => setError(err.message));
  }, [open, venues.length]);

  useEffect(() => {
    if (user?.name && !reporterName) setReporterName(user.name);
  }, [user, reporterName]);

  // Attendees and logged-out visitors only (never shown to club, vendor, admin, or while offline)
  if (offlineSession || (user && user.role !== 'attendee')) return null;

  function closeModal() {
    setOpen(false);
    setError('');
    setResult(null);
  }

  async function handleSubmit(e) {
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
        className="pearl-btn pearl-btn-yellow need-help-inline"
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
            <h2 id="nh-title" className="nh-title">I need help</h2>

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
              <form onSubmit={handleSubmit} className="nh-form">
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
          </div>
        </div>
      )}
    </>
  );
}
