// Mirrors docs/API.md (contract v1). Keep in sync with the backend; do not add fields here
// that the contract does not define.

export type User = {
  id: string;
  username: string;
  displayName: string;
  bio: string; // max 280 chars
  avatarUrl: string | null;
  discordLinked: boolean;
  createdAt: string;
};

export type UserSummary = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type DeckVisibility = "public" | "friends" | "private";

export type DeckSection = "mainboard" | "sideboard" | "commander" | "maybeboard";

export type DeckCardEntry = {
  name: string;
  scryfallId: string | null;
  quantity: number; // >= 1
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

export type Deck = DeckSummary & {
  owner: UserSummary;
  description: string;
  cards: DeckCardEntry[];
};

export type DeckInput = {
  name: string;
  format: string;
  visibility: DeckVisibility;
  description?: string;
  cards: DeckCardEntry[];
};

export type Relationship =
  | "self"
  | "friend"
  | "pending_outgoing"
  | "pending_incoming"
  | "none";

export type UserProfile = User & {
  decks: DeckSummary[];
  relationship: Relationship;
};

export type FriendRequest = {
  id: string;
  direction: "incoming" | "outgoing";
  user: UserSummary; // the other party
  createdAt: string;
};

export type FriendsResponse = {
  friends: UserSummary[];
  requests: FriendRequest[];
};

export type CardSearchResult = {
  name: string;
  scryfallId: string;
  imageUrl: string | null;
  manaCost: string | null;
  typeLine: string | null;
};

export type CardDetail = CardSearchResult & {
  oracleText: string | null;
  setCode: string | null;
};

export type CardCandidate = {
  name: string;
  scryfallId: string;
  confidence: number;
};

export type IdentifyResponse = {
  candidates: CardCandidate[];
};

export type TableStatus = "waiting" | "active" | "closed";

export type TableSeat = {
  user: UserSummary;
  life: number;
  seat: number;
};

export type TableState = {
  id: string;
  name: string;
  status: TableStatus;
  seats: TableSeat[];
  maxSeats: number; // 2-8
  updatedAt: string;
};

export type TableSocketMessage = { type: "state"; state: TableState };
export type TableSocketCommand =
  | { type: "set_life"; life: number }
  | { type: "ping" };
