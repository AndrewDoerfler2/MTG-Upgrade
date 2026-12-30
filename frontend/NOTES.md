# Frontend notes

## Assumptions

- Dev proxy target defaults to `http://localhost:4000` (`VITE_API_PROXY_TARGET` overrides it).
- `GET /api/cards/search` returns a bare JSON array, as the contract's `{ ... }[]` notation suggests.
- `GET /api/users/search` returns a bare `UserSummary[]`.
- The card search limit used is 12. The contract does not state a maximum.
- Life totals may go negative. The contract gives no lower bound, and commander games need it.
- The Scan page treats HTTP 501 (`not_implemented`) as "coming soon". Any other error is shown as a failure.
- Username and bio limits (3-24 characters, `[A-Za-z0-9_]`, bio 280) come from the contract. Display
  name (60), deck name (80), format (30) and table name (60) limits are client-side guesses. The
  contract does not define them.
- Deck format is free text with suggestions (`commander`, `modern`, and so on). The contract allows any string.

## Contract gaps and questions

1. **Relationship actions need a request id.** `GET /api/users/:username` gives `relationship` but no
   friend-request id, and accept, decline and cancel need one. The client calls `GET /api/friends` and
   matches the request by user id and direction. A simpler fix would add `requestId` to the profile
   response when the relationship is pending.
2. **Bodies of `POST /tables/:id/join` and `POST /tables/:id/invite` are not defined.** The client ignores
   them and re-fetches `GET /api/tables/:id`. If the backend returns `TableState` from these, that is fine.
3. **`POST /api/me/discord/link`** returns a redirect, presumably to Discord. The client submits a real
   form POST to it, not a `fetch`, so the browser follows the redirect. The contract does not say which
   method it expects, so this assumes POST.
4. **WebSocket close codes.** The client reconnects with backoff, up to 5 times, on any close. A rejected
   socket (not seated) is therefore retried before the user sees "Connection lost". A specific close code
   for "not seated" or "table closed" would let the client stop early.
5. **Deck card preview.** `DeckCardEntry` has `scryfallId` but no image URL. The view page loads
   `GET /api/cards/:scryfallId` when a row's Preview is pressed.
6. **`PATCH /api/me` username changes** are not exposed in the UI. Only display name and bio are editable.
7. **Errors without an envelope.** The client falls back to a code derived from the status. A 401 from
   `GET /api/me` is expected for anonymous visitors and does not trigger the redirect.
8. **`POST /api/decks` and `PUT` bodies** send `description` as a trimmed string (possibly empty). The
   contract marks it optional, so the client always sends it.
9. **Table invite requires friendship.** The invite picker lists the viewer's friends, minus anyone
   already seated. Blocks are checked on the server and show as a 403 or 404 error in the page.
10. **Profile 404 after blocking.** After a block, the client navigates to `/blocked`, so the user never
    sees a profile that now returns 404.

## Not built in this pass

- Real card identification (the backend returns 501).
- Discord bot or channel features (the contract says linking only).
- Friends-of-friends or username changes.
