import type { Duplex } from "node:stream";
import type { IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { httpErrors, ApiError } from "./errors.js";
import { wsMessageSchema } from "./validation.js";
import { resolveSession } from "./sessions.js";
import { loadTableState, seatRow, tableRowById } from "./tables.js";
import { nowIso } from "./store.js";

export const CLOSE_UNAUTHENTICATED = 4401;
export const CLOSE_NOT_SEATED = 4403;
export const CLOSE_TABLE_NOT_FOUND = 4404;
export const CLOSE_NORMAL = 1000;

const WS_PATH = /^\/api\/tables\/([^/]+)\/ws$/;
const HEARTBEAT_MS = 30_000;

interface Client {
  ws: WebSocket;
  userId: string;
  tableId: string;
  alive: boolean;
}

interface HubDeps {
  db: Db;
  config: Config;
}

const STATUS_TEXT: Record<number, string> = {
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
};

/** Keeps live sockets per table and pushes TableState on every change. */
export class TableHub {
  private readonly rooms = new Map<string, Set<Client>>();
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  private readonly heartbeat: NodeJS.Timeout;
  private readonly allowedOrigin: string;

  constructor(private readonly deps: HubDeps) {
    this.allowedOrigin = new URL(deps.config.frontendUrl).origin;
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  /** Handles an HTTP upgrade request. Rejects anything that is not an authorized seated socket. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? "/", "http://localhost");
    const match = WS_PATH.exec(url.pathname);
    if (!match) {
      this.reject(socket, httpErrors.notFound("No such endpoint"));
      return;
    }
    // Cross-site pages must not open authenticated sockets.
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== this.allowedOrigin) {
      this.reject(socket, httpErrors.forbidden("Origin not allowed"));
      return;
    }
    const tableId = match[1]!;
    // The upgrade is accepted first so the client can read the close code from the contract.
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const session = resolveSession(this.deps.db, this.deps.config.sessionSecret, req.headers.cookie);
      if (!session) {
        ws.close(CLOSE_UNAUTHENTICATED, "Sign in required");
        return;
      }
      if (!tableRowById(this.deps.db, tableId)) {
        ws.close(CLOSE_TABLE_NOT_FOUND, "Table not found");
        return;
      }
      if (!seatRow(this.deps.db, tableId, session.userId)) {
        ws.close(CLOSE_NOT_SEATED, "Not seated at this table");
        return;
      }
      this.register(tableId, session.userId, ws);
    });
  }

  /** Pushes the current state to every socket seated at the table. */
  broadcast(tableId: string): void {
    const clients = this.rooms.get(tableId);
    if (!clients || clients.size === 0) return;
    const state = loadTableState(this.deps.db, tableId);
    if (!state) {
      this.closeRoom(tableId, CLOSE_TABLE_NOT_FOUND, "Table not found");
      return;
    }
    const payload = JSON.stringify({ type: "state", state });
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(payload);
    }
  }

  /** Closes a user's sockets for one table, e.g. after they leave. */
  removeUser(tableId: string, userId: string, code: number, reason: string): void {
    const clients = this.rooms.get(tableId);
    if (!clients) return;
    for (const client of clients) {
      if (client.userId === userId) client.ws.close(code, reason);
    }
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const tableId of [...this.rooms.keys()]) this.closeRoom(tableId, CLOSE_NORMAL, "Server shutting down");
    this.wss.close();
  }

  private register(tableId: string, userId: string, ws: WebSocket): void {
    const client: Client = { ws, userId, tableId, alive: true };
    let room = this.rooms.get(tableId);
    if (!room) {
      room = new Set();
      this.rooms.set(tableId, room);
    }
    room.add(client);

    ws.on("pong", () => {
      client.alive = true;
    });
    ws.on("close", () => {
      room?.delete(client);
      if (room && room.size === 0) this.rooms.delete(tableId);
    });
    ws.on("error", () => {
      // Socket errors end the connection through "close"; nothing else to do.
    });
    ws.on("message", (data) => this.onMessage(client, data.toString()));

    const state = loadTableState(this.deps.db, tableId);
    if (!state) {
      ws.close(CLOSE_TABLE_NOT_FOUND, "Table not found");
      return;
    }
    ws.send(JSON.stringify({ type: "state", state }));
  }

  private onMessage(client: Client, raw: string): void {
    const send = (payload: unknown) => {
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(payload));
    };
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      send({ type: "error", error: { code: "invalid_json", message: "Message is not valid JSON" } });
      return;
    }
    const parsed = wsMessageSchema.safeParse(json);
    if (!parsed.success) {
      send({ type: "error", error: { code: "validation_failed", message: "Unknown or invalid message" } });
      return;
    }
    const message = parsed.data;
    if (message.type === "ping") {
      send({ type: "pong" });
      return;
    }
    // set_life: the sender must still hold a seat.
    const { db } = this.deps;
    if (!seatRow(db, client.tableId, client.userId)) {
      client.ws.close(CLOSE_NOT_SEATED, "Not seated at this table");
      return;
    }
    db.transaction(() => {
      db.prepare("UPDATE table_seats SET life = ? WHERE table_id = ? AND user_id = ?").run(
        message.life,
        client.tableId,
        client.userId,
      );
      db.prepare("UPDATE game_tables SET updated_at = ? WHERE id = ?").run(nowIso(), client.tableId);
    })();
    this.broadcast(client.tableId);
  }

  private closeRoom(tableId: string, code: number, reason: string): void {
    const clients = this.rooms.get(tableId);
    if (!clients) return;
    for (const client of clients) client.ws.close(code, reason);
    this.rooms.delete(tableId);
  }

  private beat(): void {
    for (const clients of this.rooms.values()) {
      for (const client of clients) {
        if (!client.alive) {
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        client.ws.ping();
      }
    }
  }

  private reject(socket: Duplex, err: ApiError): void {
    const body = JSON.stringify({ error: { code: err.code, message: err.message } });
    const reason = STATUS_TEXT[err.status] ?? "Error";
    socket.write(
      `HTTP/1.1 ${err.status} ${reason}\r\nConnection: close\r\nContent-Type: application/json\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
    socket.destroy();
  }
}
