import { Link } from "react-router";
import type { DeckSummary } from "../api/types";
import { formatDate } from "../lib/format";

const VISIBILITY_TEXT: Record<DeckSummary["visibility"], string> = {
  public: "Public",
  friends: "Friends",
  private: "Private"
};

export function DeckTile({ deck, to }: { deck: DeckSummary; to: string }) {
  return (
    <li className="deck-tile">
      <Link to={to} className="deck-tile__link">
        <div className="deck-tile__art" aria-hidden="true">
          {deck.coverImageUrl ? <img src={deck.coverImageUrl} alt="" loading="lazy" /> : <span>{deck.name.charAt(0)}</span>}
        </div>
        <div className="deck-tile__body">
          <span className="deck-tile__name">{deck.name}</span>
          <span className="deck-tile__meta">
            {deck.format} · {deck.cardCount} cards · {VISIBILITY_TEXT[deck.visibility]}
          </span>
          <span className="deck-tile__meta">Updated {formatDate(deck.updatedAt)}</span>
        </div>
      </Link>
    </li>
  );
}
