import { describe, expect, it } from "vitest";
import type { DeckCardEntry } from "../api/types";
import {
  addCardToList,
  deckTotals,
  removeAt,
  setQuantity,
  validateDeck
} from "./deck";

const cards: DeckCardEntry[] = [
  { name: "Island", scryfallId: null, quantity: 20, section: "mainboard" },
  { name: "Counterspell", scryfallId: "c1", quantity: 4, section: "mainboard" },
  { name: "Negate", scryfallId: "c2", quantity: 2, section: "sideboard" },
  { name: "Atraxa", scryfallId: "c3", quantity: 1, section: "commander" }
];

describe("deckTotals", () => {
  it("sums quantities overall and per section", () => {
    const totals = deckTotals(cards);
    expect(totals.total).toBe(27);
    expect(totals.bySection).toEqual({ mainboard: 24, sideboard: 2, commander: 1, maybeboard: 0 });
    expect(totals.distinct).toBe(4);
  });

  it("handles an empty deck", () => {
    expect(deckTotals([]).total).toBe(0);
  });
});

describe("deck list edits", () => {
  it("merges a repeated card into the same section", () => {
    const next = addCardToList(cards, { name: "counterspell", scryfallId: "c1" }, "mainboard", 2);
    expect(next).toHaveLength(4);
    expect(next[1]?.quantity).toBe(6);
  });

  it("adds a new row for a new section", () => {
    const next = addCardToList(cards, { name: "Counterspell", scryfallId: "c1" }, "sideboard");
    expect(next).toHaveLength(5);
    expect(next[4]).toEqual({
      name: "Counterspell",
      scryfallId: "c1",
      quantity: 1,
      section: "sideboard"
    });
  });

  it("never drops a quantity below 1", () => {
    expect(setQuantity(cards, 1, 0)[1]?.quantity).toBe(1);
    expect(setQuantity(cards, 1, 3.7)[1]?.quantity).toBe(3);
  });

  it("removes a row by index", () => {
    expect(removeAt(cards, 0).map((c) => c.name)).toEqual(["Counterspell", "Negate", "Atraxa"]);
  });
});

describe("validateDeck", () => {
  it("requires a name and a format", () => {
    expect(validateDeck({ name: " ", format: "" })).toEqual({
      name: "Give the deck a name.",
      format: "Choose a format."
    });
    expect(validateDeck({ name: "Izzet", format: "modern" })).toEqual({});
  });
});
