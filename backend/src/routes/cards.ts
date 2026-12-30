import { Router } from "express";
import type { AppContext } from "../context.js";
import { httpErrors } from "../errors.js";
import { requireAuth } from "../middleware.js";
import { ScryfallClient } from "../scryfall.js";
import { cardSearchQuerySchema, isUuid, parse } from "../validation.js";

export function cardsRouter(ctx: AppContext): Router {
  const router = Router();
  const scryfall = new ScryfallClient(ctx.config);

  router.get("/search", async (req, res) => {
    const query = parse(cardSearchQuerySchema, req.query);
    res.json(await scryfall.search(query.q, query.limit));
  });

  // Scanning is a later milestone. The route exists so the contract is stable.
  router.post("/identify", requireAuth, (_req, _res) => {
    throw httpErrors.notImplemented("Card scanning is not available yet");
  });

  router.get("/:scryfallId", async (req, res) => {
    if (!isUuid(req.params.scryfallId)) throw httpErrors.validation("scryfallId: Must be a card id (UUID)");
    const card = await scryfall.byId(req.params.scryfallId);
    if (!card) throw httpErrors.notFound("Card not found");
    res.json(card);
  });

  return router;
}
