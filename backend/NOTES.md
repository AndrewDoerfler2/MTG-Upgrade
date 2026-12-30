# Backend notes: contract decisions, deviations, open questions

Read with `docs/API.md`. Items marked **Deviation** change or add to the contract text. Items marked **Choice** fill gaps the contract leaves open.

## Deviations and additions

1. **Discord link start returns JSON.** `POST /api/me/discord/link` returns `200 { "url": "<discord authorize url>" }`. The client navigates to that URL. Responding with a 302 would not work from `fetch`.
2. **Discord callback failures redirect.** The callback is a browser navigation, so failures redirect to `${FRONTEND_URL}/?auth_error=<code>` rather than returning an error envelope. Codes: `discord_denied`, `invalid_callback`, `invalid_state`, `discord_unavailable`, `link_session_mismatch`, `discord_already_linked`. Success still redirects to `${FRONTEND_URL}/`.
3. **Block response bodies.** `POST /api/blocks` returns `201` with the blocked user's `UserSummary`. The contract does not specify a body.
4. **Friend-request accept.** Returns `200` with `UserSummary` of the new friend, as the contract says.
5. **Table invite and join** return `204`, per the coordinator's update to the contract.
6. **WebSocket close codes.** The upgrade is accepted first, then closed with `4401` (no valid session), `4404` (table does not exist), or `4403` (not seated). Origin mismatch is refused before the upgrade with HTTP `403`, since a close code cannot be sent there. A seated player who leaves is closed with `4403`. Server shutdown uses `1000`.
7. **Relationship** is `{ status, requestId }`. `requestId` is set for `pending_incoming` and `pending_outgoing` and is `null` otherwise.
8. **Error codes outside the common list:** `400 invalid_json`, `400 bad_request`, `413 payload_too_large`, `503 discord_not_configured`, `502 upstream_error`, `500 internal_error` (generic message, stack logged server-side only). Unknown `/api` paths return `404 not_found`.
9. **Dev login** is not mounted when `NODE_ENV=production`, so it returns the standard 404.
10. **`DATABASE_PATH`** is an extra env var beyond the list in the brief.
11. **Deck card `scryfallId`** is stored as sent by the client (validated as a UUID or null). The backend does not resolve card names on save. `coverImageUrl` comes from the first commander, else the first mainboard card with a `scryfallId`, using Scryfall's `?format=image` endpoint.
12. **Scryfall.** Search uses `/cards/search` with `name:"<q>"`, ordered by name and deduplicated, sliced to `limit`. This is not the autocomplete endpoint, which returns names only. No match returns `[]`. `manaCost` is `""` when Scryfall has none. Responses are cached for 10 minutes, up to 1000 entries, and upstream calls are spaced at least 100 ms apart.

## Choices where the contract is silent

- **Anonymous profile reads.** `GET /api/users/:username` works without a session. Anonymous viewers see only public decks and get `relationship.status = "none"`.
- **User search** requires a session. It includes the viewer. It matches username or display name, case-insensitively, and excludes blocks in either direction.
- **Table status** follows occupancy: 0 seats is `closed` (hidden from everyone), 1 is `waiting`, 2 or more is `active`.
- **Table visibility.** GET and leave on a table the viewer is neither seated at nor invited to return `404`, so the table's existence is not revealed.
- **Invite errors.** Invite by a non-seated viewer is `403`. Invite of an unknown or blocked user is `404`. Invite of a non-friend is `403`. Already seated or already invited is `409`. Invite to a closed table is `409`.
- **Block vs seats.** Blocking removes friendships, pending requests, and table invites in both directions in one transaction. It does not remove seats.
- **Life** must be an integer from -999 to 999. Table creation takes `maxSeats` from 2 to 8. Players start at 40.
- **WebSocket ping** replies `{ "type": "pong" }`. Invalid messages get `{ "type": "error", "error": { code, message } }` and the socket stays open.
- **Rate limits** are in memory and per process. Auth endpoints are keyed by client IP (20 per minute). Friend requests are keyed by user (30 per minute). `trust proxy` is off, so behind a reverse proxy the IP key will be the proxy's address unless this is changed.
- **Cookie.** `mtg_session` is `HttpOnly`, `SameSite=Lax`, `Path=/`, lasts 30 days, and is `Secure` in production. The value is `<sessionId>.<HMAC-SHA256>`. Sessions are stored in the DB.
- **Discord usernames** are sanitised to `[A-Za-z0-9_]` and made unique with a numeric suffix. The display name comes from the global name. The avatar is set from Discord's CDN at account creation only.

## Open questions for the user

1. **Join without an invite.** The contract's join rule says "joins a free seat unless blocked", and it does not require an invite. Anyone holding a table id (a UUID) can therefore take a free seat. Should join require an existing invite? This is a one-line change in `routes/tables.ts`.
2. **Invited-then-left players** keep their invite and can rejoin. Should joining consume the invite?
3. **Open WebSockets after logout.** Sockets are authenticated at upgrade time only. A socket opened before logout stays open until it closes. Revalidating on each message would fix this if it matters.
4. **Blocked seated players.** A player who blocks someone seated at the same table still receives that table's state, including the seat's `UserSummary`. Hiding seats per viewer would change the TableState shape the frontend relies on.
5. **Friend request to a blocked user** returns `403` as the contract says. That response confirms a block exists to the sender. The contract's rule says `404` for profiles, decks and invites but `403` here, so this is worth confirming.
6. **Scryfall attribution and rate.** Confirm that the cache TTL and 100 ms spacing meet the project's needs, and whether card images should be proxied rather than linked to Scryfall's image endpoint.
