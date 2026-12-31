import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatConcertRange, formatDateIST, formatRupees, formatSessionRange } from '../../../../shared/utils/time.js';
import './EventDetailPage.css';

export function EventDetailPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isVendor = user?.role === 'vendor';
  const hideRegistration = isAdmin || isVendor;
  const canUsePersonalSchedule = Boolean(user && ['attendee', 'club'].includes(user.role));

  const [event, setEvent] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [avail, setAvail] = useState(null);
  const [savedIds, setSavedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [schedMsg, setSchedMsg] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    bitsId: '',
    email: '',
    phone: '',
    college: 'BITS Pilani Hyderabad',
    teamName: '',
    teamNumber: '',
    members: [''],
  });
  const [busy, setBusy] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [payConfirming, setPayConfirming] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payMsg, setPayMsg] = useState('');
  const [regResult, setRegResult] = useState(null);
  const [passQrUrl, setPassQrUrl] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiFetch(`/events/${slug}`)
      .then(async (res) => {
        setEvent(res.event);
        const sessList = res.sessions || [];
        setSessions(sessList);
        const firstOpen = sessList.find(
          (s) => s.slot_capacity != null && (s.confirmed_count || 0) < s.slot_capacity
        );
        setSelectedSlotId((firstOpen || sessList[0])?.id || '');
        const av = await apiFetch(`/events/${res.event.id}/availability`).catch(() => null);
        setAvail(av);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [slug]);

  // Pre-fill form for signed-in users & load saved sessions (admins/vendors cannot register or save personal schedule)
  useEffect(() => {
    if (!user || hideRegistration) return;
    setForm((prev) => ({
      ...prev,
      fullName: prev.fullName || user.name || '',
      bitsId: prev.bitsId || user.bitsId || '',
      email: prev.email || user.email || '',
      phone: prev.phone || user.phone || '',
      college: user.college || prev.college,
    }));
    if (canUsePersonalSchedule) {
      apiFetch('/attendee/my-schedule')
        .then((res) => setSavedIds(new Set((res.items || []).map((i) => i.session_id))))
        .catch(() => {});
    }
  }, [user, hideRegistration, canUsePersonalSchedule]);

  function updateMember(idx, val) {
    setForm((prev) => {
      const next = [...prev.members];
      next[idx] = val;
      return { ...prev, members: next };
    });
  }

  function addMember() {
    setForm((prev) => ({ ...prev, members: [...prev.members, ''] }));
  }

  function removeMember(idx) {
    setForm((prev) => ({ ...prev, members: prev.members.filter((_, i) => i !== idx) }));
  }

  async function toggleSchedule(sessionId) {
    setSchedMsg('');
    try {
      if (savedIds.has(sessionId)) {
        await apiFetch(`/attendee/my-schedule/${sessionId}`, { method: 'DELETE' });
        setSavedIds((prev) => {
          const next = new Set(prev);
          next.delete(sessionId);
          return next;
        });
        setSchedMsg('Removed from My Schedule.');
      } else {
        const res = await apiFetch(`/attendee/my-schedule/${sessionId}`, { method: 'POST' });
        setSavedIds((prev) => new Set([...prev, sessionId]));
        setSchedMsg(
          res.clashes?.length > 0
            ? 'Saved! Warning: this clashes with another event in My Schedule.'
            : 'Added to My Schedule.'
        );
      }
    } catch (err) {
      setError(err.message);
    }
  }

  const hasSlots = sessions.some((s) => s.slot_capacity != null);
  const activeSlot = hasSlots ? sessions.find((s) => s.id === selectedSlotId) : null;
  const seatsLeft = hasSlots
    ? activeSlot
      ? Math.max(0, activeSlot.slot_capacity - (activeSlot.confirmed_count || 0))
      : 0
    : avail
      ? Math.max(0, avail.capacity - avail.confirmed_count)
      : null;
  const isClosed = seatsLeft === 0;

  async function handleDirectPay() {
    if (!regResult) return;
    setError('');
    setPayMsg('');
    setPayBusy(true);
    try {
      const res = await apiFetch('/attendee/wallet/pay-registration', {
        method: 'POST',
        headers: { 'Idempotency-Key': `payreg-${regResult.id}` },
        body: { registrationId: regResult.id },
      });
      setRegResult((prev) => ({ ...prev, payment_status: 'paid' }));
      setPayConfirming(false);
      setPayMsg(`Paid ${formatRupees(res.totalPaise)} from your wallet.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setPayBusy(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch(`/events/${event.id}/register`, {
        method: 'POST',
        body: {
          sessionId: hasSlots ? selectedSlotId : null,
          fullName: form.fullName,
          bitsId: form.bitsId,
          email: form.email,
          phone: form.phone,
          college: form.college,
          teamName: event.is_team_event ? form.teamName : '',
          teamNumber: event.is_team_event ? form.teamNumber : '',
          teamMembers: event.is_team_event ? form.members.filter((m) => m.trim()) : [],
        },
      });
      setRegResult(res.registration);
      if (res.registration.pass_token) {
        const url = await QRCode.toDataURL(res.registration.pass_token, {
          margin: 2,
          width: 240,
          color: { dark: '#0B0A26', light: '#FFFFFF' },
        });
        setPassQrUrl(url);
      }
      const [evRes, av] = await Promise.all([
        apiFetch(`/events/${slug}`).catch(() => null),
        apiFetch(`/events/${event.id}/availability`).catch(() => null),
      ]);
      if (evRes?.sessions) setSessions(evRes.sessions);
      if (av) setAvail(av);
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
        <Link to="/schedule" className="pearl-btn pearl-btn-ghost ed-back">
          ← Back to Schedule
        </Link>

        {loading ? (
          <div className="pearl-panel">Loading event…</div>
        ) : !event ? (
          <div className="pearl-panel">
            <p className="pearl-error">{error || 'Event not found.'}</p>
          </div>
        ) : (
          <>
            <section className="pearl-panel ed-hero">
              <img
                src={event.poster_url || `/posters/${event.slug}.svg`}
                alt=""
                className="ed-poster"
              />
              <div className="ed-info">
                <div className="ed-badges">
                  {event.is_team_event && (
                    <span className="pearl-chip pearl-chip-violet">
                      Team event{event.max_team_size ? ` · max ${event.max_team_size}` : ''}
                    </span>
                  )}
                  {event.wallet_mode === 'free' && (
                    <span className="pearl-chip pearl-chip-cyan">
                      Free registration
                    </span>
                  )}
                  {event.wallet_mode === 'entry_fee' && (
                    <span className="pearl-chip pearl-chip-cyan">
                      {formatRupees(event.entry_fee_paise)} wallet entry
                    </span>
                  )}
                  {event.wallet_mode === 'play_coupons_no_cashout' && (
                    <span className="pearl-chip pearl-chip-yellow">
                      Play coupons only · no cash-out
                    </span>
                  )}
                  {seatsLeft !== null && (
                    <span className={`pearl-chip ${seatsLeft > 0 ? 'pearl-chip-cyan' : 'pearl-chip-pink'}`}>
                      {seatsLeft > 0 ? `${seatsLeft} spots left` : 'Registrations closed'}
                    </span>
                  )}
                </div>
                <h1 className="ed-title">{event.title}</h1>
                <p className="ed-club">
                  {event.club_name}
                  {event.co_organiser ? ` × ${event.co_organiser}` : ''}
                </p>
                <p className="ed-desc">{event.description}</p>
              </div>
            </section>

            <div className={hideRegistration ? '' : 'dash-cols'}>
              {/* Registration form — hidden for admin and vendor accounts */}
              {!hideRegistration && (
                <section className="pearl-panel ed-card">
                  <h2 className="dash-section-title">Register</h2>
                  {error && <p className="pearl-error" role="alert">{error}</p>}

                  {regResult ? (
                    <div className="ed-done">
                      <span className="pearl-chip pearl-chip-cyan">Confirmed</span>
                      {regResult.payment_status === 'paid' && (
                        <span className="pearl-chip pearl-chip-cyan">Paid</span>
                      )}
                      {regResult.payment_status === 'unpaid' && (
                        <span className="pearl-chip pearl-chip-pink">
                          Unpaid{event.entry_fee_paise ? ` · ${formatRupees(event.entry_fee_paise)}` : ''}
                        </span>
                      )}
                      <h3 className="ed-done-title">You&apos;re in!</h3>
                      {payMsg && <p className="pearl-success">{payMsg}</p>}
                      <p className="dash-meta">
                        {regResult.payment_status === 'unpaid'
                          ? 'Pay now from your wallet so your pass can be scanned at the door.'
                          : 'Show this pass at the venue door to check in.'}
                      </p>
                      {passQrUrl && (
                        <div className="ed-qr-wrap">
                          <img src={passQrUrl} alt="Event entry pass QR code" className="ed-qr-img" />
                        </div>
                      )}
                      {canUsePersonalSchedule && regResult.payment_status === 'unpaid' && (
                        payConfirming ? (
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="pearl-btn pearl-btn-yellow"
                              disabled={payBusy}
                              onClick={handleDirectPay}
                            >
                              {payBusy ? 'Paying…' : `Confirm pay ${formatRupees(event.entry_fee_paise)}`}
                            </button>
                            <button
                              type="button"
                              className="pearl-btn pearl-btn-ghost"
                              onClick={() => setPayConfirming(false)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-yellow"
                            onClick={() => setPayConfirming(true)}
                          >
                            Pay {formatRupees(event.entry_fee_paise)}
                          </button>
                        )
                      )}
                      {canUsePersonalSchedule && (
                        <Link to="/attendee/passes" className="pearl-btn pearl-btn-secondary">
                          View All My Passes
                        </Link>
                      )}
                    </div>
                  ) : (
                  <form onSubmit={handleRegister} className="ed-form">
                    {hasSlots && (
                      <div>
                        <label className="pearl-label" htmlFor="rg-slot">Choose time slot</label>
                        <select
                          id="rg-slot"
                          className="pearl-input"
                          required
                          value={selectedSlotId}
                          onChange={(e) => setSelectedSlotId(e.target.value)}
                        >
                          {sessions.map((s) => {
                            const left = Math.max(0, s.slot_capacity - (s.confirmed_count || 0));
                            return (
                              <option key={s.id} value={s.id} disabled={left === 0}>
                                {formatDateIST(s.starts_at)} · {s.label || formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)} — {left > 0 ? `${left} left` : 'Registrations closed'}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="pearl-label" htmlFor="rg-name">Full name</label>
                      <input
                        id="rg-name"
                        className="pearl-input"
                        required
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      />
                    </div>
                    <div className="ed-row">
                      <div>
                        <label className="pearl-label" htmlFor="rg-bits">BITS ID (BITS students)</label>
                        <input
                          id="rg-bits"
                          className="pearl-input"
                          placeholder="2025A7PS0001H"
                          value={form.bitsId}
                          onChange={(e) => setForm({ ...form, bitsId: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="pearl-label" htmlFor="rg-email">Email</label>
                        <input
                          id="rg-email"
                          type="email"
                          className="pearl-input"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="ed-row">
                      <div>
                        <label className="pearl-label" htmlFor="rg-phone">Phone</label>
                        <input
                          id="rg-phone"
                          className="pearl-input"
                          required
                          minLength={7}
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="pearl-label" htmlFor="rg-college">College</label>
                        <input
                          id="rg-college"
                          className="pearl-input"
                          required
                          value={form.college}
                          onChange={(e) => setForm({ ...form, college: e.target.value })}
                        />
                      </div>
                    </div>

                    {event.is_team_event && (
                      <div className="ed-team-box">
                        <p className="pearl-kicker">Team Details</p>
                        <div className="ed-row">
                          <div>
                            <label className="pearl-label" htmlFor="rg-tname">Team name</label>
                            <input
                              id="rg-tname"
                              className="pearl-input"
                              required
                              value={form.teamName}
                              onChange={(e) => setForm({ ...form, teamName: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="pearl-label" htmlFor="rg-tnum">Team number</label>
                            <input
                              id="rg-tnum"
                              className="pearl-input"
                              placeholder="Optional"
                              value={form.teamNumber}
                              onChange={(e) => setForm({ ...form, teamNumber: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="ed-members">
                          <span className="pearl-label">
                            Members {event.max_team_size ? `(up to ${event.max_team_size})` : ''}
                          </span>
                          {form.members.map((m, idx) => (
                            <div key={idx} className="ed-member-row">
                              <input
                                className="pearl-input"
                                required
                                placeholder={`Member ${idx + 1} name`}
                                value={m}
                                onChange={(e) => updateMember(idx, e.target.value)}
                              />
                              {form.members.length > 1 && (
                                <button
                                  type="button"
                                  className="pearl-btn pearl-btn-ghost ed-del-btn"
                                  onClick={() => removeMember(idx)}
                                  aria-label="Remove member"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                          {(!event.max_team_size || form.members.length < event.max_team_size) && (
                            <button type="button" className="pearl-btn pearl-btn-ghost" onClick={addMember}>
                              + Add member
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy || isClosed}>
                      {busy ? 'Submitting…' : isClosed ? 'Registrations closed' : 'Register'}
                    </button>
                  </form>
                  )}
                </section>
              )}

              {/* Sessions & Venue (personal "+ My Schedule" hidden for admins) */}
              <section className="pearl-panel ed-card">
                <div className="dash-section-head">
                  <h2 className="dash-section-title">Sessions &amp; Venue</h2>
                  {isAdmin && (
                    <Link to="/admin/events" className="pearl-btn pearl-btn-secondary ed-sm-btn">
                      View Registrations
                    </Link>
                  )}
                </div>
                {hideRegistration && error && <p className="pearl-error" role="alert">{error}</p>}
                {schedMsg && <p className="pearl-success">{schedMsg}</p>}
                <ul className="dash-list">
                  {sessions.map((s) => (
                    <li key={s.id} className="dash-list-row ed-sess-row">
                      <div>
                        <div className="ed-badges">
                          <span className="pearl-chip pearl-chip-violet">Day {s.display_day}</span>
                          {s.is_overnight && <span className="pearl-chip pearl-chip-yellow">Overnight</span>}
                        </div>
                        <strong>{s.venue_name}</strong>
                        <p className="dash-meta">
                          {formatDateIST(s.starts_at)} ·{' '}
                          {event.is_concert
                            ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                            : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                        </p>
                      </div>
                      <div className="ed-sess-actions">
                        <Link
                          to={`/map?venue=${event.is_concert ? 'venue-stage' : s.svg_group_id}`}
                          className="pearl-btn pearl-btn-ghost ed-sm-btn"
                        >
                          Map
                        </Link>
                        {canUsePersonalSchedule && (
                          <button
                            type="button"
                            className={`pearl-btn ed-sm-btn ${savedIds.has(s.id) ? 'pearl-btn-secondary' : 'pearl-btn-yellow'}`}
                            onClick={() => toggleSchedule(s.id)}
                          >
                            {savedIds.has(s.id) ? 'Saved ✓' : '+ My Schedule'}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
