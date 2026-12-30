import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './AdminHomePage.css';

export function AdminHomePage() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'vendor',
    clubId: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadData() {
    try {
      const [uRes, cRes] = await Promise.all([
        apiFetch('/admin/users'),
        apiFetch('/clubs'),
      ]);
      setUsers(uRes.users);
      setClubs(cRes.clubs);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleCreateUser(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const payload = {
        name: form.name,
        email: form.email,
        password: form.password,
        role: form.role,
        clubId: form.role === 'club' ? form.clubId : null,
      };
      const res = await apiFetch('/admin/users', { method: 'POST', body: payload });
      setSuccess(`Created ${res.user.role} account: ${res.user.email}`);
      setForm({ name: '', email: '', password: '', role: 'vendor', clubId: '' });
      loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="pearl-shell admin-home">
      <section className="pearl-panel">
        <p className="admin-kicker">Admin Workspace</p>
        <h1>{user.name}</h1>
        <p className="admin-copy">
          Create club, vendor, and admin accounts below (public sign-up is restricted to attendees only).
        </p>
        <Link to="/admin/bookings" className="pearl-btn pearl-btn-primary">
          Room Booking Approvals &amp; Calendar
        </Link>
      </section>

      <div className="admin-grid">
        <section className="pearl-panel">
          <h2>Provision Account</h2>
          {error && <p className="pearl-error" role="alert">{error}</p>}
          {success && <p className="pearl-success">{success}</p>}
          <form onSubmit={handleCreateUser} className="admin-form">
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
            <div>
              <label className="pearl-label" htmlFor="adm-pass">Initial Password</label>
              <input
                id="adm-pass"
                type="password"
                minLength={6}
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
                <option value="vendor">vendor</option>
                <option value="club">club</option>
                <option value="admin">admin</option>
                <option value="attendee">attendee</option>
              </select>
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

        <section className="pearl-panel">
          <h2>Accounts ({users.length})</h2>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td><span className="admin-badge">{u.role}</span></td>
                    <td>{u.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
