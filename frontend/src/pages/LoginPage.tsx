import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { usernameError } from "../lib/relationship";
import { errorMessage } from "../lib/format";
import { InlineError } from "../components/ui";

export function LoginPage() {
  const { status, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const devLoginAvailable = import.meta.env.DEV;

  if (status === "authenticated") return <Navigate to={from} replace />;

  async function onDevLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = usernameError(username);
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const user = await api.auth.devLogin(username.trim());
      setUser(user);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Dev login failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login__panel" aria-labelledby="login-heading">
        <p className="eyebrow">Welcome to the table</p>
        <h1 id="login-heading" className="login__title">
          Log in to MTG-Connect
        </h1>
        <p className="page-lead">
          Friends, decks and spell tables in one place. Sign in with the Discord account you play with.
        </p>
        <a className="btn btn--discord btn--block" href={api.auth.discordLoginUrl()}>
          Log in with Discord
        </a>

        {devLoginAvailable ? (
          <form className="dev-login" onSubmit={onDevLogin} aria-labelledby="dev-login-heading">
            <h2 id="dev-login-heading" className="section-title">
              Development login
            </h2>
            <p className="hint">Local only. Creates or signs in a user by username, with no Discord needed.</p>
            <div className="field">
              <label htmlFor="dev-username">Username</label>
              <input
                id="dev-username"
                name="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                aria-describedby="dev-username-hint"
                required
              />
              <span id="dev-username-hint" className="hint">
                3-24 letters, numbers or underscores.
              </span>
            </div>
            <InlineError message={error} />
            <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
              {busy ? "Logging in..." : "Dev log in"}
            </button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
