import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { Router } from "express";
import type { AppContext } from "../context.js";
import { httpErrors, isUniqueViolation } from "../errors.js";
import { RateLimiter, rateLimit } from "../rateLimit.js";
import { createSession, destroySession, signSessionId } from "../sessions.js";
import { clearSessionCookie, requireAuth, setSessionCookie } from "../middleware.js";
import { parse, devLoginSchema } from "../validation.js";
import { toUser, userById, userByDiscordId, userByUsername, nowIso } from "../store.js";
import type { UserRow } from "../db.js";
import { discordAuthorizeUrl, discordAvatarUrl, exchangeCode, fetchDiscordIdentity, requireDiscord } from "../discord.js";
import type { DiscordIdentity } from "../discord.js";
import type { Db } from "../db.js";

const STATE_TTL_MS = 10 * 60 * 1000;

/** Stores a one-time OAuth state server-side. */
export function createOAuthState(db: Db, mode: "login" | "link", userId: string | null): string {
  const state = randomBytes(24).toString("base64url");
  db.prepare("INSERT INTO oauth_states (state, mode, user_id, expires_at) VALUES (?, ?, ?, ?)").run(
    state,
    mode,
    userId,
    new Date(Date.now() + STATE_TTL_MS).toISOString(),
  );
  return state;
}

/** Deletes and returns a state row. Null if it is unknown or expired. */
export function consumeOAuthState(db: Db, state: string): { mode: "login" | "link"; userId: string | null } | null {
  const consume = db.transaction(() => {
    const row = db.prepare("SELECT mode, user_id, expires_at FROM oauth_states WHERE state = ?").get(state) as
      | { mode: "login" | "link"; user_id: string | null; expires_at: string }
      | undefined;
    db.prepare("DELETE FROM oauth_states WHERE state = ?").run(state);
    if (!row || row.expires_at <= nowIso()) return null;
    return { mode: row.mode, userId: row.user_id };
  });
  return consume();
}

function uniqueUsername(db: Db, base: string): string {
  let candidate = base;
  for (let attempt = 0; userByUsername(db, candidate) && attempt < 20; attempt++) {
    const suffix = `_${randomInt(1000, 100000)}`;
    candidate = base.slice(0, 24 - suffix.length) + suffix;
  }
  if (userByUsername(db, candidate)) candidate = `user_${randomBytes(6).toString("hex")}`;
  return candidate;
}

/** Creates a user from a Discord identity, deriving a valid username from the Discord name. */
function createUserFromDiscord(db: Db, identity: DiscordIdentity): UserRow {
  let base = identity.username.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 24);
  if (base.length < 3) base = `discord_${base}`.slice(0, 24);
  const username = uniqueUsername(db, base);
  const displayName = (identity.globalName ?? identity.username).trim().slice(0, 40) || username;
  const id = randomUUID();
  db.prepare(
    `INSERT INTO users (id, username, username_lower, display_name, bio, avatar_url, discord_id, created_at)
     VALUES (?, ?, ?, ?, '', ?, ?, ?)`,
  ).run(id, username, username.toLowerCase(), displayName, discordAvatarUrl(identity), identity.id, nowIso());
  return userById(db, id)!;
}

export function authRouter(ctx: AppContext): Router {
  const { config, db } = ctx;
  const router = Router();
  const limiter = new RateLimiter(config.rateLimit.authPerMinute, 60_000);
  router.use(rateLimit(limiter, (req) => `ip:${req.ip ?? "unknown"}`));

  if (!config.isProduction) {
    // Dev-only login: lets the frontend run without Discord credentials.
    router.post("/dev-login", (req, res) => {
      const { username } = parse(devLoginSchema, req.body ?? {});
      let row = userByUsername(db, username);
      if (!row) {
        const id = randomUUID();
        try {
          db.prepare(
            `INSERT INTO users (id, username, username_lower, display_name, bio, created_at)
             VALUES (?, ?, ?, ?, '', ?)`,
          ).run(id, username, username.toLowerCase(), username, nowIso());
        } catch (err) {
          if (isUniqueViolation(err)) throw httpErrors.conflict("That username is taken");
          throw err;
        }
        row = userById(db, id)!;
      }
      const sessionId = createSession(db, row.id, config.sessionTtlDays);
      setSessionCookie(res, ctx, signSessionId(config.sessionSecret, sessionId));
      res.json(toUser(row));
    });
  }

  router.post("/logout", (req, res) => {
    if (req.sessionId) destroySession(db, req.sessionId);
    clearSessionCookie(res, ctx);
    res.status(204).end();
  });

  router.get("/discord/login", (_req, res) => {
    const discord = requireDiscord(config.discord);
    const state = createOAuthState(db, "login", null);
    res.redirect(302, discordAuthorizeUrl(discord, state));
  });

  router.get("/discord/callback", async (req, res) => {
    const fail = (code: string) => res.redirect(302, `${config.frontendUrl}/?auth_error=${code}`);
    const discord = requireDiscord(config.discord);

    if (typeof req.query.error === "string") return fail("discord_denied");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state) return fail("invalid_callback");

    const pending = consumeOAuthState(db, state);
    if (!pending) return fail("invalid_state");

    let identity: DiscordIdentity;
    try {
      const token = await exchangeCode(discord, code);
      identity = await fetchDiscordIdentity(discord, token);
    } catch (err) {
      console.error("[discord] OAuth exchange failed:", err);
      return fail("discord_unavailable");
    }

    if (pending.mode === "login") {
      const row = userByDiscordId(db, identity.id) ?? createUserFromDiscord(db, identity);
      const sessionId = createSession(db, row.id, config.sessionTtlDays);
      setSessionCookie(res, ctx, signSessionId(config.sessionSecret, sessionId));
      return res.redirect(302, `${config.frontendUrl}/`);
    }

    // Link mode: the browser must still hold the session that started the link.
    if (!pending.userId || req.viewerId !== pending.userId) return fail("link_session_mismatch");
    const owner = userByDiscordId(db, identity.id);
    if (owner && owner.id !== pending.userId) return fail("discord_already_linked");
    db.prepare("UPDATE users SET discord_id = ? WHERE id = ?").run(identity.id, pending.userId);
    return res.redirect(302, `${config.frontendUrl}/`);
  });

  return router;
}

/** Discord link and unlink for the signed-in user. Mounted at /api/me. */
export function discordSelfRouter(ctx: AppContext): Router {
  const { config, db } = ctx;
  const router = Router();
  router.use(requireAuth);

  router.post("/link", (req, res) => {
    const discord = requireDiscord(config.discord);
    const viewer = req.viewerId!;
    const row = userById(db, viewer);
    if (row?.discord_id) throw httpErrors.conflict("Discord is already linked to this account");
    const state = createOAuthState(db, "link", viewer);
    res.json({ url: discordAuthorizeUrl(discord, state) });
  });

  router.delete("/", (req, res) => {
    db.prepare("UPDATE users SET discord_id = NULL WHERE id = ?").run(req.viewerId!);
    res.status(204).end();
  });

  return router;
}
