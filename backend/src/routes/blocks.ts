import { Router } from "express";
import type { AppContext } from "../context.js";
import type { UserSummary } from "../contract.js";
import { httpErrors, isUniqueViolation } from "../errors.js";
import { requireAuth } from "../middleware.js";
import { parse, usernameBodySchema } from "../validation.js";
import { nowIso, toSummary, userByUsername, type UserRowSummary } from "../store.js";

export function blocksRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();
  router.use(requireAuth);

  router.get("/", (req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_url FROM blocks b
         JOIN users u ON u.id = b.blocked_id
         WHERE b.blocker_id = ? ORDER BY u.username_lower`,
      )
      .all(req.viewerId!) as UserRowSummary[];
    res.json(rows.map(toSummary) satisfies UserSummary[]);
  });

  router.post("/", (req, res) => {
    const viewer = req.viewerId!;
    const { username } = parse(usernameBodySchema, req.body ?? {});
    const target = userByUsername(db, username);
    if (!target) throw httpErrors.notFound("User not found");
    if (target.id === viewer) throw httpErrors.validation("You cannot block yourself");

    // One transaction: block, and drop any friendship or pending request both ways,
    // plus table invites in either direction.
    const block = db.transaction(() => {
      db.prepare(
        `DELETE FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
      ).run(viewer, target.id, target.id, viewer);
      db.prepare(
        `DELETE FROM table_invites
         WHERE (invited_by = ? AND user_id = ?) OR (invited_by = ? AND user_id = ?)`,
      ).run(viewer, target.id, target.id, viewer);
      db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(
        viewer,
        target.id,
        nowIso(),
      );
    });
    try {
      block();
    } catch (err) {
      if (isUniqueViolation(err)) throw httpErrors.conflict("You have already blocked this user");
      throw err;
    }
    res.status(201).json(toSummary(target));
  });

  router.delete("/:userId", (req, res) => {
    const result = db
      .prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?")
      .run(req.viewerId!, req.params.userId);
    if (result.changes === 0) throw httpErrors.notFound("Block not found");
    res.status(204).end();
  });

  return router;
}
