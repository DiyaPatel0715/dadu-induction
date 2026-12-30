import { Link } from 'react-router-dom';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import './NotFoundPage.css';

export function NotFoundPage() {
  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell notfound-wrap">
        <section className="pearl-panel notfound-card">
          <p className="pearl-kicker">Error 404</p>
          <h1 className="notfound-title">Wrong dancefloor</h1>
          <p className="pearl-muted">
            We couldn&apos;t find that page. Head back to the main screen, schedule, or campus map.
          </p>
          <div className="notfound-actions">
            <Link to="/" className="pearl-btn pearl-btn-primary">Home</Link>
            <Link to="/schedule" className="pearl-btn pearl-btn-secondary">Schedule</Link>
            <Link to="/map" className="pearl-btn pearl-btn-yellow">Map</Link>
          </div>
        </section>
      </main>
    </>
  );
}
