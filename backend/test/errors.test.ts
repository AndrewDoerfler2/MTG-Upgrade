import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client, loginAs, startFake, startHarness, type Harness } from "./helpers.js";

describe("username rules and profile edits", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h.close());

  it("accepts 3-24 chars of letters, digits and underscores; rejects others", async () => {
    const c = new Client(h.base);
    for (const bad of ["ab", "a".repeat(25), "bad-name", "has space", "dot.name", ""]) {
      const res = await c.post("/api/auth/dev-login", { username: bad });
      assert.equal(res.status, 422, `expected 422 for ${JSON.stringify(bad)}`);
      assert.equal(res.body.error.code, "validation_failed");
    }
    assert.equal((await c.post("/api/auth/dev-login", { username: "a".repeat(24) })).status, 200);
    assert.equal((await c.post("/api/auth/dev-login", { username: "abc" })).status, 200);
  });

  it("PATCH /me changes display name, bio and username; enforces uniqueness and limits", async () => {
    const me = await loginAs(h, "pm_me");
    await loginAs(h, "pm_taken");

    const ok = await me.patch("/api/me", { displayName: "  Pat  ", bio: "hello" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.displayName, "Pat");
    assert.equal(ok.body.bio, "hello");

    assert.equal((await me.patch("/api/me", { bio: "x".repeat(281) })).status, 422);
    assert.equal((await me.patch("/api/me", { displayName: "" })).status, 422);
    assert.equal((await me.patch("/api/me", { username: "PM_TAKEN" })).status, 409);
    assert.equal((await me.patch("/api/me", { username: "bad name" })).status, 422);

    const recase = await me.patch("/api/me", { username: "PM_ME" });
    assert.equal(recase.status, 200, "changing only the case of your own name is allowed");
    assert.equal(recase.body.username, "PM_ME");
  });
});

describe("error envelope and request handling", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h.close());

  it("unknown endpoints return the envelope, not HTML", async () => {
    const res = await new Client(h.base).get("/api/nope");
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "not_found");
    assert.equal(typeof res.body.error.message, "string");
  });

  it("malformed JSON is a 400 envelope", async () => {
    const res = await new Client(h.base).send("POST", "/api/auth/dev-login", undefined, "{not json");
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "invalid_json");
  });

  it("oversized bodies are rejected with 413", async () => {
    const big = JSON.stringify({ username: "a".repeat(200_000) });
    const res = await new Client(h.base).send("POST", "/api/auth/dev-login", undefined, big);
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, "payload_too_large");
  });

  it("validation errors carry the field and no stack trace", async () => {
    const res = await new Client(h.base).post("/api/auth/dev-login", { username: "x" });
    assert.equal(res.status, 422);
    assert.match(res.body.error.message, /username/);
    assert.doesNotMatch(JSON.stringify(res.body), /at |\.ts:|stack/i);
  });

  it("health reports ok and version", async () => {
    const res = await new Client(h.base).get("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(typeof res.body.version, "string");
  });

  it("answers CORS preflight only for the frontend origin", async () => {
    const ok = await fetch(`${h.base}/api/me`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173" },
    });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");
    assert.equal(ok.headers.get("access-control-allow-credentials"), "true");
    const other = await fetch(`${h.base}/api/me`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    assert.equal(other.headers.get("access-control-allow-origin"), null);
  });

  it("card identify is a 501 envelope for signed-in users", async () => {
    const me = await loginAs(h, "stub_user");
    const res = await me.post("/api/cards/identify", {});
    assert.equal(res.status, 501);
    assert.equal(res.body.error.code, "not_implemented");
  });
});

describe("rate limiting", () => {
  it("returns 429 with Retry-After after the auth limit is reached", async () => {
    const h = await startHarness({ rateLimit: { authPerMinute: 3 } });
    try {
      const c = new Client(h.base);
      for (let i = 0; i < 3; i++) {
        assert.equal((await c.post("/api/auth/dev-login", { username: `rl_user_${i}` })).status, 200);
      }
      const limited = await c.post("/api/auth/dev-login", { username: "rl_user_9" });
      assert.equal(limited.status, 429);
      assert.equal(limited.body.error.code, "rate_limited");
      assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    } finally {
      await h.close();
    }
  });

  it("limits friend requests per viewer", async () => {
    const h = await startHarness({ rateLimit: { friendRequestsPerMinute: 2 } });
    try {
      const a = await loginAs(h, "rf_a");
      for (let i = 0; i < 2; i++) await loginAs(h, `rf_t${i}`);
      assert.equal((await a.post("/api/friends/requests", { username: "rf_t0" })).status, 201);
      assert.equal((await a.post("/api/friends/requests", { username: "rf_t1" })).status, 201);
      const limited = await a.post("/api/friends/requests", { username: "rf_t0" });
      assert.equal(limited.status, 429);
    } finally {
      await h.close();
    }
  });
});

