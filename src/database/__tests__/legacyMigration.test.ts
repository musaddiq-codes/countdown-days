import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../test/sqliteShim";
import { makeEvent } from "../../test/factories";
import { migrate } from "../migrations";
import { listEvents, insertEvent } from "../repositories/events.repository";
import { getAllSettings, getMetadata } from "../repositories/settings.repository";
import {
  LEGACY_MIGRATION_DONE_KEY, mergeLegacyPayloads, runLegacyMigration,
} from "../legacyMigration";

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  secure: new Set<string>(["access_token", "refresh_token"]),
  deleted: [] as string[],
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getAllKeys: async () => [...h.store.keys()],
    multiGet: async (keys: string[]) => keys.map((k) => [k, h.store.get(k) ?? null]),
    getItem: async (k: string) => h.store.get(k) ?? null,
    removeItem: async (k: string) => { h.store.delete(k); },
  },
}));
vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (k: string) => { h.secure.delete(k); h.deleted.push(k); },
}));
vi.mock("expo-sqlite", () => ({}));

const legacyKey = (user: string) => `ticktoo:events:v1:${user}`;
const legacyEvent = (id: string, over: Record<string, unknown> = {}) => ({
  ...makeEvent({ id }), clientUpdatedAt: "2026-01-01T00:00:00.000Z", ...over,
});
const payload = (events: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    events: Object.fromEntries(events.map((e) => [e.id as string, e])),
    pending: { zzz: { op: "upsert", clientUpdatedAt: "2026-01-01T00:00:00.000Z" } },
    lastSyncedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });

let db: TestDb;
beforeEach(async () => {
  h.store.clear();
  h.secure = new Set(["access_token", "refresh_token"]);
  h.deleted.length = 0;
  db = createTestDb();
  await migrate(db as never);
});

describe("mergeLegacyPayloads (pure)", () => {
  it("merges duplicate ids across accounts: the most recently updated record wins", () => {
    const older = legacyEvent("dup", { title: "Old", updatedAt: "2026-02-01T00:00:00.000Z", clientUpdatedAt: "2026-02-01T00:00:00.000Z" });
    const newer = legacyEvent("dup", { title: "New", updatedAt: "2026-03-01T00:00:00.000Z", clientUpdatedAt: "2026-03-01T00:00:00.000Z" });
    const r = mergeLegacyPayloads([
      { key: legacyKey("a"), raw: payload([newer]) },
      { key: legacyKey("b"), raw: payload([older]) },
    ]);
    expect(r.events).toHaveLength(1);
    expect(r.events[0].title).toBe("New");
    expect(r.duplicatesMerged).toBe(1);
  });

  it("on an exact tie the alphabetically first storage key wins (deterministic)", () => {
    const a = legacyEvent("dup", { title: "From A" });
    const b = legacyEvent("dup", { title: "From B" });
    const r1 = mergeLegacyPayloads([{ key: legacyKey("b"), raw: payload([b]) }, { key: legacyKey("a"), raw: payload([a]) }]);
    const r2 = mergeLegacyPayloads([{ key: legacyKey("a"), raw: payload([a]) }, { key: legacyKey("b"), raw: payload([b]) }]);
    expect(r1.events[0].title).toBe("From A");
    expect(r2.events[0].title).toBe("From A");
  });

  it("counts corrupt payloads and invalid events without throwing", () => {
    const r = mergeLegacyPayloads([
      { key: legacyKey("x"), raw: "{not json" },
      { key: legacyKey("y"), raw: JSON.stringify({ nope: true }) },
      { key: legacyKey("z"), raw: payload([legacyEvent("ok"), legacyEvent("bad", { color: "blue" }), legacyEvent("bad2", { title: "" })]) },
    ]);
    expect(r.corruptPayloads).toBe(2);
    expect(r.invalidEvents).toBe(2);
    expect(r.events.map((e) => e.id)).toEqual(["ok"]);
  });

  it("ignores pending operations and lastSyncedAt", () => {
    const r = mergeLegacyPayloads([{ key: legacyKey("a"), raw: payload([legacyEvent("one")]) }]);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).not.toHaveProperty("clientUpdatedAt");
  });
});

