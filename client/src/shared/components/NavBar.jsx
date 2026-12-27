import { Link, useNavigate } from 'react-router-dom';
import { homePathForRole, useAuth } from '../hooks/useAuth.jsx';
import './NavBar.css';

export function NavBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="navbar-brand">
          PEARL <span className="navbar-year">2027</span>
        </Link>
        <nav className="navbar-links" aria-label="Primary navigation">
          <Link to="/guest">Guest Info</Link>
          {user ? (
            <>
              <Link to={homePathForRole(user.role)} className="navbar-role">
                {user.role.toUpperCase()}
              </Link>
              <button type="button" className="pearl-btn pearl-btn-ghost navbar-btn" onClick={handleLogout}>
                Sign out
              </button>
            </>
          ) : (
            <Link to="/login" className="pearl-btn pearl-btn-primary navbar-btn">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
