import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client, loginAs, startHarness, type Harness } from "./helpers.js";

const deckBody = (visibility: string, name = "Deck") => ({
  name,
  format: "commander",
  visibility,
  description: "test",
  cards: [{ name: "Sol Ring", scryfallId: null, quantity: 1, section: "commander" }],
});

describe("friend request lifecycle", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h.close());

  it("request, duplicate, accept, unfriend, with relationship and requestId", async () => {
    const a = await loginAs(h, "fr_a");
    const b = await loginAs(h, "fr_b");
    const bId = (await b.get("/api/me")).body.id as string;

    const req = await a.post("/api/friends/requests", { username: "fr_b" });
    assert.equal(req.status, 201);
    assert.equal(req.body.direction, "outgoing");
    assert.equal(req.body.user.username, "fr_b");
    const requestId = req.body.id as string;

    assert.equal((await a.post("/api/friends/requests", { username: "FR_B" })).status, 409);
    assert.equal((await b.post("/api/friends/requests", { username: "fr_a" })).status, 409);

    const aRel = (await a.get("/api/users/fr_b")).body.relationship;
    assert.deepEqual(aRel, { status: "pending_outgoing", requestId });
    const bRel = (await b.get("/api/users/fr_a")).body.relationship;
    assert.deepEqual(bRel, { status: "pending_incoming", requestId });

    const bView = await b.get("/api/friends");
    assert.equal(bView.body.friends.length, 0);
    assert.equal(bView.body.requests.length, 1);
    assert.equal(bView.body.requests[0].direction, "incoming");
    assert.equal(bView.body.requests[0].id, requestId);

    assert.equal((await a.post(`/api/friends/requests/${requestId}/accept`)).status, 403, "only recipient accepts");

    const accept = await b.post(`/api/friends/requests/${requestId}/accept`);
    assert.equal(accept.status, 200);
    assert.equal(accept.body.username, "fr_a");
    assert.deepEqual(Object.keys(accept.body).sort(), ["avatarUrl", "displayName", "id", "username"]);

    assert.equal((await a.get("/api/friends")).body.friends[0].username, "fr_b");
    assert.equal((await b.get("/api/friends")).body.friends[0].username, "fr_a");
    assert.deepEqual((await a.get("/api/users/fr_b")).body.relationship, { status: "friend", requestId: null });

    assert.equal((await a.delete(`/api/friends/${bId}`)).status, 204);
    assert.equal((await a.get("/api/friends")).body.friends.length, 0);
    assert.deepEqual((await a.get("/api/users/fr_b")).body.relationship, { status: "none", requestId: null });
    assert.equal((await a.delete(`/api/friends/${bId}`)).status, 404);
  });

  it("decline by recipient and cancel by sender both remove the request", async () => {
    const c = await loginAs(h, "fr_c");
    const d = await loginAs(h, "fr_d");
    const e = await loginAs(h, "fr_e");

    const toD = await c.post("/api/friends/requests", { username: "fr_d" });
    assert.equal((await d.delete(`/api/friends/requests/${toD.body.id}`)).status, 204);
    assert.equal((await c.get("/api/friends")).body.requests.length, 0);
    assert.equal((await c.post("/api/friends/requests", { username: "fr_d" })).status, 201, "can ask again");

    const toE = await c.post("/api/friends/requests", { username: "fr_e" });
    assert.equal((await c.delete(`/api/friends/requests/${toE.body.id}`)).status, 204, "sender cancels");
    assert.equal((await e.get("/api/friends")).body.requests.length, 0);
  });

  it("rejects self requests, unknown users, and bad bodies", async () => {
    const f = await loginAs(h, "fr_f");
    assert.equal((await f.post("/api/friends/requests", { username: "fr_f" })).status, 422);
    const missing = await f.post("/api/friends/requests", { username: "nobody_here" });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "not_found");
    assert.equal((await f.post("/api/friends/requests", { username: "x" })).status, 422);
  });

  it("requires a session", async () => {
    assert.equal((await new Client(h.base).get("/api/friends")).status, 401);
  });
});

