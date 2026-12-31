import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { HelpRequestsQueue } from '../../../../shared/components/HelpRequestsQueue.jsx';
import { CLUB_TABS, RoleTabs } from '../../../../shared/components/RoleTabs.jsx';
import { HELP_TYPE_LABELS, useHelpRequestsLive } from '../../../../shared/hooks/useHelpRequestsLive.js';
import { formatDateIST, formatTimeIST } from '../../../../shared/utils/time.js';
import './HelpDeskPage.css';

function telHref(phone) {
  return `tel:${(phone || '').replace(/[^+\d]/g, '')}`;
}

export function HelpDeskPage() {
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { sentRequests } = useHelpRequestsLive('/club');

  useEffect(() => {
    apiFetch('/club/help-desk')
      .then((res) => setDepartments(res.departments || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return departments;
    return departments.filter((d) => {
      const base = [d.code, d.full_name, d.g_block_room, d.stuccan_name, d.stuccan_phone];
      const memberFields = (d.contacts || []).flatMap((c) => [c.role, c.name, c.phone]);
      return [...base, ...memberFields]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [departments, search]);

  async function handleCopy(key, phone) {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setError('Could not copy phone number on this device.');
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="G Block"
          title="Department Help Desk"
          subtitle="Rooms and contacts for departments, committees, and councils."
          tone="cyan"
        />
        <RoleTabs tabs={CLUB_TABS} label="Club sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <HelpRequestsQueue apiPrefix="/club" />

        <section className="pearl-panel" aria-label="Requests sent by your club or department">
          <div className="dash-section-head">
            <h2 className="dash-section-title" style={{ margin: 0 }}>Requests Sent by Us</h2>
            <span className="pearl-chip pearl-chip-violet">{sentRequests.length} sent</span>
          </div>
          {sentRequests.length === 0 ? (
            <EmptyState
              title="No requests sent yet"
              body='Tap "I need help" in the top bar to ask another department for support.'
            />
          ) : (
            <div className="dash-scroll">
              <ul className="dash-list">
                {sentRequests.map((r) => (
                  <li key={r.id} className="dash-list-row">
                    <div className="dash-list-top">
                      <strong>
                        To {r.department_code} · {HELP_TYPE_LABELS[r.help_type] || r.help_type}
                      </strong>
                      <span
                        className={`pearl-chip ${
                          r.status === 'done'
                            ? 'pearl-chip-cyan'
                            : r.status === 'accepted'
                              ? 'pearl-chip-violet'
                              : r.status === 'declined'
                                ? 'pearl-chip-yellow'
                                : 'pearl-chip-pink'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="dash-meta">
                      {r.venue_name || 'Campus'}
                      {r.needed_at ? ` · Needed ${formatDateIST(r.needed_at)} ${formatTimeIST(r.needed_at)} IST` : ''}
                      {r.description ? ` — ${r.description}` : ''}
                    </p>
                    {r.status === 'declined' && r.response_note && (
                      <p className="dash-meta" style={{ color: 'var(--yellow)' }}>
                        Decline reason: {r.response_note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="pearl-panel hd-toolbar">
          <div className="hd-search-wrap">
            <label className="sr-only" htmlFor="hd-search">Search departments, rooms, or contacts</label>
            <input
              id="hd-search"
              type="search"
              className="pearl-input"
              placeholder="Search by department, room, role, name, or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="pearl-btn pearl-btn-ghost" onClick={() => setSearch('')}>
                Clear
              </button>
            )}
          </div>
          <span className="pearl-chip pearl-chip-violet">{filtered.length} shown</span>
        </section>

        {loading ? (
          <div className="pearl-panel">Loading help desk…</div>
        ) : filtered.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="?"
              title="No matching departments"
              body="Try searching by code (like DoRA, SUC, CRC, or EC), room number, or name."
            />
          </section>
        ) : (
          <div className="hd-grid">
            {filtered.map((d) => {
              const hasMulti = Array.isArray(d.contacts) && d.contacts.length > 0;
              return (
                <article key={d.id} className={`pearl-panel hd-card ${hasMulti ? 'hd-card-wide' : ''}`}>
                  <div className="hd-badges">
                    <span className="pearl-chip pearl-chip-yellow">
                      {d.g_block_room ? `G Block · ${d.g_block_room}` : 'Room unassigned'}
                    </span>
                    {d.is_shared_room && (
                      <span className="pearl-chip pearl-chip-pink">Shared</span>
                    )}
                    {d.club_id && (
                      <span className="pearl-chip pearl-chip-cyan">Club</span>
                    )}
                  </div>

                  <h2 className="hd-code">{d.code}</h2>
                  {d.full_name && <p className="hd-fullname">{d.full_name}</p>}

                  {hasMulti ? (
                    <div className="hd-multi-wrap">
                      <span className="pearl-label">{d.contact_label || 'Contacts'}</span>
                      <ul className="hd-member-list">
                        {d.contacts.map((c, idx) => {
                          const key = `${d.id}-${idx}`;
                          return (
                            <li key={key} className="hd-member-row">
                              <div className="hd-member-info">
                                {c.role && <span className="hd-member-role">{c.role}</span>}
                                <strong className="hd-name">{c.name || 'TBA'}</strong>
                                <span className="hd-phone">{c.phone || 'No phone listed'}</span>
                              </div>
                              {c.phone && (
                                <div className="hd-member-actions">
                                  <a href={telHref(c.phone)} className="pearl-btn pearl-btn-secondary hd-mini-btn">
                                    Call
                                  </a>
                                  <button
                                    type="button"
                                    className="pearl-btn pearl-btn-ghost hd-mini-btn"
                                    onClick={() => handleCopy(key, c.phone)}
                                  >
                                    {copiedKey === key ? 'Copied!' : 'Copy'}
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : (
                    <>
                      <div className="hd-contact-box">
                        <span className="pearl-label">{d.contact_label || 'StuCCAN Contact'}</span>
                        <strong className="hd-name">{d.stuccan_name || 'Not assigned yet'}</strong>
                        <span className="hd-phone">{d.stuccan_phone || 'No phone listed'}</span>
                      </div>

                      {d.stuccan_phone && (
                        <div className="hd-actions">
                          <a href={telHref(d.stuccan_phone)} className="pearl-btn pearl-btn-secondary hd-btn">
                            Call
                          </a>
                          <button
                            type="button"
                            className="pearl-btn pearl-btn-ghost hd-btn"
                            onClick={() => handleCopy(d.id, d.stuccan_phone)}
                          >
                            {copiedKey === d.id ? 'Copied!' : 'Copy'}
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {d.notes && <p className="dash-meta">{d.notes}</p>}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}
