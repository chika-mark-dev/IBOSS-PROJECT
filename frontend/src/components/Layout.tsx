import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

function linkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'side-link active' : 'side-link';
}

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="app-header">
        <h1>IBOSS CBT SYSTEM</h1>
      </header>

      {user ? (
        <div className="console">
          <aside className="sidebar">
            <p className="side-label">Menu</p>
            <nav className="side-nav">
              <NavLink to="/dashboard" className={linkClass}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                Dashboard
              </NavLink>
              <NavLink to="/profile" className={linkClass}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
                </svg>
                Profile
              </NavLink>
            </nav>

            <div className="side-user">
              <div className="side-user-row">
                <div className="avatar">{initials(user.name)}</div>
                <div className="side-user-text">
                  <div className="side-user-name">{user.name}</div>
                  <div className="side-user-role">{user.role}</div>
                </div>
              </div>
              <button className="side-logout" onClick={handleLogout}>
                Log out
              </button>
            </div>
          </aside>

          <main className="content">
            <Outlet />
          </main>
        </div>
      ) : (
        <Outlet />
      )}
    </>
  );
}
