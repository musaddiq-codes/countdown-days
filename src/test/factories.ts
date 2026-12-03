import type { CountdownEvent } from "../types";

let n = 0;
const DAY = 86_400_000;

/** A valid stored event; `daysFromNow` < 0 makes it already completed. */
export function makeEvent(overrides: Partial<CountdownEvent> & { daysFromNow?: number } = {}): CountdownEvent {
  n++;
  const { daysFromNow = 30, ...rest } = overrides;
  return {
    id: `evt-${n}`,
    title: `Event ${n}`,
    description: null,
    targetDate: new Date(Date.now() + daysFromNow * DAY).toISOString(),
    category: "Personal",
    priority: "MEDIUM",
    color: "#8B5CF6",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest,
  };
}

export const futureInput = (title = "Launch", days = 10) => ({
  title,
  description: "",
  targetDate: new Date(Date.now() + days * DAY).toISOString(),
  category: "Work",
  priority: "HIGH" as const,
  color: "#38BDF8",
});
