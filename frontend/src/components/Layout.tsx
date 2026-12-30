import { NavLink, Outlet, useNavigate } from "react-router";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Avatar, InlineError } from "./ui";
import { errorMessage } from "../lib/format";

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function onLogout() {
    setLogoutError(null);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(errorMessage(error, "Could not log out."));
    }
  }

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="app-header__inner">
          <NavLink to="/" className="brand" end>
            <span className="brand__mark" aria-hidden="true">
              ◆
            </span>
            MTG-Connect
          </NavLink>
          <nav className="app-nav" aria-label="Primary">
            <NavLink to="/" end>
              Home
            </NavLink>
            {user ? <NavLink to={`/u/${encodeURIComponent(user.username)}`}>Profile</NavLink> : null}
            <NavLink to="/friends">Friends</NavLink>
            <NavLink to="/blocked">Blocked</NavLink>
            <NavLink to="/scan">Scan</NavLink>
          </nav>
          {user ? (
            <div className="app-user">
              <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
              <span className="app-user__name">{user.displayName}</span>
              <button type="button" className="btn btn--ghost btn--small" onClick={onLogout}>
                Log out
              </button>
            </div>
          ) : null}
        </div>
        <InlineError message={logoutError} />
      </header>
      <main id="main" className="app-main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">MTG-Connect is a fan project. Magic: The Gathering is a trademark of Wizards of the Coast.</footer>
    </div>
  );
}
