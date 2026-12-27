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
          Room bookings, live registrations + CSV export, event QR check-ins, and paid-event coupon redemption arrive in Stages 3–5.
        </p>
      </section>
    </main>
  );
}
