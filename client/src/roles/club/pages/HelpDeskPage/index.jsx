import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import './HelpDeskPage.css';

function telHref(phone) {
  return `tel:${(phone || '').replace(/[^+\d]/g, '')}`;
}

export function HelpDeskPage() {
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/club/help-desk')
      .then((res) => setDepartments(res.departments || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return departments;
    return departments.filter((d) =>
      [d.code, d.full_name, d.g_block_room, d.stuccan_name, d.stuccan_phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [departments, search]);

  async function handleCopy(dept) {
    try {
      await navigator.clipboard.writeText(dept.stuccan_phone);
      setCopiedId(dept.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === dept.id ? null : prev)), 2000);
    } catch {
      setError('Could not copy phone number on this device.');
    }
  }

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="G Block Directory"
          title="Department Help Desk"
          subtitle="Whole-fest room assignments and StuCCAN contacts for every department and body."
          tone="cyan"
          actions={
            <Link to="/club" className="pearl-btn pearl-btn-ghost">
              ← Club Dashboard
            </Link>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="pearl-panel hd-toolbar">
          <div className="hd-search-wrap">
            <label className="sr-only" htmlFor="hd-search">Search departments, rooms, or contacts</label>
            <input
              id="hd-search"
              type="search"
              className="pearl-input"
              placeholder="Search by department, room, StuCCAN name, or phone…"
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
              body="Try searching by code (like DoRA or LSD), room number, or name."
            />
          </section>
        ) : (
          <div className="hd-grid">
            {filtered.map((d) => (
              <article key={d.id} className="pearl-panel hd-card">
                <div className="hd-card-top">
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
                </div>

                <h2 className="hd-code">{d.code}</h2>
                {d.full_name && <p className="hd-fullname">{d.full_name}</p>}

                <div className="hd-contact-box">
                  <span className="pearl-label">StuCCAN Contact</span>
                  <strong className="hd-name">{d.stuccan_name || 'Not assigned yet'}</strong>
                  <span className="hd-phone">{d.stuccan_phone || 'No phone listed'}</span>
                </div>

                {d.notes && <p className="dash-meta">{d.notes}</p>}

                {d.stuccan_phone && (
                  <div className="hd-actions">
                    <a href={telHref(d.stuccan_phone)} className="pearl-btn pearl-btn-secondary hd-btn">
                      Call
                    </a>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost hd-btn"
                      onClick={() => handleCopy(d)}
                    >
                      {copiedId === d.id ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
