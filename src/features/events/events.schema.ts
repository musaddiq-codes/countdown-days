import { z } from "zod";
import type { CountdownEvent } from "../../types";

/** Fields a user supplies when creating or editing an event. */
export const eventSchema = z.object({
  title: z.string().trim().min(1, "Enter an event title").max(100),
  description: z.string().max(1000).nullish().or(z.literal("")),
  targetDate: z.string().datetime({ offset: true }),
  category: z.string().trim().min(1).max(40),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});

/** A complete stored event: used for legacy migration and for file import. */
export const eventRecordSchema = eventSchema.extend({
  id: z.string().trim().min(1).max(100),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export type EventRecordInput = z.input<typeof eventRecordSchema>;

/** Validates one record and returns a clean CountdownEvent, or the first problem found. */
export function parseEventRecord(raw: unknown): { ok: true; event: CountdownEvent } | { ok: false; error: string } {
  const result = eventRecordSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join(".") || "record";
    return { ok: false, error: `${field}: ${issue.message}` };
  }
  const v = result.data;
  return {
    ok: true,
    event: {
      id: v.id.trim(),
      title: v.title.trim(),
      description: v.description?.trim() ? v.description.trim() : null,
      targetDate: v.targetDate,
      category: v.category.trim(),
      priority: v.priority,
      color: v.color.toUpperCase(),
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
    },
  };
}
