import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

export type Db = Database.Database;

export interface UserRow {
  id: string;
  username: string;
  username_lower: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  discord_id: string | null;
  created_at: string;
}

/**
 * Ordered, append-only migrations. Index + 1 is the schema version stored in
 * PRAGMA user_version. Never edit a migration that has shipped; add a new one.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    discord_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    CHECK (length(username) BETWEEN 3 AND 24),
    CHECK (length(bio) <= 280)
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE oauth_states (
    state TEXT PRIMARY KEY,
    mode TEXT NOT NULL CHECK (mode IN ('login', 'link')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    CHECK ((mode = 'link') = (user_id IS NOT NULL))
  );

  CREATE TABLE decks (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    format TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'friends', 'private')),
    description TEXT NOT NULL DEFAULT '',
    cover_image_url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX decks_owner ON decks(owner_id);

  CREATE TABLE deck_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    scryfall_id TEXT,
    quantity INTEGER NOT NULL CHECK (quantity >= 1),
    section TEXT NOT NULL CHECK (section IN ('mainboard', 'sideboard', 'commander', 'maybeboard'))
  );
  CREATE INDEX deck_cards_deck ON deck_cards(deck_id);

  -- One row per pair of users. status 'pending' is a request, 'accepted' is a friendship.
  CREATE TABLE friendships (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (requester_id <> addressee_id)
  );
  CREATE UNIQUE INDEX friendships_pair
    ON friendships (min(requester_id, addressee_id), max(requester_id, addressee_id));
  CREATE INDEX friendships_addressee ON friendships(addressee_id);

  CREATE TABLE blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
  );
  CREATE INDEX blocks_blocked ON blocks(blocked_id);

  CREATE TABLE game_tables (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('waiting', 'active', 'closed')),
    max_seats INTEGER NOT NULL CHECK (max_seats BETWEEN 2 AND 8),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE table_seats (
    table_id TEXT NOT NULL REFERENCES game_tables(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seat INTEGER NOT NULL CHECK (seat >= 1),
    life INTEGER NOT NULL DEFAULT 40,
    PRIMARY KEY (table_id, user_id),
    UNIQUE (table_id, seat)
  );

  CREATE TABLE table_invites (
    table_id TEXT NOT NULL REFERENCES game_tables(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (table_id, user_id)
  );
  CREATE INDEX table_invites_user ON table_invites(user_id);
  `,
];

export function openDatabase(file: string): Db {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  if (file !== ":memory:") {
    db.pragma("journal_mode = WAL");
  }
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version++) {
    const apply = db.transaction(() => {
      db.exec(MIGRATIONS[version]!);
      db.pragma(`user_version = ${version + 1}`);
    });
    apply();
  }
}
