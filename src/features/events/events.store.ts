import { create } from "zustand";
import type { CountdownEvent } from "../../types";
import { loadEvents } from "./events.service";

/**
 * In-memory view of the SQLite `events` table, so screens render synchronously.
 * SQLite is the source of truth: every write goes through events.service and the
 * store is refreshed from the database afterwards.
 */
type EventState = {
  hydrated: boolean;
  events: Record<string, CountdownEvent>;
  reload: () => Promise<void>;
};

export const useEventStore = create<EventState>((set) => ({
  hydrated: false,
  events: {},
  reload: async () => {
    const list = await loadEvents();
    set({ events: Object.fromEntries(list.map((e) => [e.id, e])), hydrated: true });
  },
}));
