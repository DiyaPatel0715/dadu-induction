import { Link } from 'react-router-dom';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './ClubHomePage.css';

export function ClubHomePage() {
  const { user } = useAuth();
  return (
    <main className="pearl-shell club-home">
      <section className="pearl-panel">
        <p className="club-kicker">Club Organiser Workspace</p>
        <h1>{user.clubName || 'Club Account'}</h1>
        <p className="club-copy">
          Signed in as <strong>{user.name}</strong> ({user.role}).
        </p>
        <p className="club-copy">
          Check room availability and request auditoriums/sub-rooms for your club events.
          Registrations + CSV export, check-ins, and paid-event coupon redemption arrive in Stages 3 &amp; 5.
        </p>
        <Link to="/club/bookings" className="pearl-btn pearl-btn-primary">
          Room Bookings &amp; Calendar
        </Link>
      </section>
    </main>
  );
}
