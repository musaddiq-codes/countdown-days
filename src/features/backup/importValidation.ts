import type { CountdownEvent } from "../../types";
import { parseEventRecord } from "../events/events.schema";

/**
 * Shared validation for every import format (CSV, XLSX, JSON).
 *
 * Stable column names (also the export headers):
 *   id, title, description, targetDate, category, priority, color, createdAt, updatedAt
 *
 * Dates must be ISO-8601 WITH a timezone/offset (e.g. 2027-01-15T18:30:00Z or ...+05:00) and are
 * stored exactly as written, so the absolute moment is never reinterpreted in another timezone.
 * Required: title, targetDate. Optional columns get defaults (see `DEFAULTS`).
 */

export const EXPORT_COLUMNS = [
  "id", "title", "description", "targetDate", "category", "priority", "color", "createdAt", "updatedAt",
] as const;
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

/** A problem with the file as a whole (as opposed to one bad row). The message is shown to the user. */
export class ImportFileError extends Error {}

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export const DEFAULTS = { category: "Other", priority: "MEDIUM", color: "#8B5CF6" } as const;

/** Header aliases, compared after lower-casing and removing every non-alphanumeric character. */
const ALIASES: Record<ExportColumn, string[]> = {
  id: ["id", "eventid"],
  title: ["title", "name", "event", "eventtitle"],
  description: ["description", "desc", "notes", "details"],
  targetDate: ["targetdate", "date", "datetime", "targetdatetime", "enddate", "duedate", "due"],
  category: ["category", "type", "group"],
  priority: ["priority", "importance"],
  color: ["color", "colour"],
  createdAt: ["createdat", "created"],
  updatedAt: ["updatedat", "updated", "modified", "modifiedat"],
};

const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export type RawRow = Partial<Record<ExportColumn, unknown>>;

/** Maps arbitrary header names to the canonical columns. Returns the mapping and any unknown headers. */
export function mapHeaders(headers: string[]): { map: Map<string, ExportColumn>; unknown: string[]; missingRequired: ExportColumn[] } {
  const map = new Map<string, ExportColumn>();
  const unknown: string[] = [];
  const seen = new Set<ExportColumn>();
  for (const header of headers) {
    const norm = normalizeHeader(header);
    const column = (Object.keys(ALIASES) as ExportColumn[]).find((c) => ALIASES[c].includes(norm));
    if (column && !seen.has(column)) {
      map.set(header, column);
      seen.add(column);
    } else if (header.trim() !== "") unknown.push(header);
  }
  const missingRequired = (["title", "targetDate"] as const).filter((c) => !seen.has(c));
  return { map, unknown, missingRequired };
}

export type RowStatus = "new" | "duplicate-id" | "duplicate-content";

export type PreviewRow = { rowNumber: number; event: CountdownEvent; status: RowStatus };
export type InvalidRow = { rowNumber: number; error: string };

export type ImportPreview = {
  fileName: string;
  format: "csv" | "xlsx" | "json";
  totalRows: number;
  rows: PreviewRow[];
  invalid: InvalidRow[];
  warnings: string[];
  counts: { new: number; duplicateId: number; duplicateContent: number; invalid: number };
};

const str = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "string" ? v : String(v));

/** Friendlier wording than the raw schema issue for the mistakes people actually make. */
function friendly(error: string): string {
  if (error.startsWith("targetDate") || error.startsWith("createdAt") || error.startsWith("updatedAt")) {
    const field = error.split(":")[0];
    return `${field} must be an ISO-8601 date with a timezone, e.g. 2027-01-15T18:30:00Z or 2027-01-15T18:30:00+05:00`;
  }
  if (error.startsWith("priority")) return "priority must be LOW, MEDIUM or HIGH";
  if (error.startsWith("color")) return "color must look like #8B5CF6";
  if (error.startsWith("title")) return "title is required (1–100 characters)";
  if (error.startsWith("category")) return "category must be 1–40 characters";
  if (error.startsWith("description")) return "description is limited to 1000 characters";
  if (error.startsWith("id")) return "id must be 1–100 characters";
  return error;
}

/**
 * Validates canonical rows and classifies them against what is already stored.
 * Nothing is written here: this only builds the preview.
 */
export function buildPreview(args: {
  fileName: string;
  format: ImportPreview["format"];
  rows: RawRow[];
  existing: CountdownEvent[];
  generateId: () => string;
  now?: Date;
  warnings?: string[];
}): ImportPreview {
  const { fileName, format, rows, existing, generateId } = args;
  const nowIso = (args.now ?? new Date()).toISOString();
  const warnings = [...(args.warnings ?? [])];

  const existingIds = new Set(existing.map((e) => e.id));
  // Fallback duplicate rule for rows WITHOUT an id: same title (case-insensitive) and same instant.
  const contentKey = (title: string, targetDate: string) => `${title.trim().toLowerCase()}|${Date.parse(targetDate)}`;
  const existingContent = new Set(existing.map((e) => contentKey(e.title, e.targetDate)));

  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const valid: PreviewRow[] = [];
  const invalid: InvalidRow[] = [];

  rows.forEach((raw, index) => {
    const rowNumber = index + 1;
    const rawId = str(raw.id).trim();
    const hasId = rawId !== "";
    const createdAt = str(raw.createdAt).trim() || nowIso;
    const candidate = {
      id: hasId ? rawId : generateId(),
      title: str(raw.title),
      description: str(raw.description),
      targetDate: str(raw.targetDate).trim(),
      category: str(raw.category).trim() || DEFAULTS.category,
      priority: (str(raw.priority).trim() || DEFAULTS.priority).toUpperCase(),
      color: ((c) => (c ? (c.startsWith("#") ? c : `#${c}`) : DEFAULTS.color))(str(raw.color).trim()),
      createdAt,
      updatedAt: str(raw.updatedAt).trim() || createdAt,
    };
    const parsed = parseEventRecord(candidate);
    if (!parsed.ok) {
      invalid.push({ rowNumber, error: friendly(parsed.error) });
      return;
    }
    const event = parsed.event;

    if (hasId) {
      if (seenIds.has(event.id)) {
        invalid.push({ rowNumber, error: `duplicate id "${event.id}" appears earlier in this file` });
        return;
      }
      seenIds.add(event.id);
      valid.push({ rowNumber, event, status: existingIds.has(event.id) ? "duplicate-id" : "new" });
      return;
    }

    const key = contentKey(event.title, event.targetDate);
    if (seenContent.has(key)) {
      invalid.push({ rowNumber, error: "same title and date as an earlier row in this file" });
      return;
    }
    seenContent.add(key);
    valid.push({ rowNumber, event, status: existingContent.has(key) ? "duplicate-content" : "new" });
  });

  const counts = {
    new: valid.filter((r) => r.status === "new").length,
    duplicateId: valid.filter((r) => r.status === "duplicate-id").length,
    duplicateContent: valid.filter((r) => r.status === "duplicate-content").length,
    invalid: invalid.length,
  };
  return { fileName, format, totalRows: rows.length, rows: valid, invalid, warnings, counts };
}
