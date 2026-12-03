import * as Crypto from "expo-crypto";
import { getDb } from "../../database/client";
import { insertEvent, listEventIds, upsertEvent } from "../../database/repositories/events.repository";
import { loadEvents } from "../events/events.service";
import { parseCsv } from "./csv.service";
import { buildPreview, ImportFileError, MAX_IMPORT_BYTES, type ImportPreview } from "./importValidation";
import { parseJsonBackup } from "./json.service";
import { parseXlsx } from "./xlsx.service";

export type ImportFormat = ImportPreview["format"];
/** What to do with rows whose id already exists. Rows without an id are never overwritten. */
export type DuplicatePolicy = "skip" | "update";

export type ImportSummary = { added: number; updated: number; skipped: number; invalid: number };

/** Decides the format from the file name, falling back to the file's first bytes. */
export function detectFormat(fileName: string, head: Uint8Array): ImportFormat {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "xlsx") return "xlsx";
  if (ext === "json") return "json";
  if (ext === "csv") return "csv";
  if (head[0] === 0x50 && head[1] === 0x4b) return "xlsx"; // "PK" zip signature
  if (head[0] === 0x7b || (head[0] === 0xef && head[3] === 0x7b)) return "json"; // "{" (optionally after a BOM)
  return "csv";
}

/** Parses + validates a file's content into a preview. Writes nothing. */
export async function previewImport(args: {
  fileName: string;
  size: number;
  format: ImportFormat;
  /** Text for csv/json, raw bytes for xlsx. */
  content: string | Uint8Array;
}): Promise<ImportPreview> {
  if (args.size > MAX_IMPORT_BYTES) {
    throw new ImportFileError(`This file is ${(args.size / 1048576).toFixed(1)} MB; the limit is ${MAX_IMPORT_BYTES / 1048576} MB.`);
  }
  const sheet =
    args.format === "xlsx" ? parseXlsx(args.content as Uint8Array)
    : args.format === "json" ? parseJsonBackup(args.content as string)
    : parseCsv(args.content as string);

  return buildPreview({
    fileName: args.fileName,
    format: args.format,
    rows: sheet.rows,
    warnings: sheet.warnings,
    existing: await loadEvents(),
    generateId: () => Crypto.randomUUID(),
  });
}

/**
 * Writes a previewed import in ONE transaction: any failure rolls everything back, so there is
 * never a partial import. Existing events are only touched when the user chose "update" and the
 * id matches exactly.
 */
export async function commitImport(preview: ImportPreview, policy: DuplicatePolicy): Promise<ImportSummary> {
  const db = await getDb();
  const summary: ImportSummary = { added: 0, updated: 0, skipped: 0, invalid: preview.invalid.length };

  await db.withExclusiveTransactionAsync(async (txn) => {
    // Re-read ids inside the transaction so the decision matches what is really stored.
    const ids = await listEventIds(txn);
    // Counted locally and only copied out on success, so a rollback leaves the summary untouched.
    let added = 0, updated = 0, skipped = 0;
    for (const { event, status } of preview.rows) {
      const exists = ids.has(event.id);
      if (status === "duplicate-content" || (exists && policy === "skip")) {
        skipped++;
      } else if (exists) {
        await upsertEvent(txn, event);
        updated++;
      } else {
        await insertEvent(txn, event);
        ids.add(event.id);
        added++;
      }
    }
    summary.added = added;
    summary.updated = updated;
    summary.skipped = skipped;
  });
  return summary;
}
