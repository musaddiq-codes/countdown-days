import { create } from "zustand";
import { getDb } from "../../database/client";
import { getAllSettings, setSetting, SETTING_KEYS } from "../../database/repositories/settings.repository";

/**
 * Preferences, persisted in the SQLite `settings` table. Zustand only mirrors them for rendering.
 * Defaults apply until `hydrate()` finishes (the app waits for it at startup).
 */
type SettingsState = {
  /** Show times like 18:30 instead of 6:30 PM. */
  use24Hour: boolean;
  /** Keep finished events in the Events list. */
  showCompleted: boolean;
  hydrate: () => Promise<void>;
  setUse24Hour: (value: boolean) => Promise<void>;
  setShowCompleted: (value: boolean) => Promise<void>;
};

const parseBool = (v: string | undefined, fallback: boolean) => (v === "true" ? true : v === "false" ? false : fallback);

export const useSettings = create<SettingsState>((set, get) => {
  /** Optimistic update that is rolled back (and rethrown) if the write fails. */
  const save = async (key: keyof typeof SETTING_KEYS, value: boolean) => {
    const previous = get()[key];
    set({ [key]: value });
    try {
      await setSetting(await getDb(), SETTING_KEYS[key], String(value));
    } catch (error) {
      set({ [key]: previous });
      throw error;
    }
  };

  return {
    use24Hour: false,
    showCompleted: true,
    hydrate: async () => {
      const stored = await getAllSettings(await getDb());
      set({
        use24Hour: parseBool(stored[SETTING_KEYS.use24Hour], false),
        showCompleted: parseBool(stored[SETTING_KEYS.showCompleted], true),
      });
    },
    setUse24Hour: (value) => save("use24Hour", value),
    setShowCompleted: (value) => save("showCompleted", value),
  };
});
