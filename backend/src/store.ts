import type { Db, UserRow } from "./db.js";
import type { DeckVisibility, Relationship, User, UserSummary } from "./contract.js";

export interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
  updated_at: string;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function userById(db: Db, id: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
}

export function userByUsername(db: Db, username: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE username_lower = ?").get(username.toLowerCase()) as
    | UserRow
    | undefined;
}

export function userByDiscordId(db: Db, discordId: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE discord_id = ?").get(discordId) as UserRow | undefined;
}

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio,
    avatarUrl: row.avatar_url,
    discordLinked: row.discord_id !== null,
    createdAt: row.created_at,
  };
}

export type UserRowSummary = Pick<UserRow, "id" | "username" | "display_name" | "avatar_url">;

export function toSummary(row: UserRowSummary): UserSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  };
}

export function friendshipBetween(db: Db, a: string, b: string): FriendshipRow | undefined {
  return db
    .prepare(
      `SELECT * FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    )
    .get(a, b, b, a) as FriendshipRow | undefined;
}

/** True when either user has blocked the other. */
export function isBlockedEitherWay(db: Db, a: string, b: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`,
    )
    .get(a, b, b, a);
  return row !== undefined;
}

export function relationshipOf(db: Db, viewerId: string | undefined, otherId: string): Relationship {
  if (viewerId === undefined) return { status: "none", requestId: null };
  if (viewerId === otherId) return { status: "self", requestId: null };
  const friendship = friendshipBetween(db, viewerId, otherId);
  if (!friendship) return { status: "none", requestId: null };
  if (friendship.status === "accepted") return { status: "friend", requestId: null };
  const outgoing = friendship.requester_id === viewerId;
  return {
    status: outgoing ? "pending_outgoing" : "pending_incoming",
    requestId: friendship.id,
  };
}

export function canViewDeck(
  db: Db,
  viewerId: string | undefined,
  owner: { id: string; visibility: DeckVisibility },
): boolean {
  if (viewerId !== undefined && viewerId === owner.id) return true;
  if (viewerId !== undefined && isBlockedEitherWay(db, viewerId, owner.id)) return false;
  if (owner.visibility === "public") return true;
  if (owner.visibility === "friends" && viewerId !== undefined) {
    const friendship = friendshipBetween(db, viewerId, owner.id);
    return friendship !== undefined && friendship.status === "accepted";
  }
  return false;
}
