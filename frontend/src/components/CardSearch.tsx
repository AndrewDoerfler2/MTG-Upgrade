import { useEffect, useId, useState } from "react";
import { api } from "../api/client";
import type { CardSearchResult, DeckSection } from "../api/types";
import { DECK_SECTIONS } from "../lib/deck";
import { errorMessage } from "../lib/format";
import { useResource } from "../hooks";
import { InlineError, Spinner } from "./ui";

type Props = {
  onAdd: (card: CardSearchResult, section: DeckSection) => void;
};

const MIN_QUERY = 2;
const DEBOUNCE_MS = 300;

/** Scryfall-backed card search. Results come from the backend proxy; images use imageUrl. */
export function CardSearch({ onAdd }: Props) {
  const inputId = useId();
  const sectionId = useId();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<DeckSection>("mainboard");
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(() => setQuery(input.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [input]);

  const search = useResource(
    (signal) => (query.length >= MIN_QUERY ? api.cards.search(query, 12, signal) : Promise.resolve([])),
    [query]
  );

  function add(card: CardSearchResult) {
    onAdd(card, section);
    setAdded(`Added ${card.name} to ${DECK_SECTIONS.find((s) => s.value === section)?.label ?? section}.`);
  }

  return (
    <section className="card-search" aria-labelledby={`${inputId}-heading`}>
      <h2 className="section-title" id={`${inputId}-heading`}>
        Find cards
      </h2>
      <div className="field-row">
        <div className="field grow">
          <label htmlFor={inputId}>Card name</label>
          <input
            id={inputId}
            type="search"
            value={input}
            placeholder="For example, Counterspell"
            autoComplete="off"
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={sectionId}>Add to</label>
          <select id={sectionId} value={section} onChange={(e) => setSection(e.target.value as DeckSection)}>
            {DECK_SECTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="hint" aria-live="polite">
        {query.length > 0 && query.length < MIN_QUERY ? `Type at least ${MIN_QUERY} characters.` : null}
      </p>
      <p className="visually-hidden" aria-live="polite">{added ?? ""}</p>
      {search.status === "loading" && query.length >= MIN_QUERY ? <Spinner label="Searching cards" /> : null}
      {search.status === "error" ? (
        <InlineError message={errorMessage(search.error, "Card search failed.")} />
      ) : null}
      {search.status === "ready" && search.data.length === 0 && query.length >= MIN_QUERY ? (
        <p className="hint">No cards matched “{query}”.</p>
      ) : null}
      {search.status === "ready" && search.data.length > 0 ? (
        <ul className="card-results" aria-label="Card results">
          {search.data.map((card) => (
            <li key={card.scryfallId} className="card-result">
              {card.imageUrl ? (
                <img src={card.imageUrl} alt="" width={48} height={67} loading="lazy" />
              ) : (
                <span className="card-result__noimg" aria-hidden="true" />
              )}
              <div className="card-result__text">
                <span className="card-result__name">{card.name}</span>
                <span className="card-result__type">{card.typeLine ?? ""}</span>
              </div>
              <button
                type="button"
                className="btn btn--small"
                onClick={() => add(card)}
                aria-label={`Add ${card.name} to ${section}`}
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
