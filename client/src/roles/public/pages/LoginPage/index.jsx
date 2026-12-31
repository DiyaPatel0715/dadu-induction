import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { homePathForRole, useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './LoginPage.css';

const DEMO_ACCOUNTS = [
  { label: 'Attendee', email: 'attendee@pearl.demo' },
  { label: 'Club (LSD)', email: 'club@pearl.demo' },
  { label: 'Vendor (Momos)', email: 'vendor@pearl.demo' },
  { label: 'Admin', email: 'admin@pearl.demo' },
];

export function LoginPage() {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    bitsId: '',
    phone: '',
    college: 'BITS Pilani Hyderabad',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { login, signup } = useAuth();
  const navigate = useNavigate();

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await login(form.email, form.password)
          : await signup(form);
      navigate(homePathForRole(user.role));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemo(email) {
    setMode('login');
    setForm((prev) => ({ ...prev, email, password: 'pearl2027' }));
    setError('');
  }

  return (
    <main className="pearl-shell login-wrap">
      <section className="pearl-panel login-card">
        <div className="login-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`pearl-btn ${mode === 'login' ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
            onClick={() => setMode('login')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={`pearl-btn ${mode === 'signup' ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
            onClick={() => setMode('signup')}
          >
            Attendee sign-up
          </button>
        </div>

        <h1 className="login-title">
          {mode === 'login' ? 'Welcome back' : 'Create attendee account'}
        </h1>
        {mode === 'signup' && (
          <p className="login-note">
            Public sign-up creates attendee accounts only. Club, vendor, and admin accounts are provisioned by an admin.
          </p>
        )}

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <form onSubmit={handleSubmit} className="login-form">
          {mode === 'signup' && (
            <>
              <div>
                <label className="pearl-label" htmlFor="name">Full name</label>
                <input
                  id="name"
                  className="pearl-input"
                  required
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                />
              </div>
              <div className="login-row">
                <div>
                  <label className="pearl-label" htmlFor="bitsId">BITS ID (optional)</label>
                  <input
                    id="bitsId"
                    className="pearl-input"
                    placeholder="2025A7PS0001H"
                    value={form.bitsId}
                    onChange={(e) => update('bitsId', e.target.value)}
                  />
                </div>
                <div>
                  <label className="pearl-label" htmlFor="phone">Phone</label>
                  <input
                    id="phone"
                    className="pearl-input"
                    value={form.phone}
                    onChange={(e) => update('phone', e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="pearl-label" htmlFor="college">College</label>
                <input
                  id="college"
                  className="pearl-input"
                  value={form.college}
                  onChange={(e) => update('college', e.target.value)}
                />
              </div>
            </>
          )}

          <div>
            <label className="pearl-label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="pearl-input"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => update('email', e.target.value)}
            />
          </div>
          <div>
            <label className="pearl-label" htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              className="pearl-input"
              required
              minLength={mode === 'signup' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={form.password}
              onChange={(e) => update('password', e.target.value)}
            />
          </div>

          <button type="submit" className="pearl-btn pearl-btn-secondary" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="login-demos">
          <p className="pearl-label">Demo logins (password: <code>pearl2027</code>)</p>
          <div className="login-demo-grid">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                className="pearl-btn pearl-btn-ghost"
                onClick={() => fillDemo(acc.email)}
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
