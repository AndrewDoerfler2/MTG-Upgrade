# MTG-Connect backend

Express + TypeScript API backed by SQLite (`better-sqlite3`). Implements `docs/API.md`.
Real-time spell table sync uses `ws` on the same HTTP server.

## Setup

Requires Node 22.13 or newer (tested on 22.24).

```bash
cd backend
npm install
```

## Run

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with reload (`tsx watch`) on `PORT` (default 3000) |
| `npm run build` | Compiles `src/` to `dist/` |
| `npm start` | Runs `dist/server.js` (run `build` first) |
| `npm test` | Runs the `node:test` suite (53 tests, in-memory DB, no network) |
| `npm run typecheck` | `tsc --noEmit` over `src/` and `test/` |

The API is served under `http://localhost:3000/api`. The database file and its schema are created on startup, and migrations run automatically.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `PORT` | no | `3000` | HTTP port |
| `FRONTEND_URL` | no | `http://localhost:5173` | CORS origin, WebSocket origin check, and OAuth redirect target |
| `SESSION_SECRET` | yes in production | dev-only value | At least 32 characters in production. Signs the `mtg_session` cookie |
| `DATABASE_PATH` | no | `./data/mtg-connect.sqlite` | Use `:memory:` for throwaway runs |
| `NODE_ENV` | no | `development` | `production` enables `Secure` cookies and disables `/api/auth/dev-login` |
| `DISCORD_CLIENT_ID` | for Discord | — | Discord OAuth2 application id |
| `DISCORD_CLIENT_SECRET` | for Discord | — | Discord OAuth2 client secret |
| `DISCORD_REDIRECT_URI` | for Discord | — | Must match the redirect registered in the Discord developer portal, e.g. `http://localhost:3000/api/auth/discord/callback` |

Without the three `DISCORD_*` values, Discord endpoints return `503 discord_not_configured`. Use `POST /api/auth/dev-login` with `{ "username": "..." }` to sign in locally.

## Layout

- `src/server.ts` entry point. `src/app.ts` exports `createApp()`, which tests use.
- `src/db.ts` schema and migrations (`PRAGMA user_version`).
- `src/routes/*` HTTP handlers, one file per resource.
- `src/realtime.ts` WebSocket hub for `/api/tables/:id/ws`.
- `src/discord.ts` OAuth2 calls. `src/scryfall.ts` cached proxy.
- `test/` tests and a fake Discord/Scryfall harness.

See `NOTES.md` for contract decisions and open questions.