describe("card proxy against a fake Scryfall", () => {
  let h: Harness;
  let scry: Awaited<ReturnType<typeof startFake>>;
  const bolt = {
    id: "11111111-2222-4333-8444-555555555555",
    name: "Lightning Bolt",
    mana_cost: "{R}",
    type_line: "Instant",
    oracle_text: "Lightning Bolt deals 3 damage to any target.",
    set: "lea",
    image_uris: { normal: "https://img.example/bolt.jpg" },
  };
  const mdfc = {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    name: "Fire // Ice",
    type_line: "Instant // Instant",
    set: "mh2",
    card_faces: [
      { mana_cost: "{1}{R}", oracle_text: "Fire deals 2 damage divided.", image_uris: { normal: "https://img.example/fire.jpg" } },
      { mana_cost: "{1}{U}", oracle_text: "Tap target permanent.", image_uris: { normal: "https://img.example/ice.jpg" } },
    ],
  };

  before(async () => {
    scry = await startFake((req) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/cards/search") {
        const q = url.searchParams.get("q") ?? "";
        if (q.includes("nothing")) return { status: 404, json: { object: "error" } };
        return { json: { object: "list", data: [bolt, mdfc] } };
      }
      if (url.pathname === `/cards/${bolt.id}`) return { json: bolt };
      if (url.pathname === `/cards/${mdfc.id}`) return { json: mdfc };
      return null;
    });
    h = await startHarness({ scryfallBaseUrl: scry.base });
  });
  after(async () => {
    await h.close();
    await scry.close();
  });

  it("search returns a bare array in the contract shape and caches results", async () => {
    const c = new Client(h.base);
    const first = await c.get("/api/cards/search?q=bolt&limit=5");
    assert.equal(first.status, 200);
    assert.ok(Array.isArray(first.body));
    assert.deepEqual(first.body[0], {
      name: "Lightning Bolt",
      scryfallId: bolt.id,
      imageUrl: "https://img.example/bolt.jpg",
      manaCost: "{R}",
      typeLine: "Instant",
    });
    assert.equal(first.body[1].imageUrl, "https://img.example/fire.jpg", "double-faced cards use the front face image");
    const hitsAfterFirst = scry.hits;
    await c.get("/api/cards/search?q=bolt&limit=5");
    assert.equal(scry.hits, hitsAfterFirst, "second identical search is served from cache");
  });

  it("search honours limit, empty queries, and no-match", async () => {
    const c = new Client(h.base);
    assert.equal((await c.get("/api/cards/search?q=bolt&limit=1")).body.length, 1);
    assert.deepEqual((await c.get("/api/cards/search?q=")).body, []);
    assert.deepEqual((await c.get("/api/cards/search?q=nothing")).body, []);
    assert.equal((await c.get("/api/cards/search?q=x&limit=0")).status, 422);
  });

  it("card by id includes oracle text and set code, and joins double-faced text", async () => {
    const c = new Client(h.base);
    const bolted = await c.get(`/api/cards/${bolt.id}`);
    assert.equal(bolted.status, 200);
    assert.equal(bolted.body.oracleText, bolt.oracle_text);
    assert.equal(bolted.body.setCode, "lea");
    const dfc = await c.get(`/api/cards/${mdfc.id}`);
    assert.match(dfc.body.oracleText, /Fire deals 2 damage divided\.\n\/\/\nTap target permanent\./);
  });

  it("unknown ids are 404 and malformed ids are 422 without calling Scryfall", async () => {
    const c = new Client(h.base);
    assert.equal((await c.get("/api/cards/00000000-0000-4000-8000-000000000000")).status, 404);
    const before = scry.hits;
    assert.equal((await c.get("/api/cards/not-a-uuid")).status, 422);
    assert.equal(scry.hits, before);
  });
});
