import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { loadEvents } from "../events/events.service";
import { eventsToCsv } from "./csv.service";
import { detectFormat, previewImport, type ImportFormat } from "./import.service";
import { ImportFileError, MAX_IMPORT_BYTES, type ImportPreview } from "./importValidation";
import { eventsToJson } from "./json.service";
import { eventsToXlsx } from "./xlsx.service";

/**
 * File access for backups, using the system share sheet (export) and the system document picker
 * (import). Nothing is uploaded anywhere; the user decides where files go.
 */

const FORMATS = {
  csv: { ext: "csv", mime: "text/csv", uti: "public.comma-separated-values-text" },
  xlsx: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", uti: "org.openxmlformats.spreadsheetml.sheet" },
  json: { ext: "json", mime: "application/json", uti: "public.json" },
} as const;

/** Exports every event and opens the share sheet. Resolves with how many events were exported. */
export async function exportEvents(format: ImportFormat): Promise<number> {
  const events = await loadEvents();
  if (events.length === 0) throw new Error("There are no countdowns to export yet.");
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");

  const meta = FORMATS[format];
  const stamp = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.cache, `ticktoo-countdowns-${stamp}.${meta.ext}`);
  if (file.exists) file.delete();
  file.create();
  await file.write(
    format === "xlsx" ? eventsToXlsx(events) : format === "json" ? eventsToJson(events) : eventsToCsv(events),
  );
  await Sharing.shareAsync(file.uri, { mimeType: meta.mime, UTI: meta.uti, dialogTitle: "Save or share your countdowns" });
  return events.length;
}

/** Lets the user pick a file and returns its validated preview, or null if they cancelled. */
export async function pickImportFile(): Promise<ImportPreview | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  if (result.canceled || result.assets.length === 0) return null;

  const asset = result.assets[0];
  const file = new File(asset.uri);
  const size = asset.size ?? file.size ?? 0;
  if (size > MAX_IMPORT_BYTES) {
    throw new ImportFileError(`This file is ${(size / 1048576).toFixed(1)} MB; the limit is ${MAX_IMPORT_BYTES / 1048576} MB.`);
  }
  try {
    const bytes = await file.bytes();
    const format = detectFormat(asset.name, bytes.subarray(0, 4));
    const content = format === "xlsx" ? bytes : new TextDecoder("utf-8").decode(bytes);
    return await previewImport({ fileName: asset.name, size: bytes.byteLength, format, content });
  } finally {
    // The picker copied the file into our cache; don't leave a plain-text copy behind.
    try { if (file.exists) file.delete(); } catch { /* best effort */ }
  }
}
