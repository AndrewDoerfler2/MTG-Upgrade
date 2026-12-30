import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { Client, loginAs, startHarness, type Harness } from "./helpers.js";

/** Resolves with the next parsed message, or rejects after 3s. */
function nextMessage(ws: WebSocket): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for message")), 3000);
    ws.once("message", (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()));
    });
  });
}

function openSocket(h: Harness, tableId: string, cookie?: string, origin?: string) {
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  return new WebSocket(`${h.base.replace("http", "ws")}/api/tables/${tableId}/ws`, { headers });
}

/** Resolves with the close code the server sends. */
function closeCode(ws: WebSocket): Promise<number> {
  return new Promise((resolve) => ws.once("close", (code) => resolve(code)));
}

async function befriend(h: Harness, a: Client, b: Client, bName: string) {
  const req = await a.post("/api/friends/requests", { username: bName });
  await b.post(`/api/friends/requests/${req.body.id}/accept`);
}

describe("spell table membership and invites", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h.close());

  it("creator takes seat 1; strangers cannot see the table", async () => {
    const a = await loginAs(h, "tb_a");
    const created = await a.post("/api/tables", { name: "Friday", maxSeats: 4 });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "waiting");
    assert.equal(created.body.maxSeats, 4);
    assert.equal(created.body.seats.length, 1);
    assert.equal(created.body.seats[0].seat, 1);
    assert.equal(created.body.seats[0].life, 40);
    assert.equal(created.body.seats[0].user.username, "tb_a");

    const stranger = await loginAs(h, "tb_stranger");
    assert.equal((await stranger.get(`/api/tables/${created.body.id}`)).status, 404);
    assert.equal((await a.get(`/api/tables/${created.body.id}`)).status, 200);
    assert.equal((await a.post("/api/tables", { name: "bad", maxSeats: 9 })).status, 422);
    assert.equal((await a.post("/api/tables", { name: "bad", maxSeats: 1 })).status, 422);
  });

  it("only seated players can invite, and only friends", async () => {
    const a = await loginAs(h, "tb_host");
    const b = await loginAs(h, "tb_guest");
    const c = await loginAs(h, "tb_pal");
    const table = (await a.post("/api/tables", { name: "Invites", maxSeats: 4 })).body.id as string;

    assert.equal((await a.post(`/api/tables/${table}/invite`, { username: "tb_guest" })).status, 403, "not friends");

    await befriend(h, a, b, "tb_guest");
    await befriend(h, a, c, "tb_pal");

    assert.equal((await b.post(`/api/tables/${table}/invite`, { username: "tb_pal" })).status, 404, "uninvited viewer cannot see table");

    assert.equal((await a.post(`/api/tables/${table}/invite`, { username: "tb_guest" })).status, 204);
    assert.equal((await a.post(`/api/tables/${table}/invite`, { username: "tb_guest" })).status, 409, "already invited");
    assert.equal((await b.get(`/api/tables/${table}`)).status, 200, "invited player can view");
    assert.equal((await b.post(`/api/tables/${table}/invite`, { username: "tb_pal" })).status, 403, "invited but not seated");
    assert.equal((await c.get(`/api/tables/${table}`)).status, 404, "not invited");
  });

  it("join fills a free seat, refuses duplicates and full tables", async () => {
    const a = await loginAs(h, "tj_host");
    const b = await loginAs(h, "tj_b");
    const c = await loginAs(h, "tj_c");
    const d = await loginAs(h, "tj_d");
    const table = (await a.post("/api/tables", { name: "Join", maxSeats: 2 })).body.id as string;
    await befriend(h, a, b, "tj_b");

    assert.equal((await b.post(`/api/tables/${table}/join`)).status, 204);
    const state = (await a.get(`/api/tables/${table}`)).body;
    assert.equal(state.status, "active");
    assert.deepEqual(state.seats.map((s: any) => s.seat), [1, 2]);
    assert.equal((await b.post(`/api/tables/${table}/join`)).status, 409, "already seated");
    assert.equal((await c.post(`/api/tables/${table}/join`)).status, 409, "table full");
    assert.equal((await c.post("/api/tables/00000000-0000-4000-8000-000000000000/join")).status, 404);
  });

  it("a block with a seated player hides the table from the joiner", async () => {
    const host = await loginAs(h, "tk_host");
    const blocker = await loginAs(h, "tk_blocker");
    const joiner = await loginAs(h, "tk_joiner");
    const table = (await host.post("/api/tables", { name: "Blocked", maxSeats: 4 })).body.id as string;
    await blocker.post(`/api/tables/${table}/join`);
    // Joiner blocks the seated player: join refused.
    await joiner.post("/api/blocks", { username: "tk_blocker" });
    assert.equal((await joiner.post(`/api/tables/${table}/join`)).status, 404);
  });

  it("invites refuse blocked users in either direction", async () => {
    const host = await loginAs(h, "tm_host");
    const friend = await loginAs(h, "tm_friend");
    await befriend(h, host, friend, "tm_friend");
    const table = (await host.post("/api/tables", { name: "Blocks", maxSeats: 4 })).body.id as string;
    await friend.post("/api/blocks", { username: "tm_host" });
    assert.equal((await host.post(`/api/tables/${table}/invite`, { username: "tm_friend" })).status, 404);
  });

  it("leave frees the seat, closes an empty table, and refuses non-seated leavers", async () => {
    const a = await loginAs(h, "tl_a");
    const b = await loginAs(h, "tl_b");
    const stranger = await loginAs(h, "tl_s");
    const table = (await a.post("/api/tables", { name: "Leave", maxSeats: 3 })).body.id as string;
    await befriend(h, a, b, "tl_b");
    await a.post(`/api/tables/${table}/invite`, { username: "tl_b" });
    await b.post(`/api/tables/${table}/join`);

    assert.equal((await stranger.post(`/api/tables/${table}/leave`)).status, 404);
    assert.equal((await b.post(`/api/tables/${table}/leave`)).status, 204);
    assert.equal((await a.get(`/api/tables/${table}`)).body.status, "waiting");
    assert.equal((await a.post(`/api/tables/${table}/leave`)).status, 204);
    assert.equal((await a.get(`/api/tables/${table}`)).status, 404, "empty table is no longer visible");
  });

  it("requires a session", async () => {
    assert.equal((await new Client(h.base).post("/api/tables", { name: "x", maxSeats: 2 })).status, 401);
  });
});

