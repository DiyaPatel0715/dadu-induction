import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';

export function ProtectedRoute({ allowedRoles, children }) {
  const { user, loading } = useAuth();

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
