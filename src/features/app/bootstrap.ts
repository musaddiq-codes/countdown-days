import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { getDb } from "../../database/client";
import { runLegacyMigration } from "../../database/legacyMigration";
import { useEventStore } from "../events/events.store";
import { useSettings } from "../settings/settings.store";
import { useSubscriptionStore } from "../subscription/subscription.store";

export type BootState = { phase: "loading" } | { phase: "ready" } | { phase: "error"; message: string };

async function initLocalData() {
  const db = await getDb(); // opens + migrates the schema
  try {
    await runLegacyMigration(db);
  } catch (error) {
    // Non-fatal: the new database is usable and the import is retried on the next launch.
    console.warn("[legacy-migration] failed, will retry next launch:", (error as Error)?.message);
  }
  await Promise.all([useSettings.getState().hydrate(), useEventStore.getState().reload()]);
}

/**
 * Starts the app: local database first (the only thing the UI waits for),
 * entitlement refresh alongside it, and a refresh whenever the app returns to the foreground.
 */
export function useAppBootstrap(): { state: BootState; retry: () => void } {
  const [state, setState] = useState<BootState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    initLocalData().then(
      () => { if (!cancelled) setState({ phase: "ready" }); },
      (error) => { if (!cancelled) setState({ phase: "error", message: (error as Error)?.message || "Unknown database error" }); },
    );
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => {
    void useSubscriptionStore.getState().init();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void useSubscriptionStore.getState().refresh();
    });
    return () => sub.remove();
  }, []);

  const retry = useCallback(() => {
    setState({ phase: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { state, retry };
}