describe("blocks", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h.close());

  it("block removes friendship and pending requests both ways and hides profile, decks, search", async () => {
    const owner = await loginAs(h, "bl_owner");
    const viewer = await loginAs(h, "bl_viewer");
    const other = await loginAs(h, "bl_other");

    const req = await owner.post("/api/friends/requests", { username: "bl_viewer" });
    await viewer.post(`/api/friends/requests/${req.body.id}/accept`);
    assert.equal((await viewer.get("/api/users/bl_owner")).body.relationship.status, "friend");

    // A pending request from the viewer to the owner's other target must not be cleared by this block.
    const unrelated = await viewer.post("/api/friends/requests", { username: "bl_other" });
    assert.equal(unrelated.status, 201);

    const deck = await owner.post("/api/decks", deckBody("public", "Visible"));
    assert.equal(deck.status, 201);

    const block = await viewer.post("/api/blocks", { username: "bl_owner" });
    assert.equal(block.status, 201);

    assert.equal((await viewer.get("/api/friends")).body.friends.length, 0, "friendship removed");
    assert.equal((await owner.get("/api/friends")).body.friends.length, 0, "friendship removed for the other side");
    assert.equal((await viewer.get("/api/users/bl_owner")).status, 404);
    assert.equal((await owner.get("/api/users/bl_viewer")).status, 404);
    assert.equal((await viewer.get(`/api/decks/${deck.body.id}`)).status, 404);
    assert.equal((await viewer.get("/api/users/search?q=bl_owner")).body.length, 0);
    assert.equal((await owner.get("/api/users/search?q=bl_viewer")).body.length, 0);
    assert.equal((await owner.post("/api/friends/requests", { username: "bl_viewer" })).status, 403);

    assert.equal((await other.get("/api/friends")).body.requests.length, 1, "unrelated request kept");
  });

  it("blocking a user cancels a pending request sent by either side", async () => {
    const x = await loginAs(h, "bl_x");
    const y = await loginAs(h, "bl_y");
    assert.equal((await y.post("/api/friends/requests", { username: "bl_x" })).status, 201);
    assert.equal((await x.post("/api/blocks", { username: "bl_y" })).status, 201);
    assert.equal((await x.get("/api/friends")).body.requests.length, 0);
    assert.equal((await y.get("/api/friends")).body.requests.length, 0);
  });

  it("unblocking does not restore the friendship", async () => {
    const p = await loginAs(h, "bl_p");
    const q = await loginAs(h, "bl_q");
    const req = await p.post("/api/friends/requests", { username: "bl_q" });
    await q.post(`/api/friends/requests/${req.body.id}/accept`);
    await p.post("/api/blocks", { username: "bl_q" });

    const list = await p.get("/api/blocks");
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].username, "bl_q");
    assert.equal((await p.delete(`/api/blocks/${list.body[0].id}`)).status, 204);
    assert.equal((await p.get("/api/blocks")).body.length, 0);
    assert.equal((await p.get("/api/friends")).body.friends.length, 0, "friendship not restored");
    assert.deepEqual((await p.get("/api/users/bl_q")).body.relationship, { status: "none", requestId: null });
    assert.equal((await p.delete(`/api/blocks/${list.body[0].id}`)).status, 404);
  });

  it("blocking yourself, an unknown user, or the same user twice fails", async () => {
    const r = await loginAs(h, "bl_r");
    await loginAs(h, "bl_t");
    assert.equal((await r.post("/api/blocks", { username: "bl_r" })).status, 422);
    assert.equal((await r.post("/api/blocks", { username: "ghost_user" })).status, 404);
    assert.equal((await r.post("/api/blocks", { username: "bl_t" })).status, 201);
    assert.equal((await r.post("/api/blocks", { username: "bl_t" })).status, 409);
  });
});

