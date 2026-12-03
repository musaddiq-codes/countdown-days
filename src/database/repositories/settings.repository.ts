import type { Queryable } from "../client";

export const SETTING_KEYS = { use24Hour: "use24Hour", showCompleted: "showCompleted" } as const;

export async function getAllSettings(db: Queryable): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSetting(db: Queryable, key: string, value: string): Promise<void> {
  await db.runAsync("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, value);
}

export async function getMetadata(db: Queryable, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_metadata WHERE key = ?", key);
  return row?.value ?? null;
}

export async function setMetadata(db: Queryable, key: string, value: string): Promise<void> {
  await db.runAsync("INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)", key, value);
}
