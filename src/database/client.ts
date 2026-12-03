import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import { migrate } from "./migrations";

export const DATABASE_NAME = "ticktoo.db";

/** Anything that can run queries: the connection itself or a transaction on it. */
export type Queryable = Pick<SQLiteDatabase, "runAsync" | "getAllAsync" | "getFirstAsync" | "execAsync">;

let opening: Promise<SQLiteDatabase> | null = null;

/** Opens the database once and migrates it before handing it out. */
export function getDb(): Promise<SQLiteDatabase> {
  if (!opening) {
    opening = (async () => {
      const db = await openDatabaseAsync(DATABASE_NAME);
      await db.execAsync("PRAGMA journal_mode = WAL");
      await migrate(db);
      return db;
    })();
    // A failed open must be retryable, not cached forever.
    opening.catch(() => { opening = null; });
  }
  return opening;
}
