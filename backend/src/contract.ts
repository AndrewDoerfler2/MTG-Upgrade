// Types mirror docs/API.md exactly. Keep in sync with the contract.

export type User = {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  discordLinked: boolean;
  createdAt: string;
};

export type UserSummary = { id: string; username: string; displayName: string; avatarUrl: string | null };

export type DeckVisibility = "public" | "friends" | "private";

export type DeckSection = "mainboard" | "sideboard" | "commander" | "maybeboard";

export type DeckCardEntry = {
  name: string;
  scryfallId: string | null;
  quantity: number;
  section: DeckSection;
};

export type DeckSummary = {
  id: string;
  name: string;
  format: string;
  visibility: DeckVisibility;
  cardCount: number;
  coverImageUrl: string | null;
  updatedAt: string;
};

export type Deck = DeckSummary & { owner: UserSummary; description: string; cards: DeckCardEntry[] };

export type RelationshipStatus = "self" | "friend" | "pending_outgoing" | "pending_incoming" | "none";

export type Relationship = { status: RelationshipStatus; requestId: string | null };

export type FriendRequest = {
  id: string;
  direction: "incoming" | "outgoing";
  user: UserSummary;
  createdAt: string;
};

export type TableState = {
  id: string;
  name: string;
  status: "waiting" | "active" | "closed";
  seats: { user: UserSummary; life: number; seat: number }[];
  maxSeats: number;
  updatedAt: string;
};

export type CardSearchResult = {
  name: string;
  scryfallId: string;
  imageUrl: string | null;
  manaCost: string;
  typeLine: string;
};

export type CardDetail = CardSearchResult & { oracleText: string; setCode: string };
