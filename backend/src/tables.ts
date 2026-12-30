import type { Db } from "./db.js";
import type { TableState } from "./contract.js";
import { nowIso } from "./store.js";

export const DEFAULT_LIFE = 40;

export interface TableRow {
  id: string;
  name: string;
  created_by: string;
  status: TableState["status"];
  max_seats: number;
  created_at: string;
  updated_at: string;
}

export function tableRowById(db: Db, id: string): TableRow | undefined {
  return db.prepare("SELECT * FROM game_tables WHERE id = ?").get(id) as TableRow | undefined;
}

export function seatRow(db: Db, tableId: string, userId: string): { seat: number; life: number } | undefined {
  return db
    .prepare("SELECT seat, life FROM table_seats WHERE table_id = ? AND user_id = ?")
    .get(tableId, userId) as { seat: number; life: number } | undefined;
}

export function isInvited(db: Db, tableId: string, userId: string): boolean {
  return (
    db.prepare("SELECT 1 FROM table_invites WHERE table_id = ? AND user_id = ?").get(tableId, userId) !== undefined
  );
}

/** Status follows occupancy: 0 seats closed, 1 waiting, 2 or more active. */
export function refreshTableStatus(db: Db, tableId: string): void {
  const { n } = db
    .prepare("SELECT COUNT(*) AS n FROM table_seats WHERE table_id = ?")
    .get(tableId) as { n: number };
  const status = n === 0 ? "closed" : n >= 2 ? "active" : "waiting";
  db.prepare("UPDATE game_tables SET status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), tableId);
}

export function loadTableState(db: Db, tableId: string): TableState | null {
  const row = tableRowById(db, tableId);
  if (!row) return null;
  const seats = db
    .prepare(
      `SELECT ts.seat, ts.life, u.id, u.username, u.display_name, u.avatar_url
       FROM table_seats ts JOIN users u ON u.id = ts.user_id
       WHERE ts.table_id = ? ORDER BY ts.seat`,
    )
    .all(tableId) as {
    seat: number;
    life: number;
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  }[];
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    seats: seats.map((s) => ({
      user: { id: s.id, username: s.username, displayName: s.display_name, avatarUrl: s.avatar_url },
      life: s.life,
      seat: s.seat,
    })),
    maxSeats: row.max_seats,
    updatedAt: row.updated_at,
  };
}
