import { useNavigate } from "react-router";
import { api } from "../api/client";
import type { UserProfile } from "../api/types";
import { findRequestWith, relationshipLabel } from "../lib/relationship";
import { useBusyAction } from "../hooks";
import { InlineError } from "./ui";

type Props = {
  profile: UserProfile;
  onChanged: () => void;
};

/**
 * Relationship buttons for another user's profile. The profile response has no request id,
 * so pending actions look the id up in GET /api/friends first.
 */
export function RelationshipActions({ profile, onChanged }: Props) {
  const navigate = useNavigate();
  const { busy, error, run } = useBusyAction();
  const rel = profile.relationship;
  const name = profile.displayName;

  if (rel === "self") return null;

  async function withRequest(direction: "incoming" | "outgoing", fn: (id: string) => Promise<void>) {
    const { requests } = await api.friends.list();
    const found = findRequestWith(requests, profile.id, direction);
    if (!found) throw new Error("That friend request is no longer pending. Reload the page.");
    await fn(found.id);
  }

  const act = (key: string, fn: () => Promise<void>, failure: string) =>
    run(key, async () => {
      await fn();
      onChanged();
    }, failure);

  function confirmUnfriend() {
    if (!window.confirm(`Remove ${name} from your friends?`)) return;
    void act("unfriend", () => api.friends.unfriend(profile.id), "Could not remove friend.");
  }

  function confirmBlock() {
    if (!window.confirm(`Block ${name}? This also removes any friendship or pending requests.`)) return;
    void run(
      "block",
      async () => {
        await api.blocks.block(profile.username);
        navigate("/blocked");
      },
      "Could not block this user."
    );
  }

  return (
    <div className="relationship">
      <p className="relationship__label">
        <span className={`pill pill--${rel}`}>{relationshipLabel(rel)}</span>
      </p>
      <div className="button-row">
        {rel === "none" ? (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy !== null}
            onClick={() =>
              void act("add", async () => {
                await api.friends.sendRequest(profile.username);
              }, "Could not send the request.")
            }
          >
            {busy === "add" ? "Sending..." : "Add friend"}
          </button>
        ) : null}
        {rel === "pending_incoming" ? (
          <>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy !== null}
              onClick={() =>
                void act(
                  "accept",
                  () => withRequest("incoming", (id) => api.friends.accept(id).then(() => undefined)),
                  "Could not accept the request."
                )
              }
            >
              Accept
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() =>
                void act(
                  "decline",
                  () => withRequest("incoming", (id) => api.friends.deleteRequest(id)),
                  "Could not decline the request."
                )
              }
            >
              Decline
            </button>
          </>
        ) : null}
        {rel === "pending_outgoing" ? (
          <button
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() =>
              void act(
                "cancel",
                () => withRequest("outgoing", (id) => api.friends.deleteRequest(id)),
                "Could not cancel the request."
              )
            }
          >
            Cancel request
          </button>
        ) : null}
        {rel === "friend" ? (
          <button type="button" className="btn" disabled={busy !== null} onClick={confirmUnfriend}>
            Unfriend
          </button>
        ) : null}
        <button type="button" className="btn btn--danger" disabled={busy !== null} onClick={confirmBlock}>
          Block
        </button>
      </div>
      <InlineError message={error ?? undefined} />
    </div>
  );
}
