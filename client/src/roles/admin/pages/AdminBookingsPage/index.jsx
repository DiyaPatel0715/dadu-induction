import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { BookingCalendar } from '../../../../shared/components/BookingCalendar.jsx';
import { BookingListPanel } from '../../../../shared/components/BookingListPanel.jsx';
import { GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { ADMIN_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatTimeIST } from '../../../../shared/utils/time.js';
import { ManageRoomsSection } from './ManageRoomsSection.jsx';
import './AdminBookingsPage.css';

const SUB_TABS = [
  { key: 'book', label: 'Book a room' },
  { key: 'requests', label: 'Requests and bookings' },
  { key: 'rooms', label: 'Room list' },
];

function toIstIso(localDateTime) {
  if (!localDateTime) return '';
  return localDateTime.length === 16 ? `${localDateTime}:00+05:30` : `${localDateTime}+05:30`;
}

export function AdminBookingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab = SUB_TABS.some((t) => t.key === rawTab) ? rawTab : 'book';

  const [fest, setFest] = useState(null);
  const [venues, setVenues] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [calBookings, setCalBookings] = useState([]);
  const [allBookings, setAllBookings] = useState([]);
  const [date, setDate] = useState('2027-01-22');
  const [reasons, setReasons] = useState({});
  const [selectedBooking, setSelectedBooking] = useState(null);

  const [bookForm, setBookForm] = useState({
    venueId: '',
    purpose: '',
    startLocal: '2027-01-22T14:00',
    endLocal: '2027-01-22T16:00',
    headcount: 40,
    requirements: '',
  });

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyId, setBusyId] = useState(null);

  function selectSubTab(key) {
    setError('');
    setSuccess('');
    setSearchParams(key === 'book' ? {} : { tab: key }, { replace: true });
  }

  const loadAll = useCallback(async (activeDate) => {
    try {
      const from = `${activeDate}T00:00:00+05:30`;
      const to = `${activeDate}T23:59:59+05:30`;
      const [fRes, vRes, rRes, calRes, allRes] = await Promise.all([
        apiFetch('/fest'),
        apiFetch('/admin/venues'),
        apiFetch('/admin/rooms'),
        apiFetch(`/admin/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        apiFetch('/admin/bookings'),
      ]);
      setFest(fRes.fest);
      setVenues(vRes.venues || []);
      setRooms(rRes.rooms || []);
      setCalBookings(calRes.bookings || []);
      setAllBookings(allRes.bookings || []);
      setBookForm((prev) =>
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

  async function handleBookDirect(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusyId('book');
    try {
      const res = await apiFetch('/admin/bookings', {
        method: 'POST',
        body: {
          venueId: bookForm.venueId,
          purpose: bookForm.purpose,
          startsAt: toIstIso(bookForm.startLocal),
          endsAt: toIstIso(bookForm.endLocal),
          headcount: Number(bookForm.headcount),
          requirements: bookForm.requirements,
        },
      });
      setSuccess(`Booked and approved: "${res.booking.purpose}".`);
      setBookForm((prev) => ({ ...prev, purpose: '', requirements: '' }));
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function decide(id, decision) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      await apiFetch(`/admin/bookings/${id}/decision`, {
        method: 'PATCH',
        body: { decision, reviewNote: (reasons[id] || '').trim() },
      });
      setSuccess(decision === 'approved' ? 'Request approved.' : 'Request rejected.');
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
      const res = await apiFetch(`/admin/bookings/${id}/cancel`, {
        method: 'PATCH',
        body: { reason: reasons[id] || 'Cancelled by admin' },
      });
      const refunded = res.refundedCount || 0;
      setSuccess(
        refunded > 0
          ? `Booking cancelled. Refunded ${refunded} paid registration${refunded === 1 ? '' : 's'}.`
          : 'Booking cancelled.'
      );
      await loadAll(date);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = allBookings.filter((b) => b.status === 'pending').length;
  const activeVenue = venues.find((v) => v.id === bookForm.venueId);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker={`Bookings · ${pendingCount} pending`}
          title="Rooms & Approvals"
          subtitle="Book immediately, review club requests, and manage campus rooms."
          tone="cyan"
        />
        <RoleTabs tabs={ADMIN_TABS} label="Admin sections" />

        <div className="abook-subtabs" role="tablist" aria-label="Bookings sections">
          {SUB_TABS.map((t) => {
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`pearl-btn abook-subtab ${isActive ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
                onClick={() => selectSubTab(t.key)}
              >
                <span>{t.label}</span>
                {t.key === 'requests' && (
                  <span className="abook-subtab-count">{pendingCount}</span>
                )}
              </button>
            );
          })}
        </div>

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {activeTab !== 'rooms' && (
          <>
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
          </>
        )}

        {activeTab === 'book' && (
          <section className="pearl-panel abook-single-panel">
            <h2 className="dash-section-title">Book a room</h2>
            <p className="dash-meta abook-hint">
              Your booking is confirmed straight away if the room is free.
            </p>
            <form onSubmit={handleBookDirect} className="abook-form">
              <div className="abook-row">
                <div>
                  <label className="pearl-label" htmlFor="abk-venue">Room</label>
                  <select
                    id="abk-venue"
                    className="pearl-input"
                    required
                    value={bookForm.venueId}
                    onChange={(e) => setBookForm({ ...bookForm, venueId: e.target.value })}
                  >
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} (max {v.capacity})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="pearl-label" htmlFor="abk-head">
                    Headcount {activeVenue ? `(max ${activeVenue.capacity})` : ''}
                  </label>
                  <input
                    id="abk-head"
                    type="number"
                    min={1}
                    className="pearl-input"
                    required
                    value={bookForm.headcount}
                    onChange={(e) => setBookForm({ ...bookForm, headcount: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="pearl-label" htmlFor="abk-purpose">Purpose</label>
                <input
                  id="abk-purpose"
                  className="pearl-input"
                  required
                  minLength={3}
                  placeholder="e.g. Judge Briefing"
                  value={bookForm.purpose}
                  onChange={(e) => setBookForm({ ...bookForm, purpose: e.target.value })}
                />
              </div>
              <div className="abook-row">
                <div>
                  <label className="pearl-label" htmlFor="abk-start">Start (IST)</label>
                  <input
                    id="abk-start"
                    type="datetime-local"
                    className="pearl-input"
                    required
                    value={bookForm.startLocal}
                    onChange={(e) => setBookForm({ ...bookForm, startLocal: e.target.value })}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="abk-end">End (IST)</label>
                  <input
                    id="abk-end"
                    type="datetime-local"
                    className="pearl-input"
                    required
                    value={bookForm.endLocal}
                    onChange={(e) => setBookForm({ ...bookForm, endLocal: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="pearl-label" htmlFor="abk-req">Requirements</label>
                <textarea
                  id="abk-req"
                  rows={2}
                  className="pearl-input"
                  placeholder="Projector, mics, seating…"
                  value={bookForm.requirements}
                  onChange={(e) => setBookForm({ ...bookForm, requirements: e.target.value })}
                />
              </div>
              <div className="abook-submit-row">
                <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busyId === 'book'}>
                  {busyId === 'book' ? 'Booking…' : 'Book a room'}
                </button>
              </div>
            </form>
          </section>
        )}

        {activeTab === 'requests' && (
          <BookingListPanel
            title="Requests and bookings"
            bookings={allBookings}
            defaultTab="pending"
            emptyText="No bookings match this status."
            renderActions={(b) => (
              <>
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
                      className="pearl-btn pearl-btn-secondary abook-sm-btn"
                      disabled={busyId === b.id}
                      onClick={() => decide(b.id, 'approved')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-primary abook-sm-btn"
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
                      className="pearl-btn pearl-btn-ghost abook-sm-btn"
                      disabled={busyId === b.id}
                      onClick={() => handleCancel(b.id)}
                    >
                      Cancel booking
                    </button>
                  </div>
                )}
              </>
            )}
          />
        )}

        {activeTab === 'rooms' && (
          <ManageRoomsSection
            rooms={rooms}
            onChanged={() => loadAll(date)}
            onError={setError}
            onSuccess={setSuccess}
          />
        )}
      </main>
    </>
  );
}