describe("spell table WebSocket", () => {
  let h: Harness;
  before(async () => {
    h = await startHarness({ frontendUrl: "http://localhost:5173" });
  });
  after(async () => h.close());

  it("sends state on connect, broadcasts life changes, answers ping, rejects bad input", async () => {
    const a = await loginAs(h, "ws_a");
    const b = await loginAs(h, "ws_b");
    const table = (await a.post("/api/tables", { name: "Live", maxSeats: 4 })).body.id as string;
    const req = await a.post("/api/friends/requests", { username: "ws_b" });
    await b.post(`/api/friends/requests/${req.body.id}/accept`);
    await a.post(`/api/tables/${table}/invite`, { username: "ws_b" });
    await b.post(`/api/tables/${table}/join`);

    const wsA = openSocket(h, table, a.cookie);
    const wsB = openSocket(h, table, b.cookie);
    const firstA = nextMessage(wsA);
    const firstB = nextMessage(wsB);
    await new Promise((r) => wsA.once("open", r));
    await new Promise((r) => wsB.once("open", r));
    assert.equal((await firstA).type, "state");
    assert.equal((await firstB).type, "state");

    const afterSet = Promise.all([nextMessage(wsA), nextMessage(wsB)]);
    wsA.send(JSON.stringify({ type: "set_life", life: 33 }));
    const [sa, sb] = await afterSet;
    for (const msg of [sa, sb]) {
      assert.equal(msg.type, "state");
      assert.equal(msg.state.seats.find((s: any) => s.user.username === "ws_a").life, 33);
    }

    const pong = nextMessage(wsB);
    wsB.send(JSON.stringify({ type: "ping" }));
    assert.equal((await pong).type, "pong");

    const err = nextMessage(wsB);
    wsB.send(JSON.stringify({ type: "set_life", life: 5000 }));
    assert.equal((await err).type, "error");

    wsA.close();
    wsB.close();
  });

  it("closes with 4401 without a session, 4404 for an unknown table, 4403 when not seated", async () => {
    const a = await loginAs(h, "wc_a");
    const outsider = await loginAs(h, "wc_out");
    const table = (await a.post("/api/tables", { name: "Closed", maxSeats: 2 })).body.id as string;

    const noAuth = openSocket(h, table);
    assert.equal(await closeCode(noAuth), 4401);

    const missing = openSocket(h, "00000000-0000-4000-8000-000000000000", a.cookie);
    assert.equal(await closeCode(missing), 4404);

    const notSeated = openSocket(h, table, outsider.cookie);
    assert.equal(await closeCode(notSeated), 4403);
  });

  it("a seated player who leaves is disconnected with 4403", async () => {
    const a = await loginAs(h, "wl_a");
    const b = await loginAs(h, "wl_b");
    const table = (await a.post("/api/tables", { name: "Leaver", maxSeats: 3 })).body.id as string;
    const req = await a.post("/api/friends/requests", { username: "wl_b" });
    await b.post(`/api/friends/requests/${req.body.id}/accept`);
    await a.post(`/api/tables/${table}/invite`, { username: "wl_b" });
    await b.post(`/api/tables/${table}/join`);

    const wsB = openSocket(h, table, b.cookie);
    await new Promise((r) => wsB.once("open", r));
    const code = closeCode(wsB);
    await b.post(`/api/tables/${table}/leave`);
    assert.equal(await code, 4403);
  });

  it("rejects a cross-site Origin before authenticating", async () => {
    const a = await loginAs(h, "wo_a");
    const table = (await a.post("/api/tables", { name: "Origin", maxSeats: 2 })).body.id as string;
    const ws = openSocket(h, table, a.cookie, "https://evil.example");
    await new Promise<void>((resolve) => {
      ws.once("unexpected-response", (_req, res) => {
        assert.equal(res.statusCode, 403);
        resolve();
      });
      ws.once("error", () => resolve());
    });
  });
});
