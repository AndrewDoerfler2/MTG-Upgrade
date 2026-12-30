import type { DeckCardEntry, DeckSection } from "../api/types";

export const DECK_SECTIONS: { value: DeckSection; label: string }[] = [
  { value: "mainboard", label: "Mainboard" },
  { value: "sideboard", label: "Sideboard" },
  { value: "commander", label: "Commander" },
  { value: "maybeboard", label: "Maybeboard" }
];

export const DECK_FORMAT_SUGGESTIONS = [
  "commander",
  "modern",
  "standard",
  "pioneer",
  "legacy",
  "vintage",
  "pauper",
  "casual"
];

export type DeckTotals = {
  /** Sum of quantities across all sections. */
  total: number;
  /** Sum of quantities per section, always containing every section. */
  bySection: Record<DeckSection, number>;
  /** Number of distinct rows (a name in a section counts once). */
  distinct: number;
};

export function deckTotals(cards: DeckCardEntry[]): DeckTotals {
  const bySection: Record<DeckSection, number> = {
    mainboard: 0,
    sideboard: 0,
    commander: 0,
    maybeboard: 0
  };
  let total = 0;
  for (const card of cards) {
    const qty = Number.isFinite(card.quantity) ? Math.max(0, Math.floor(card.quantity)) : 0;
    bySection[card.section] += qty;
    total += qty;
  }
  return { total, bySection, distinct: cards.length };
}

/** Adds a card, merging into an existing row with the same name and section. */
export function addCardToList(
  cards: DeckCardEntry[],
  card: { name: string; scryfallId: string | null },
  section: DeckSection,
  quantity = 1
): DeckCardEntry[] {
  const index = cards.findIndex(
    (c) => c.section === section && c.name.toLowerCase() === card.name.toLowerCase()
  );
  if (index === -1) {
    return [...cards, { name: card.name, scryfallId: card.scryfallId, quantity, section }];
  }
  return cards.map((c, i) => (i === index ? { ...c, quantity: c.quantity + quantity } : c));
}

export function setQuantity(cards: DeckCardEntry[], index: number, quantity: number): DeckCardEntry[] {
  return cards.map((c, i) => (i === index ? { ...c, quantity: Math.max(1, Math.floor(quantity)) } : c));
}

export function removeAt(cards: DeckCardEntry[], index: number): DeckCardEntry[] {
  return cards.filter((_, i) => i !== index);
}

export const VISIBILITY_LABELS: Record<"public" | "friends" | "private", string> = {
  public: "Public: anyone not blocked",
  friends: "Friends only",
  private: "Only me"
};

/** Validates the deck form. Returns a map of field name to message. */
export function validateDeck(input: { name: string; format: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name.trim().length === 0) errors.name = "Give the deck a name.";
  if (input.format.trim().length === 0) errors.format = "Choose a format.";
  return errors;
}
