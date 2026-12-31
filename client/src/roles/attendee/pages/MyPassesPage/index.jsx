import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { ATTENDEE_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { formatDateIST, formatRupees, formatSessionRange } from '../../../../shared/utils/time.js';
import './MyPassesPage.css';

const CACHE_KEY = 'pearl_offline_passes_v1';

export function MyPassesPage() {
  const [passes, setPasses] = useState([]);
  const [qrUrls, setQrUrls] = useState({});
  const [offlineMode, setOfflineMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [payError, setPayError] = useState('');
  const [payBusyId, setPayBusyId] = useState(null);
  const [confirmPayId, setConfirmPayId] = useState(null);

  async function handlePayNow(p) {
    setPayError('');
    setPayBusyId(p.id);
    try {
      await apiFetch('/attendee/wallet/pay-registration', {
        method: 'POST',
        headers: { 'Idempotency-Key': `payreg-${p.id}` },
        body: { registrationId: p.id },
      });
      setPasses((prev) => prev.map((x) => (x.id === p.id ? { ...x, payment_status: 'paid' } : x)));
      setConfirmPayId(null);
    } catch (err) {
      setPayError(err.message);
    } finally {
      setPayBusyId(null);
    }
  }

  useEffect(() => {
    async function buildQrs(list) {
      const map = {};
      for (const p of list) {
        if (p.pass_token) {
          map[p.id] = await QRCode.toDataURL(p.pass_token, {
            margin: 2,
            width: 220,
            color: { dark: '#0B0A26', light: '#FFFFFF' },
          });
        }
      }
      return map;
    }

    apiFetch('/attendee/registrations')
      .then(async (res) => {
        const list = res.registrations || [];
        const qrs = await buildQrs(list);
        setPasses(list);
        setQrUrls(qrs);
        setOfflineMode(false);
        // Save passes + rendered QR data URLs so they open on a weak or offline network!
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ list, qrs, savedAt: new Date().toISOString() }));
        } catch {
          // Ignore storage quota errors gracefully
        }
      })
      .catch(() => {
        try {
          const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
          if (cached?.list) {
            setPasses(cached.list);
            setQrUrls(cached.qrs || {});
            setOfflineMode(true);
          }
        } catch {
          // Ignore corrupted cache
        }
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Passes"
          title="My Event Passes"
          subtitle="Saved on this device so your QR opens even on a weak signal."
          tone="yellow"
        />
        <RoleTabs tabs={ATTENDEE_TABS} label="Attendee sections" />

        {offlineMode && (
          <p className="pearl-success" role="status">
            Showing saved passes from this device while offline.
          </p>
        )}
        {payError && <p className="pearl-error" role="alert">{payError}</p>}

        {loading ? (
          <div className="pearl-panel">Loading your passes…</div>
        ) : passes.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="✦"
              title="No event passes yet"
              body="Register for any event from the schedule and your QR pass will appear here."
            />
          </section>
        ) : (
          <div className="mp-grid">
            {passes.map((p) => (
              <article key={p.id} className="pearl-panel mp-card">
                <div className="mp-badges">
                  <span
                    className={`pearl-chip ${
                      p.status === 'confirmed'
                        ? 'pearl-chip-cyan'
                        : p.status === 'cancelled'
                          ? 'pearl-chip-pink'
                          : 'pearl-chip-yellow'
                    }`}
                  >
                    {p.status}
                  </span>
                  {p.payment_status === 'paid' && (
                    <span className="pearl-chip pearl-chip-cyan">Paid</span>
                  )}
                  {p.payment_status === 'refunded' && (
                    <span className="pearl-chip pearl-chip-violet">Refunded</span>
                  )}
                  {p.payment_status === 'unpaid' && p.status !== 'cancelled' && (
                    <span className="pearl-chip pearl-chip-pink">
                      Unpaid{p.entry_fee_paise ? ` · ${formatRupees(p.entry_fee_paise)}` : ''}
                    </span>
                  )}
                  {p.team_name && (
                    <span className="pearl-chip pearl-chip-violet">{p.team_name}</span>
                  )}
                </div>

                <h2 className="mp-title">{p.event_title}</h2>
                <p className="dash-meta">{p.club_name} · {p.full_name}</p>

                {p.status === 'confirmed' && p.payment_status === 'unpaid' && !offlineMode && (
                  confirmPayId === p.id ? (
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-yellow"
                        disabled={payBusyId === p.id}
                        onClick={() => handlePayNow(p)}
                      >
                        {payBusyId === p.id ? 'Paying…' : `Confirm pay ${formatRupees(p.entry_fee_paise)}`}
                      </button>
                      <button
                        type="button"
                        className="pearl-btn pearl-btn-ghost"
                        onClick={() => setConfirmPayId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-yellow"
                      onClick={() => setConfirmPayId(p.id)}
                    >
                      Pay {formatRupees(p.entry_fee_paise)}
                    </button>
                  )
                )}

                {p.status === 'confirmed' && ['paid', 'not_required'].includes(p.payment_status) && qrUrls[p.id] && (
                  <div className="mp-qr-frame">
                    <img src={qrUrls[p.id]} alt={`QR pass for ${p.event_title}`} className="mp-qr-img" />
                  </div>
                )}

                <ul className="mp-sess-list">
                  {(p.sessions || []).map((s) => {
                    const checked = (p.checked_in_session_ids || []).includes(s.id);
                    return (
                      <li key={s.id} className="mp-sess-row">
                        <span>
                          Day {s.display_day} · {s.venue_name}
                          <br />
                          <small className="pearl-muted">
                            {formatDateIST(s.starts_at)} {formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                          </small>
                        </span>
                        {checked && (
                          <span className="pearl-chip pearl-chip-cyan">Checked in</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
