import path from "node:path";

export interface DiscordConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Discord API origin. Overridable in tests. */
  baseUrl: string;
}

export interface RateLimitConfig {
  /** Requests per minute per client IP on /api/auth endpoints. */
  authPerMinute: number;
  /** Friend requests per minute per viewer. */
  friendRequestsPerMinute: number;
}

export interface Config {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  frontendUrl: string;
  sessionSecret: string;
  databasePath: string;
  sessionTtlDays: number;
  discord: DiscordConfig | null;
  rateLimit: RateLimitConfig;
  scryfallBaseUrl: string;
  scryfallUserAgent: string;
}

export type ConfigOverrides = Partial<Omit<Config, "rateLimit">> & {
  rateLimit?: Partial<RateLimitConfig>;
};

const DEV_SECRET = "dev-only-insecure-session-secret-do-not-use-in-production";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV ?? "development";
  const isProduction = nodeEnv === "production";

  const clientId = env.DISCORD_CLIENT_ID;
  const clientSecret = env.DISCORD_CLIENT_SECRET;
  const redirectUri = env.DISCORD_REDIRECT_URI;
  const discord =
    clientId && clientSecret && redirectUri
      ? { clientId, clientSecret, redirectUri, baseUrl: "https://discord.com" }
      : null;

  const port = Number(env.PORT ?? 3000);

  return {
    nodeEnv,
    isProduction,
    port: Number.isInteger(port) && port > 0 ? port : 3000,
    frontendUrl: (env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/+$/, ""),
    sessionSecret: env.SESSION_SECRET || (isProduction ? "" : DEV_SECRET),
    databasePath: env.DATABASE_PATH ?? path.resolve(process.cwd(), "data", "mtg-connect.sqlite"),
    sessionTtlDays: 30,
    discord,
    rateLimit: { authPerMinute: 20, friendRequestsPerMinute: 30 },
    scryfallBaseUrl: "https://api.scryfall.com",
    scryfallUserAgent: "MTG-Connect-Backend/0.1 (card lookup)",
  };
}

export function mergeConfig(base: Config, overrides: ConfigOverrides): Config {
  const { rateLimit, ...rest } = overrides;
  const merged: Config = {
    ...base,
    ...rest,
    rateLimit: { ...base.rateLimit, ...rateLimit },
  };
  merged.isProduction = merged.nodeEnv === "production";
  merged.frontendUrl = merged.frontendUrl.replace(/\/+$/, "");
  if (merged.isProduction && merged.sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters in production");
  }
  return merged;
}
