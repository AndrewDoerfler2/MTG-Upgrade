# MTG-Connect API contract (v1)

Shared contract between `backend/` and `frontend/`. Change this file first if a shape must change; both sides follow it.

## Conventions

- Base path: `/api`. JSON in and out. Timestamps are ISO 8601 UTC strings.
- IDs are opaque strings (UUIDv4).
- Auth: an HTTP-only session cookie `mtg_session`. Browser clients send `credentials: "include"`.
- Errors: `{ "error": { "code": "snake_case_code", "message": "Human readable" } }` with the right HTTP status.
  Common codes: `unauthenticated` (401), `forbidden` (403), `not_found` (404), `validation_failed` (422), `conflict` (409), `rate_limited` (429).
- Blocks are enforced server-side. If either user has blocked the other, the blocked user's profile, decks, and table invites return `404 not_found`, never a hint that a block exists.
- Usernames: 3–24 chars, `[A-Za-z0-9_]`, case-insensitive unique.

## Types

```ts
type User = {
  id: string;
  username: string;
  displayName: string;
  bio: string;               // max 280 chars
  avatarUrl: string | null;
  discordLinked: boolean;
  createdAt: string;
};

type UserSummary = { id: string; username: string; displayName: string; avatarUrl: string | null };

type DeckVisibility = "public" | "friends" | "private";

type DeckCardEntry = {
  name: string;              // card name as printed (Scryfall-resolvable)
  scryfallId: string | null; // set when resolved
  quantity: number;          // >= 1
  section: "mainboard" | "sideboard" | "commander" | "maybeboard";
};

type DeckSummary = {
  id: string;
  name: string;
  format: string;            // e.g. "commander", "modern", "standard", "casual"
  visibility: DeckVisibility;
  cardCount: number;
  coverImageUrl: string | null;
  updatedAt: string;
};

type Deck = DeckSummary & { owner: UserSummary; description: string; cards: DeckCardEntry[] };

type FriendRequest = {
  id: string;
  direction: "incoming" | "outgoing";
  user: UserSummary;         // the other party
  createdAt: string;
};

type TableState = {
  id: string;
  name: string;
  status: "waiting" | "active" | "closed";
  seats: { user: UserSummary; life: number; seat: number }[];
  maxSeats: number;          // 2–8
  updatedAt: string;
};
```

## Auth

| Method | Path | Notes |
|---|---|---|
| GET | `/api/auth/discord/login` | 302 to Discord OAuth2 (scope `identify`). Requires `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`. |
| GET | `/api/auth/discord/callback?code&state` | Exchanges code, creates or logs in the user, sets `mtg_session`, 302 to `${FRONTEND_URL}/`. |
| POST | `/api/auth/dev-login` | Non-production only. Body `{ "username": string }`. Creates or logs in that user. Lets the frontend run without Discord credentials. Returns `User`. |
| POST | `/api/auth/logout` | Clears the session. 204. |
| GET | `/api/me` | Returns `User`, or 401. |
| PATCH | `/api/me` | Body `{ displayName?, bio?, username? }`. Returns `User`. |
| POST | `/api/me/discord/link` | Starts Discord linking for a logged-in user (same OAuth flow, state marks link mode). |
| DELETE | `/api/me/discord` | Unlinks Discord. 204. |

## Profiles and decks

| Method | Path | Notes |
|---|---|---|
| GET | `/api/users/:username` | Returns `User` plus `decks: DeckSummary[]` (only decks the viewer may see), and `relationship: { status: "self" \| "friend" \| "pending_outgoing" \| "pending_incoming" \| "none", requestId: string \| null }`. `requestId` is set for the two pending states, so the client can accept or cancel without another lookup. |
| GET | `/api/users/search?q=` | Up to 20 `UserSummary` matches, excluding users who blocked the viewer and users the viewer blocked. |
| POST | `/api/decks` | Body `{ name, format, visibility, description?, cards: DeckCardEntry[] }`. Returns `Deck`. |
| GET | `/api/decks/:id` | Returns `Deck` if viewable (owner, public, or friends-only with friendship). Else 404. |
| PUT | `/api/decks/:id` | Owner only. Full replacement body, same shape as POST. Returns `Deck`. |
| DELETE | `/api/decks/:id` | Owner only. 204. |

Visibility rules: `public` is viewable by anyone not blocked. `friends` requires an accepted friendship. `private` is owner only.

## Friends

| Method | Path | Notes |
|---|---|---|
| GET | `/api/friends` | `{ friends: UserSummary[], requests: FriendRequest[] }` (incoming and outgoing). |
| POST | `/api/friends/requests` | Body `{ username }`. 201 with `FriendRequest` (outgoing). 409 if already friends or pending. 403 if blocked either way. |
| POST | `/api/friends/requests/:id/accept` | Recipient only. Returns `UserSummary` of the new friend. |
| DELETE | `/api/friends/requests/:id` | Sender cancels or recipient declines. 204. |
| DELETE | `/api/friends/:userId` | Unfriend. 204. |

## Blocks

| Method | Path | Notes |
|---|---|---|
| GET | `/api/blocks` | `UserSummary[]` of users the viewer blocked. |
| POST | `/api/blocks` | Body `{ username }`. Blocking removes any friendship and pending requests both ways. 201. |
| DELETE | `/api/blocks/:userId` | Unblock. 204. Does not restore friendship. |

## Cards

Search endpoints return bare JSON arrays, not wrapped objects. `GET /api/users/search` does the same.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/cards/search?q=&limit=` | Proxies Scryfall autocomplete and search, cached server-side. Returns `{ name, scryfallId, imageUrl, manaCost, typeLine }[]`. |
| GET | `/api/cards/:scryfallId` | Single card, same shape plus `oracleText` and `setCode`. |
| POST | `/api/cards/identify` | Scanning. Multipart `image`. Returns `{ candidates: { name, scryfallId, confidence }[] }`. Stub returning `501 not_implemented` in v1. |

## Spell table

| Method | Path | Notes |
|---|---|---|
| POST | `/api/tables` | Body `{ name, maxSeats }`. The caller takes seat 1. Returns `TableState`. |
| GET | `/api/tables/:id` | Viewer must be seated or invited. Returns `TableState`. |
| POST | `/api/tables/:id/join` | Joins a free seat, unless a block exists between the viewer and any seated player. 204; the client re-fetches state. |
| POST | `/api/tables/:id/invite` | Body `{ username }`. Seated players only. Friends only, no blocks. 204; the client re-fetches state. |
| POST | `/api/tables/:id/leave` | 204. |
| WS | `/api/tables/:id/ws` | Auth via the same cookie. Server sends `{ type: "state", state: TableState }` on connect and on every change. Client sends `{ type: "set_life", life: number }` or `{ type: "ping" }`. Server rejects non-seated sockets. Close codes: `4401` unauthenticated, `4403` not seated, `4404` table not found, `1000` normal close. Clients reconnect with backoff on any other code. |

## Discord

Linking only in v1. Shows on the profile as `discordLinked`. Bot and channel features come later.

## Health

`GET /api/health` returns `{ ok: true, version }`.
