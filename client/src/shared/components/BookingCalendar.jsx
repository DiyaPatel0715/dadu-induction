import { useMemo, useState } from 'react';
import { formatCalendarDate, formatTimeIST } from '../utils/time.js';
import './BookingCalendar.css';

const TICKS = [0, 4, 8, 12, 16, 20, 24];

function formatShortDate(iso) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date(iso))
    .split('/')
    .reverse()
    .join('-');
}

function getBarPosition(startsAt, endsAt, dayStr) {
  const dayStart = new Date(`${dayStr}T00:00:00+05:30`).getTime();
  const dayEnd = dayStart + 24 * 3600_000;
  const s = new Date(startsAt).getTime();
  const e = new Date(endsAt).getTime();
  if (e <= dayStart || s >= dayEnd) return null;

  const clampedStart = Math.max(dayStart, s);
  const clampedEnd = Math.min(dayEnd, e);
  const left = ((clampedStart - dayStart) / (24 * 3600_000)) * 100;
  const width = Math.max(3.5, ((clampedEnd - clampedStart) / (24 * 3600_000)) * 100);
  const crossesMidnight = formatShortDate(startsAt) !== formatShortDate(new Date(e - 1).toISOString());
  return { left, width, crossesMidnight };
}

/**
 * Shared availability calendar used by both Club and Admin booking pages.
 * Displays approved & pending slots (including cross-midnight continuations) for any IST date.
 */
export function BookingCalendar({ venues, bookings, date, onDateChange, fest, onSelectBooking }) {
  const [venueFilter, setVenueFilter] = useState('');

  const visibleVenues = useMemo(
    () => (venueFilter ? venues.filter((v) => v.id === venueFilter) : venues),
    [venues, venueFilter]
  );

  const activeBookings = useMemo(
    () => bookings.filter((b) => b.status === 'approved' || b.status === 'pending'),
    [bookings]
  );

  const quickDays = fest
    ? [
        { label: `Day 1`, date: fest.day1_date },
        { label: `Day 2`, date: fest.day2_date },
        { label: `Day 3`, date: fest.day3_date },
      ]
    : [];

  return (
    <section className="pearl-panel bcal-wrap" aria-label="Room availability calendar">
      <div className="bcal-top">
        <div>
          <p className="pearl-kicker">Availability Calendar · IST</p>
          <h2 className="bcal-title">{formatCalendarDate(date)}</h2>
        </div>

        <div className="bcal-controls">
          <div className="bcal-day-pills">
            {quickDays.map((d) => (
              <button
                key={d.date}
                type="button"
                className={`pearl-btn bcal-pill ${date === d.date ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                onClick={() => onDateChange(d.date)}
              >
                {d.label}
              </button>
            ))}
          </div>
          <input
            type="date"
            aria-label="Pick calendar date"
            className="pearl-input bcal-date-input"
            value={date}
            onChange={(e) => e.target.value && onDateChange(e.target.value)}
          />
          <select
            aria-label="Filter calendar room"
            className="pearl-input bcal-venue-select"
            value={venueFilter}
            onChange={(e) => setVenueFilter(e.target.value)}
          >
            <option value="">All bookable rooms</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} (cap {v.capacity})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bcal-legend">
        <span><i className="bcal-swatch sw-approved" /> Approved</span>
        <span><i className="bcal-swatch sw-pending" /> Pending</span>
        <span><i className="bcal-swatch sw-clash" /> Overlaps Approved</span>
      </div>

      <div className="bcal-scroll">
        <div className="bcal-grid">
          <div className="bcal-row bcal-axis">
            <div className="bcal-room-col">Room</div>
            <div className="bcal-track bcal-ticks">
              {TICKS.map((h) => (
                <span key={h} className="bcal-tick" style={{ left: `${(h / 24) * 100}%` }}>
                  {String(h).padStart(2, '0')}:00
                </span>
              ))}
            </div>
          </div>

          {visibleVenues.map((v) => {
            const roomBookings = activeBookings
              .filter((b) => b.venue_id === v.id)
              .map((b) => ({ b, pos: getBarPosition(b.starts_at, b.ends_at, date) }))
              .filter((x) => x.pos !== null);

            return (
              <div key={v.id} className="bcal-row">
                <div className="bcal-room-col">
                  <strong>{v.name}</strong>
                  <span className="bcal-cap">Cap {v.capacity}</span>
                </div>
                <div className="bcal-track">
                  {roomBookings.length === 0 ? (
                    <span className="bcal-free">Open all day</span>
                  ) : (
                    roomBookings.map(({ b, pos }) => {
                      const cls =
                        b.status === 'pending' && b.has_approved_clash
                          ? 'bcal-bar-clash'
                          : b.status === 'pending'
                            ? 'bcal-bar-pending'
                            : 'bcal-bar-approved';
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={`bcal-bar ${cls}`}
                          style={{ left: `${pos.left}%`, width: `${pos.width}%` }}
                          onClick={() => onSelectBooking?.(b)}
                          title={`${b.purpose} (${formatTimeIST(b.starts_at)}–${formatTimeIST(b.ends_at)}) · ${b.status}`}
                        >
                          <span className="bcal-bar-label">
                            {pos.crossesMidnight ? '☾ ' : ''}
                            {b.purpose}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
