import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import type { CountdownEvent } from "../../types";
import { canonicalizeRows, type ParsedSheet } from "./csv.service";
import { EXPORT_COLUMNS, ImportFileError, MAX_IMPORT_ROWS } from "./importValidation";

/**
 * Minimal .xlsx (Office Open XML) writer/reader built on fflate (zip) + fast-xml-parser (XML):
 * pure JavaScript, no native code, no formula engine.
 *
 *  - Export writes one sheet ("Countdowns"); every value is an inline STRING cell, so a spreadsheet
 *    app can never treat text such as "=1+1" as a formula, and ISO timestamps stay exact text.
 *  - Import reads only cell VALUES of the first sheet. Formulas are never evaluated (a cached
 *    result may be read as plain text). Numeric/date-typed cells in the date columns are rejected
 *    by validation rather than guessed, because a spreadsheet serial number carries no timezone.
 *  - Only the handful of parts we need are unzipped, each capped in size (zip-bomb guard).
 */

const MAX_PART_BYTES = 20 * 1024 * 1024;
const SHEET_NAME = "Countdowns";

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// Characters that are illegal in XML 1.0 are dropped; everything else (incl. newlines) is kept.
const ILLEGAL_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const escapeXml = (s: string) =>
  s.replace(ILLEGAL_XML, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    .replace(/\r/g, "&#13;");

/** 0 -> A, 25 -> Z, 26 -> AA */
const columnName = (index: number) => {
  let n = index;
  let name = "";
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
};

const columnIndex = (ref: string) => {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function sheetXml(rows: string[][]): string {
  const body = rows.map((cells, r) => {
    const cs = cells.map((value, c) =>
      value === ""
        ? ""
        : `<c r="${columnName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`,
    ).join("");
    return `<row r="${r + 1}">${cs}</row>`;
  }).join("");
  return `${XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export function eventsToXlsx(events: CountdownEvent[]): Uint8Array {
  const rows: string[][] = [
    [...EXPORT_COLUMNS],
    ...events.map((e) => EXPORT_COLUMNS.map((c) => (c === "description" ? (e.description ?? "") : String(e[c])))),
  ];
  return zipSync({
    "[Content_Types].xml": strToU8(
      `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `</Types>`),
    "_rels/.rels": strToU8(
      `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`),
    "xl/workbook.xml": strToU8(
      `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets><sheet name="${SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(
      `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `</Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(sheetXml(rows)),
  }, { level: 6 });
}

// ---------------------------------------------------------------------------------------------
// Reading

const ARRAY_TAGS = new Set(["row", "c", "si", "sheet", "Relationship", "r", "t"]);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  removeNSPrefix: true,
  htmlEntities: true, // decodes numeric references such as &#13; (carriage return)
  isArray: (name) => ARRAY_TAGS.has(name),
});

type XmlNode = Record<string, unknown>;
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : v === undefined ? [] : [v as T]);

/** Text of a <t> element, which fast-xml-parser gives as a string or { "#text", attrs }. */
function textOf(t: unknown): string {
  if (typeof t === "string") return t;
  if (t && typeof t === "object") {
    const v = (t as XmlNode)["#text"];
    return typeof v === "string" ? v : "";
  }
  return "";
}

/** Joined text of a shared-string / inline-string item (plain <t> or rich-text <r><t> runs). */
function itemText(item: unknown): string {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  const node = item as XmlNode;
  const direct = asArray(node.t).map(textOf).join("");
  const runs = asArray<XmlNode>(node.r).map((run) => asArray(run.t).map(textOf).join("")).join("");
  return direct + runs;
}

function parseXml(part: Uint8Array | undefined, what: string): XmlNode {
  if (!part) throw new ImportFileError(`This is not a valid .xlsx file (missing ${what}).`);
  try {
    return parser.parse(strFromU8(part)) as XmlNode;
  } catch {
    throw new ImportFileError(`This is not a valid .xlsx file (${what} is unreadable).`);
  }
}

export function parseXlsx(bytes: Uint8Array): ParsedSheet {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, {
      filter: (f) =>
        (f.name === "xl/workbook.xml" || f.name === "xl/_rels/workbook.xml.rels" || f.name === "xl/sharedStrings.xml" ||
          /^xl\/worksheets\/[^/]+\.xml$/.test(f.name)) && f.originalSize <= MAX_PART_BYTES,
    });
  } catch {
    throw new ImportFileError("This is not a valid .xlsx file, or it is too large.");
  }

  // Locate the first sheet via workbook.xml + its relationships; fall back to sheet1.xml.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbook = parseXml(parts["xl/workbook.xml"], "workbook.xml") as { workbook?: { sheets?: { sheet?: XmlNode[] } } };
  const firstSheet = asArray<XmlNode>(workbook.workbook?.sheets?.sheet)[0];
  const relId = firstSheet?.["@_id"];
  if (typeof relId === "string" && parts["xl/_rels/workbook.xml.rels"]) {
    const rels = parseXml(parts["xl/_rels/workbook.xml.rels"], "workbook relationships") as { Relationships?: { Relationship?: XmlNode[] } };
    const rel = asArray<XmlNode>(rels.Relationships?.Relationship).find((r) => r["@_Id"] === relId);
    const target = rel?.["@_Target"];
    if (typeof target === "string") sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  }

  const shared: string[] = parts["xl/sharedStrings.xml"]
    ? asArray<unknown>(((parseXml(parts["xl/sharedStrings.xml"], "sharedStrings.xml") as { sst?: { si?: unknown[] } }).sst)?.si).map(itemText)
    : [];

  const sheet = parseXml(parts[sheetPath], "the first worksheet") as { worksheet?: { sheetData?: { row?: XmlNode[] } } };
  const xmlRows = asArray<XmlNode>(sheet.worksheet?.sheetData?.row);
  if (xmlRows.length === 0) throw new ImportFileError("The first sheet is empty.");
  if (xmlRows.length - 1 > MAX_IMPORT_ROWS) {
    throw new ImportFileError(`This sheet has ${xmlRows.length - 1} rows; the limit is ${MAX_IMPORT_ROWS} per import.`);
  }

  const grid: string[][] = xmlRows.map((row) => {
    const cells: string[] = [];
    asArray<XmlNode>(row.c).forEach((cell, i) => {
      const ref = cell["@_r"];
      const col = typeof ref === "string" ? columnIndex(ref) : i;
      const type = cell["@_t"];
      let value = "";
      if (type === "s") value = shared[Number(textOf(cell.v))] ?? "";
      else if (type === "inlineStr") value = itemText(cell.is);
      else if (type === "e") value = "";
      else value = textOf(cell.v); // numbers, booleans, cached formula results: read as text, never evaluated
      cells[col] = value;
    });
    return Array.from(cells, (v) => v ?? "");
  });

  const headerRow = grid.findIndex((cells) => cells.some((c) => c.trim() !== ""));
  if (headerRow < 0) throw new ImportFileError("The first sheet is empty.");
  const headers = grid[headerRow].map((h) => h.trim());
  const records = grid.slice(headerRow + 1)
    .filter((cells) => cells.some((c) => c.trim() !== ""))
    .map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""])));

  // No apostrophe-stripping here: exported .xlsx text cells are real strings, not escaped.
  return canonicalizeRows(headers.filter((h) => h !== ""), records, { unescape: false });
}
