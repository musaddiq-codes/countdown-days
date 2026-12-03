import * as Crypto from "expo-crypto";
import type { CountdownEvent, CreateEventInput, UpdateEventInput } from "../../types";
import { getDb } from "../../database/client";
import {
  countActiveEvents, deleteEvents as deleteRows, getEvent, insertEvent, listEvents, updateEventRow,
} from "../../database/repositories/events.repository";
import { canCreateEvent, planFor } from "../subscription/planConfig";
import { eventSchema } from "./events.schema";

/**
 * Event use cases. The Free-plan limit is enforced here, not in the UI,
 * so no screen can bypass it by accident.
 */

export class PlanLimitError extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super(`The Free plan allows ${limit} active countdowns. Upgrade to Pro for unlimited countdowns.`);
    this.name = "PlanLimitError";
    this.limit = limit;
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** Always strictly newer than `previous`, even if two edits land in the same millisecond. */
function nextStamp(previous?: string): string {
  const prev = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(Date.now(), prev + 1)).toISOString();
}

function validate(input: CreateEventInput) {
  const result = eventSchema.safeParse(input);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Invalid event");
  return result.data;
}

const isActive = (targetDate: string) => Date.parse(targetDate) > Date.now();

export async function loadEvents(): Promise<CountdownEvent[]> {
  return listEvents(await getDb());
}

export async function createEvent(input: CreateEventInput, opts: { isPro: boolean }): Promise<CountdownEvent> {
  const data = validate(input);
  const db = await getDb();
  const stamp = nextStamp();
  const event: CountdownEvent = {
    id: Crypto.randomUUID(),
    title: data.title.trim(),
    description: data.description?.trim() || null,
    targetDate: data.targetDate,
    category: data.category.trim(),
    priority: data.priority,
    color: data.color,
    createdAt: stamp,
    updatedAt: stamp,
  };
  // Count + insert in one exclusive transaction so the limit cannot be raced.
  await db.withExclusiveTransactionAsync(async (txn) => {
    if (isActive(event.targetDate)) {
      const active = await countActiveEvents(txn, new Date().toISOString());
      if (!canCreateEvent(active, opts.isPro)) throw new PlanLimitError(planFor(false).maxActiveEvents);
    }
    await insertEvent(txn, event);
  });
  return event;
}

export async function updateEvent(id: string, input: UpdateEventInput, opts: { isPro: boolean }): Promise<CountdownEvent> {
  const db = await getDb();
  let updated: CountdownEvent | undefined;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await getEvent(txn, id);
    if (!existing) throw new Error("Event not found");
    const merged = validate({
      title: input.title ?? existing.title,
      description: input.description === undefined ? existing.description : input.description,
      targetDate: input.targetDate ?? existing.targetDate,
      category: input.category ?? existing.category,
      priority: input.priority ?? existing.priority,
      color: input.color ?? existing.color,
    });
    // Moving a finished event into the future makes it active again: that counts against the limit.
    if (!isActive(existing.targetDate) && isActive(merged.targetDate)) {
      const active = await countActiveEvents(txn, new Date().toISOString());
      if (!canCreateEvent(active, opts.isPro)) throw new PlanLimitError(planFor(false).maxActiveEvents);
    }
    updated = {
      ...existing,
      title: merged.title.trim(),
      description: merged.description?.trim() || null,
      targetDate: merged.targetDate,
      category: merged.category.trim(),
      priority: merged.priority,
      color: merged.color,
      updatedAt: nextStamp(existing.updatedAt),
    };
    await updateEventRow(txn, updated);
  });
  return updated!;
}

export async function deleteEvents(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await deleteRows(txn, ids);
  });
}

/** Deletes every event whose target date has passed. Returns how many were removed. */
export async function deleteCompletedEvents(): Promise<number> {
  const db = await getDb();
  const ids = (await listEvents(db)).filter((e) => !isActive(e.targetDate)).map((e) => e.id);
  await deleteEvents(ids);
  return ids.length;
}
