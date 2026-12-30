import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { AppContext } from "../context.js";
import { httpErrors } from "../errors.js";
import { requireAuth } from "../middleware.js";
import type { Request } from "express";
import type { z } from "zod";
import { deckBodySchema, parse } from "../validation.js";
import { canViewDeck } from "../store.js";
import { deckRowById, loadDeck, writeDeck, type DeckInput } from "../decks.js";
import { isUuid } from "../validation.js";

function deckInput(body: z.output<typeof deckBodySchema>): DeckInput {
  return {
    name: body.name,
    format: body.format,
    visibility: body.visibility,
    description: body.description ?? "",
    cards: body.cards.map((c) => ({
      name: c.name,
      scryfallId: c.scryfallId ?? null,
      quantity: c.quantity,
      section: c.section,
    })),
  };
}

export function decksRouter(ctx: AppContext): Router {
  const { db, config } = ctx;
  const router = Router();

  router.post("/", requireAuth, (req, res) => {
    const viewer = req.viewerId!;
    const input = deckInput(parse(deckBodySchema, req.body ?? {}));
    const id = randomUUID();
    writeDeck(db, config, id, viewer, input, true);
    res.status(201).json(loadDeck(db, deckRowById(db, id)!));
  });

  router.get("/:id", (req, res) => {
    const deckId = String(req.params.id);
    const row = isUuid(deckId) ? deckRowById(db, deckId) : undefined;
    if (!row || !canViewDeck(db, req.viewerId, { id: row.owner_id, visibility: row.visibility })) {
      throw httpErrors.notFound("Deck not found");
    }
    res.json(loadDeck(db, row));
  });

  // Replaces a deck. Non-owners who can see the deck get 403; others get 404.
  function ownedDeck(req: Request) {
    const deckId = String(req.params.id);
    const row = isUuid(deckId) ? deckRowById(db, deckId) : undefined;
    if (!row || !canViewDeck(db, req.viewerId, { id: row.owner_id, visibility: row.visibility })) {
      throw httpErrors.notFound("Deck not found");
    }
    if (row.owner_id !== req.viewerId) throw httpErrors.forbidden("Only the owner can change this deck");
    return row;
  }

  router.put("/:id", requireAuth, (req, res) => {
    const row = ownedDeck(req);
    const input = deckInput(parse(deckBodySchema, req.body ?? {}));
    writeDeck(db, config, row.id, row.owner_id, input, false);
    res.json(loadDeck(db, deckRowById(db, row.id)!));
  });

  router.delete("/:id", requireAuth, (req, res) => {
    const row = ownedDeck(req);
    db.prepare("DELETE FROM decks WHERE id = ?").run(row.id);
    res.status(204).end();
  });

  return router;
}
