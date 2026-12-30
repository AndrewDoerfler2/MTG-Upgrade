import type { DiscordConfig } from "./config.js";
import { httpErrors } from "./errors.js";

export interface DiscordIdentity {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export function discordAuthorizeUrl(cfg: DiscordConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: "identify",
    state,
    prompt: "none",
  });
  return `${cfg.baseUrl}/oauth2/authorize?${params.toString()}`;
}

export function requireDiscord(cfg: DiscordConfig | null): DiscordConfig {
  if (!cfg) {
    throw httpErrors.unavailable("discord_not_configured", "Discord login is not configured on this server");
  }
  return cfg;
}

/** Exchanges an authorization code for an access token. */
export async function exchangeCode(cfg: DiscordConfig, code: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  const res = await fetch(`${cfg.baseUrl}/api/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord token exchange failed with status ${res.status}`);
  const json = (await res.json()) as { access_token?: unknown };
  if (typeof json.access_token !== "string") throw new Error("Discord token response had no access_token");
  return json.access_token;
}

/** Fetches the identity behind an access token (GET /users/@me). */
export async function fetchDiscordIdentity(cfg: DiscordConfig, accessToken: string): Promise<DiscordIdentity> {
  const res = await fetch(`${cfg.baseUrl}/api/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord identity lookup failed with status ${res.status}`);
  const json = (await res.json()) as {
    id?: unknown;
    username?: unknown;
    global_name?: unknown;
    avatar?: unknown;
  };
  if (typeof json.id !== "string" || typeof json.username !== "string") {
    throw new Error("Discord identity response was malformed");
  }
  return {
    id: json.id,
    username: json.username,
    globalName: typeof json.global_name === "string" ? json.global_name : null,
    avatar: typeof json.avatar === "string" ? json.avatar : null,
  };
}

export function discordAvatarUrl(identity: DiscordIdentity): string | null {
  return identity.avatar ? `https://cdn.discordapp.com/avatars/${identity.id}/${identity.avatar}.png` : null;
}
