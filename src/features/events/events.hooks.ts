import { useCallback, useMemo, useState } from "react";
import type { CountdownEvent, CreateEventInput, UpdateEventInput } from "../../types";
import { useSubscriptionStore } from "../subscription/subscription.store";
import { createEvent, deleteCompletedEvents, deleteEvents, updateEvent } from "./events.service";
import { useEventStore } from "./events.store";

/*
 * Local-first: reads come from the SQLite-backed store, writes go through events.service
 * (validation, Free-plan limit, transaction) and then refresh the store from the database.
 */

export function useEvents() {
  const events = useEventStore((s) => s.events);
  const hydrated = useEventStore((s) => s.hydrated);
  const data = useMemo<CountdownEvent[]>(() => Object.values(events), [events]);
  return { data, isLoading: !hydrated };
}

export function useEvent(id: string | undefined) {
  return useEventStore((s) => (id ? s.events[id] : undefined));
}

type Callbacks<T> = { onSuccess?: (data: T) => void; onError?: (error: unknown) => void };

/** Wraps an async write with an `isPending` flag and success/error callbacks. */
function useMutation<A, T>(action: (arg: A) => Promise<T>) {
  const [isPending, setPending] = useState(false);
  const mutate = useCallback(async (arg: A, cb?: Callbacks<T>) => {
    setPending(true);
    try {
      const result = await action(arg);
      await useEventStore.getState().reload();
      cb?.onSuccess?.(result);
    } catch (error) {
      cb?.onError?.(error);
    } finally {
      setPending(false);
    }
  }, [action]);
  return { isPending, mutate };
}

const isPro = () => useSubscriptionStore.getState().isPro;

const doCreate = (input: CreateEventInput) => createEvent(input, { isPro: isPro() });
const doUpdate = (vars: { id: string; input: UpdateEventInput }) => updateEvent(vars.id, vars.input, { isPro: isPro() });
const doDelete = (id: string) => deleteEvents([id]);

export const useCreateEvent = () => useMutation(doCreate);
export const useUpdateEvent = () => useMutation(doUpdate);
export const useDeleteEvent = () => useMutation(doDelete);

/** Deletes finished events; resolves with how many were removed. */
export async function clearCompletedEvents(): Promise<number> {
  const removed = await deleteCompletedEvents();
  await useEventStore.getState().reload();
  return removed;
}
