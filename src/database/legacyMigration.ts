import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import type { CountdownEvent } from "../types";
import { parseEventRecord } from "../features/events/events.schema";
import type { Queryable } from "./client";
import { listEventIds } from "./repositories/events.repository";
import {
  getMetadata,
  setMetadata,
  setSetting,
  getAllSettings,
  SETTING_KEYS,
} from "./repositories/settings.repository";

/**
 * One-time import of the events the pre-offline app cached in AsyncStorage
 * (`ticktoo:events:v1:<userId>`) plus its saved preferences.
 *
 * Rules (see AGENTS.md section 5):
 *  - Old keys are NEVER deleted or modified here; they stay on the device for recovery.
 *  - Duplicate ids across several account keys are merged: the record with the latest
 *    `max(updatedAt, clientUpdatedAt)` wins. On an exact tie the record from the
 *    alphabetically first storage key wins, so the result is deterministic.
 *  - `pending` sync operations and `lastSyncedAt` are ignored: there is no server any more.
 *  - Corrupt payloads/records are skipped (and counted), never crash the app.
 *  - The completion marker is written in the SAME transaction as the inserts, after the
 *    row count was verified, so a failed run leaves nothing behind and is retried next launch.
 *    Once the marker exists the import never runs again (otherwise events the user deleted
 *    in the new app would come back).
 *  - Account/session leftovers (tokens, cached user) are removed only after that commit.
 */

export const LEGACY_EVENTS_PREFIX = "ticktoo:events:v1:";
const LEGACY_SETTINGS_KEY = "ticktoo:settings";
const LEGACY_CACHED_USER_KEY = "ticktoo:cached-user";
const LEGACY_TOKEN_KEYS = ["access_token", "refresh_token"];

export const LEGACY_MIGRATION_DONE_KEY = "legacy_events_migrated_at";
export const LEGACY_MIGRATION_SUMMARY_KEY = "legacy_events_migration_summary";
const LEGACY_AUTH_CLEANED_KEY = "legacy_auth_cleaned_at";

export type LegacyMergeResult = {
  events: CountdownEvent[];
  corruptPayloads: number;
  invalidEvents: number;
  duplicatesMerged: number;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const recency = (e: CountdownEvent, clientUpdatedAt: unknown) => {
  const a = Date.parse(e.updatedAt);
  const b =
    typeof clientUpdatedAt === "string" ? Date.parse(clientUpdatedAt) : NaN;
  return Math.max(a, Number.isFinite(b) ? b : a);
};

/** Pure: turns raw stored payloads into one validated, de-duplicated event list. */
export function mergeLegacyPayloads(
  payloads: { key: string; raw: string | null }[],
): LegacyMergeResult {
  const best = new Map<string, { event: CountdownEvent; at: number }>();
  let corruptPayloads = 0;
  let invalidEvents = 0;
  let duplicatesMerged = 0;

  for (const { raw } of [...payloads].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  )) {
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      corruptPayloads++;
      continue;
    }
    if (!isRecord(parsed) || !isRecord(parsed.events)) {
      corruptPayloads++;
      continue;
    }
    for (const value of Object.values(parsed.events)) {
      const result = parseEventRecord(value);
      if (!result.ok) {
        invalidEvents++;
        continue;
      }
      const at = recency(
        result.event,
        isRecord(value) ? value.clientUpdatedAt : undefined,
      );
      const current = best.get(result.event.id);
      if (current) duplicatesMerged++;
      if (!current || at > current.at)
        best.set(result.event.id, { event: result.event, at });
    }
  }
  return {
    events: [...best.values()].map((b) => b.event),
    corruptPayloads,
    invalidEvents,
    duplicatesMerged,
  };
}

function readLegacySettings(raw: string | null): {
  use24Hour?: boolean;
  showCompleted?: boolean;
} {
  try {
    const state = (JSON.parse(raw ?? "null") as { state?: unknown } | null)
      ?.state;
    if (!isRecord(state)) return {};
    return {
      use24Hour:
        typeof state.use24Hour === "boolean" ? state.use24Hour : undefined,
      showCompleted:
        typeof state.showCompleted === "boolean"
          ? state.showCompleted
          : undefined,
    };
  } catch {
    return {};
  }
}

