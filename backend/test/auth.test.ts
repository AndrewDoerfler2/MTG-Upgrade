import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client, startFake, startHarness, loginAs, type Harness } from "./helpers.js";
import { createApp } from "../src/app.js";
import { TEST_SECRET } from "./helpers.js";

describe("auth", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => {
    await h.close();
  });

  it("dev-login creates a user, returns the User shape and sets a hardened cookie", async () => {
    const c = new Client(h.base);
    const res = await c.post("/api/auth/dev-login", { username: "alice_01" });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), [
      "avatarUrl",
      "bio",
      "createdAt",
      "discordLinked",
      "displayName",
      "id",
      "username",
    ]);
    assert.equal(res.body.username, "alice_01");
    assert.equal(res.body.displayName, "alice_01");
    assert.equal(res.body.bio, "");
    assert.equal(res.body.avatarUrl, null);
    assert.equal(res.body.discordLinked, false);
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith("mtg_session="))!;
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.doesNotMatch(setCookie, /Secure/, "Secure must be off outside production");
  });

  it("/me returns the signed-in user and 401 without a session", async () => {
    const alice = await loginAs(h, "me_user");
    const me = await alice.get("/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.username, "me_user");

    const anon = await new Client(h.base).get("/api/me");
    assert.equal(anon.status, 401);
    assert.deepEqual(anon.body, { error: { code: "unauthenticated", message: anon.body.error.message } });
  });

  it("dev-login logs in an existing user case-insensitively", async () => {
    const first = await loginAs(h, "CaseUser");
    const id = (await first.get("/api/me")).body.id;
    const again = await new Client(h.base).post("/api/auth/dev-login", { username: "caseuser" });
    assert.equal(again.status, 200);
    assert.equal(again.body.id, id);
  });

  it("a forged or tampered cookie is rejected", async () => {
    const alice = await loginAs(h, "tamper_me");
    const forged = new Client(h.base);
    forged.cookie = alice.cookie!.slice(0, -2) + "xx";
    assert.equal((await forged.get("/api/me")).status, 401);
  });

  it("logout clears the session on the server and in the browser", async () => {
    const alice = await loginAs(h, "logout_me");
    const out = await alice.post("/api/auth/logout");
    assert.equal(out.status, 204);
    assert.equal(alice.cookie, undefined);
    const reuse = new Client(h.base);
    reuse.cookie = (await loginAs(h, "logout_me")).cookie; // a fresh session still works
    assert.equal((await reuse.get("/api/me")).status, 200);
  });

  it("a logged-out session id no longer authenticates", async () => {
    const alice = await loginAs(h, "logout_twice");
    const oldCookie = alice.cookie!;
    await alice.post("/api/auth/logout");
    const replay = new Client(h.base);
    replay.cookie = oldCookie;
    assert.equal((await replay.get("/api/me")).status, 401);
  });

  it("Discord login returns 503 when not configured", async () => {
    const res = await new Client(h.base).get("/api/auth/discord/login");
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "discord_not_configured");
  });
});

describe("dev-login in production", () => {
  it("is not mounted", async () => {
    const app = createApp({
      databasePath: ":memory:",
      nodeEnv: "production",
      sessionSecret: TEST_SECRET,
      discord: null,
      frontendUrl: "http://localhost:5173",
    });
    await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const port = (app.server.address() as import("node:net").AddressInfo).port;
    try {
      const res = await new Client(`http://127.0.0.1:${port}`).post("/api/auth/dev-login", { username: "nope_user" });
      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, "not_found");
      const cookieCheck = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(cookieCheck.status, 200);
    } finally {
      await app.close();
    }
  });
});