describe("runLegacyMigration", () => {
  it("imports events from every legacy key into SQLite and keeps the old keys", async () => {
    h.store.set(legacyKey("u1"), payload([legacyEvent("e1"), legacyEvent("e2")]));
    h.store.set(legacyKey("u2"), payload([legacyEvent("e3")]));
    h.store.set("unrelated", "x");

    const out = await runLegacyMigration(db as never);
    expect(out).toMatchObject({ status: "migrated", imported: 3 });
    expect((await listEvents(db)).map((e) => e.id).sort()).toEqual(["e1", "e2", "e3"]);
    expect(await getMetadata(db, LEGACY_MIGRATION_DONE_KEY)).not.toBeNull();
    // Old event data is retained for recovery.
    expect(h.store.has(legacyKey("u1"))).toBe(true);
    expect(h.store.has(legacyKey("u2"))).toBe(true);
  });

  it("runs only once: a later run never re-imports events the user deleted", async () => {
    h.store.set(legacyKey("u1"), payload([legacyEvent("e1")]));
    await runLegacyMigration(db as never);
    db.raw.prepare("DELETE FROM events").run();
    expect(await runLegacyMigration(db as never)).toEqual({ status: "already-done" });
    expect(await listEvents(db)).toEqual([]);
  });

  it("marks a fresh install (no legacy data) as done", async () => {
    expect(await runLegacyMigration(db as never)).toMatchObject({ status: "migrated", imported: 0 });
    expect(await getMetadata(db, LEGACY_MIGRATION_DONE_KEY)).not.toBeNull();
  });

  it("preserves corrupt payloads untouched and still migrates the good ones", async () => {
    h.store.set(legacyKey("bad"), "{corrupt");
    h.store.set(legacyKey("good"), payload([legacyEvent("e1")]));
    const out = await runLegacyMigration(db as never);
    expect(out).toMatchObject({ imported: 1, corruptPayloads: 1 });
    expect(h.store.get(legacyKey("bad"))).toBe("{corrupt");
  });

  it("rolls back completely on failure: no marker, no rows, no auth cleanup, and retries cleanly", async () => {
    h.store.set(legacyKey("u1"), payload([legacyEvent("e1"), legacyEvent("e2")]));
    let calls = 0;
    db.failWhen((sql) => sql.includes("INSERT OR IGNORE INTO events") && ++calls === 2);
    await expect(runLegacyMigration(db as never)).rejects.toThrow("simulated database failure");
    expect(await listEvents(db)).toEqual([]);
    expect(await getMetadata(db, LEGACY_MIGRATION_DONE_KEY)).toBeNull();
    expect(h.deleted).toEqual([]);
    expect(h.secure.size).toBe(2);

    db.failWhen(null);
    expect(await runLegacyMigration(db as never)).toMatchObject({ status: "migrated", imported: 2 });
  });

  it("never overwrites a row that already exists in SQLite", async () => {
    await insertEvent(db, makeEvent({ id: "e1", title: "Already here" }));
    h.store.set(legacyKey("u1"), payload([legacyEvent("e1", { title: "Legacy copy" })]));
    await runLegacyMigration(db as never);
    expect((await listEvents(db))[0].title).toBe("Already here");
  });

  it("removes old tokens/cached user only after the events are safely stored", async () => {
    h.store.set("ticktoo:cached-user", JSON.stringify({ id: "u1", email: "a@b.c", name: "A" }));
    h.store.set(legacyKey("u1"), payload([legacyEvent("e1")]));
    await runLegacyMigration(db as never);
    expect(h.deleted.sort()).toEqual(["access_token", "refresh_token"]);
    expect(h.store.has("ticktoo:cached-user")).toBe(false);
    expect(h.store.has(legacyKey("u1"))).toBe(true);
  });

  it("carries over saved preferences", async () => {
    h.store.set("ticktoo:settings", JSON.stringify({ state: { use24Hour: true, showCompleted: false }, version: 0 }));
    await runLegacyMigration(db as never);
    expect(await getAllSettings(db)).toEqual({ use24Hour: "true", showCompleted: "false" });
  });
});
