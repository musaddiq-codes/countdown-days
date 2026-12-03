import type { CountdownEvent } from "../../types";
import { ImportFileError, MAX_IMPORT_ROWS, type RawRow } from "./importValidation";

/**
 * Versioned, lossless JSON backup. Contains countdown events only: no settings, no subscription
 * data, no tokens. The file is plain text: anyone who has it can read it.
 */
export const BACKUP_FORMAT = "ticktoo-backup";
export const BACKUP_VERSION = 1;

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  events: CountdownEvent[];
};

export function eventsToJson(events: CountdownEvent[], now = new Date()): string {
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    events: events.map((e) => ({ ...e, description: e.description ?? null })),
  };
  return JSON.stringify(file, null, 2);
}

export function parseJsonBackup(text: string): { rows: RawRow[]; warnings: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new ImportFileError("This is not valid JSON.");
  }
  const file = data as Partial<BackupFile> | null;
  if (!file || typeof file !== "object" || file.format !== BACKUP_FORMAT) {
    throw new ImportFileError("This JSON file is not a TickToo backup.");
  }
  if (typeof file.version !== "number" || file.version > BACKUP_VERSION) {
    throw new ImportFileError("This backup was made by a newer version of the app. Update the app and try again.");
  }
  if (!Array.isArray(file.events)) throw new ImportFileError("The backup has no events list.");
  if (file.events.length > MAX_IMPORT_ROWS) {
    throw new ImportFileError(`This backup has ${file.events.length} events; the limit is ${MAX_IMPORT_ROWS} per import.`);
  }
  const rows = file.events.map((e): RawRow => (e && typeof e === "object" ? (e as RawRow) : {}));
  return { rows, warnings: [] };
}
