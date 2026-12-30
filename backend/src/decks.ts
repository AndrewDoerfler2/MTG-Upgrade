import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { Deck, DeckCardEntry, DeckSummary, DeckVisibility, UserSummary } from "./contract.js";
import { nowIso, toSummary, userById } from "./store.js";

export interface DeckRow {
  id: string;
  owner_id: string;
  name: string;
  format: string;
  visibility: DeckVisibility;
  description: string;
  cover_image_url: string | null;
  created_at: string;
  updated_at: string;
  card_count?: number;
}

export interface DeckInput {
  name: string;
  format: string;
  visibility: DeckVisibility;
  description: string;
  cards: DeckCardEntry[];
}

const CARD_COUNT_SQL = "(SELECT COALESCE(SUM(c.quantity), 0) FROM deck_cards c WHERE c.deck_id = d.id)";

export function toDeckSummary(row: DeckRow): DeckSummary {
  return {
    id: row.id,
    name: row.name,
    format: row.format,
    visibility: row.visibility,
    cardCount: row.card_count ?? 0,
    coverImageUrl: row.cover_image_url,
    updatedAt: row.updated_at,
  };
}

/** Lists a user's decks with card counts (no visibility filtering). */
export function decksForOwner(db: Db, ownerId: string): DeckRow[] {
  return db
    .prepare(`SELECT d.*, ${CARD_COUNT_SQL} AS card_count FROM decks d WHERE d.owner_id = ? ORDER BY d.updated_at DESC`)
    .all(ownerId) as DeckRow[];
}

export function deckRowById(db: Db, id: string): DeckRow | undefined {
  return db
    .prepare(`SELECT d.*, ${CARD_COUNT_SQL} AS card_count FROM decks d WHERE d.id = ?`)
    .get(id) as DeckRow | undefined;
}

export function loadDeck(db: Db, row: DeckRow): Deck {
  const owner = userById(db, row.owner_id);
  if (!owner) throw new Error(`deck ${row.id} has no owner row`);
  const cards = db
    .prepare("SELECT name, scryfall_id, quantity, section FROM deck_cards WHERE deck_id = ? ORDER BY position")
    .all(row.id) as { name: string; scryfall_id: string | null; quantity: number; section: DeckCardEntry["section"] }[];
  const owned: UserSummary = toSummary(owner);
  return {
    ...toDeckSummary(row),
    owner: owned,
    description: row.description,
    cards: cards.map((c) => ({ name: c.name, scryfallId: c.scryfall_id, quantity: c.quantity, section: c.section })),
  };
}

/**
 * Picks a cover image from the first commander, else the first mainboard
 * card that resolved to a Scryfall id. The URL is Scryfall's image endpoint.
 */
export function coverImageFor(cards: DeckCardEntry[], scryfallBaseUrl: string): string | null {
  const pick =
    cards.find((c) => c.section === "commander" && c.scryfallId) ??
    cards.find((c) => c.section === "mainboard" && c.scryfallId);
  if (!pick?.scryfallId) return null;
  return `${scryfallBaseUrl}/cards/${pick.scryfallId}?format=image&version=normal`;
}

/** Inserts a deck with its cards, or replaces the contents of an existing one. */
export function writeDeck(db: Db, config: Config, deckId: string, ownerId: string, input: DeckInput, isNew: boolean): void {
  const now = nowIso();
  const cover = coverImageFor(input.cards, config.scryfallBaseUrl);
  const write = db.transaction(() => {
    if (isNew) {
      db.prepare(
        `INSERT INTO decks (id, owner_id, name, format, visibility, description, cover_image_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(deckId, ownerId, input.name, input.format, input.visibility, input.description, cover, now, now);
    } else {
      db.prepare(
        `UPDATE decks SET name = ?, format = ?, visibility = ?, description = ?, cover_image_url = ?, updated_at = ?
         WHERE id = ?`,
      ).run(input.name, input.format, input.visibility, input.description, cover, now, deckId);
      db.prepare("DELETE FROM deck_cards WHERE deck_id = ?").run(deckId);
    }
    const insert = db.prepare(
      `INSERT INTO deck_cards (deck_id, position, name, scryfall_id, quantity, section)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    input.cards.forEach((card, position) => {
      insert.run(deckId, position, card.name, card.scryfallId ?? null, card.quantity, card.section);
    });
  });
  write();
}
