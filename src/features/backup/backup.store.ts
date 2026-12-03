import { create } from "zustand";
import type { ImportPreview } from "./importValidation";

/** Transient UI state: the preview waiting for the user's confirmation on the import screen. */
type BackupState = {
  preview: ImportPreview | null;
  setPreview: (preview: ImportPreview | null) => void;
};

export const useBackupStore = create<BackupState>((set) => ({
  preview: null,
  setPreview: (preview) => set({ preview }),
}));
