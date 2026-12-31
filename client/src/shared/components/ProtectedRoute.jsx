import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';

export function ProtectedRoute({ allowedRoles, allowOffline = false, children }) {
  const { user, offlineSession, loading } = useAuth();

  if (loading) {
    return (
      <div className="pearl-shell">
        <div className="pearl-panel">Checking session…</div>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (offlineSession && !allowOffline) {
    return (
      <div className="pearl-shell">
        <div className="pearl-panel">
          <h1>You&apos;re offline</h1>
          <p className="pearl-muted">
            Reconnect to use this page. Saved event passes can still be viewed while offline.
          </p>
          <Link to="/attendee/passes" className="pearl-btn pearl-btn-yellow">
            Open Saved Passes
          </Link>
        </div>
      </div>
    );
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="pearl-shell">
        <div className="pearl-panel">
          <h1>Access Restricted</h1>
          <p>
            Your role (<strong>{user.role}</strong>) does not have permission to view this page.
          </p>
        </div>
      </div>
    );
  }
  return children;
}