describe("Discord OAuth flow against a fake Discord", () => {
  let h: Harness;
  let discord: Awaited<ReturnType<typeof startFake>>;

  before(async () => {
    // The code selects the identity: "abc" is Fancy.Name, "carol" is a second account.
    const identities: Record<string, { id: string; username: string; global_name: string | null }> = {
      abc: { id: "900100200300", username: "Fancy.Name", global_name: "Fancy Name" },
      carol: { id: "900100200301", username: "carol.discord", global_name: null },
    };
    discord = await startFake((req, body) => {
      if (req.url === "/api/oauth2/token") {
        const code = new URLSearchParams(body).get("code") ?? "";
        return identities[code] ? { json: { access_token: `tok-${code}` } } : { status: 400, json: { error: "invalid_grant" } };
      }
      if (req.url === "/api/users/@me" && req.headers.authorization?.startsWith("Bearer tok-")) {
        const code = req.headers.authorization.slice("Bearer tok-".length);
        return { json: { ...identities[code], avatar: null } };
      }
      return null;
    });
    h = await startHarness({
      discord: {
        clientId: "cid",
        clientSecret: "csecret",
        redirectUri: "http://localhost:3000/api/auth/discord/callback",
        baseUrl: discord.base,
      },
    });
  });
  after(async () => {
    await h.close();
    await discord.close();
  });

  const stateFrom = (location: string) => new URL(location).searchParams.get("state")!;

  it("login redirects to Discord with identify scope and a state value", async () => {
    const res = await new Client(h.base).get("/api/auth/discord/login");
    assert.equal(res.status, 302);
    const url = new URL(res.headers.get("location")!);
    assert.equal(url.origin + url.pathname, `${discord.base}/oauth2/authorize`);
    assert.equal(url.searchParams.get("scope"), "identify");
    assert.equal(url.searchParams.get("client_id"), "cid");
    assert.ok(stateFrom(res.headers.get("location")!).length > 20);
  });

  it("callback creates a user, sets the session, and redirects to the frontend", async () => {
    const start = await new Client(h.base).get("/api/auth/discord/login");
    const state = stateFrom(start.headers.get("location")!);
    const client = new Client(h.base);
    const cb = await client.get(`/api/auth/discord/callback?code=abc&state=${state}`);
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get("location"), "http://localhost:5173/");
    assert.ok(client.cookie, "session cookie set");
    const me = await client.get("/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.username, "Fancy_Name", "invalid username characters are replaced");
    assert.equal(me.body.displayName, "Fancy Name");
    assert.equal(me.body.discordLinked, true);
  });

  it("a state value is single use", async () => {
    const start = await new Client(h.base).get("/api/auth/discord/login");
    const state = stateFrom(start.headers.get("location")!);
    await new Client(h.base).get(`/api/auth/discord/callback?code=abc&state=${state}`);
    const replay = await new Client(h.base).get(`/api/auth/discord/callback?code=abc&state=${state}`);
    assert.equal(replay.status, 302);
    assert.equal(replay.headers.get("location"), "http://localhost:5173/?auth_error=invalid_state");
  });

  it("an unknown state is rejected without creating a session", async () => {
    const client = new Client(h.base);
    const res = await client.get("/api/auth/discord/callback?code=abc&state=made-up");
    assert.equal(res.headers.get("location"), "http://localhost:5173/?auth_error=invalid_state");
    assert.equal(client.cookie, undefined);
  });

  it("link mode attaches Discord to the signed-in user, then unlink removes it", async () => {
    const carol = await loginAs(h, "carol_link");
    const start = await carol.post("/api/me/discord/link");
    assert.equal(start.status, 200);
    const state = stateFrom(start.body.url);
    const cb = await carol.get(`/api/auth/discord/callback?code=carol&state=${state}`);
    assert.equal(cb.headers.get("location"), "http://localhost:5173/");
    assert.equal((await carol.get("/api/me")).body.discordLinked, true);

    const again = await carol.post("/api/me/discord/link");
    assert.equal(again.status, 409);

    const unlink = await carol.delete("/api/me/discord");
    assert.equal(unlink.status, 204);
    assert.equal((await carol.get("/api/me")).body.discordLinked, false);
  });

  it("link mode refuses a Discord account already linked to someone else", async () => {
    // The first login above already linked Discord id 900100200300 to Fancy_Name.
    // Code "abc" resolves to that same Discord id.
    const dave = await loginAs(h, "dave_link");
    const start = await dave.post("/api/me/discord/link");
    const state = stateFrom(start.body.url);
    const cb = await dave.get(`/api/auth/discord/callback?code=abc&state=${state}`);
    assert.equal(cb.headers.get("location"), "http://localhost:5173/?auth_error=discord_already_linked");
    assert.equal((await dave.get("/api/me")).body.discordLinked, false);
  });
});
