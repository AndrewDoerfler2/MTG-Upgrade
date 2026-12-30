import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { errorMessage } from "../lib/format";
import { InlineError, PageHeader } from "../components/ui";

const MAX_SEATS_OPTIONS = [2, 3, 4, 5, 6, 7, 8];

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [maxSeats, setMaxSeats] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Name the table.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const table = await api.tables.create(name.trim(), maxSeats);
      navigate(`/table/${encodeURIComponent(table.id)}`);
    } catch (err) {
      setError(errorMessage(err, "Could not create the table."));
    } finally {
      setBusy(false);
    }
  }

  const profilePath = user ? `/u/${encodeURIComponent(user.username)}` : "/";

  return (
    <>
      <PageHeader
        title={`Welcome${user ? `, ${user.displayName}` : ""}`}
        lead="Start a spell table for a game with friends, or manage your people and decks."
      />
      <div className="grid grid--home">
        <section className="panel" aria-labelledby="new-table-heading">
          <h2 id="new-table-heading" className="section-title">
            Start a spell table
          </h2>
          <form className="stack" onSubmit={onCreate}>
            <div className="field">
              <label htmlFor="table-name">Table name</label>
              <input
                id="table-name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder="Friday commander"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="table-seats">Seats</label>
              <select id="table-seats" value={maxSeats} onChange={(e) => setMaxSeats(Number(e.target.value))}>
                {MAX_SEATS_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n} players
                  </option>
                ))}
              </select>
            </div>
            <InlineError message={error} />
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Creating..." : "Create table"}
            </button>
          </form>
        </section>

        <section className="panel" aria-labelledby="quick-heading">
          <h2 id="quick-heading" className="section-title">
            Jump to
          </h2>
          <ul className="link-list">
            <li>
              <Link to={profilePath}>Your profile and decks</Link>
            </li>
            <li>
              <Link to="/friends">Friends and requests</Link>
            </li>
            <li>
              <Link to="/blocked">Blocked users</Link>
            </li>
            <li>
              <Link to="/scan">Scan a card</Link>
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}
