import http from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, type App } from "../src/app.js";
import type { ConfigOverrides } from "../src/config.js";

export const TEST_SECRET = "test-session-secret-0123456789abcdef0123456789";

export interface Harness {
  app: App;
  base: string;
  close(): Promise<void>;
}

export async function startHarness(overrides: ConfigOverrides = {}): Promise<Harness> {
  const app = createApp({
    databasePath: ":memory:",
    nodeEnv: "test",
    sessionSecret: TEST_SECRET,
    frontendUrl: "http://localhost:5173",
    discord: null,
    scryfallBaseUrl: "http://127.0.0.1:9",
    ...overrides,
    rateLimit: { authPerMinute: 100_000, friendRequestsPerMinute: 100_000, ...overrides.rateLimit },
  });
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const port = (app.server.address() as AddressInfo).port;
  return { app, base: `http://127.0.0.1:${port}`, close: () => app.close() };
}

export interface Reply {
  status: number;
  body: any;
  headers: Headers;
}

/** Minimal cookie-aware JSON client. Each instance is one browser session. */
export class Client {
  cookie: string | undefined;

  constructor(private readonly base: string) {}

  async send(method: string, path: string, body?: unknown, rawBody?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    let payload: string | undefined;
    if (rawBody !== undefined) {
      headers["content-type"] = "application/json";
      payload = rawBody;
    } else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(this.base + path, { method, headers, body: payload, redirect: "manual" });
    for (const raw of res.headers.getSetCookie()) {
      if (!raw.startsWith("mtg_session=")) continue;
      const pair = raw.split(";")[0]!;
      const value = pair.slice("mtg_session=".length);
      // A clearing Set-Cookie has an empty value (and/or Max-Age=0 or an epoch Expires).
      this.cookie = value && !/Max-Age=0/i.test(raw) ? pair : undefined;
    }
    const text = await res.text();
    let parsed: any = undefined;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  get(path: string) {
    return this.send("GET", path);
  }
  post(path: string, body?: unknown) {
    return this.send("POST", path, body ?? {});
  }
  patch(path: string, body: unknown) {
    return this.send("PATCH", path, body);
  }
  put(path: string, body: unknown) {
    return this.send("PUT", path, body);
  }
  delete(path: string) {
    return this.send("DELETE", path);
  }
}

/** Creates or logs in a user via dev-login and returns a client holding that session. */
export async function loginAs(h: Harness, username: string): Promise<Client> {
  const client = new Client(h.base);
  const res = await client.post("/api/auth/dev-login", { username });
  if (res.status !== 200) throw new Error(`dev-login failed for ${username}: ${res.status} ${JSON.stringify(res.body)}`);
  return client;
}

/** Starts a throwaway HTTP server used as a stand-in for Discord or Scryfall. */
export async function startFake(
  handler: (req: http.IncomingMessage, body: string) => { status?: number; json?: unknown } | null,
): Promise<{ base: string; close(): Promise<void>; hits: number }> {
  const state = { hits: 0 };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      state.hits += 1;
      const out = handler(req, body) ?? { status: 404, json: { object: "error", status: 404 } };
      res.writeHead(out.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(out.json ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    get hits() {
      return state.hits;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
