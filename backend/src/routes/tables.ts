import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { AppContext } from "../context.js";
import { httpErrors, isUniqueViolation } from "../errors.js";
import { requireAuth } from "../middleware.js";
import { CLOSE_NOT_SEATED } from "../realtime.js";
import { nowIso, friendshipBetween, isBlockedEitherWay, userByUsername } from "../store.js";
import { createTableSchema, parse, usernameBodySchema } from "../validation.js";
import {
  DEFAULT_LIFE,
  isInvited,
  loadTableState,
  refreshTableStatus,
  seatRow,
  tableRowById,
} from "../tables.js";
import type { TableState } from "../contract.js";

export function tablesRouter(ctx: AppContext): Router {
  const { db, hub } = ctx;
  const router = Router();
  router.use(requireAuth);

  /** Returns the state for a viewer who is seated or invited, else 404. */
  function visibleState(tableId: string, viewer: string): TableState {
    const row = tableRowById(db, tableId);
    if (!row || (!seatRow(db, tableId, viewer) && !isInvited(db, tableId, viewer))) {
      throw httpErrors.notFound("Table not found");
    }
    return loadTableState(db, tableId)!;
  }

  router.post("/", (req, res) => {
    const viewer = req.viewerId!;
    const body = parse(createTableSchema, req.body ?? {});
    const id = randomUUID();
    const now = nowIso();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO game_tables (id, name, created_by, status, max_seats, created_at, updated_at)
         VALUES (?, ?, ?, 'waiting', ?, ?, ?)`,
      ).run(id, body.name, viewer, body.maxSeats, now, now);
      db.prepare("INSERT INTO table_seats (table_id, user_id, seat, life) VALUES (?, ?, 1, ?)").run(
        id,
        viewer,
        DEFAULT_LIFE,
      );
      refreshTableStatus(db, id);
    })();
    res.status(201).json(loadTableState(db, id));
  });

  router.get("/:id", (req, res) => {
    res.json(visibleState(req.params.id, req.viewerId!));
  });

  router.post("/:id/join", (req, res) => {
    const viewer = req.viewerId!;
    const tableId = req.params.id;
    const row = tableRowById(db, tableId);
    if (!row) throw httpErrors.notFound("Table not found");

    // A block with any seated player hides the table from the joiner.
    const seated = db.prepare("SELECT user_id FROM table_seats WHERE table_id = ?").all(tableId) as {
      user_id: string;
    }[];
    if (seated.some((s) => s.user_id !== viewer && isBlockedEitherWay(db, viewer, s.user_id))) {
      throw httpErrors.notFound("Table not found");
    }

    const join = db.transaction(() => {
      if (seatRow(db, tableId, viewer)) throw httpErrors.conflict("You are already seated at this table");
      if (row.status === "closed") throw httpErrors.conflict("This table is closed");
      if (seated.length >= row.max_seats) throw httpErrors.conflict("This table is full");
      const taken = new Set(
        (db.prepare("SELECT seat FROM table_seats WHERE table_id = ?").all(tableId) as { seat: number }[]).map(
          (s) => s.seat,
        ),
      );
      let seat = 1;
      while (taken.has(seat)) seat++;
      db.prepare("INSERT INTO table_seats (table_id, user_id, seat, life) VALUES (?, ?, ?, ?)").run(
        tableId,
        viewer,
        seat,
        DEFAULT_LIFE,
      );
      refreshTableStatus(db, tableId);
    });
    try {
      join();
    } catch (err) {
      if (isUniqueViolation(err)) throw httpErrors.conflict("That seat was just taken, try again");
      throw err;
    }
    hub.broadcast(tableId);
    res.status(204).end();
  });

  router.post("/:id/invite", (req, res) => {
    const viewer = req.viewerId!;
    const tableId = req.params.id;
    const state = visibleState(tableId, viewer);
    if (!seatRow(db, tableId, viewer)) throw httpErrors.forbidden("Only seated players can invite");
    if (state.status === "closed") throw httpErrors.conflict("This table is closed");

    const { username } = parse(usernameBodySchema, req.body ?? {});
    const target = userByUsername(db, username);
    if (!target || target.id === viewer) throw httpErrors.notFound("User not found");
    if (isBlockedEitherWay(db, viewer, target.id)) throw httpErrors.notFound("User not found");

    const friendship = friendshipBetween(db, viewer, target.id);
    if (!friendship || friendship.status !== "accepted") {
      throw httpErrors.forbidden("You can only invite friends");
    }
    if (seatRow(db, tableId, target.id)) throw httpErrors.conflict("That player is already seated");
    if (isInvited(db, tableId, target.id)) throw httpErrors.conflict("That player is already invited");

    db.prepare("INSERT INTO table_invites (table_id, user_id, invited_by, created_at) VALUES (?, ?, ?, ?)").run(
      tableId,
      target.id,
      viewer,
      nowIso(),
    );
    res.status(204).end();
  });

  router.post("/:id/leave", (req, res) => {
    const viewer = req.viewerId!;
    const tableId = req.params.id;
    if (!seatRow(db, tableId, viewer)) throw httpErrors.notFound("You are not seated at this table");
    db.transaction(() => {
      db.prepare("DELETE FROM table_seats WHERE table_id = ? AND user_id = ?").run(tableId, viewer);
      refreshTableStatus(db, tableId);
    })();
    hub.removeUser(tableId, viewer, CLOSE_NOT_SEATED, "Left the table");
    hub.broadcast(tableId);
    res.status(204).end();
  });

  return router;
}
