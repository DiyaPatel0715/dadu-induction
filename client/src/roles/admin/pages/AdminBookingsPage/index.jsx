import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { BookingCalendar } from '../../../../shared/components/BookingCalendar.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';
import './AdminBookingsPage.css';

export function AdminBookingsPage() {
  const [fest, setFest] = useState(null);
  const [venues, setVenues] = useState([]);
  const [calBookings, setCalBookings] = useState([]);
  const [allBookings, setAllBookings] = useState([]);
  const [date, setDate] = useState('2027-01-22');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [selectedBooking, setSelectedBooking] = useState(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadAll = useCallback(async (activeDate) => {
    try {
      const from = `${activeDate}T00:00:00+05:30`;
      const to = `${activeDate}T23:59:59+05:30`;
      const [fRes, vRes, calRes, allRes] = await Promise.all([
        apiFetch('/fest'),
        apiFetch('/admin/venues'),
        apiFetch(`/admin/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        apiFetch('/admin/bookings'),
      ]);
      setFest(fRes.fest);
      setVenues(vRes.venues || []);
      setCalBookings(calRes.bookings || []);
      setAllBookings(allRes.bookings || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadAll(date);
  }, [date, loadAll]);

  async function decide(id, decision) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      const reviewNote = (reasons[id] || '').trim();
      await apiFetch(`/admin/bookings/${id}/decision`, {
        method: 'PATCH',
        body: { decision, reviewNote },
      });
      setSuccess(`Booking ${decision}.`);
      setReasons((prev) => ({ ...prev, [id]: '' }));
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(id) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      await apiFetch(`/admin/bookings/${id}/cancel`, {
        method: 'PATCH',
        body: { reason: reasons[id] || 'Cancelled by admin' },
      });
      setSuccess('Booking cancelled.');
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const filtered = allBookings.filter((b) =>
    statusFilter === 'all' ? true : b.status === statusFilter
  );
  const pendingCount = allBookings.filter((b) => b.status === 'pending').length;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell abook-page">
        <header className="pearl-panel abook-header">
          <div>
            <p className="pearl-kicker">Admin Approvals · {pendingCount} pending</p>
            <h1 className="abook-title">Room Booking Queue</h1>
            <p className="pearl-muted abook-sub">
              Approving enforces the PostgreSQL exclusion constraint atomically — simultaneous overlapping approvals are rejected with HTTP 409.
            </p>
          </div>
          <Link to="/admin" className="pearl-btn pearl-btn-ghost">← Admin Home</Link>
        </header>

        <BookingCalendar
          venues={venues}
          bookings={calBookings}
          date={date}
          onDateChange={setDate}
          fest={fest}
          onSelectBooking={setSelectedBooking}
        />

        {selectedBooking && (
          <section className="pearl-panel">
            <strong>{selectedBooking.purpose}</strong> — {selectedBooking.venue_name} ({formatTimeIST(selectedBooking.starts_at)}–{formatTimeIST(selectedBooking.ends_at)} IST, {selectedBooking.status})
            {selectedBooking.requirements ? ` · Req: ${selectedBooking.requirements}` : ''}
          </section>
        )}

        <section className="pearl-panel abook-queue">
          <div className="abook-tabs">
            {['pending', 'approved', 'rejected', 'cancelled', 'all'].map((st) => (
              <button
                key={st}
                type="button"
                className={`pearl-btn abook-tab ${statusFilter === st ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>

          {error && <p className="pearl-error" role="alert">{error}</p>}
          {success && <p className="pearl-success">{success}</p>}

          <ul className="abook-list">
            {filtered.length === 0 ? (
              <li className="pearl-muted">No {statusFilter === 'all' ? '' : statusFilter} bookings.</li>
            ) : (
              filtered.map((b) => (
                <li key={b.id} className={`abook-item ${b.has_approved_clash && b.status === 'pending' ? 'has-clash' : ''}`}>
                  <div className="abook-item-head">
                    <div>
                      <strong>{b.purpose}</strong>
                      <p className="pearl-muted abook-meta">
                        {b.venue_name} · {formatDateIST(b.starts_at)} {formatTimeIST(b.starts_at)}–{formatTimeIST(b.ends_at)} IST · Headcount {b.headcount}/{b.venue_capacity}
                        {b.club_name ? ` · ${b.club_name}` : ''}
                      </p>
                      {b.requirements && <p className="abook-meta">Requirements: {b.requirements}</p>}
                      {b.review_note && <p className="pearl-muted abook-meta">Note: {b.review_note}</p>}
                    </div>
                    <div className="abook-badges">
                      {b.has_approved_clash && b.status === 'pending' && (
                        <span className="pearl-chip pearl-chip-pink">Clash</span>
                      )}
                      <span
                        className={`pearl-chip ${
                          b.status === 'approved'
                            ? 'pearl-chip-cyan'
                            : b.status === 'pending'
                              ? 'pearl-chip-yellow'
                              : 'pearl-chip-violet'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                  </div>

                  {b.status === 'pending' && (
                    <div className="abook-actions">
                      <input
                        className="pearl-input abook-reason"
                        placeholder="Reason / note (required to reject)"
                        aria-label={`Reason for ${b.purpose}`}
                        value={reasons[b.id] || ''}
                        onChange={(e) => setReasons((prev) => ({ ...prev, [b.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-secondary"
                        disabled={busyId === b.id}
                        onClick={() => decide(b.id, 'approved')}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-primary"
                        disabled={busyId === b.id}
                        onClick={() => decide(b.id, 'rejected')}
                      >
                        Reject
                      </button>
                    </div>
                  )}

                  {b.status === 'approved' && (
                    <div className="abook-actions">
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost"
                        disabled={busyId === b.id}
                        onClick={() => handleCancel(b.id)}
                      >
                        Cancel booking
                      </button>
                    </div>
                  )}
                </li>
              ))
            )}
          </ul>
        </section>
      </main>
    </>
  );
}
