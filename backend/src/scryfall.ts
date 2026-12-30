import type { Config } from "./config.js";
import { httpErrors } from "./errors.js";
import type { CardDetail, CardSearchResult } from "./contract.js";

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 1000;
const MIN_GAP_MS = 100; // Scryfall asks clients to stay at or under ~10 requests per second.

interface ScryfallFace {
  mana_cost?: string;
  oracle_text?: string;
  image_uris?: { normal?: string };
}

interface ScryfallCard {
  id: string;
  name: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  set?: string;
  image_uris?: { normal?: string };
  card_faces?: ScryfallFace[];
}

function imageOf(card: ScryfallCard): string | null {
  return card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal ?? null;
}

function toSearchResult(card: ScryfallCard): CardSearchResult {
  return {
    name: card.name,
    scryfallId: card.id,
    imageUrl: imageOf(card),
    manaCost: card.mana_cost ?? card.card_faces?.[0]?.mana_cost ?? "",
    typeLine: card.type_line ?? "",
  };
}

function toDetail(card: ScryfallCard): CardDetail {
  const oracleText =
    card.oracle_text ?? (card.card_faces ?? []).map((f) => f.oracle_text ?? "").filter(Boolean).join("\n//\n");
  return { ...toSearchResult(card), oracleText, setCode: card.set ?? "" };
}

export class ScryfallClient {
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly config: Config) {}

  /** Search by card name. Returns at most `limit` distinct cards. */
  async search(query: string, limit: number): Promise<CardSearchResult[]> {
    const trimmed = query.replace(/"/g, "").trim();
    if (!trimmed) return [];
    const data = await this.get<{ data?: ScryfallCard[] } | null>("/cards/search", {
      q: `name:"${trimmed}"`,
      unique: "cards",
      order: "name",
    });
    if (!data || !data.data) return [];
    return data.data.slice(0, limit).map(toSearchResult);
  }

  async byId(scryfallId: string): Promise<CardDetail | null> {
    const card = await this.get<ScryfallCard | null>(`/cards/${encodeURIComponent(scryfallId)}`, {});
    return card ? toDetail(card) : null;
  }

  /** Returns null for Scryfall 404s, throws an ApiError for other failures. */
  private async get<T>(path: string, params: Record<string, string>): Promise<T | null> {
    const url = new URL(this.config.scryfallBaseUrl + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const key = url.toString();

    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value as T;

    const value = await this.enqueue(async () => {
      const res = await fetch(key, {
        headers: { "User-Agent": this.config.scryfallUserAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw httpErrors.upstream("Card service is unavailable right now");
      return (await res.json()) as unknown;
    });

    this.remember(key, value);
    return value as T | null;
  }

  private remember(key: string, value: unknown): void {
    if (this.cache.size >= CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
  }

  /** Serializes upstream calls and keeps a minimum gap between them. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await new Promise((resolve) => setTimeout(resolve, MIN_GAP_MS));
      return task();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