export type LegacyMigrationOutcome =
  | { status: "already-done" }
  | {
      status: "migrated";
      imported: number;
      corruptPayloads: number;
      invalidEvents: number;
      duplicatesMerged: number;
    };

type MigrationDb = Queryable & {
  withExclusiveTransactionAsync: (
    task: (txn: Queryable) => Promise<void>,
  ) => Promise<void>;
};

export async function runLegacyMigration(
  db: MigrationDb,
): Promise<LegacyMigrationOutcome> {
  if (await getMetadata(db, LEGACY_MIGRATION_DONE_KEY)) {
    await cleanupLegacyAuthOnce(db);
    return { status: "already-done" };
  }

  const keys = (await AsyncStorage.getAllKeys()).filter((k) =>
    k.startsWith(LEGACY_EVENTS_PREFIX),
  );
  const pairs = keys.length ? await AsyncStorage.multiGet(keys) : [];
  const merged = mergeLegacyPayloads(pairs.map(([key, raw]) => ({ key, raw })));
  const legacySettings = readLegacySettings(
    await AsyncStorage.getItem(LEGACY_SETTINGS_KEY),
  );

  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const e of merged.events) {
      // IGNORE: a row that already exists in SQLite always wins over a legacy copy.
      await txn.runAsync(
        `INSERT OR IGNORE INTO events (id, title, description, target_date, category, priority, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        e.id,
        e.title,
        e.description ?? null,
        e.targetDate,
        e.category,
        e.priority,
        e.color,
        e.createdAt,
        e.updatedAt,
      );
    }

    const present = await listEventIds(txn);
    const missing = merged.events.filter((e) => !present.has(e.id)).length;
    if (missing > 0)
      throw new Error(
        `Legacy migration verification failed: ${missing} events were not written.`,
      );

    const existingSettings = await getAllSettings(txn);
    if (
      legacySettings.use24Hour !== undefined &&
      !(SETTING_KEYS.use24Hour in existingSettings)
    ) {
      await setSetting(
        txn,
        SETTING_KEYS.use24Hour,
        String(legacySettings.use24Hour),
      );
    }
    if (
      legacySettings.showCompleted !== undefined &&
      !(SETTING_KEYS.showCompleted in existingSettings)
    ) {
      await setSetting(
        txn,
        SETTING_KEYS.showCompleted,
        String(legacySettings.showCompleted),
      );
    }

    await setMetadata(
      txn,
      LEGACY_MIGRATION_SUMMARY_KEY,
      JSON.stringify({
        imported: merged.events.length,
        corruptPayloads: merged.corruptPayloads,
        invalidEvents: merged.invalidEvents,
        duplicatesMerged: merged.duplicatesMerged,
      }),
    );
    await setMetadata(txn, LEGACY_MIGRATION_DONE_KEY, new Date().toISOString());
  });

  if (merged.corruptPayloads > 0 || merged.invalidEvents > 0) {
    // Non-sensitive: counts only, never keys (they contain account ids) or event content.
    console.warn(
      `[legacy-migration] skipped ${merged.corruptPayloads} unreadable payload(s) and ${merged.invalidEvents} invalid event(s); originals were left untouched.`,
    );
  }

  await cleanupLegacyAuthOnce(db);
  return {
    status: "migrated",
    imported: merged.events.length,
    corruptPayloads: merged.corruptPayloads,
    invalidEvents: merged.invalidEvents,
    duplicatesMerged: merged.duplicatesMerged,
  };
}

/** Removes the old login session (tokens + cached user). Never touches event data. */
async function cleanupLegacyAuthOnce(db: Queryable): Promise<void> {
  if (await getMetadata(db, LEGACY_AUTH_CLEANED_KEY)) return;
  try {
    for (const key of LEGACY_TOKEN_KEYS) await SecureStore.deleteItemAsync(key);
    await AsyncStorage.removeItem(LEGACY_CACHED_USER_KEY);
    await setMetadata(db, LEGACY_AUTH_CLEANED_KEY, new Date().toISOString());
  } catch {
    // Best effort: retried on the next launch.
  }
}
