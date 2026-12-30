import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, setUnauthorizedHandler, tableSocketUrl } from "./client";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("api client", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    setUnauthorizedHandler(null);
    vi.unstubAllGlobals();
  });

  it("sends cookies and JSON bodies to /api paths", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: "f1" }));
    await api.friends.sendRequest("alice");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/friends/requests");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(init.body).toBe(JSON.stringify({ username: "alice" }));
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("encodes path segments", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await api.users.get("a b/c");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/users/a%20b%2Fc");
  });

  it("returns undefined for 204 responses", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api.friends.unfriend("u1")).resolves.toBeUndefined();
  });

  it("throws an ApiError carrying the envelope message and code", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: { code: "conflict", message: "Already friends." } })
    );
    const error = await api.friends.sendRequest("bob").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("conflict");
    expect((error as ApiError).message).toBe("Already friends.");
  });

  it("falls back to a default code when the body is not an envelope", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 501 }));
    const error = (await api.cards.identify(new Blob(["x"])).catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(501);
    expect(error.code).toBe("not_implemented");
  });

  it("calls the unauthorized handler on 401", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: "unauthenticated", message: "Log in." } })
    );
    await expect(api.blocks.list()).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("does not call the unauthorized handler for the session check", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: "unauthenticated", message: "Log in." } })
    );
    await expect(api.me.get({ skipAuthRedirect: true })).rejects.toBeInstanceOf(ApiError);
    expect(handler).not.toHaveBeenCalled();
  });

  it("builds the table WebSocket URL from the page origin", () => {
    const loc = { protocol: "https:", host: "example.test" } as Location;
    expect(tableSocketUrl("t 1", loc)).toBe("wss://example.test/api/tables/t%201/ws");
    const http = { protocol: "http:", host: "localhost:5173" } as Location;
    expect(tableSocketUrl("abc", http)).toBe("ws://localhost:5173/api/tables/abc/ws");
  });
});
