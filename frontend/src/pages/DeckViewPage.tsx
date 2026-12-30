import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client";
import type { CardDetail, DeckCardEntry, DeckSection } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { MtgCard } from "../components/MtgCard";
import { InlineError, LoadError, Loading, PageHeader } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";
import { DECK_SECTIONS, VISIBILITY_LABELS, deckTotals } from "../lib/deck";
import { formatDate } from "../lib/format";

export function DeckViewPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const deck = useResource((signal) => api.decks.get(id, signal), [id]);
  const { busy, error, run } = useBusyAction();
  const [preview, setPreview] = useState<CardDetail | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  if (deck.status === "loading") return <Loading label="Loading deck" />;
  if (deck.status === "error") return <LoadError error={deck.error} onRetry={deck.reload} what="Deck" />;

  const d = deck.data;
  const isOwner = user?.id === d.owner.id;
  const totals = deckTotals(d.cards);

  async function showPreview(card: DeckCardEntry) {
    if (!card.scryfallId) {
      setPreviewError(`${card.name} has not been matched to a printing yet.`);
      return;
    }
    setPreviewError(null);
    try {
      setPreview(await api.cards.get(card.scryfallId));
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Could not load the card.");
    }
  }

  function onDelete() {
    if (!window.confirm(`Delete "${d.name}"? This cannot be undone.`)) return;
    void run(
      "delete",
      async () => {
        await api.decks.remove(d.id);
        navigate(`/u/${encodeURIComponent(d.owner.username)}`, { replace: true });
      },
      "Could not delete the deck."
    );
  }

  const grouped = DECK_SECTIONS.map((section) => ({
    ...section,
    cards: d.cards.filter((c) => c.section === section.value)
  })).filter((g) => g.cards.length > 0);

  return (
    <>
      <PageHeader
        title={d.name}
        lead={
          <>
            {d.format} · {VISIBILITY_LABELS[d.visibility]} · by{" "}
            <Link to={`/u/${encodeURIComponent(d.owner.username)}`}>{d.owner.displayName}</Link> · updated{" "}
            {formatDate(d.updatedAt)}
          </>
        }
        actions={
          isOwner ? (
            <>
              <Link className="btn btn--primary btn--small" to={`/decks/${encodeURIComponent(d.id)}/edit`}>
                Edit deck
              </Link>
              <button type="button" className="btn btn--danger btn--small" disabled={busy !== null} onClick={onDelete}>
                Delete
              </button>
            </>
          ) : null
        }
      />
      <InlineError message={error} />

      <div className="deck-layout">
        <section className="panel" aria-labelledby="list-heading">
          <div className="section-head">
            <h2 id="list-heading" className="section-title">
              Card list
            </h2>
            <p className="totals" aria-label="Deck totals">
              <strong>{totals.total}</strong> cards · {totals.distinct} lines
            </p>
          </div>
          {d.description ? <p className="deck-description">{d.description}</p> : null}
          {d.cards.length === 0 ? (
            <p className="hint">This deck has no cards yet.</p>
          ) : (
            grouped.map((group) => (
              <div key={group.value} className="deck-section">
                <h3 className="subsection-title">
                  {group.label} <span className="count">{totals.bySection[group.value as DeckSection]}</span>
                </h3>
                <ul className="card-list">
                  {group.cards.map((card, i) => (
                    <li key={`${group.value}-${i}`} className="card-list__row">
                      <span className="card-list__qty">{card.quantity}×</span>
                      <span className="card-list__name">{card.name}</span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => void showPreview(card)}
                        aria-label={`Preview ${card.name}`}
                      >
                        Preview
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        <aside className="panel deck-preview" aria-label="Card preview">
          {preview ? (
            <>
              <MtgCard name={preview.name} imageUrl={preview.imageUrl} />
              <h2 className="section-title">{preview.name}</h2>
              <p className="hint">{preview.typeLine ?? ""}</p>
              {preview.oracleText ? <p className="oracle">{preview.oracleText}</p> : null}
            </>
          ) : d.coverImageUrl ? (
            <MtgCard name={d.name} imageUrl={d.coverImageUrl} />
          ) : (
            <p className="hint">Choose Preview on a card to see it here.</p>
          )}
          <InlineError message={previewError} />
        </aside>
      </div>
      {busy === "delete" ? <p className="hint">Deleting...</p> : null}
    </>
  );
}
