import { Router } from "express";
import type { AppContext } from "../context.js";
import { httpErrors, isUniqueViolation } from "../errors.js";
import { requireAuth } from "../middleware.js";
import { parse, patchMeSchema } from "../validation.js";
import { toUser, userById, userByUsername } from "../store.js";
import { discordSelfRouter } from "./auth.js";

export function meRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();
  router.use(requireAuth);

  router.get("/", (req, res) => {
    const row = userById(db, req.viewerId!);
    if (!row) throw httpErrors.unauthenticated();
    res.json(toUser(row));
  });

  router.patch("/", (req, res) => {
    const viewer = req.viewerId!;
    const body = parse(patchMeSchema, req.body ?? {});
    const current = userById(db, viewer);
    if (!current) throw httpErrors.unauthenticated();

    if (body.username !== undefined && body.username.toLowerCase() !== current.username_lower) {
      if (userByUsername(db, body.username)) throw httpErrors.conflict("That username is taken");
    }

    try {
      db.prepare(
        `UPDATE users SET username = ?, username_lower = ?, display_name = ?, bio = ? WHERE id = ?`,
      ).run(
        body.username ?? current.username,
        (body.username ?? current.username).toLowerCase(),
        body.displayName ?? current.display_name,
        body.bio ?? current.bio,
        viewer,
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw httpErrors.conflict("That username is taken");
      throw err;
    }
    res.json(toUser(userById(db, viewer)!));
  });

  router.use("/discord", discordSelfRouter(ctx));
  return router;
}
