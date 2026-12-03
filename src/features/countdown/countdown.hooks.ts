import { useSyncExternalStore } from "react";
import { getRemainingTime } from "./countdown.utils";

/*
 * One shared clock for the whole app. Every countdown on screen listens to the same
 * timer instead of each starting its own, and the timer only runs while something is showing.
 */
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  now = Date.now(); // never show a stale clock to a newly mounted countdown
  if (!timer) {
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) { clearInterval(timer); timer = null; }
  };
}

const getSnapshot = () => now;

/** The current time in ms, updated once per second. */
export function useNow() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useCountdown(targetDate: string) {
  return getRemainingTime(targetDate, useNow());
}
