import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { QrScanner } from '../../../../shared/components/QrScanner.jsx';
import { ADMIN_TABS, CLUB_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatDateIST, formatRupees, formatSessionRange } from '../../../../shared/utils/time.js';
import './ClubEventsPage.css';

function newPayKey() {
  return `door-${crypto.randomUUID()}`;
}

export function ClubEventsPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [sessionId, setSessionId] = useState('');

  // Unified Door scan state: 'pass' (admit paid/free pass) | 'pay' (accept payment QR at door)
  const [scanMode, setScanMode] = useState('pass');
  const [qrToken, setQrToken] = useState('');
  const [registrationId, setRegistrationId] = useState('');
  const [chipQty, setChipQty] = useState(1);
  const payKeyRef = useRef(newPayKey());

  const [busy, setBusy] = useState(false);
  const [feeInput, setFeeInput] = useState('');
  const [feeBusy, setFeeBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      const res = await apiFetch('/club/events');
      const list = res.events || [];
      setEvents(list);
      setSelectedId((prev) => prev || list[0]?.id || '');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const loadDetail = useCallback(async (evId) => {
    if (!evId) return;
    try {
      const res = await apiFetch(`/club/events/${evId}/registrations`);
      setDetail(res);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    loadDetail(selectedId);
    const ev = events.find((e) => e.id === selectedId);
    if (ev?.sessions?.[0]) setSessionId(ev.sessions[0].id);
    setRegistrationId('');
    setChipQty(1);
    setScanMode('pass');
    setError('');
    setSuccess('');
  }, [selectedId, events, loadDetail]);

  // Live updates as registrations, payments, or check-ins arrive (including co-hosted events)
  useEffect(() => {
    const stream = new EventSource('/api/club/events/stream', { withCredentials: true });
    stream.addEventListener('update', () => {
      loadEvents();
      if (selectedId) loadDetail(selectedId);
    });
    return () => stream.close();
  }, [loadEvents, loadDetail, selectedId]);

  const activeEvent = events.find((e) => e.id === selectedId);
  const isPaid = Boolean(activeEvent && activeEvent.wallet_mode !== 'free' && activeEvent.entry_fee_paise > 0);
  const isCasino = activeEvent?.wallet_mode === 'play_coupons_no_cashout';

  async function handleFeeChangeRequest(e) {
    e.preventDefault();
    if (!activeEvent) return;
    setError('');
    setSuccess('');
    setFeeBusy(true);
    try {
      await apiFetch(`/club/events/${activeEvent.id}/fee-change-request`, {
        method: 'POST',
        body: { newFeeRupees: Number(feeInput) },
      });
      setSuccess('Fee change sent to admin for approval.');
      setFeeInput('');
      await loadEvents();
    } catch (err) {
      setError(err.message);
    } finally {
      setFeeBusy(false);
    }
  }
  const unpaidRegs = (detail?.registrations || []).filter((r) => r.payment_status === 'unpaid');
  const effQty = isCasino && !registrationId ? chipQty : 1;
  const duePaise = isPaid ? activeEvent.entry_fee_paise * effQty : 0;

  async function handleDoorScan(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!qrToken.trim()) {
      setError('Scan or paste a QR code first.');
      return;
    }

    setBusy(true);
    try {
      if (scanMode === 'pay' && isPaid) {
        const res = await apiFetch('/club/redeem', {
          method: 'POST',
          headers: { 'Idempotency-Key': payKeyRef.current },
          body: {
            eventId: activeEvent.id,
            registrationId: registrationId || null,
            quantity: effQty,
            qrToken: qrToken.trim(),
          },
        });
        setSuccess(
          `${res.replayed ? 'Already charged' : 'Payment accepted'}: ${formatRupees(res.totalPaise)}${
            res.chipsGranted > 0 ? ` (+${res.chipsGranted} play chips)` : ''
          }${res.paymentStatus === 'paid' ? ' — registration marked Paid.' : ''}`
        );
        setQrToken('');
        setRegistrationId('');
        setChipQty(1);
        payKeyRef.current = newPayKey();
        await Promise.all([loadEvents(), loadDetail(selectedId)]);
      } else {
        if (!sessionId) {
          setError('Pick a session or time slot first.');
          return;
        }
        const res = await apiFetch('/club/checkin', {
          method: 'POST',
          body: { qrToken: qrToken.trim(), sessionId },
        });
        setSuccess(
          `Admitted ${res.attendeeName}${res.teamName ? ` (${res.teamName})` : ''} for Day ${res.day}${
            res.slotLabel ? ` · ${res.slotLabel}` : ''
          }.`
        );
        setQrToken('');
        await Promise.all([loadEvents(), loadDetail(selectedId)]);
      }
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
          kicker="Events"
          title="Registrations & Door scan"
          subtitle="Live sign-ups, CSV exports, entry pass check-in, and door payments."
          tone="pink"
        />
        <RoleTabs
          tabs={user?.role === 'admin' ? ADMIN_TABS : CLUB_TABS}
          label={user?.role === 'admin' ? 'Admin sections' : 'Club sections'}
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success" role="status">{success}</p>}

        {events.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState title="No events yet" body="Your club's own and co-hosted events appear here." />
          </section>
        ) : (
          <>
            <section className="ce-events-grid">
              {events.map((ev) => {
                const isFull = ev.confirmed_count >= ev.capacity;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className={`pearl-panel ce-ev-btn ${selectedId === ev.id ? 'is-active' : ''}`}
                    onClick={() => setSelectedId(ev.id)}
                  >
                    <strong className="ce-ev-title">{ev.title}</strong>
                    <div className="ce-ev-stats">
                      <span className="pearl-chip pearl-chip-cyan">
                        {ev.confirmed_count}/{ev.capacity}
                      </span>
                      {isFull && (
                        <span className="pearl-chip pearl-chip-pink">Closed</span>
                      )}
                      {ev.co_organiser && (
                        <span className="pearl-chip pearl-chip-yellow">
                          {user?.clubId && ev.co_host_club_id === user.clubId
                            ? 'Co-host'
                            : `With ${ev.co_organiser}`}
                        </span>
                      )}
                      <span className="pearl-chip pearl-chip-violet">
                        {ev.checked_in_count} in
                      </span>
                    </div>
                    {ev.is_team_event && (
                      <span className="dash-meta">
                        {ev.teams_count} teams · {ev.total_people_count} people
                      </span>
                    )}
                  </button>
                );
              })}
            </section>

            {activeEvent && (
              <div className="dash-cols">
                <section className="pearl-panel ce-panel">
                  <div className="dash-section-head">
                    <h2 className="dash-section-title">{activeEvent.title} Registrations</h2>
                    <a
                      href={`/api/club/events/${activeEvent.id}/registrations?format=csv`}
                      className="pearl-btn pearl-btn-yellow ce-sm-btn"
                    >
                      Export CSV
                    </a>
                  </div>

                  {/* Per-slot counts when an event has multiple capacity slots (e.g. Neon Party) */}
                  {(activeEvent.sessions || []).some((s) => s.slot_capacity != null) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                      {activeEvent.sessions.map((s) => (
                        <span key={s.id} className="pearl-chip pearl-chip-violet">
                          {s.label || formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}:{' '}
                          {s.confirmed_count || 0}/{s.slot_capacity} ({s.checked_in_count || 0} in)
                        </span>
                      ))}
                    </div>
                  )}

                  {!isCasino && (
                    <form
                      onSubmit={handleFeeChangeRequest}
                      style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center', marginBottom: '0.75rem' }}
                    >
                      <span className="dash-meta">
                        Current fee: <strong>{activeEvent.entry_fee_paise > 0 ? formatRupees(activeEvent.entry_fee_paise) : 'Free registration'}</strong>
                      </span>
                      {activeEvent.pending_fee_paise !== null && activeEvent.pending_fee_paise !== undefined && (
                        <span className="pearl-chip pearl-chip-yellow">
                          Pending approval: {activeEvent.pending_fee_paise > 0 ? formatRupees(activeEvent.pending_fee_paise) : 'Free'}
                        </span>
                      )}
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        step={1}
                        className="pearl-input"
                        style={{ maxWidth: 120, minHeight: 34, padding: '0.25rem 0.55rem' }}
                        placeholder="New ₹"
                        aria-label="New registration fee in rupees"
                        required
                        value={feeInput}
                        onChange={(e) => setFeeInput(e.target.value)}
                      />
                      <button type="submit" className="pearl-btn pearl-btn-ghost ce-sm-btn" disabled={feeBusy}>
                        {feeBusy ? 'Sending…' : 'Request fee change'}
                      </button>
                    </form>
                  )}

                  {!detail || detail.registrations.length === 0 ? (
                    <EmptyState title="No registrations yet" body="New sign-ups will appear here live." />
                  ) : (
                    <div className="ce-scroll-box">
                      <ul className="dash-list">
                        {detail.registrations.map((r) => (
                          <li key={r.id} className="dash-list-row">
                            <div className="dash-list-top">
                              <strong>
                                {r.full_name}
                                {r.team_name ? ` — ${r.team_name}` : ''}
                              </strong>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                {r.slot_label && (
                                  <span className="pearl-chip pearl-chip-violet">{r.slot_label}</span>
                                )}
                                {r.payment_status === 'paid' && (
                                  <span className="pearl-chip pearl-chip-cyan">Paid</span>
                                )}
                                {r.payment_status === 'refunded' && (
                                  <span className="pearl-chip pearl-chip-violet">Refunded</span>
                                )}
                                {r.payment_status === 'unpaid' && (
                                  <span className="pearl-chip pearl-chip-pink">Unpaid</span>
                                )}
                              </div>
                            </div>
                            <p className="dash-meta">
                              {r.bits_id || r.email} · {r.phone} · {r.college}
                            </p>
                            {Array.isArray(r.team_members) && r.team_members.length > 0 && (
                              <p className="dash-meta">Members: {r.team_members.join(', ')}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* Single unified Door scan panel */}
                <form onSubmit={handleDoorScan} className="pearl-panel ce-panel">
                  <div className="dash-section-head">
                    <h2 className="dash-section-title" style={{ margin: 0 }}>Door scan</h2>
                    {isPaid && (
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className={`pearl-btn ce-sm-btn ${scanMode === 'pass' ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                          onClick={() => { setScanMode('pass'); setQrToken(''); setError(''); setSuccess(''); }}
                        >
                          Entry pass
                        </button>
                        <button
                          type="button"
                          className={`pearl-btn ce-sm-btn ${scanMode === 'pay' ? 'pearl-btn-yellow' : 'pearl-btn-ghost'}`}
                          onClick={() => { setScanMode('pay'); setQrToken(''); setError(''); setSuccess(''); }}
                        >
                          Pay at door
                        </button>
                      </div>
                    )}
                  </div>

                  {scanMode === 'pay' && isPaid ? (
                    <>
                      <p className="dash-meta" style={{ margin: 0 }}>
                        Fee: <strong>{formatRupees(duePaise)}</strong>
                        {isCasino ? ' · Play coupons only (no cash-out)' : ' · Fixed entry fee'}
                      </p>
                      {!isCasino && unpaidRegs.length > 0 && (
                        <div>
                          <label className="pearl-label" htmlFor="door-reg">Link unpaid registration (optional)</label>
                          <select
                            id="door-reg"
                            className="pearl-input"
                            value={registrationId}
                            onChange={(e) => setRegistrationId(e.target.value)}
                          >
                            <option value="">Walk-in door payment</option>
                            {unpaidRegs.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.full_name} ({r.bits_id || r.email})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {isCasino && !registrationId && (
                        <div>
                          <label className="pearl-label" htmlFor="door-qty">Chip packs (1–20)</label>
                          <input
                            id="door-qty"
                            type="number"
                            min={1}
                            max={20}
                            className="pearl-input"
                            value={chipQty}
                            onChange={(e) => setChipQty(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                          />
                        </div>
                      )}
                      <QrScanner value={qrToken} onChange={setQrToken} label="Attendee payment QR" />
                      <button type="submit" className="pearl-btn pearl-btn-yellow" disabled={busy}>
                        {busy ? 'Charging…' : `Charge ${formatRupees(duePaise)}`}
                      </button>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="pearl-label" htmlFor="ci-sess">Session / slot</label>
                        <select
                          id="ci-sess"
                          className="pearl-input"
                          value={sessionId}
                          onChange={(e) => setSessionId(e.target.value)}
                        >
                          {(activeEvent.sessions || []).map((s) => (
                            <option key={s.id} value={s.id}>
                              Day {s.display_day} · {formatDateIST(s.starts_at)}{' '}
                              {s.label || formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)} · {s.venue_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <QrScanner value={qrToken} onChange={setQrToken} label="Entry pass QR" />
                      <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busy}>
                        {busy ? 'Checking…' : 'Verify & Admit'}
                      </button>
                    </>
                  )}
                </form>
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}
