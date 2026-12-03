import type { SQLiteDatabase } from "expo-sqlite";

/**
 * Ordered, append-only schema migrations. Never edit a released migration: add a new one.
 * The applied version lives in `app_metadata` under SCHEMA_VERSION_KEY.
 */
export const SCHEMA_VERSION_KEY = "schema_version";

type Migration = { version: number; statements: string[] };

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
        description TEXT CHECK (description IS NULL OR length(description) <= 1000),
        target_date TEXT NOT NULL,
        category TEXT NOT NULL CHECK (length(category) BETWEEN 1 AND 40),
        priority TEXT NOT NULL CHECK (priority IN ('LOW','MEDIUM','HIGH')),
        color TEXT NOT NULL CHECK (color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_events_target_date ON events (target_date)`,
      `CREATE INDEX IF NOT EXISTS idx_events_category ON events (category)`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      )`,
    ],
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Applies every pending migration, each in its own transaction. Safe to call on every launch. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(
    "CREATE TABLE IF NOT EXISTS app_metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)",
  );
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_metadata WHERE key = ?",
    SCHEMA_VERSION_KEY,
  );
  const current = row ? Number(row.value) || 0 : 0;
  if (current > LATEST_SCHEMA_VERSION) {
    throw new Error(`Database schema v${current} is newer than this app supports (v${LATEST_SCHEMA_VERSION}).`);
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    await db.withExclusiveTransactionAsync(async (txn) => {
      for (const sql of migration.statements) await txn.execAsync(sql);
      await txn.runAsync(
        "INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)",
        SCHEMA_VERSION_KEY,
        String(migration.version),
      );
    });
  }
}
