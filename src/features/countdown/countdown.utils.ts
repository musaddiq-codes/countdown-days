export type RemainingTime = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
  completed: boolean;
};

export function getRemainingTime(targetDate: string | Date, now: number): RemainingTime {
  const target = new Date(targetDate).getTime();
  if (!Number.isFinite(target)) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, totalSeconds: 0, completed: true };
  }
  const difference = Math.max(0, target - now);
  const totalSeconds = Math.floor(difference / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalSeconds,
    completed: difference === 0,
  };
}

/**
 * How much of the event's total time is still left: 1 = just created, 0 = finished.
 * "Total time" is the span between when the event was created and its target date.
 */
export function getProgress(createdAt: string, targetDate: string, now: number): number {
  const start = new Date(createdAt).getTime();
  const end = new Date(targetDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  const total = end - start;
  if (total <= 0) return now >= end ? 0 : 1;
  return Math.min(1, Math.max(0, (end - now) / total));
}

export const pad2 = (n: number) => String(n).padStart(2, "0");

export function formatDateTime(date: string | Date, use24Hour: boolean): string {
  return new Date(date).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: !use24Hour,
  });
}

export type Duration = { months: number; weeks: number; days: number; hours: number; minutes: number };

/**
 * Adds a duration the way people mean it: "1 month" is a calendar month (Jan 31 + 1 month =
 * Feb 28, not March 3), and "3 days" keeps the same clock time even across daylight-saving changes.
 * Hours and minutes are exact elapsed time.
 */
export function addDuration(from: Date, d: Duration): Date {
  const result = new Date(from);
  if (d.months) {
    const day = result.getDate();
    result.setDate(1); // avoid overflowing into the next month while changing the month
    result.setMonth(result.getMonth() + d.months);
    const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(day, lastDay));
  }
  result.setDate(result.getDate() + d.weeks * 7 + d.days);
  result.setTime(result.getTime() + (d.hours * 60 + d.minutes) * 60_000);
  return result;
}
