import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api/client";
import type { User } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { DeckTile } from "../components/DeckTile";
import { RelationshipActions } from "../components/RelationshipActions";
import { Avatar, EmptyState, InlineError, LoadError, Loading } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";

export function ProfilePage() {
  const { username = "" } = useParams();
  const { user: me, setUser } = useAuth();
  const profile = useResource((signal) => api.users.get(username, signal), [username]);

  if (profile.status === "loading") return <Loading label="Loading profile" />;
  if (profile.status === "error") {
    return <LoadError error={profile.error} onRetry={profile.reload} what="Profile" />;
  }

  const data = profile.data;
  const isSelf = data.relationship === "self" || me?.id === data.id;

  return (
    <article className="profile" aria-labelledby="profile-name">
      <header className="profile__header">
        <Avatar name={data.displayName} src={data.avatarUrl} size="lg" />
        <div className="profile__identity">
          <h1 id="profile-name" className="page-title">
            {data.displayName}
          </h1>
          <p className="profile__username">@{data.username}</p>
          <div className="badges">
            {data.discordLinked ? <span className="badge badge--discord">Discord linked</span> : null}
            {isSelf ? <span className="badge">You</span> : null}
          </div>
          <p className="profile__bio">{data.bio || <span className="hint">No bio yet.</span>}</p>
        </div>
        {!isSelf ? (
          <div className="profile__actions">
            <RelationshipActions profile={data} onChanged={profile.reload} />
          </div>
        ) : null}
      </header>

      {isSelf && me ? (
        <SelfSettings
          user={me}
          onSaved={(next) => {
            setUser(next);
            profile.reload();
          }}
        />
      ) : null}

      <section className="profile__decks" aria-labelledby="decks-heading">
        <div className="section-head">
          <h2 id="decks-heading" className="section-title">
            Decks
          </h2>
          {isSelf ? (
            <Link className="btn btn--primary btn--small" to="/decks/new">
              New deck
            </Link>
          ) : null}
        </div>
        {data.decks.length === 0 ? (
          <EmptyState title={isSelf ? "You have no decks yet" : "No decks to show"}>
            {isSelf ? (
              <p>
                <Link to="/decks/new">Build your first deck</Link>.
              </p>
            ) : (
              <p>Decks shared with you will appear here.</p>
            )}
          </EmptyState>
        ) : (
          <ul className="deck-grid">
            {data.decks.map((deck) => (
              <DeckTile key={deck.id} deck={deck} to={`/decks/${encodeURIComponent(deck.id)}`} />
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}

function SelfSettings({ user, onSaved }: { user: User; onSaved: (user: User) => void }) {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const { busy, error, run, setError } = useBusyAction();

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!displayName.trim()) {
      setError("Display name cannot be empty.");
      return;
    }
    await run(
      "save",
      async () => {
        const next = await api.me.update({ displayName: displayName.trim(), bio });
        onSaved(next);
        setEditing(false);
      },
      "Could not save your profile."
    );
  }

  async function onUnlink() {
    await run(
      "unlink",
      async () => {
        await api.me.unlinkDiscord();
        onSaved({ ...user, discordLinked: false });
      },
      "Could not unlink Discord."
    );
  }

  return (
    <section className="panel self-settings" aria-labelledby="self-heading">
      <div className="section-head">
        <h2 id="self-heading" className="section-title">
          Your account
        </h2>
        {!editing ? (
          <button type="button" className="btn btn--small" onClick={() => setEditing(true)}>
            Edit profile
          </button>
        ) : null}
      </div>
      {editing ? (
        <form className="stack" onSubmit={onSave}>
          <div className="field">
            <label htmlFor="display-name">Display name</label>
            <input id="display-name" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="bio">Bio</label>
            <textarea id="bio" rows={3} maxLength={280} value={bio} onChange={(e) => setBio(e.target.value)} aria-describedby="bio-count" />
            <span id="bio-count" className="hint">
              {bio.length}/280
            </span>
          </div>
          <InlineError message={error} />
          <div className="button-row">
            <button type="submit" className="btn btn--primary" disabled={busy !== null}>
              {busy === "save" ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setEditing(false);
                setDisplayName(user.displayName);
                setBio(user.bio);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <p className="hint">Discord: {user.discordLinked ? "linked" : "not linked"}</p>
          <InlineError message={error} />
          <div className="button-row">
            {user.discordLinked ? (
              <button type="button" className="btn" disabled={busy !== null} onClick={() => void onUnlink()}>
                Unlink Discord
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => api.auth.startDiscordLink()}>
                Link Discord
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
