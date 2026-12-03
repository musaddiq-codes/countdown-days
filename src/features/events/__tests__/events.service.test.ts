import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../../test/sqliteShim";
import { makeEvent, futureInput } from "../../../test/factories";
import { migrate } from "../../../database/migrations";
import { insertEvent, listEvents } from "../../../database/repositories/events.repository";
import {
  PlanLimitError, ValidationError, createEvent, deleteCompletedEvents, deleteEvents, loadEvents, updateEvent,
} from "../events.service";

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../../../database/client", () => ({ getDb: async () => h.db }));
vi.mock("expo-crypto", async () => { const { randomUUID } = await import("node:crypto"); return { randomUUID }; });
vi.mock("expo-sqlite", () => ({}));

const FREE = { isPro: false };
const PRO = { isPro: true };
let db: TestDb;

beforeEach(async () => {
  db = createTestDb();
  await migrate(db as never);
  h.db = db;
});

describe("event CRUD (SQLite-backed)", () => {
  it("creates, reads, updates and deletes", async () => {
    const created = await createEvent(futureInput("Trip"), FREE);
    expect(created.title).toBe("Trip");
    expect(created.createdAt).toBe(created.updatedAt);
    expect((await loadEvents()).map((e) => e.id)).toEqual([created.id]);

    const updated = await updateEvent(created.id, { title: "Trip to Rome", description: "  gelato  " }, FREE);
    expect(updated.title).toBe("Trip to Rome");
    expect(updated.description).toBe("gelato");
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
    expect(updated.createdAt).toBe(created.createdAt);

    await deleteEvents([created.id]);
    expect(await loadEvents()).toEqual([]);
  });

  it("trims titles and stores an empty description as null", async () => {
    const e = await createEvent({ ...futureInput("  Padded  "), description: "   " }, FREE);
    expect(e.title).toBe("Padded");
    expect(e.description).toBeNull();
  });

  it("rejects invalid input before touching the database", async () => {
    await expect(createEvent({ ...futureInput(), title: "   " }, FREE)).rejects.toBeInstanceOf(ValidationError);
    await expect(createEvent({ ...futureInput(), color: "red" }, FREE)).rejects.toBeInstanceOf(ValidationError);
    await expect(createEvent({ ...futureInput(), targetDate: "2030-01-01T10:00:00" }, FREE)).rejects.toBeInstanceOf(ValidationError); // no timezone
    await expect(createEvent({ ...futureInput(), title: "x".repeat(101) }, FREE)).rejects.toBeInstanceOf(ValidationError);
    expect(await loadEvents()).toEqual([]);
  });

  it("keeps ids stable, preserves the exact timezone offset, and survives unicode", async () => {
    const target = "2031-05-17T18:30:00+05:00";
    const e = await createEvent({ ...futureInput("Eid مبارك 🎉"), targetDate: target }, FREE);
    const [stored] = await loadEvents();
    expect(stored.id).toBe(e.id);
    expect(stored.targetDate).toBe(target);
    expect(stored.title).toBe("Eid مبارك 🎉");
  });

  it("reports an error instead of silently succeeding when the write fails", async () => {
    db.failWhen((sql) => sql.startsWith("INSERT INTO events"));
    await expect(createEvent(futureInput(), FREE)).rejects.toThrow("simulated database failure");
    db.failWhen(null);
    expect(await loadEvents()).toEqual([]); // rolled back
  });

  it("editing a missing event fails clearly", async () => {
    await expect(updateEvent("nope", { title: "x" }, FREE)).rejects.toThrow(/not found/i);
  });
});

describe("Free plan limit (enforced in the use-case layer)", () => {
  it("allows 5 active events, blocks the 6th, and Pro is unlimited", async () => {
    for (let i = 0; i < 5; i++) await createEvent(futureInput(`E${i}`), FREE);
    await expect(createEvent(futureInput("E6"), FREE)).rejects.toBeInstanceOf(PlanLimitError);
    expect(await loadEvents()).toHaveLength(5);

    await expect(createEvent(futureInput("E6"), PRO)).resolves.toBeDefined();
    await expect(createEvent(futureInput("E7"), PRO)).resolves.toBeDefined();
  });

  it("does not count completed events against the limit", async () => {
    for (let i = 0; i < 4; i++) await insertEvent(db, makeEvent({ daysFromNow: -5 }));
    for (let i = 0; i < 5; i++) await createEvent(futureInput(`E${i}`), FREE);
    expect(await loadEvents()).toHaveLength(9);
  });

  it("never blocks viewing, editing, or deleting when over the limit (e.g. after Pro expires)", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) { const e = makeEvent(); await insertEvent(db, e); ids.push(e.id); }
    await expect(createEvent(futureInput(), FREE)).rejects.toBeInstanceOf(PlanLimitError);
    await expect(updateEvent(ids[0], { title: "Renamed" }, FREE)).resolves.toMatchObject({ title: "Renamed" });
    expect(await loadEvents()).toHaveLength(8); // nothing was hidden or deleted
    await deleteEvents([ids[0], ids[1], ids[2], ids[3]]);
    await expect(createEvent(futureInput(), FREE)).resolves.toBeDefined(); // 4 active again -> room for one
  });

  it("counts a finished event as active again when its date is moved into the future", async () => {
    for (let i = 0; i < 5; i++) await createEvent(futureInput(`E${i}`), FREE);
    const old = makeEvent({ daysFromNow: -3 });
    await insertEvent(db, old);
    await expect(updateEvent(old.id, { targetDate: new Date(Date.now() + 86_400_000).toISOString() }, FREE))
      .rejects.toBeInstanceOf(PlanLimitError);
    await expect(updateEvent(old.id, { title: "Still finished" }, FREE)).resolves.toBeDefined();
  });

  it("clears only completed events", async () => {
    await insertEvent(db, makeEvent({ daysFromNow: -1 }));
    await insertEvent(db, makeEvent({ daysFromNow: -2 }));
    await insertEvent(db, makeEvent({ daysFromNow: 4 }));
    expect(await deleteCompletedEvents()).toBe(2);
    expect(await listEvents(db)).toHaveLength(1);
  });
});
