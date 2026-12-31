import { useMemo, useState } from 'react';
import { EmptyState } from '../../../../shared/components/DashboardKit.jsx';
import './AccountsSection.css';

const KNOWN_ROLES = [
  ['attendee', 'Attendees'],
  ['club', 'Clubs'],
  ['vendor', 'Vendors'],
  ['admin', 'Admins'],
];

function labelForRole(role) {
  const found = KNOWN_ROLES.find(([k]) => k === role);
  if (found) return found[1];
  return `${role.charAt(0).toUpperCase()}${role.slice(1)}s`;
}

/**
 * Admin accounts directory + "Create an account" form.
 * Supports dynamic role filter tabs with live counts, search by name/email,
 * sortable Name/Role/Email headers, empty state, and 360px stacked cards.
 */
export function AccountsSection({ users, clubs, form, setForm, onCreateUser }) {
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('name'); // 'name' | 'role' | 'email'
  const [sortDir, setSortDir] = useState('asc'); // 'asc' | 'desc'

  // Live role counts including any extra roles present in the database
  const tabs = useMemo(() => {
    const counts = new Map();
    for (const u of users) {
      counts.set(u.role, (counts.get(u.role) || 0) + 1);
    }
    const baseKeys = KNOWN_ROLES.map(([k]) => k);
    const extraKeys = Array.from(counts.keys())
      .filter((k) => !baseKeys.includes(k))
      .sort();

    return [
      { key: 'all', label: 'All', count: users.length },
      ...baseKeys.map((k) => ({ key: k, label: labelForRole(k), count: counts.get(k) || 0 })),
      ...extraKeys.map((k) => ({ key: k, label: labelForRole(k), count: counts.get(k) || 0 })),
    ];
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = String(a[sortKey] || '').toLowerCase();
      const bv = String(b[sortKey] || '').toLowerCase();
      if (av < bv) return -1 * factor;
      if (av > bv) return 1 * factor;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  }, [users, roleFilter, search, sortKey, sortDir]);

  function toggleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function renderArrow(key) {
    if (sortKey !== key) return <span className="acc-sort-arrow is-idle" aria-hidden="true">↕</span>;
    return (
      <span className="acc-sort-arrow" aria-hidden="true">
        {sortDir === 'asc' ? '▲' : '▼'}
      </span>
    );
  }

  function ariaSort(key) {
    if (sortKey !== key) return 'none';
    return sortDir === 'asc' ? 'ascending' : 'descending';
  }

  return (
    <div className="acc-grid">
      {/* Create an account */}
      <section className="pearl-panel">
        <h2 className="dash-section-title">Create an account</h2>
        <p className="dash-meta acc-form-hint">
          Add organisers, stall vendors, or admins. Attendees can sign up directly.
        </p>
        <form onSubmit={onCreateUser} className="acc-form">
          <div>
            <label className="pearl-label" htmlFor="adm-name">Name</label>
            <input
              id="adm-name"
              className="pearl-input"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div>
            <label className="pearl-label" htmlFor="adm-email">Email</label>
            <input
              id="adm-email"
              type="email"
              className="pearl-input"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div className="acc-row">
            <div>
              <label className="pearl-label" htmlFor="adm-pass">Temporary password</label>
              <input
                id="adm-pass"
                type="password"
                minLength={8}
                className="pearl-input"
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
            <div>
              <label className="pearl-label" htmlFor="adm-role">Role</label>
              <select
                id="adm-role"
                className="pearl-input"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="vendor">Vendor</option>
                <option value="club">Club</option>
                <option value="admin">Admin</option>
                <option value="attendee">Attendee</option>
              </select>
            </div>
          </div>
          {form.role === 'club' && (
            <div>
              <label className="pearl-label" htmlFor="adm-club">Assign Club</label>
              <select
                id="adm-club"
                className="pearl-input"
                required
                value={form.clubId}
                onChange={(e) => setForm({ ...form, clubId: e.target.value })}
              >
                <option value="">Select club…</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" className="pearl-btn pearl-btn-primary">Create account</button>
        </form>
      </section>

      {/* Accounts directory with filter tabs, search, sorting & 360px cards */}
      <section className="pearl-panel acc-dir-panel">
        <div className="dash-section-head">
          <h2 className="dash-section-title">Accounts ({users.length})</h2>
          {(roleFilter !== 'all' || search.trim() !== '') && (
            <span className="pearl-chip pearl-chip-cyan">
              Showing {filteredUsers.length}
            </span>
          )}
        </div>

        {/* Role filter tabs with live counts */}
        <div className="acc-tabs" role="tablist" aria-label="Filter accounts by role">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={roleFilter === t.key}
              className={`pearl-btn acc-tab ${roleFilter === t.key ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
              onClick={() => setRoleFilter(t.key)}
            >
              <span>{t.label}</span>
              <span className="acc-tab-count">{t.count}</span>
            </button>
          ))}
        </div>

        {/* Search by name or email */}
        <div className="acc-search-row">
          <label className="sr-only" htmlFor="acc-search">Search accounts by name or email</label>
          <input
            id="acc-search"
            type="search"
            className="pearl-input acc-search"
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="pearl-btn pearl-btn-ghost acc-clear-btn"
              onClick={() => setSearch('')}
            >
              Clear
            </button>
          )}
        </div>

        {/* Mobile sort hint / quick sort bar */}
        <div className="acc-mobile-sort" aria-label="Sort accounts">
          {(['name', 'role', 'email']).map((col) => (
            <button
              key={col}
              type="button"
              className={`pearl-btn acc-sort-pill ${sortKey === col ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
              onClick={() => toggleSort(col)}
            >
              {col.charAt(0).toUpperCase() + col.slice(1)} {renderArrow(col)}
            </button>
          ))}
        </div>

        {filteredUsers.length === 0 ? (
          <EmptyState
            icon="?"
            title="No matching accounts"
            body="Try a different search term or switch the role tab back to All."
          />
        ) : (
          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead>
                <tr>
                  <th aria-sort={ariaSort('name')}>
                    <button type="button" className="acc-sort-btn" onClick={() => toggleSort('name')}>
                      Name {renderArrow('name')}
                    </button>
                  </th>
                  <th aria-sort={ariaSort('role')}>
                    <button type="button" className="acc-sort-btn" onClick={() => toggleSort('role')}>
                      Role {renderArrow('role')}
                    </button>
                  </th>
                  <th aria-sort={ariaSort('email')}>
                    <button type="button" className="acc-sort-btn" onClick={() => toggleSort('email')}>
                      Email {renderArrow('email')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="acc-row-item">
                    <td data-label="Name" className="acc-cell-name">{u.name}</td>
                    <td data-label="Role">
                      <span className="pearl-chip pearl-chip-violet">{u.role}</span>
                    </td>
                    <td data-label="Email" className="acc-cell-email">{u.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
