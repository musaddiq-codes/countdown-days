import type { CountdownEvent } from "../../types";
import type { Queryable } from "../client";

type EventRow = {
  id: string;
  title: string;
  description: string | null;
  target_date: string;
  category: string;
  priority: CountdownEvent["priority"];
  color: string;
  created_at: string;
  updated_at: string;
};

const COLUMNS = "id, title, description, target_date, category, priority, color, created_at, updated_at";

const fromRow = (r: EventRow): CountdownEvent => ({
  id: r.id,
  title: r.title,
  description: r.description,
  targetDate: r.target_date,
  category: r.category,
  priority: r.priority,
  color: r.color,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toParams = (e: CountdownEvent) => [
  e.id, e.title, e.description ?? null, e.targetDate, e.category, e.priority, e.color, e.createdAt, e.updatedAt,
];

export async function listEvents(db: Queryable): Promise<CountdownEvent[]> {
  const rows = await db.getAllAsync<EventRow>(`SELECT ${COLUMNS} FROM events ORDER BY target_date ASC`);
  return rows.map(fromRow);
}

export async function getEvent(db: Queryable, id: string): Promise<CountdownEvent | null> {
  const row = await db.getFirstAsync<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = ?`, id);
  return row ? fromRow(row) : null;
}

/** Events whose target is still in the future (what the Free plan limit counts). */
export async function countActiveEvents(db: Queryable, nowIso: string): Promise<number> {
  // ISO-8601 strings with different offsets don't sort chronologically, so compare as instants.
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM events WHERE julianday(target_date) > julianday(?)",
    nowIso,
  );
  return row?.n ?? 0;
}

export async function insertEvent(db: Queryable, e: CountdownEvent): Promise<void> {
  await db.runAsync(`INSERT INTO events (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, toParams(e));
}

/** Insert, or overwrite the row with the same id. */
export async function upsertEvent(db: Queryable, e: CountdownEvent): Promise<void> {
  await db.runAsync(
    `INSERT INTO events (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, description = excluded.description, target_date = excluded.target_date,
       category = excluded.category, priority = excluded.priority, color = excluded.color,
       created_at = excluded.created_at, updated_at = excluded.updated_at`,
    toParams(e),
  );
}

export async function updateEventRow(db: Queryable, e: CountdownEvent): Promise<boolean> {
  const res = await db.runAsync(
    `UPDATE events SET title = ?, description = ?, target_date = ?, category = ?, priority = ?, color = ?, updated_at = ?
     WHERE id = ?`,
    e.title, e.description ?? null, e.targetDate, e.category, e.priority, e.color, e.updatedAt, e.id,
  );
  return res.changes > 0;
}

export async function deleteEvents(db: Queryable, ids: string[]): Promise<void> {
  for (const id of ids) await db.runAsync("DELETE FROM events WHERE id = ?", id);
}

export async function listEventIds(db: Queryable): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ id: string }>("SELECT id FROM events");
  return new Set(rows.map((r) => r.id));
}
