import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './AttendeeHomePage.css';

export function AttendeeHomePage() {
  const { user } = useAuth();
  return (
    <main className="pearl-shell role-page">
      <section className="pearl-panel">
        <p className="role-kicker">Attendee Workspace</p>
        <h1>Hi, {user.name}</h1>
        <p className="role-copy">
          Role verified on server: <strong>{user.role}</strong> ({user.email}).
        </p>
        <p className="role-copy">
          Schedule, map, event registrations, My Schedule, passes, and coupon wallet arrive in Stages 2–5.
        </p>
      </section>
    </main>
  );
}
