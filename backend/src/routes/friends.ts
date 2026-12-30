import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { AppContext } from "../context.js";
import type { FriendRequest, UserSummary } from "../contract.js";
import { httpErrors } from "../errors.js";
import { RateLimiter, rateLimit } from "../rateLimit.js";
import { requireAuth } from "../middleware.js";
import { parse, usernameBodySchema } from "../validation.js";
import {
  friendshipBetween,
  isBlockedEitherWay,
  nowIso,
  toSummary,
  userById,
  userByUsername,
  type FriendshipRow,
} from "../store.js";
import { isUniqueViolation } from "../errors.js";

function friendsList(db: AppContext["db"], viewer: string): UserSummary[] {
  const rows = db
    .prepare(
      `SELECT u.id AS other_id, u.username, u.display_name, u.avatar_url
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
       ORDER BY u.username_lower`,
    )
    .all(viewer, viewer, viewer) as {
    other_id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  }[];
  return rows.map((r) => toSummary({ id: r.other_id, username: r.username, display_name: r.display_name, avatar_url: r.avatar_url }));
}

function pendingRequests(db: AppContext["db"], viewer: string): FriendRequest[] {
  const rows = db
    .prepare(
      `SELECT f.id, f.requester_id, f.created_at, u.id AS other_id, u.username, u.display_name, u.avatar_url
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE f.status = 'pending' AND (f.requester_id = ? OR f.addressee_id = ?)
       ORDER BY f.created_at DESC`,
    )
    .all(viewer, viewer, viewer) as {
    id: string;
    requester_id: string;
    created_at: string;
    other_id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    direction: r.requester_id === viewer ? "outgoing" : "incoming",
    user: toSummary({ id: r.other_id, username: r.username, display_name: r.display_name, avatar_url: r.avatar_url }),
    createdAt: r.created_at,
  }));
}

/** Loads a friendship row the viewer is part of, or 404. */
function involvedFriendship(db: AppContext["db"], id: string, viewer: string): FriendshipRow {
  const row = db.prepare("SELECT * FROM friendships WHERE id = ?").get(id) as FriendshipRow | undefined;
  if (!row || (row.requester_id !== viewer && row.addressee_id !== viewer)) {
    throw httpErrors.notFound("Friend request not found");
  }
  return row;
}

export function friendsRouter(ctx: AppContext): Router {
  const { db, config } = ctx;
  const router = Router();
  const limiter = new RateLimiter(config.rateLimit.friendRequestsPerMinute, 60_000);
  router.use(requireAuth);

  router.get("/", (req, res) => {
    const viewer = req.viewerId!;
    res.json({ friends: friendsList(db, viewer), requests: pendingRequests(db, viewer) });
  });

  router.post(
    "/requests",
    rateLimit(limiter, (req) => `user:${req.viewerId ?? req.ip}`),
    (req, res) => {
      const viewer = req.viewerId!;
      const { username } = parse(usernameBodySchema, req.body ?? {});
      const target = userByUsername(db, username);
      if (!target) throw httpErrors.notFound("User not found");
      if (target.id === viewer) throw httpErrors.validation("You cannot send a friend request to yourself");
      if (isBlockedEitherWay(db, viewer, target.id)) {
        throw httpErrors.forbidden("You cannot send a friend request to this user");
      }
      if (friendshipBetween(db, viewer, target.id)) {
        throw httpErrors.conflict("You are already friends or have a pending request");
      }
      const id = randomUUID();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', ?, ?)`,
        ).run(id, viewer, target.id, now, now);
      } catch (err) {
        if (isUniqueViolation(err)) throw httpErrors.conflict("You are already friends or have a pending request");
        throw err;
      }
      const request: FriendRequest = {
        id,
        direction: "outgoing",
        user: toSummary(target),
        createdAt: now,
      };
      res.status(201).json(request);
    },
  );

  router.post("/requests/:id/accept", (req, res) => {
    const viewer = req.viewerId!;
    const row = involvedFriendship(db, req.params.id, viewer);
    if (row.requester_id === viewer) throw httpErrors.forbidden("Only the recipient can accept this request");
    if (row.status !== "pending") throw httpErrors.conflict("This request was already accepted");
    db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(nowIso(), row.id);
    const requester = userById(db, row.requester_id);
    if (!requester) throw httpErrors.notFound("User not found");
    res.json(toSummary(requester));
  });

  // Cancel (sender) or decline (recipient) a pending request.
  router.delete("/requests/:id", (req, res) => {
    const viewer = req.viewerId!;
    const row = involvedFriendship(db, req.params.id, viewer);
    if (row.status !== "pending") throw httpErrors.notFound("Friend request not found");
    db.prepare("DELETE FROM friendships WHERE id = ?").run(row.id);
    res.status(204).end();
  });

  router.delete("/:userId", (req, res) => {
    const viewer = req.viewerId!;
    const result = db
      .prepare(
        `DELETE FROM friendships WHERE status = 'accepted'
         AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`,
      )
      .run(viewer, req.params.userId, req.params.userId, viewer);
    if (result.changes === 0) throw httpErrors.notFound("Friendship not found");
    res.status(204).end();
  });

  return router;
}
