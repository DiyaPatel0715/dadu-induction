import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import './AdminHelpDeskPage.css';

const EMPTY_NEW = {
  code: '',
  fullName: '',
  clubId: '',
  gBlockRoom: '',
  stuccanName: '',
  stuccanPhone: '',
  notes: '',
};

export function AdminHelpDeskPage() {
  const [departments, setDepartments] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [newDept, setNewDept] = useState(EMPTY_NEW);
  const [search, setSearch] = useState('');
  const [confirmPrompt, setConfirmPrompt] = useState(null); // { mode: 'create' | 'update', id?, payload, message }
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [hdRes, cRes] = await Promise.all([
        apiFetch('/admin/help-desk'),
        apiFetch('/clubs'),
      ]);
      const list = hdRes.departments || [];
      setDepartments(list);
      setClubs(cRes.clubs || []);
      const nextDrafts = {};
      for (const d of list) {
        nextDrafts[d.id] = {
          code: d.code,
          fullName: d.full_name || '',
          clubId: d.club_id || '',
          gBlockRoom: d.g_block_room || '',
          stuccanName: d.stuccan_name || '',
          stuccanPhone: d.stuccan_phone || '',
          notes: d.notes || '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function updateDraft(id, field, value) {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function saveDepartment(id, overridePayload, confirmShared = false) {
    setError('');
    setSuccess('');
    setBusyId(id);
    const payload = { ...(overridePayload || drafts[id]), confirmShared };
    try {
      const res = await apiFetch(`/admin/help-desk/${id}`, {
        method: 'PATCH',
        body: payload,
      });
      setConfirmPrompt(null);
      setSuccess(`Saved ${res.department.code}.`);
      await loadAll();
    } catch (err) {
      if (err.code === 'ROOM_ALREADY_ASSIGNED') {
        setConfirmPrompt({ mode: 'update', id, payload, message: err.message });
      } else {
        setError(err.message);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreate(e, confirmShared = false) {
    if (e) e.preventDefault();
    setError('');
    setSuccess('');
    setBusyId('new');
    const payload = { ...newDept, clubId: newDept.clubId || null, confirmShared };
    try {
      const res = await apiFetch('/admin/help-desk', {
        method: 'POST',
        body: payload,
      });
      setConfirmPrompt(null);
      setNewDept(EMPTY_NEW);
      setSuccess(`Added ${res.department.code} to G Block Help Desk.`);
      await loadAll();
    } catch (err) {
      if (err.code === 'ROOM_ALREADY_ASSIGNED') {
        setConfirmPrompt({ mode: 'create', payload, message: err.message });
      } else {
        setError(err.message);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmShare() {
    if (!confirmPrompt) return;
    if (confirmPrompt.mode === 'create') {
      await handleCreate(null, true);
    } else {
      await saveDepartment(confirmPrompt.id, confirmPrompt.payload, true);
    }
  }

  async function handleDelete(dept) {
    if (!window.confirm(`Remove ${dept.code} from the G Block Help Desk?`)) return;
    setError('');
    setSuccess('');
    setBusyId(dept.id);
    try {
      await apiFetch(`/admin/help-desk/${dept.id}`, { method: 'DELETE' });
      setSuccess(`Removed ${dept.code}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return departments;
    return departments.filter((d) =>
      [d.code, d.full_name, d.g_block_room, d.stuccan_name, d.stuccan_phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [departments, search]);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="G Block Assignments"
          title="Department Help Desk"
          subtitle="Assign whole-fest G Block rooms and keep StuCCAN contact details up to date for all clubs."
          tone="yellow"
          actions={
            <>
              <Link to="/club/help-desk" className="pearl-btn pearl-btn-secondary">
                Preview Club View
              </Link>
              <Link to="/admin" className="pearl-btn pearl-btn-ghost">
                ← Admin Home
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        {/* Shared-room confirmation banner */}
        {confirmPrompt && (
          <section className="pearl-panel ahd-confirm" role="alertdialog" aria-label="Confirm shared room">
            <p className="ahd-confirm-msg">{confirmPrompt.message}</p>
            <div className="ahd-confirm-actions">
              <button
                type="button"
                className="pearl-btn pearl-btn-yellow"
                onClick={handleConfirmShare}
              >
                Confirm sharing
              </button>
              <button
                type="button"
                className="pearl-btn pearl-btn-ghost"
                onClick={() => setConfirmPrompt(null)}
              >
                Cancel
              </button>
            </div>
          </section>
        )}

        {/* Add new department */}
        <section className="pearl-panel">
          <h2 className="dash-section-title">Add department</h2>
          <form onSubmit={(e) => handleCreate(e, false)} className="ahd-new-form">
            <div>
              <label className="pearl-label" htmlFor="new-code">Code</label>
              <input
                id="new-code"
                className="pearl-input"
                required
                placeholder="e.g. DoSM"
                value={newDept.code}
                onChange={(e) => setNewDept({ ...newDept, code: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="new-full">Full name</label>
              <input
                id="new-full"
                className="pearl-input"
                placeholder="Optional description"
                value={newDept.fullName}
                onChange={(e) => setNewDept({ ...newDept, fullName: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="new-room">G Block room</label>
              <input
                id="new-room"
                className="pearl-input"
                placeholder="e.g. G-114"
                value={newDept.gBlockRoom}
                onChange={(e) => setNewDept({ ...newDept, gBlockRoom: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="new-stuccan">StuCCAN name</label>
              <input
                id="new-stuccan"
                className="pearl-input"
                placeholder="Contact name"
                value={newDept.stuccanName}
                onChange={(e) => setNewDept({ ...newDept, stuccanName: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="new-phone">Phone</label>
              <input
                id="new-phone"
                className="pearl-input"
                placeholder="+91 00000 00000"
                value={newDept.stuccanPhone}
                onChange={(e) => setNewDept({ ...newDept, stuccanPhone: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="new-club">Link existing club (optional)</label>
              <select
                id="new-club"
                className="pearl-input"
                value={newDept.clubId}
                onChange={(e) => setNewDept({ ...newDept, clubId: e.target.value })}
              >
                <option value="">None</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="ahd-new-submit">
              <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busyId === 'new'}>
                Add department
              </button>
            </div>
          </form>
        </section>

        {/* Search */}
        <section className="pearl-panel ahd-toolbar">
          <input
            type="search"
            className="pearl-input"
            placeholder="Search departments, rooms, or StuCCAN contacts…"
            aria-label="Search departments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="pearl-chip pearl-chip-violet">{filtered.length} departments</span>
        </section>

        {filtered.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="?"
              title="No departments match"
              body="Clear the search box to view all G Block entries."
            />
          </section>
        ) : (
          <div className="ahd-list">
            {filtered.map((d) => {
              const draft = drafts[d.id] || {};
              return (
                <article key={d.id} className="pearl-panel ahd-card">
                  <div className="ahd-card-head">
                    <div>
                      <h3 className="ahd-code">{d.code}</h3>
                      {d.full_name && <span className="dash-meta">{d.full_name}</span>}
                    </div>
                    <div className="ahd-badges">
                      {d.is_shared_room && <span className="pearl-chip pearl-chip-pink">Shared room</span>}
                      {d.club_name && <span className="pearl-chip pearl-chip-cyan">Linked: {d.club_name}</span>}
                    </div>
                  </div>

                  <div className="ahd-fields">
                    <div>
                      <label className="pearl-label" htmlFor={`room-${d.id}`}>G Block room</label>
                      <input
                        id={`room-${d.id}`}
                        className="pearl-input"
                        placeholder="Unassigned"
                        value={draft.gBlockRoom || ''}
                        onChange={(e) => updateDraft(d.id, 'gBlockRoom', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor={`name-${d.id}`}>StuCCAN name</label>
                      <input
                        id={`name-${d.id}`}
                        className="pearl-input"
                        value={draft.stuccanName || ''}
                        onChange={(e) => updateDraft(d.id, 'stuccanName', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor={`phone-${d.id}`}>Phone</label>
                      <input
                        id={`phone-${d.id}`}
                        className="pearl-input"
                        value={draft.stuccanPhone || ''}
                        onChange={(e) => updateDraft(d.id, 'stuccanPhone', e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="ahd-actions">
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-secondary ahd-btn"
                      disabled={busyId === d.id}
                      onClick={() => saveDepartment(d.id)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-ghost ahd-btn"
                      disabled={busyId === d.id || !d.g_block_room}
                      onClick={() => saveDepartment(d.id, { ...draft, gBlockRoom: '' })}
                    >
                      Clear room
                    </button>
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-primary ahd-btn"
                      disabled={busyId === d.id}
                      onClick={() => handleDelete(d)}
                    >
                      Remove
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}
