import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { BookingCalendar } from '../../../../shared/components/BookingCalendar.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';
import './ClubBookingsPage.css';

function toIstIso(localDateTime) {
  if (!localDateTime) return '';
  return localDateTime.length === 16 ? `${localDateTime}:00+05:30` : `${localDateTime}+05:30`;
}

export function ClubBookingsPage() {
  const { user } = useAuth();
  const [fest, setFest] = useState(null);
  const [venues, setVenues] = useState([]);
  const [allBookings, setAllBookings] = useState([]);
  const [myBookings, setMyBookings] = useState([]);
  const [date, setDate] = useState('2027-01-22');
  const [selectedBooking, setSelectedBooking] = useState(null);

  const [form, setForm] = useState({
    venueId: '',
    purpose: '',
    startLocal: '2027-01-22T14:00',
    endLocal: '2027-01-22T16:00',
    headcount: 40,
    requirements: '',
  });
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async (activeDate) => {
    try {
      const from = `${activeDate}T00:00:00+05:30`;
      const to = `${activeDate}T23:59:59+05:30`;
      const [fRes, vRes, calRes, mineRes] = await Promise.all([
        apiFetch('/fest'),
        apiFetch('/club/venues'),
        apiFetch(`/club/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        apiFetch('/club/bookings?mine=true'),
      ]);
      setFest(fRes.fest);
      setVenues(vRes.venues || []);
      setAllBookings(calRes.bookings || []);
      setMyBookings(mineRes.bookings || []);
      setForm((prev) =>
        prev.venueId || !(vRes.venues || []).length
          ? prev
          : { ...prev, venueId: vRes.venues[0].id }
      );
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadAll(date);
  }, [date, loadAll]);

  const selectedVenue = venues.find((v) => v.id === form.venueId);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setWarning('');
    setSuccess('');
    setBusy(true);
    try {
      const res = await apiFetch('/club/bookings', {
        method: 'POST',
        body: {
          venueId: form.venueId,
          purpose: form.purpose,
          startsAt: toIstIso(form.startLocal),
          endsAt: toIstIso(form.endLocal),
          headcount: Number(form.headcount),
          requirements: form.requirements,
        },
      });
      setSuccess(`Booking request submitted (${res.booking.status}): "${res.booking.purpose}"`);
      if (res.warning) setWarning(res.warning);
      setForm((prev) => ({ ...prev, purpose: '', requirements: '' }));
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id) {
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/club/bookings/${id}/cancel`, { method: 'PATCH', body: {} });
      setSuccess('Pending request cancelled.');
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell cbook-page">
        <header className="pearl-panel cbook-header">
          <div>
            <p className="pearl-kicker">Club Bookings · {user.clubName || 'Admin'}</p>
            <h1 className="cbook-title">Room &amp; Auditorium Requests</h1>
            <p className="pearl-muted cbook-sub">
              Check live availability below. Requests go to admin for approval; database exclusion constraints prevent any double-booking.
            </p>
          </div>
          <Link to="/club" className="pearl-btn pearl-btn-ghost">← Club Home</Link>
        </header>

        <BookingCalendar
          venues={venues}
          bookings={allBookings}
          date={date}
          onDateChange={setDate}
          fest={fest}
          onSelectBooking={setSelectedBooking}
        />

        {selectedBooking && (
          <div className="pearl-panel cbook-detail">
            <div className="cbook-detail-top">
              <div>
                <strong>{selectedBooking.purpose}</strong>{' '}
                <span className={`pearl-chip ${selectedBooking.status === 'approved' ? 'pearl-chip-violet' : 'pearl-chip-yellow'}`}>
                  {selectedBooking.status}
                </span>
              </div>
              <button type="button" className="pearl-btn pearl-btn-ghost" onClick={() => setSelectedBooking(null)}>
                Close
              </button>
            </div>
            <p className="pearl-muted cbook-meta">
              {selectedBooking.venue_name} · {formatTimeIST(selectedBooking.starts_at)}–{formatTimeIST(selectedBooking.ends_at)} IST · Headcount {selectedBooking.headcount}
              {selectedBooking.club_name ? ` · ${selectedBooking.club_name}` : ''}
            </p>
            {selectedBooking.requirements && <p className="cbook-meta">Requirements: {selectedBooking.requirements}</p>}
          </div>
        )}

        <div className="cbook-grid">
          <section className="pearl-panel">
            <h2>Request a Room</h2>
            {error && <p className="pearl-error" role="alert">{error}</p>}
            {warning && <p className="cbook-warning" role="status">{warning}</p>}
            {success && <p className="pearl-success">{success}</p>}

            <form onSubmit={handleSubmit} className="cbook-form">
              <div>
                <label className="pearl-label" htmlFor="bk-venue">Room (parent D Block is split into sub-rooms)</label>
                <select
                  id="bk-venue"
                  className="pearl-input"
                  required
                  value={form.venueId}
                  onChange={(e) => setForm({ ...form, venueId: e.target.value })}
                >
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} (max {v.capacity})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="pearl-label" htmlFor="bk-purpose">Purpose / Event Title</label>
                <input
                  id="bk-purpose"
                  className="pearl-input"
                  required
                  minLength={3}
                  placeholder="e.g. Dance Rehearsal"
                  value={form.purpose}
                  onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                />
              </div>
              <div className="cbook-row">
                <div>
                  <label className="pearl-label" htmlFor="bk-start">Start (IST)</label>
                  <input
                    id="bk-start"
                    type="datetime-local"
                    className="pearl-input"
                    required
                    value={form.startLocal}
                    onChange={(e) => setForm({ ...form, startLocal: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="bk-end">End (IST)</label>
                  <input
                    id="bk-end"
                    type="datetime-local"
                    className="pearl-input"
                    required
                    value={form.endLocal}
                    onChange={(e) => setForm({ ...form, endLocal: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="pearl-label" htmlFor="bk-headcount">
                  Expected Headcount {selectedVenue ? `(room max: ${selectedVenue.capacity})` : ''}
                </label>
                <input
                  id="bk-headcount"
                  type="number"
                  min={1}
                  className="pearl-input"
                  required
                  value={form.headcount}
                  onChange={(e) => setForm({ ...form, headcount: e.target.value })}
                />
              </div>
              <div>
                <label className="pearl-label" htmlFor="bk-req">Technical / Setup Requirements</label>
                <textarea
                  id="bk-req"
                  rows={2}
                  className="pearl-input"
                  placeholder="Mics, projector, lighting rig, tables…"
                  value={form.requirements}
                  onChange={(e) => setForm({ ...form, requirements: e.target.value })}
                />
              </div>
              <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                {busy ? 'Submitting…' : 'Submit Booking Request'}
              </button>
            </form>
          </section>

          <section className="pearl-panel">
            <h2>My Club&apos;s Requests ({myBookings.length})</h2>
            <ul className="cbook-list">
              {myBookings.length === 0 ? (
                <li className="pearl-muted">No booking requests yet.</li>
              ) : (
                myBookings.map((b) => (
                  <li key={b.id} className="cbook-item">
                    <div className="cbook-item-top">
                      <strong>{b.purpose}</strong>
                      <span
                        className={`pearl-chip ${
                          b.status === 'approved'
                            ? 'pearl-chip-cyan'
                            : b.status === 'pending'
                              ? 'pearl-chip-yellow'
                              : 'pearl-chip-pink'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                    <p className="pearl-muted cbook-meta">
                      {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)} IST · Cap {b.headcount}
                    </p>
                    {b.has_approved_clash && b.status === 'pending' && (
                      <p className="cbook-clash-tag">⚠ Clashes with an approved booking</p>
                    )}
                    {b.review_note && (
                      <p className="cbook-meta">Admin note: {b.review_note}</p>
                    )}
                    {b.status === 'pending' && (
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost cbook-cancel-btn"
                        onClick={() => handleCancel(b.id)}
                      >
                        Cancel request
                      </button>
                    )}
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </main>
    </>
  );
}
