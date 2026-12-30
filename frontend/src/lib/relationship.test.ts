import { describe, expect, it } from "vitest";
import type { FriendRequest } from "../api/types";
import { findRequestWith, relationshipLabel, usernameError } from "./relationship";

const requests: FriendRequest[] = [
  {
    id: "r1",
    direction: "incoming",
    user: { id: "u1", username: "ann", displayName: "Ann", avatarUrl: null },
    createdAt: "2026-01-01T00:00:00Z"
  },
  {
    id: "r2",
    direction: "outgoing",
    user: { id: "u2", username: "ben", displayName: "Ben", avatarUrl: null },
    createdAt: "2026-01-02T00:00:00Z"
  }
];

describe("relationshipLabel", () => {
  it("labels every relationship state", () => {
    expect(relationshipLabel("self")).toBe("This is you");
    expect(relationshipLabel("friend")).toBe("Friends");
    expect(relationshipLabel("pending_outgoing")).toBe("Friend request sent");
    expect(relationshipLabel("pending_incoming")).toBe("Wants to be friends");
    expect(relationshipLabel("none")).toBe("Not connected");
  });
});

describe("findRequestWith", () => {
  it("finds the request for a user in either direction", () => {
    expect(findRequestWith(requests, "u1")?.id).toBe("r1");
    expect(findRequestWith(requests, "u2")?.id).toBe("r2");
  });

  it("respects the direction filter", () => {
    expect(findRequestWith(requests, "u1", "outgoing")).toBeUndefined();
    expect(findRequestWith(requests, "u2", "outgoing")?.id).toBe("r2");
  });

  it("returns undefined for an unknown user", () => {
    expect(findRequestWith(requests, "nobody")).toBeUndefined();
  });
});

describe("usernameError", () => {
  it("accepts valid usernames", () => {
    expect(usernameError("abc")).toBeNull();
    expect(usernameError("Player_01")).toBeNull();
  });

  it("rejects empty, short, long and symbol usernames", () => {
    expect(usernameError("  ")).not.toBeNull();
    expect(usernameError("ab")).not.toBeNull();
    expect(usernameError("a".repeat(25))).not.toBeNull();
    expect(usernameError("bad name!")).not.toBeNull();
  });
});
