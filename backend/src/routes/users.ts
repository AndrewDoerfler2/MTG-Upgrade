import { Router } from "express";
import type { AppContext } from "../context.js";
import type { DeckSummary, UserSummary } from "../contract.js";
import { requireAuth } from "../middleware.js";
import {
  canViewDeck,
  isBlockedEitherWay,
  relationshipOf,
  toSummary,
  toUser,
  userByUsername,
  type UserRowSummary,
} from "../store.js";
import { decksForOwner, toDeckSummary } from "../decks.js";
import { httpErrors } from "../errors.js";

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function usersRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  router.get("/search", requireAuth, (req, res) => {
    const viewer = req.viewerId!;
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 40) : "";
    if (!q) {
      res.json([] satisfies UserSummary[]);
      return;
    }
    const pattern = `%${escapeLike(q.toLowerCase())}%`;
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_url FROM users u
         WHERE (u.username_lower LIKE ? ESCAPE '\\' OR lower(u.display_name) LIKE ? ESCAPE '\\')
           AND u.id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
         ORDER BY u.username_lower
         LIMIT 20`,
      )
      .all(pattern, pattern, viewer, viewer) as UserRowSummary[];
    res.json(rows.map(toSummary));
  });

  // Anonymous viewers may read public profiles; they see only public decks.
  router.get("/:username", (req, res) => {
    const viewer = req.viewerId;
    const target = userByUsername(db, req.params.username);
    if (!target) throw httpErrors.notFound("User not found");
    if (viewer !== undefined && viewer !== target.id && isBlockedEitherWay(db, viewer, target.id)) {
      throw httpErrors.notFound("User not found");
    }
    const decks: DeckSummary[] = decksForOwner(db, target.id)
      .filter((deck) => canViewDeck(db, viewer, { id: target.id, visibility: deck.visibility }))
      .map(toDeckSummary);
    res.json({
      ...toUser(target),
      decks,
      relationship: relationshipOf(db, viewer, target.id),
    });
  });

  return router;
}
