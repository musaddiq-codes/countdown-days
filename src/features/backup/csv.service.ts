import Papa from "papaparse";
import type { CountdownEvent } from "../../types";
import { EXPORT_COLUMNS, ImportFileError, MAX_IMPORT_ROWS, mapHeaders, type RawRow } from "./importValidation";

/**
 * CSV import/export (RFC 4180 via PapaParse: quoted fields, commas, escaped quotes and newlines
 * inside quotes are all handled; never a naive split(",")).
 *
 * Files are UTF-8 with a BOM on export so Excel opens Unicode text correctly.
 *
 * Spreadsheet formula-injection protection: any TEXT cell (id, title, description, category) that
 * starts with = + - @ (or a tab / carriage return) gets a leading apostrophe on export, so Excel,
 * Sheets and LibreOffice show it as plain text instead of running it. Import strips exactly one
 * leading apostrophe from cells shaped like  '+ one-or-more apostrophes + trigger character, so the
 * round trip returns the original text. Nothing in an imported file is ever evaluated.
 */

const BOM = "\uFEFF";
const NEEDS_ESCAPE = /^'*[=+\-@\t\r]/;
const WAS_ESCAPED = /^'+[=+\-@\t\r]/;

export const escapeFormula = (value: string) => (NEEDS_ESCAPE.test(value) ? `'${value}` : value);
export const unescapeFormula = (value: string) => (WAS_ESCAPED.test(value) ? value.slice(1) : value);

const TEXT_COLUMNS = new Set<string>(["id", "title", "description", "category"]);

export function eventsToRows(events: CountdownEvent[]): string[][] {
  return events.map((e) => EXPORT_COLUMNS.map((column) => {
    const value = column === "description" ? (e.description ?? "") : String(e[column]);
    return TEXT_COLUMNS.has(column) ? escapeFormula(value) : value;
  }));
}

export function eventsToCsv(events: CountdownEvent[]): string {
  const csv = Papa.unparse(
    { fields: [...EXPORT_COLUMNS], data: eventsToRows(events) },
    { newline: "\r\n", escapeFormulae: false },
  );
  return BOM + csv;
}

export type ParsedSheet = { rows: RawRow[]; warnings: string[] };


/** Maps header-keyed string rows to canonical columns and strips the formula-protection apostrophes. */
export function canonicalizeRows(
  headers: string[],
  records: Record<string, unknown>[],
  options: { unescape: boolean } = { unescape: true },
): ParsedSheet {
  const { map, unknown, missingRequired } = mapHeaders(headers);
  if (missingRequired.length > 0) {
    throw new ImportFileError(
      `Missing required column${missingRequired.length > 1 ? "s" : ""}: ${missingRequired.join(", ")}. ` +
      `Expected headers: ${EXPORT_COLUMNS.join(", ")}.`,
    );
  }
  if (records.length > MAX_IMPORT_ROWS) {
    throw new ImportFileError(`This file has ${records.length} rows; the limit is ${MAX_IMPORT_ROWS} per import.`);
  }
  const rows = records.map((record) => {
    const row: RawRow = {};
    for (const [header, column] of map) {
      const value = record[header];
      row[column] = options.unescape && typeof value === "string" && TEXT_COLUMNS.has(column) ? unescapeFormula(value) : value;
    }
    return row;
  });
  const warnings = unknown.length ? [`Ignored unrecognised column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`] : [];
  return { rows, warnings };
}

export function parseCsv(text: string): ParsedSheet {
  const body = text.startsWith(BOM) ? text.slice(1) : text;
  if (body.trim() === "") throw new ImportFileError("The file is empty.");

  const result = Papa.parse<Record<string, string>>(body, { header: true, skipEmptyLines: "greedy" });
  if (result.errors.some((e) => e.type === "Quotes")) {
    throw new ImportFileError("The CSV is malformed (unbalanced quotes). Re-export it from the source and try again.");
  }
  const headers = result.meta.fields ?? [];
  if (headers.length === 0) throw new ImportFileError("No header row found. The first line must contain column names.");
  const { rows, warnings } = canonicalizeRows(headers, result.data);
  const mismatched = new Set(result.errors.filter((e) => e.type === "FieldMismatch").map((e) => e.row)).size;
  if (mismatched > 0) warnings.push(`${mismatched} row(s) had a different number of columns than the header; they may be flagged invalid.`);
  return { rows, warnings };
}
