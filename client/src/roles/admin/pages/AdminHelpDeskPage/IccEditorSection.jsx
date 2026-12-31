import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import { ICC_STATEMENT } from '../../../../shared/components/NeedHelpButton.jsx';

/** Admin-only editor for the 4 confidential ICC-BPHC contacts shown in the Help panel. */
export function IccEditorSection() {
  const [members, setMembers] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/admin/icc');
      const list = res.members || [];
      setMembers(list);
      const next = {};
      for (const m of list) {
        next[m.id] = {
          fullName: m.full_name,
          email: m.email,
          phone: m.phone,
          isDemo: Boolean(m.is_demo),
        };
      }
      setDrafts(next);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function updateField(id, field, value) {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function save(id) {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      const res = await apiFetch(`/admin/icc/${id}`, {
        method: 'PATCH',
        body: drafts[id],
      });
      setSuccess(`Saved ICC contact: ${res.member.full_name}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="pearl-panel" aria-labelledby="admin-icc-heading">
      <div className="dash-section-head">
        <div>
          <p className="pearl-kicker">Confidential Safety Channel</p>
          <h2 id="admin-icc-heading" className="dash-section-title" style={{ margin: 0 }}>
            Internal Complaints Committee (ICC-BPHC)
          </h2>
        </div>
        <span className="pearl-chip pearl-chip-pink">In immediate danger, call 112</span>
      </div>
      <p className="dash-meta" style={{ margin: '0.4rem 0 0.85rem' }}>
        {ICC_STATEMENT}
      </p>
      {error && <p className="pearl-error" role="alert">{error}</p>}
      {success && <p className="pearl-success">{success}</p>}

      <div style={{ display: 'grid', gap: '0.85rem' }}>
        {members.map((m) => {
          const d = drafts[m.id] || {};
          return (
            <div
              key={m.id}
              style={{
                paddingTop: '0.75rem',
                borderTop: '1px solid rgba(255, 255, 255, 0.14)',
                display: 'grid',
                gap: '0.55rem',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                <strong>Member {m.sort_order}</strong>
                {d.isDemo && <span className="pearl-chip pearl-chip-yellow">Demo contact, not real</span>}
              </div>
              <div className="ahd-room-row">
                <div>
                  <label className="pearl-label" htmlFor={`icc-name-${m.id}`}>Name</label>
                  <input
                    id={`icc-name-${m.id}`}
                    className="pearl-input"
                    value={d.fullName || ''}
                    onChange={(e) => updateField(m.id, 'fullName', e.target.value)}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor={`icc-email-${m.id}`}>Email</label>
                  <input
                    id={`icc-email-${m.id}`}
                    type="email"
                    className="pearl-input"
                    value={d.email || ''}
                    onChange={(e) => updateField(m.id, 'email', e.target.value)}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor={`icc-phone-${m.id}`}>Phone</label>
                  <input
                    id={`icc-phone-${m.id}`}
                    className="pearl-input"
                    value={d.phone || ''}
                    onChange={(e) => updateField(m.id, 'phone', e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(d.isDemo)}
                    onChange={(e) => updateField(m.id, 'isDemo', e.target.checked)}
                  />
                  Mark as &ldquo;Demo contact, not real&rdquo; (links disabled)
                </label>
                <button
                  type="button"
                  className="pearl-btn pearl-btn-secondary ahd-btn"
                  disabled={busyId === m.id}
                  onClick={() => save(m.id)}
                >
                  Save Member {m.sort_order}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
