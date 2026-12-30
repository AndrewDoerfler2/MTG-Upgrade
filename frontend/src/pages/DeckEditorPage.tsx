import { useId, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client";
import type { CardSearchResult, Deck, DeckCardEntry, DeckInput, DeckSection, DeckVisibility } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { CardSearch } from "../components/CardSearch";
import { ErrorMessage, InlineError, LoadError, Loading, PageHeader } from "../components/ui";
import { useBusyAction, useResource } from "../hooks";
import {
  DECK_FORMAT_SUGGESTIONS,
  DECK_SECTIONS,
  VISIBILITY_LABELS,
  addCardToList,
  deckTotals,
  removeAt,
  setQuantity,
  validateDeck
} from "../lib/deck";

/** Route /decks/new, or /decks/:id/edit. Loads the deck first when editing. */
export function DeckEditorPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const deck = useResource((signal) => (id ? api.decks.get(id, signal) : Promise.resolve(null)), [id]);

  if (!id) return <DeckForm key="new" initial={null} />;
  if (deck.status === "loading") return <Loading label="Loading deck" />;
  if (deck.status === "error") return <LoadError error={deck.error} onRetry={deck.reload} what="Deck" />;
  if (!deck.data) return null;
  if (deck.data.owner.id !== user?.id) {
    return (
      <ErrorMessage
        title="You can only edit your own decks"
        error={new Error("Ask the owner to make changes, or view the deck instead.")}
      />
    );
  }
  return <DeckForm key={deck.data.updatedAt} initial={deck.data} />;
}

type FormProps = { initial: Deck | null };

function DeckForm({ initial }: FormProps) {
  const navigate = useNavigate();
  const nameId = useId();
  const formatId = useId();
  const visibilityId = useId();
  const descId = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [format, setFormat] = useState(initial?.format ?? "commander");
  const [visibility, setVisibility] = useState<DeckVisibility>(initial?.visibility ?? "public");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [cards, setCards] = useState<DeckCardEntry[]>(initial?.cards ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, run } = useBusyAction();
  const totals = deckTotals(cards);
  const isEdit = initial !== null;

  function onAdd(card: CardSearchResult, section: DeckSection) {
    setCards((prev) => addCardToList(prev, { name: card.name, scryfallId: card.scryfallId }, section));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fieldErrors = validateDeck({ name, format });
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    const body: DeckInput = {
      name: name.trim(),
      format: format.trim(),
      visibility,
      description: description.trim(),
      cards
    };
    await run(
      "save",
      async () => {
        const saved = isEdit && initial ? await api.decks.update(initial.id, body) : await api.decks.create(body);
        navigate(`/decks/${encodeURIComponent(saved.id)}`, { replace: true });
      },
      "Could not save the deck."
    );
  }

  function onDelete() {
    if (!initial) return;
    if (!window.confirm(`Delete "${initial.name}"? This cannot be undone.`)) return;
    void run(
      "delete",
      async () => {
        await api.decks.remove(initial.id);
        navigate("/", { replace: true });
      },
      "Could not delete the deck."
    );
  }

  return (
    <>
      <PageHeader
        title={isEdit ? `Edit ${initial.name}` : "New deck"}
        lead={isEdit ? <Link to={`/decks/${encodeURIComponent(initial.id)}`}>Back to deck</Link> : "Name it, pick a format and add cards."}
      />
      <InlineError message={error} />

      <form className="deck-editor" onSubmit={onSubmit} noValidate>
        <section className="panel stack" aria-labelledby="details-heading">
          <h2 id="details-heading" className="section-title">
            Details
          </h2>
          <div className="field">
            <label htmlFor={nameId}>Name</label>
            <input
              id={nameId}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${nameId}-err` : undefined}
            />
            {errors.name ? <span id={`${nameId}-err`} className="field-error">{errors.name}</span> : null}
          </div>
          <div className="field-row">
            <div className="field grow">
              <label htmlFor={formatId}>Format</label>
              <input
                id={formatId}
                list={`${formatId}-list`}
                value={format}
                maxLength={30}
                onChange={(e) => setFormat(e.target.value)}
                aria-invalid={errors.format ? true : undefined}
              />
              <datalist id={`${formatId}-list`}>
                {DECK_FORMAT_SUGGESTIONS.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              {errors.format ? <span className="field-error">{errors.format}</span> : null}
            </div>
            <div className="field grow">
              <label htmlFor={visibilityId}>Visibility</label>
              <select id={visibilityId} value={visibility} onChange={(e) => setVisibility(e.target.value as DeckVisibility)}>
                {(Object.keys(VISIBILITY_LABELS) as DeckVisibility[]).map((v) => (
                  <option key={v} value={v}>
                    {VISIBILITY_LABELS[v]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor={descId}>Description</label>
            <textarea id={descId} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </section>

        <div className="deck-layout">
          <section className="panel" aria-labelledby="cards-heading">
            <div className="section-head">
              <h2 id="cards-heading" className="section-title">
                Cards
              </h2>
              <p className="totals" aria-label="Deck totals">
                <strong>{totals.total}</strong> cards · {totals.distinct} lines
              </p>
            </div>
            {cards.length === 0 ? <p className="hint">No cards yet. Search and add some.</p> : null}
            {cards.length > 0 ? (
              <table className="deck-table">
                <caption className="visually-hidden">Cards in this deck</caption>
                <thead>
                  <tr>
                    <th scope="col">Card</th>
                    <th scope="col">Section</th>
                    <th scope="col">Qty</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cards.map((card, index) => (
                    <tr key={`${card.section}-${card.name}-${index}`}>
                      <td>{card.name}</td>
                      <td>
                        <select
                          aria-label={`Section for ${card.name}`}
                          value={card.section}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((c, i) => (i === index ? { ...c, section: e.target.value as DeckSection } : c))
                            )
                          }
                        >
                          {DECK_SECTIONS.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          className="qty-input"
                          aria-label={`Quantity of ${card.name}`}
                          value={card.quantity}
                          onChange={(e) => setCards((prev) => setQuantity(prev, index, Number(e.target.value) || 1))}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => setCards((prev) => removeAt(prev, index))}
                          aria-label={`Remove ${card.name}`}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </section>

          <CardSearch onAdd={onAdd} />
        </div>

        <div className="form-footer">
          <button type="submit" className="btn btn--primary" disabled={busy !== null}>
            {busy === "save" ? "Saving..." : isEdit ? "Save changes" : "Create deck"}
          </button>
          <Link className="btn btn--ghost" to={isEdit ? `/decks/${encodeURIComponent(initial.id)}` : "/"}>
            Cancel
          </Link>
          {isEdit ? (
            <button type="button" className="btn btn--danger" disabled={busy !== null} onClick={onDelete} style={{ marginLeft: "auto" }}>
              Delete deck
            </button>
          ) : null}
        </div>
      </form>
    </>
  );
}