describe("deck visibility", () => {
  let h: Harness;
  let owner: Client;
  let friend: Client;
  let stranger: Client;
  const ids: Record<string, string> = {};

  before(async () => {
    h = await startHarness();
    owner = await loginAs(h, "dv_owner");
    friend = await loginAs(h, "dv_friend");
    stranger = await loginAs(h, "dv_stranger");
    const req = await owner.post("/api/friends/requests", { username: "dv_friend" });
    await friend.post(`/api/friends/requests/${req.body.id}/accept`);
    for (const v of ["public", "friends", "private"] as const) {
      ids[v] = (await owner.post("/api/decks", deckBody(v, `Deck ${v}`))).body.id;
    }
  });
  after(async () => h.close());

  it("the profile lists only the decks the viewer may see", async () => {
    const vis = async (c: Client) =>
      ((await c.get("/api/users/dv_owner")).body.decks as { visibility: string }[]).map((d) => d.visibility).sort();
    assert.deepEqual(await vis(owner), ["friends", "private", "public"]);
    assert.deepEqual(await vis(friend), ["friends", "public"]);
    assert.deepEqual(await vis(stranger), ["public"]);
    assert.deepEqual(await vis(new Client(h.base)), ["public"], "anonymous viewers see public decks only");
  });

  it("GET /decks/:id enforces visibility", async () => {
    assert.equal((await stranger.get(`/api/decks/${ids.public}`)).status, 200);
    assert.equal((await stranger.get(`/api/decks/${ids.friends}`)).status, 404);
    assert.equal((await friend.get(`/api/decks/${ids.friends}`)).status, 200);
    assert.equal((await friend.get(`/api/decks/${ids.private}`)).status, 404);
    assert.equal((await owner.get(`/api/decks/${ids.private}`)).status, 200);
    assert.equal((await owner.get("/api/decks/00000000-0000-4000-8000-000000000000")).status, 404);
    assert.equal((await owner.get("/api/decks/not-a-uuid")).status, 404);
  });

  it("non-owners cannot edit or delete; a hidden deck looks missing", async () => {
    assert.equal((await stranger.put(`/api/decks/${ids.public}`, deckBody("public", "hijack"))).status, 403);
    assert.equal((await stranger.put(`/api/decks/${ids.private}`, deckBody("public", "x"))).status, 404);
    assert.equal((await stranger.delete(`/api/decks/${ids.public}`)).status, 403);
    assert.equal((await friend.delete(`/api/decks/${ids.friends}`)).status, 403);
  });

  it("owner replaces a deck (counts, cover, format normalized) and then deletes it", async () => {
    const body = {
      name: "Renamed",
      format: "Commander",
      visibility: "public",
      description: "updated",
      cards: [
        { name: "Atraxa", scryfallId: "11111111-2222-4333-8444-555555555555", quantity: 1, section: "commander" },
        { name: "Forest", scryfallId: null, quantity: 40, section: "mainboard" },
      ],
    };
    const put = await owner.put(`/api/decks/${ids.public}`, body);
    assert.equal(put.status, 200);
    assert.equal(put.body.name, "Renamed");
    assert.equal(put.body.format, "commander");
    assert.equal(put.body.cardCount, 41);
    assert.equal(put.body.cards.length, 2);
    assert.match(put.body.coverImageUrl, /format=image/);
    assert.equal(put.body.owner.username, "dv_owner");
    assert.equal((await owner.delete(`/api/decks/${ids.public}`)).status, 204);
    assert.equal((await stranger.get(`/api/decks/${ids.public}`)).status, 404);
  });

  it("validates deck bodies", async () => {
    assert.equal((await owner.post("/api/decks", { ...deckBody("public"), visibility: "secret" })).status, 422);
    assert.equal(
      (await owner.post("/api/decks", {
        ...deckBody("public"),
        cards: [{ name: "Sol Ring", scryfallId: null, quantity: 0, section: "mainboard" }],
      })).status,
      422,
    );
    assert.equal((await owner.post("/api/decks", { ...deckBody("public"), name: "   " })).status, 422);
    assert.equal(
      (await owner.post("/api/decks", {
        ...deckBody("public"),
        cards: [{ name: "Sol Ring", scryfallId: null, quantity: 1, section: "library" }],
      })).status,
      422,
    );
  });
});
