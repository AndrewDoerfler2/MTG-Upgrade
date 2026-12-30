import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, tableSocketUrl } from "../api/client";
import type { TableSocketMessage, TableSocketCommand, TableState, TableSeat } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Avatar, EmptyState, InlineError, LoadError, Loading, PageHeader } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";
import { errorMessage } from "../lib/format";

type Connection = "connecting" | "live" | "reconnecting" | "offline";

const MAX_RECONNECTS = 5;
const PING_MS = 25_000;

/**
 * Subscribes to /api/tables/:id/ws. The server sends the full state on connect and after every
 * change, so the latest message always replaces the local copy.
 */
function useTableSocket(id: string, onState: (state: TableState) => void) {
  const [connection, setConnection] = useState<Connection>("connecting");
  const [epoch, setEpoch] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  useEffect(() => {
    let closed = false;
    let attempts = 0;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;

    const connect = () => {
      const socket = new WebSocket(tableSocketUrl(id));
      socketRef.current = socket;

      socket.onopen = () => {
        attempts = 0;
        setConnection("live");
        window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" } satisfies TableSocketCommand));
          }
        }, PING_MS);
      };

      socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const message = JSON.parse(event.data) as TableSocketMessage;
          if (message.type === "state") onStateRef.current(message.state);
        } catch {
          // Ignore frames that are not JSON; the next state message corrects the view.
        }
      };

      socket.onclose = () => {
        window.clearInterval(pingTimer);
        if (closed) return;
        attempts += 1;
        if (attempts > MAX_RECONNECTS) {
          setConnection("offline");
          return;
        }
        setConnection("reconnecting");
        retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts, 8000));
      };
    };

    connect();

    return () => {
      closed = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [id, epoch]);

  function send(command: TableSocketCommand): boolean {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(command));
    return true;
  }

  /** Starts a fresh connection cycle after the automatic retries ran out. */
  function retry() {
    setConnection("connecting");
    setEpoch((e) => e + 1);
  }

  return { connection, send, retry };
}

