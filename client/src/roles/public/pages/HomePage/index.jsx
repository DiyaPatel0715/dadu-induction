import { Link } from 'react-router-dom';
import { homePathForRole, useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './HomePage.css';

export function HomePage() {
  const { user } = useAuth();

  return (
    <main className="pearl-shell home-wrap">
      <section className="pearl-panel home-hero">
        <p className="home-kicker">BITS Pilani Hyderabad · 22–24 Jan 2027</p>
        <h1 className="home-title">PEARL</h1>
        <p className="home-sub">
          Stage 1 foundation is live: PostgreSQL schema, seed data, HttpOnly JWT auth,
          and server-enforced RBAC across attendee, club, vendor, guest, and admin roles.
        </p>
        <div className="home-actions">
          {user ? (
            <Link to={homePathForRole(user.role)} className="pearl-btn pearl-btn-primary">
              Go to {user.role} workspace
            </Link>
          ) : (
            <Link to="/login" className="pearl-btn pearl-btn-primary">
              Sign in / Create attendee account
            </Link>
          )}
          <a
            href="https://www.google.com/maps/search/?api=1&query=BITS+Pilani+Hyderabad+Campus"
            target="_blank"
            rel="noreferrer"
            className="pearl-btn pearl-btn-secondary"
          >
            Campus on Google Maps
          </a>
        </div>
      </section>
    </main>
  );
}
