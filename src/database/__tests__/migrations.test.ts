import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../test/sqliteShim";
import { migrate, LATEST_SCHEMA_VERSION } from "../migrations";
import { insertEvent, listEvents } from "../repositories/events.repository";
import { getMetadata } from "../repositories/settings.repository";
import { makeEvent } from "../../test/factories";

describe("migrations", () => {
  let db: TestDb;
  beforeEach(() => { db = createTestDb(); });

  it("creates the schema and records the version", async () => {
    await migrate(db as never);
    expect(await getMetadata(db, "schema_version")).toBe(String(LATEST_SCHEMA_VERSION));
    const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(["events", "settings", "app_metadata"]));
  });

  it("is idempotent and never touches existing data", async () => {
    await migrate(db as never);
    await insertEvent(db, makeEvent({ id: "keep-me" }));
    await migrate(db as never);
    await migrate(db as never);
    expect((await listEvents(db)).map((e) => e.id)).toEqual(["keep-me"]);
  });

  it("refuses a database from a newer app version", async () => {
    await migrate(db as never);
    db.raw.prepare("UPDATE app_metadata SET value = '999' WHERE key = 'schema_version'").run();
    await expect(migrate(db as never)).rejects.toThrow(/newer/);
  });

  it("enforces column constraints in SQL, not only in the UI", async () => {
    await migrate(db as never);
    await expect(insertEvent(db, makeEvent({ color: "purple" }))).rejects.toThrow();
    await expect(insertEvent(db, makeEvent({ priority: "URGENT" as never }))).rejects.toThrow();
    await expect(insertEvent(db, makeEvent({ title: "" }))).rejects.toThrow();
    await expect(insertEvent(db, makeEvent({ title: "x".repeat(101) }))).rejects.toThrow();
    const dup = makeEvent({ id: "same" });
    await insertEvent(db, dup);
    await expect(insertEvent(db, dup)).rejects.toThrow(); // primary key
  });
});

vi.mock("expo-sqlite", () => ({}));
