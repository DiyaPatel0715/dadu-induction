import { Link, NavLink, useNavigate } from 'react-router-dom';
import { homePathForRole, useAuth } from '../hooks/useAuth.jsx';
import { canUseHelpButton, NeedHelpButton } from './NeedHelpButton.jsx';
import './NavBar.css';

export function NavBar() {
  const { user, offlineSession, logout } = useAuth();
  const navigate = useNavigate();
  const showHelp = canUseHelpButton(user, offlineSession);

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <header className="navbar">
      <div className={`navbar-inner ${showHelp ? 'has-help' : ''}`}>
        <Link to="/" className="navbar-brand" aria-label="PEARL 2027 Home">
          PEARL <span className="navbar-year">2027</span>
        </Link>
        {showHelp && (
          <div className="navbar-primary-actions">
            <NeedHelpButton />
            {user ? (
              <button
                type="button"
                className="pearl-btn pearl-btn-ghost navbar-btn navbar-mobile-auth"
                onClick={handleLogout}
              >
                Out
              </button>
            ) : (
              <Link to="/login" className="pearl-btn pearl-btn-primary navbar-btn navbar-mobile-auth">
                Sign in
              </Link>
            )}
          </div>
        )}
        <nav className="navbar-links" aria-label="Primary navigation">
          <NavLink to="/schedule" className="navbar-item">
            Schedule
          </NavLink>
          <NavLink to="/map" className="navbar-item">
            Map
          </NavLink>
          {user ? (
            <>
              <Link to={homePathForRole(user.role)} className="navbar-role">
                {user.role.toUpperCase()}
              </Link>
              <button
                type="button"
                className="pearl-btn pearl-btn-ghost navbar-btn navbar-desktop-auth"
                onClick={handleLogout}
              >
                Out
              </button>
            </>
          ) : (
            <Link to="/login" className="pearl-btn pearl-btn-primary navbar-btn navbar-desktop-auth">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
