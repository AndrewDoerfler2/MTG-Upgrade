import http from "node:http";
import { createRequire } from "node:module";
import express, { type Express } from "express";
import { loadConfig, mergeConfig, type Config, type ConfigOverrides } from "./config.js";
import type { AppContext } from "./context.js";
import { openDatabase, type Db } from "./db.js";
import { httpErrors } from "./errors.js";
import { attachSession, cors, errorHandler } from "./middleware.js";
import { TableHub } from "./realtime.js";
import { purgeExpired } from "./sessions.js";
import { authRouter } from "./routes/auth.js";
import { blocksRouter } from "./routes/blocks.js";
import { cardsRouter } from "./routes/cards.js";
import { decksRouter } from "./routes/decks.js";
import { friendsRouter } from "./routes/friends.js";
import { meRouter } from "./routes/me.js";
import { tablesRouter } from "./routes/tables.js";
import { usersRouter } from "./routes/users.js";

const require = createRequire(import.meta.url);
const PACKAGE_VERSION: string = (require("../package.json") as { version: string }).version;

export interface App {
  app: Express;
  /** Plain HTTP server with the WebSocket upgrade handler attached. Call listen() on it. */
  server: http.Server;
  db: Db;
  config: Config;
  hub: TableHub;
  close(): Promise<void>;
}

/**
 * Builds the API. Pass overrides in tests (":memory:" database, a fake Discord
 * or Scryfall origin, high rate limits). Production uses loadConfig() from env.
 */
export function createApp(overrides: ConfigOverrides = {}): App {
  const config = mergeConfig(loadConfig(), overrides);
  const db = openDatabase(config.databasePath);
  const hub = new TableHub({ db, config });
  const ctx: AppContext = { config, db, hub };

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(cors(new URL(config.frontendUrl).origin));
  app.use(express.json({ limit: "128kb" }));
  app.use(attachSession(ctx));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, version: PACKAGE_VERSION });
  });
  app.use("/api/auth", authRouter(ctx));
  app.use("/api/me", meRouter(ctx));
  app.use("/api/users", usersRouter(ctx));
  app.use("/api/decks", decksRouter(ctx));
  app.use("/api/friends", friendsRouter(ctx));
  app.use("/api/blocks", blocksRouter(ctx));
  app.use("/api/cards", cardsRouter(ctx));
  app.use("/api/tables", tablesRouter(ctx));

  app.use("/api", (_req, _res, next) => next(httpErrors.notFound("No such endpoint")));
  app.use(errorHandler());

  const server = http.createServer(app);
  server.on("upgrade", (req, socket, head) => hub.handleUpgrade(req, socket, head));

  const janitor = setInterval(() => purgeExpired(db), 10 * 60 * 1000);
  janitor.unref();

  let closed = false;
  return {
    app,
    server,
    db,
    config,
    hub,
    close: () =>
      new Promise<void>((resolve) => {
        if (closed) return resolve();
        closed = true;
        clearInterval(janitor);
        hub.close();
        server.close(() => {
          db.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
