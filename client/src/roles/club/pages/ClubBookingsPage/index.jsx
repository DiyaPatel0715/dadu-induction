import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { BookingCalendar } from '../../../../shared/components/BookingCalendar.jsx';
import { BookingListPanel } from '../../../../shared/components/BookingListPanel.jsx';
import { GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { CLUB_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatTimeIST } from '../../../../shared/utils/time.js';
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
    isPublicEvent: false,
    eventTitle: '',
    eventDescription: '',
    eventFeeRupees: 0,
    eventCapacity: 40,
    eventIsTeam: false,
    eventMaxTeamSize: 4,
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
          isPublicEvent: form.isPublicEvent,
          eventTitle: form.isPublicEvent ? form.eventTitle : '',
          eventDescription: form.isPublicEvent ? form.eventDescription : '',
          eventFeeRupees: form.isPublicEvent ? Number(form.eventFeeRupees || 0) : 0,
          eventCapacity: form.isPublicEvent ? Number(form.eventCapacity || form.headcount) : null,
          eventIsTeam: form.isPublicEvent ? Boolean(form.eventIsTeam) : false,
          eventMaxTeamSize:
            form.isPublicEvent && form.eventIsTeam ? Number(form.eventMaxTeamSize || 4) : null,
        },
      });
      setSuccess(`Booking request submitted: "${res.booking.purpose}"`);
      if (res.warning) setWarning(res.warning);
      setForm((prev) => ({
        ...prev,
        purpose: '',
        requirements: '',
        isPublicEvent: false,
        eventTitle: '',
        eventDescription: '',
        eventFeeRupees: 0,
        eventIsTeam: false,
      }));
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
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker={user.clubName || 'Club'}
          title="Room Bookings"
          subtitle="Check availability and request a room for your event."
          tone="pink"
        />
        <RoleTabs tabs={CLUB_TABS} label="Club sections" />

        <BookingCalendar
          venues={venues}
          bookings={allBookings}
          date={date}
          onDateChange={setDate}
          fest={fest}
          onSelectBooking={setSelectedBooking}
        />

        {selectedBooking && (
          <div className="pearl-panel">
            <strong>{selectedBooking.purpose}</strong> — {selectedBooking.venue_name} ({formatTimeIST(selectedBooking.starts_at)}–{formatTimeIST(selectedBooking.ends_at)} IST, {selectedBooking.status})
            {selectedBooking.requirements ? ` · Req: ${selectedBooking.requirements}` : ''}
          </div>
        )}

        <div className="cbook-grid">
          <section className="pearl-panel">
            <h2 className="dash-section-title">Request a room</h2>
            {error && <p className="pearl-error" role="alert">{error}</p>}
            {warning && <p className="cbook-warning" role="status">{warning}</p>}
            {success && <p className="pearl-success">{success}</p>}

            <form onSubmit={handleSubmit} className="cbook-form">
              <div>
                <label className="pearl-label" htmlFor="bk-venue">Room</label>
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
                <label className="pearl-label" htmlFor="bk-purpose">Purpose</label>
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

              <label className="wal-check-label" style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', marginTop: '0.25rem' }}>
                <input
                  type="checkbox"
                  checked={form.isPublicEvent}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      isPublicEvent: e.target.checked,
                      eventTitle: prev.eventTitle || prev.purpose,
                      eventCapacity: prev.headcount,
                    }))
                  }
                />
                <span>This is a public event (shows on schedule &amp; map once approved)</span>
              </label>

              {form.isPublicEvent && (
                <div style={{ display: 'grid', gap: '0.7rem', paddingTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.14)' }}>
                  <div>
                    <label className="pearl-label" htmlFor="bk-ev-title">Event Title</label>
                    <input
                      id="bk-ev-title"
                      className="pearl-input"
                      required
                      minLength={3}
                      maxLength={120}
                      placeholder="e.g. Acoustic Open Mic"
                      value={form.eventTitle}
                      onChange={(e) => setForm({ ...form, eventTitle: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="pearl-label" htmlFor="bk-ev-desc">Description</label>
                    <textarea
                      id="bk-ev-desc"
                      rows={2}
                      className="pearl-input"
                      maxLength={800}
                      placeholder="Short teaser shown to attendees…"
                      value={form.eventDescription}
                      onChange={(e) => setForm({ ...form, eventDescription: e.target.value })}
                    />
                  </div>
                  <div className="cbook-row">
                    <div>
                      <label className="pearl-label" htmlFor="bk-ev-fee">Registration Fee (₹, 0–5000)</label>
                      <input
                        id="bk-ev-fee"
                        type="number"
                        min={0}
                        max={5000}
                        step={1}
                        className="pearl-input"
                        required
                        value={form.eventFeeRupees}
                        onChange={(e) => setForm({ ...form, eventFeeRupees: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor="bk-ev-cap">
                        Event Capacity {selectedVenue ? `(max ${selectedVenue.capacity})` : ''}
                      </label>
                      <input
                        id="bk-ev-cap"
                        type="number"
                        min={1}
                        max={selectedVenue ? selectedVenue.capacity : undefined}
                        className="pearl-input"
                        required
                        value={form.eventCapacity}
                        onChange={(e) => setForm({ ...form, eventCapacity: e.target.value })}
                      />
                    </div>
                  </div>
                  <label className="wal-check-label" style={{ display: 'flex', gap: '0.55rem', alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={form.eventIsTeam}
                      onChange={(e) => setForm({ ...form, eventIsTeam: e.target.checked })}
                    />
                    <span>Team event</span>
                  </label>
                  {form.eventIsTeam && (
                    <div>
                      <label className="pearl-label" htmlFor="bk-ev-team-size">Max Team Size (2–20)</label>
                      <input
                        id="bk-ev-team-size"
                        type="number"
                        min={2}
                        max={20}
                        step={1}
                        className="pearl-input"
                        required
                        value={form.eventMaxTeamSize}
                        onChange={(e) => setForm({ ...form, eventMaxTeamSize: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              )}

              <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                {busy ? 'Submitting…' : 'Request a room'}
              </button>
            </form>
          </section>

          <BookingListPanel
            title="My club requests"
            bookings={myBookings}
            defaultTab="all"
            showClub={false}
            showCapacity={false}
            emptyText="No room requests match this filter."
            renderActions={(b) =>
              b.status === 'pending' ? (
                <button
                  type="button"
                  className="pearl-btn pearl-btn-ghost cbook-cancel-btn"
                  onClick={() => handleCancel(b.id)}
                >
                  Cancel request
                </button>
              ) : null
            }
          />
        </div>
      </main>
    </>
  );
}
