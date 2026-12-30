import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import type { UserSummary } from "../api/types";
import { Avatar, EmptyState, ErrorMessage, InlineError, Loading, PageHeader } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";
import { errorMessage } from "../lib/format";

export function FriendsPage() {
  const friends = useResource((signal) => api.friends.list(signal), []);
  const { busy, error, run } = useBusyAction();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [rowMessages, setRowMessages] = useState<Record<string, string>>({});
  const searchId = useId();

  async function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      setSearchError("Type at least 2 characters to search.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await api.users.search(q));
    } catch (err) {
      setSearchError(errorMessage(err, "Search failed."));
    } finally {
      setSearching(false);
    }
  }

  function sendRequest(user: UserSummary) {
    setRowMessages((m) => ({ ...m, [user.id]: "" }));
    void run(
      `add:${user.id}`,
      async () => {
        await api.friends.sendRequest(user.username);
        setRowMessages((m) => ({ ...m, [user.id]: "Request sent." }));
        friends.reload();
      },
      "Could not send the request."
    );
  }

  function act(key: string, fn: () => Promise<unknown>, failure: string) {
    void run(
      key,
      async () => {
        await fn();
        friends.reload();
      },
      failure
    );
  }

  function unfriend(user: UserSummary) {
    if (!window.confirm(`Remove ${user.displayName} from your friends?`)) return;
    act(`unfriend:${user.id}`, () => api.friends.unfriend(user.id), "Could not remove friend.");
  }

  if (friends.status === "loading") return <Loading label="Loading friends" />;
  if (friends.status === "error") return <ErrorMessage error={friends.error} onRetry={friends.reload} />;

  const { friends: list, requests } = friends.data;
  const incoming = requests.filter((r) => r.direction === "incoming");
  const outgoing = requests.filter((r) => r.direction === "outgoing");

  return (
    <>
      <PageHeader title="Friends" lead="Your friends, incoming requests and the people you have asked." />
      <InlineError message={error} />

      <div className="grid grid--friends">
        <section className="panel" aria-labelledby="add-heading">
          <h2 id="add-heading" className="section-title">
            Add by username
          </h2>
          <form className="field-row" role="search" onSubmit={onSearch}>
            <div className="field grow">
              <label htmlFor={searchId}>Username</label>
              <input
                id={searchId}
                type="search"
                value={query}
                autoComplete="off"
                placeholder="Search players"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn--primary align-end" disabled={searching}>
              {searching ? "Searching..." : "Search"}
            </button>
          </form>
          <InlineError message={searchError} />
          {results !== null && results.length === 0 ? <p className="hint">No players match that search.</p> : null}
          {results && results.length > 0 ? (
            <ul className="person-list" aria-label="Search results">
              {results.map((user) => (
                <li key={user.id} className="person-row">
                  <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
                  <div className="person-row__text">
                    <Link to={`/u/${encodeURIComponent(user.username)}`}>{user.displayName}</Link>
                    <span className="hint">@{user.username}</span>
                    {rowMessages[user.id] ? <span className="hint" aria-live="polite">{rowMessages[user.id]}</span> : null}
                  </div>
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={busy !== null}
                    onClick={() => sendRequest(user)}
                    aria-label={`Send friend request to ${user.displayName}`}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="panel" aria-labelledby="requests-heading">
          <h2 id="requests-heading" className="section-title">
            Requests
          </h2>
          {incoming.length === 0 && outgoing.length === 0 ? (
            <EmptyState title="No pending requests" />
          ) : null}
          {incoming.length > 0 ? (
            <>
              <h3 className="subsection-title">Incoming</h3>
              <ul className="person-list">
                {incoming.map((r) => (
                  <li key={r.id} className="person-row">
                    <Avatar name={r.user.displayName} src={r.user.avatarUrl} size="sm" />
                    <div className="person-row__text">
                      <Link to={`/u/${encodeURIComponent(r.user.username)}`}>{r.user.displayName}</Link>
                      <span className="hint">@{r.user.username}</span>
                    </div>
                    <div className="button-row">
                      <button type="button" className="btn btn--primary btn--small" disabled={busy !== null} onClick={() => act(`accept:${r.id}`, () => api.friends.accept(r.id), "Could not accept the request.")}>
                        Accept
                      </button>
                      <button type="button" className="btn btn--small" disabled={busy !== null} onClick={() => act(`decline:${r.id}`, () => api.friends.deleteRequest(r.id), "Could not decline the request.")}>
                        Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {outgoing.length > 0 ? (
            <>
              <h3 className="subsection-title">Sent</h3>
              <ul className="person-list">
                {outgoing.map((r) => (
                  <li key={r.id} className="person-row">
                    <Avatar name={r.user.displayName} src={r.user.avatarUrl} size="sm" />
                    <div className="person-row__text">
                      <Link to={`/u/${encodeURIComponent(r.user.username)}`}>{r.user.displayName}</Link>
                      <span className="hint">@{r.user.username}</span>
                    </div>
                    <button type="button" className="btn btn--small" disabled={busy !== null} onClick={() => act(`cancel:${r.id}`, () => api.friends.deleteRequest(r.id), "Could not cancel the request.")}>
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      </div>

      <section className="panel" aria-labelledby="friends-heading">
        <h2 id="friends-heading" className="section-title">
          Friends <span className="count">{list.length}</span>
        </h2>
        {list.length === 0 ? (
          <EmptyState title="No friends yet">
            <p>Search by username above to send a request.</p>
          </EmptyState>
        ) : (
          <ul className="person-list">
            {list.map((f) => (
              <li key={f.id} className="person-row">
                <Avatar name={f.displayName} src={f.avatarUrl} size="sm" />
                <div className="person-row__text">
                  <Link to={`/u/${encodeURIComponent(f.username)}`}>{f.displayName}</Link>
                  <span className="hint">@{f.username}</span>
                </div>
                <button type="button" className="btn btn--small" disabled={busy !== null} onClick={() => unfriend(f)}>
                  Unfriend
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
