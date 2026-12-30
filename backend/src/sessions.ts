import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Config } from "./config.js";
import type { Db } from "./db.js";

export const SESSION_COOKIE = "mtg_session";

function mac(secret: string, id: string): string {
  return createHmac("sha256", secret).update(id).digest("base64url");
}

/** Produces the cookie value "<sessionId>.<hmac>". */
export function signSessionId(secret: string, id: string): string {
  return `${id}.${mac(secret, id)}`;
}

/** Returns the session id if the signature is valid, otherwise null. */
export function verifySignedValue(secret: string, signed: string): string | null {
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = signed.slice(0, dot);
  const expected = Buffer.from(mac(secret, id));
  const given = Buffer.from(signed.slice(dot + 1));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return id;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

export function createSession(db: Db, userId: string, ttlDays: number): string {
  const id = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  db.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    id,
    userId,
    now.toISOString(),
    expires.toISOString(),
  );
  return id;
}

/** Resolves a request's session cookie to { sessionId, userId }, or null. */
export function resolveSession(
  db: Db,
  secret: string,
  cookieHeader: string | undefined,
): { sessionId: string; userId: string } | null {
  const raw = readCookie(cookieHeader, SESSION_COOKIE);
  if (!raw) return null;
  const sessionId = verifySignedValue(secret, decodeURIComponent(raw));
  if (!sessionId) return null;
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.user_id FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .get(sessionId, new Date().toISOString()) as { session_id: string; user_id: string } | undefined;
  return row ? { sessionId: row.session_id, userId: row.user_id } : null;
}

export function destroySession(db: Db, sessionId: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

export function purgeExpired(db: Db): void {
  const now = new Date().toISOString();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  db.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").run(now);
}

export function sessionCookieOptions(config: Config) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.isProduction,
    path: "/",
    maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000,
  };
}