export function TablePage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const initial = useResource((signal) => api.tables.get(id, signal), [id]);
  const [live, setLive] = useState<{ id: string; state: TableState } | null>(null);
  const state = live && live.id === id ? live.state : initial.status === "ready" ? initial.data : null;
  const stateRef = useRef<TableState | null>(state);
  stateRef.current = state;

  const { connection, send, retry } = useTableSocket(id, (next) => setLive({ id, state: next }));
  const { busy, error, run, setError } = useBusyAction();

  if (initial.status === "loading" && !state) return <Loading label="Joining table" />;
  if (initial.status === "error" && !state) {
    return <LoadError error={initial.error} onRetry={initial.reload} what="Table" />;
  }
  if (!state) return <Loading label="Loading table" />;

  const me = user?.id;
  const mySeat = state.seats.find((s) => s.user.id === me);
  const seatedIds = new Set(state.seats.map((s) => s.user.id));
  const openSeats = state.maxSeats - state.seats.length;
  const canJoin = !mySeat && state.status !== "closed" && openSeats > 0;
  const canEdit = !!mySeat && state.status !== "closed" && connection === "live";

  function changeLife(delta: number) {
    const latest = stateRef.current;
    const current = latest?.seats.find((s) => s.user.id === me);
    if (!latest || !current) return;
    const life = current.life + delta;
    const sent = send({ type: "set_life", life });
    if (!sent) {
      setError("Not connected. Your life total was not changed.");
      return;
    }
    setError(null);
    // Optimistic update; the server echoes the authoritative state right after.
    setLive({
      id,
      state: {
        ...latest,
        seats: latest.seats.map((s) => (s.user.id === me ? { ...s, life } : s))
      }
    });
  }

  function onJoin() {
    void run(
      "join",
      async () => {
        await api.tables.join(id);
        initial.reload();
      },
      "Could not join this table."
    );
  }

  function onLeave() {
    if (!window.confirm("Leave this table?")) return;
    void run(
      "leave",
      async () => {
        await api.tables.leave(id);
        navigate("/", { replace: true });
      },
      "Could not leave the table."
    );
  }

  const seatsByNumber = new Map<number, TableSeat>(state.seats.map((s) => [s.seat, s]));
  const slots = Array.from({ length: state.maxSeats }, (_, i) => i + 1);

  return (
    <>
      <PageHeader
        title={state.name}
        lead={
          <>
            <StatusPill status={state.status} /> · {state.seats.length} of {state.maxSeats} seats filled ·{" "}
            <ConnectionText connection={connection} onRetry={retry} />
          </>
        }
        actions={
          <>
            {canJoin ? (
              <button type="button" className="btn btn--primary btn--small" disabled={busy !== null} onClick={onJoin}>
                Join table
              </button>
            ) : null}
            {mySeat ? (
              <button type="button" className="btn btn--danger btn--small" disabled={busy !== null} onClick={onLeave}>
                Leave table
              </button>
            ) : null}
          </>
        }
      />
      <InlineError message={error} />

      <ol className="seat-grid" aria-label="Seats">
        {slots.map((n) => {
          const seat = seatsByNumber.get(n);
          if (!seat) {
            return (
              <li key={n} className="seat seat--empty">
                <span className="seat__number">Seat {n}</span>
                <span className="hint">Open</span>
              </li>
            );
          }
          const isMe = seat.user.id === me;
          return (
            <li key={n} className={`seat${isMe ? " seat--me" : ""}`}>
              <div className="seat__who">
                <Avatar name={seat.user.displayName} src={seat.user.avatarUrl} size="sm" />
                <div>
                  <span className="seat__number">Seat {n}</span>
                  <Link to={`/u/${encodeURIComponent(seat.user.username)}`} className="seat__name">
                    {seat.user.displayName}
                  </Link>
                </div>
              </div>
              <div className="life" aria-live="polite" aria-label={`${seat.user.displayName} life total`}>
                <span className="life__value">{seat.life}</span>
                <span className="life__label">life</span>
              </div>
              {isMe ? (
                <div className="life-controls">
                  <button
                    type="button"
                    className="btn life-btn"
                    onClick={() => changeLife(-1)}
                    disabled={!canEdit}
                    aria-label="Lose 1 life"
                  >
                    −1
                  </button>
                  <button
                    type="button"
                    className="btn life-btn"
                    onClick={() => changeLife(1)}
                    disabled={!canEdit}
                    aria-label="Gain 1 life"
                  >
                    +1
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      {mySeat && state.status !== "closed" ? (
        <InviteFriend tableId={id} seatedIds={seatedIds} onInvited={() => initial.reload()} disabled={openSeats <= 0} />
      ) : null}

      {!mySeat && state.seats.length === 0 ? (
        <EmptyState title="Nobody is seated yet" />
      ) : null}
    </>
  );
}

function StatusPill({ status }: { status: TableState["status"] }) {
  const text = status === "waiting" ? "Waiting" : status === "active" ? "In play" : "Closed";
  return <span className={`pill pill--${status}`}>{text}</span>;
}

function ConnectionText({ connection, onRetry }: { connection: Connection; onRetry: () => void }) {
  if (connection === "live") return <span className="live">Live</span>;
  if (connection === "connecting") return <span>Connecting...</span>;
  if (connection === "reconnecting") return <span>Reconnecting...</span>;
  return (
    <span>
      Connection lost.{" "}
      <button type="button" className="link-button" onClick={onRetry}>
        Reload
      </button>
    </span>
  );
}

function InviteFriend({
  tableId,
  seatedIds,
  onInvited,
  disabled
}: {
  tableId: string;
  seatedIds: Set<string>;
  onInvited: () => void;
  disabled: boolean;
}) {
  const friends = useResource((signal) => api.friends.list(signal), []);
  const selectId = useId();
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const { busy, error, run, setError } = useBusyAction();

  if (friends.status === "loading") return <Loading label="Loading friends" />;
  if (friends.status === "error") return <InlineError message={errorMessage(friends.error)} />;

  const choices = friends.data.friends.filter((f) => !seatedIds.has(f.id));
  const selected = choices.find((f) => f.id === choice);

  async function onInvite() {
    if (!selected) {
      setError("Choose a friend to invite.");
      return;
    }
    setMessage(null);
    await run(
      "invite",
      async () => {
        await api.tables.invite(tableId, selected.username);
        setMessage(`Invited ${selected.displayName}.`);
        setChoice("");
        onInvited();
      },
      "Could not send the invite."
    );
  }

  return (
    <section className="panel" aria-labelledby={`${selectId}-heading`}>
      <h2 id={`${selectId}-heading`} className="section-title">
        Invite a friend
      </h2>
      {choices.length === 0 ? (
        <p className="hint">Everyone you are friends with is already seated, or you have no friends yet.</p>
      ) : (
        <div className="field-row">
          <div className="field grow">
            <label htmlFor={selectId}>Friend</label>
            <select id={selectId} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={disabled}>
              <option value="">Choose a friend</option>
              {choices.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.displayName} (@{f.username})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn--primary align-end" disabled={busy !== null || disabled || !choice} onClick={() => void onInvite()}>
            {busy === "invite" ? "Inviting..." : "Invite"}
          </button>
        </div>
      )}
      {disabled ? <p className="hint">The table is full.</p> : null}
      <InlineError message={error} />
      {message ? <p className="hint" role="status">{message}</p> : null}
    </section>
  );
}
