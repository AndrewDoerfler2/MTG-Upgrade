# MTG-Connect frontend

React + TypeScript + Vite single-page app. It talks to the backend only through the typed client in
`src/api/client.ts`, which follows the contract in `docs/API.md`.

## Setup

Requires Node 20.19+ or 22+.

```bash
cd frontend
npm install
```

## Run alongside the backend

1. Start the backend on its default port, `PORT=4000`, in `../backend`. Set the Discord variables
   there if you want the Discord login. Dev login needs no Discord setup.
2. Start the frontend:

   ```bash
   npm run dev
   ```

3. Open http://localhost:5173. The Vite dev server proxies `/api` (HTTP and WebSocket) to the backend.

The dev API base is `/api`. The proxy target is `http://localhost:4000` by default. To point it
somewhere else, create `frontend/.env.local`:

```bash
VITE_API_PROXY_TARGET=http://localhost:4100
```

The same proxy applies to `npm run preview`, so run `npm run build` and then `npm run preview` to test
the production bundle against the backend.

The Discord login button sends the browser to `/api/auth/discord/login`. The dev login form on
`/login` appears only in development (`import.meta.env.DEV`).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server on port 5173, with the `/api` proxy. |
| `npm run build` | Production build into `dist/`. |
| `npm run preview` | Serves `dist/` on port 4173 with the same `/api` proxy. |
| `npm run typecheck` | `tsc --noEmit` over `src/` and `vite.config.ts`. |
| `npm test` | Vitest unit tests (API client, relationship labels, deck totals). They do not need the backend. |

## Routes

| Path | Page |
|---|---|
| `/login` | Discord login, plus dev login in development. |
| `/` | Home: start a spell table, quick links. |
| `/u/:username` | Profile: relationship actions, decks, and your own profile settings. |
| `/friends` | Friends, incoming and sent requests, add by username search. |
| `/blocked` | Blocked users, with unblock actions. |
| `/decks/new` | New deck editor. |
| `/decks/:id` | Deck view, with card preview. |
| `/decks/:id/edit` | Deck editor (owner only). |
| `/table/:id` | Spell table: seat grid, life totals, live updates, invite and leave. |
| `/scan` | Card scanning screen (camera or photo upload). Shows "coming soon" while the backend returns 501. |

## Layout

- `src/api/`: types mirroring the contract, and `client.ts`, the only module that calls `fetch`.
- `src/auth/`: `AuthProvider` (calls `GET /api/me`) and `useAuth`. Any 401 redirects to `/login`.
- `src/lib/`: pure logic (relationship labels, deck totals, frame capture) with unit tests.
- `src/components/`: layout, route guard, card with pointer lighting, card search, UI states.
- `src/pages/`: one file per route.
- `src/styles.css`: a single stylesheet built from CSS variables.

## Accessibility and motion

Interactive elements are real buttons and links with visible focus rings. Errors use `role="alert"`,
and live values such as life totals use `aria-live`. The card lighting (tilt, glare and foil movement)
is off when the user prefers reduced motion.
