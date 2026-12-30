import { useState, type FormEvent } from "react";
import { api } from "../api/client";
import { Avatar, EmptyState, ErrorMessage, InlineError, Loading, PageHeader } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";
import { usernameError } from "../lib/relationship";

export function BlockedPage() {
  const blocked = useResource((signal) => api.blocks.list(signal), []);
  const { busy, error, run, setError } = useBusyAction();
  const [username, setUsername] = useState("");

  async function onBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = usernameError(username);
    if (validation) {
      setError(validation);
      return;
    }
    if (!window.confirm(`Block @${username.trim()}? This also removes any friendship or pending requests.`)) return;
    await run(
      "block",
      async () => {
        await api.blocks.block(username.trim());
        setUsername("");
        blocked.reload();
      },
      "Could not block that user."
    );
  }

  function onUnblock(userId: string, displayName: string) {
    void run(
      `unblock:${userId}`,
      async () => {
        await api.blocks.unblock(userId);
        blocked.reload();
      },
      `Could not unblock ${displayName}.`
    );
  }

  return (
    <>
      <PageHeader
        title="Blocked"
        lead="Blocked players cannot see your profile, decks or table invites, and you cannot see theirs. Unblocking does not restore a friendship."
      />
      <section className="panel" aria-labelledby="block-form-heading">
        <h2 id="block-form-heading" className="section-title">
          Block a player
        </h2>
        <form className="field-row" onSubmit={onBlock}>
          <div className="field grow">
            <label htmlFor="block-username">Username</label>
            <input id="block-username" value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
          </div>
          <button type="submit" className="btn btn--danger align-end" disabled={busy !== null}>
            Block
          </button>
        </form>
        <InlineError message={error} />
      </section>

      <section className="panel" aria-labelledby="blocked-list-heading">
        <h2 id="blocked-list-heading" className="section-title">
          Blocked players
        </h2>
        {blocked.status === "loading" ? <Loading label="Loading blocked players" /> : null}
        {blocked.status === "error" ? <ErrorMessage error={blocked.error} onRetry={blocked.reload} /> : null}
        {blocked.status === "ready" && blocked.data.length === 0 ? (
          <EmptyState title="No one is blocked" />
        ) : null}
        {blocked.status === "ready" && blocked.data.length > 0 ? (
          <ul className="person-list">
            {blocked.data.map((user) => (
              <li key={user.id} className="person-row">
                <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
                <div className="person-row__text">
                  <span>{user.displayName}</span>
                  <span className="hint">@{user.username}</span>
                </div>
                <button
                  type="button"
                  className="btn btn--small"
                  disabled={busy !== null}
                  onClick={() => onUnblock(user.id, user.displayName)}
                  aria-label={`Unblock ${user.displayName}`}
                >
                  {busy === `unblock:${user.id}` ? "Unblocking..." : "Unblock"}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
