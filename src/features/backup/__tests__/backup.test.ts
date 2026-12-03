import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { createTestDb, type TestDb } from "../../../test/sqliteShim";
import { makeEvent } from "../../../test/factories";
import { migrate } from "../../../database/migrations";
import { insertEvent, listEvents } from "../../../database/repositories/events.repository";
import { escapeFormula, eventsToCsv, parseCsv, unescapeFormula } from "../csv.service";
import { commitImport, detectFormat, previewImport } from "../import.service";
import { buildPreview, ImportFileError, MAX_IMPORT_ROWS } from "../importValidation";
import { eventsToJson, parseJsonBackup } from "../json.service";
import { eventsToXlsx, parseXlsx } from "../xlsx.service";

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../../../database/client", () => ({ getDb: async () => h.db }));
vi.mock("expo-crypto", async () => { const { randomUUID } = await import("node:crypto"); return { randomUUID }; });
vi.mock("expo-sqlite", () => ({}));


const T = "2031-05-17T18:30:00+05:00";
const nasty = [
  makeEvent({ id: "a", title: 'Comma, "quotes" and\nnewline', description: "line1\r\nline2, with \"q\"", targetDate: T, category: "Café ☕" }),
  makeEvent({ id: "b", title: "=HYPERLINK(\"http://evil\",\"x\")", description: "+1+1", category: "-neg", color: "#34D399", priority: "LOW" }),
  makeEvent({ id: "c", title: "@SUM(A1)", description: null, targetDate: "2032-01-01T00:00:00Z" }),
  makeEvent({ id: "d", title: "'=already quoted", description: "'+x", priority: "HIGH" }),
  makeEvent({ id: "e", title: "日本語 العربية 🎉", description: null }),
];

describe("CSV", () => {
  it("round-trips every field exactly (unicode, commas, quotes, newlines, empty optionals, offsets)", () => {
    const csv = eventsToCsv(nasty);
    const { rows } = parseCsv(csv);
    const preview = buildPreview({ fileName: "x.csv", format: "csv", rows, existing: [], generateId: () => "gen" });
    expect(preview.invalid).toEqual([]);
    expect(preview.rows.map((r) => r.event)).toEqual(nasty.map((e) => ({ ...e, color: e.color.toUpperCase() })));
  });

  it("protects against formula injection in the file, but not in the data", () => {
    const csv = eventsToCsv(nasty);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'-neg");
    // No text cell starts a field with a bare trigger character.
    const cells = parseCsvRaw(csv);
    for (const row of cells.slice(1)) for (const idx of [0, 1, 2, 4]) expect(row[idx]).not.toMatch(/^[=+\-@]/);
  });

  it("escape/unescape is a lossless pair, including text that already starts with an apostrophe", () => {
    for (const s of ["=1+1", "+1", "-1", "@a", "'=x", "''=x", "'plain", "plain", "", "\t=x", "a=b"]) {
      expect(unescapeFormula(escapeFormula(s))).toBe(s);
    }
  });

  it("starts with a UTF-8 BOM for Excel, and accepts it on import", () => {
    const csv = eventsToCsv([nasty[0]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(parseCsv(csv).rows).toHaveLength(1);
  });

  it("accepts header aliases, different case, extra columns and a semicolon delimiter", () => {
    const text = "Name;DATE;Colour;Priority;Notes;Extra\nParty;2030-01-01T10:00:00Z;#abcdef;high;fun;zzz\n";
    const { rows, warnings } = parseCsv(text);
    const p = buildPreview({ fileName: "a.csv", format: "csv", rows, existing: [], generateId: () => "g1" });
    expect(p.invalid).toEqual([]);
    expect(p.rows[0].event).toMatchObject({ id: "g1", title: "Party", priority: "HIGH", color: "#ABCDEF", description: "fun", category: "Other" });
    expect(warnings.join()).toMatch(/Extra/);
  });

  it("fails with a friendly message for empty files, missing columns and broken quotes", () => {
    expect(() => parseCsv("")).toThrow(ImportFileError);
    expect(() => parseCsv("title,color\nx,#fff000")).toThrow(/targetDate/);
    expect(() => parseCsv('title,targetDate\n"unterminated,2030-01-01T00:00:00Z\n')).toThrow(/quotes/);
  });

  it("enforces the row limit", () => {
    const body = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `T${i},2030-01-01T00:00:00Z`).join("\n");
    expect(() => parseCsv(`title,targetDate\n${body}`)).toThrow(/limit/);
  });
});

function parseCsvRaw(csv: string): string[][] {
  // Independent minimal parse via the library's own raw mode.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Papa = require("papaparse");
  return Papa.parse(csv.slice(1), { skipEmptyLines: true }).data;
}

describe("validation & duplicate rules", () => {
  const base = { fileName: "f", format: "csv" as const, existing: [], generateId: () => "gen" };

  it("rejects bad dates, colors, priorities, titles and explains why", () => {
    const rows = [
      { title: "ok", targetDate: "2030-01-01T10:00:00Z" },
      { title: "no tz", targetDate: "2030-01-01T10:00:00" },
      { title: "us date", targetDate: "01/02/2030" },
      { title: "serial", targetDate: 45000 },
      { title: "", targetDate: "2030-01-01T10:00:00Z" },
      { title: "bad color", targetDate: "2030-01-01T10:00:00Z", color: "#12" },
      { title: "bad prio", targetDate: "2030-01-01T10:00:00Z", priority: "URGENT" },
      { title: "x".repeat(101), targetDate: "2030-01-01T10:00:00Z" },
    ];
    const p = buildPreview({ ...base, rows });
    expect(p.rows).toHaveLength(1);
    expect(p.invalid.map((i) => i.rowNumber)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(p.invalid[0].error).toMatch(/timezone/);
  });

  it("never reinterprets timezones: the exact string is preserved", () => {
    const p = buildPreview({ ...base, rows: [{ title: "t", targetDate: "2030-06-01T09:00:00-07:00" }] });
    expect(p.rows[0].event.targetDate).toBe("2030-06-01T09:00:00-07:00");
  });

  it("flags duplicate ids inside the file and against existing events", () => {
    const existing = [makeEvent({ id: "x1" })];
    const p = buildPreview({
      ...base, existing,
      rows: [
        { id: "x1", title: "exists", targetDate: T },
        { id: "n1", title: "new", targetDate: T },
        { id: "n1", title: "dup in file", targetDate: T },
      ],
    });
    expect(p.counts).toMatchObject({ duplicateId: 1, new: 1, invalid: 1 });
    expect(p.invalid[0].error).toMatch(/duplicate id/);
  });

  it("without ids, matches on title (case-insensitive) + same instant, even across offsets", () => {
    const existing = [makeEvent({ id: "x1", title: "Birthday", targetDate: "2030-01-01T10:00:00Z" })];
    const p = buildPreview({
      ...base, existing,
      rows: [
        { title: "  birthday ", targetDate: "2030-01-01T15:00:00+05:00" }, // same instant
        { title: "Birthday", targetDate: "2030-01-02T10:00:00Z" },        // different date
      ],
    });
    expect(p.rows.map((r) => r.status)).toEqual(["duplicate-content", "new"]);
  });
});

describe("JSON backup", () => {
  it("round-trips all fields losslessly", () => {
    const { rows } = parseJsonBackup(eventsToJson(nasty));
    const p = buildPreview({ fileName: "b.json", format: "json", rows, existing: [], generateId: () => "g" });
    expect(p.invalid).toEqual([]);
    expect(p.rows.map((r) => r.event)).toEqual(nasty.map((e) => ({ ...e, color: e.color.toUpperCase() })));
  });

  it("is versioned and contains no account or subscription fields", () => {
    const parsed = JSON.parse(eventsToJson([nasty[0]]));
    expect(parsed).toMatchObject({ format: "ticktoo-backup", version: 1 });
    expect(Object.keys(parsed).sort()).toEqual(["events", "exportedAt", "format", "version"]);
    expect(JSON.stringify(parsed)).not.toMatch(/token|password|entitlement|customer/i);
  });

  it("rejects other JSON, invalid JSON and newer versions", () => {
    expect(() => parseJsonBackup("nope")).toThrow(ImportFileError);
    expect(() => parseJsonBackup('{"hello":1}')).toThrow(/not a TickToo backup/);
    expect(() => parseJsonBackup('{"format":"ticktoo-backup","version":99,"events":[]}')).toThrow(/newer/);
  });
});

describe("XLSX", () => {
  it("round-trips every field exactly, including unicode, newlines and formula-looking text", () => {
    const bytes = eventsToXlsx(nasty);
    expect(bytes[0]).toBe(0x50); // zip "PK"
    const { rows } = parseXlsx(bytes);
    const p = buildPreview({ fileName: "x.xlsx", format: "xlsx", rows, existing: [], generateId: () => "g" });
    expect(p.invalid).toEqual([]);
    expect(p.rows.map((r) => r.event)).toEqual(nasty.map((e) => ({ ...e, color: e.color.toUpperCase() })));
  });

  it("writes text as inline strings so spreadsheet apps never treat it as a formula", () => {
    const bytes = eventsToXlsx([nasty[1]]);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { unzipSync, strFromU8 } = require("fflate");
    const sheet = strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('t="inlineStr"');
    expect(sheet).not.toContain("<f>");
  });

  it("reads a spreadsheet written by another tool: shared strings, numbers, sparse cells, formulas", () => {
    const sheet =
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="D2"><f>1+1</f><v>2</v></c></row>' +
      '<row r="3"><c r="A3"><v>2026</v></c><c r="B3" t="s"><v>4</v></c></row>' +
      "</sheetData></worksheet>";
    const shared =
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      "<si><t>Title</t></si><si><t>Target Date</t></si><si><t>Notes</t></si>" +
      '<si><r><t>Rich </t></r><r><t>text</t></r></si><si><t>2030-01-01T10:00:00Z</t></si></sst>';
    const bytes = zipSync({
      "xl/workbook.xml": strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId9"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="x" Target="worksheets/data.xml"/></Relationships>'),
      "xl/sharedStrings.xml": strToU8(shared),
      "xl/worksheets/data.xml": strToU8(sheet),
    });
    const { rows } = parseXlsx(bytes);
    const p = buildPreview({ fileName: "o.xlsx", format: "xlsx", rows, existing: [], generateId: () => "g" });
    expect(p.rows.map((r) => r.event.title)).toEqual(["Rich text", "2026"]);
    expect(p.rows[0].event.description).toBe("2"); // the formula was NOT evaluated; its cached value is read as plain text
  });

  it("rejects non-xlsx input and zip files without a workbook", () => {
    expect(() => parseXlsx(new Uint8Array([1, 2, 3, 4]))).toThrow(ImportFileError);
    expect(() => parseXlsx(zipSync({ "hello.txt": strToU8("hi") }))).toThrow(ImportFileError);
  });

  it("rejects date-typed numeric cells instead of guessing a timezone", () => {
    const sheet =
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row><c r="A1" t="inlineStr"><is><t>title</t></is></c><c r="B1" t="inlineStr"><is><t>targetDate</t></is></c></row>' +
      '<row><c r="A2" t="inlineStr"><is><t>x</t></is></c><c r="B2"><v>46023.5</v></c></row>' +
      "</sheetData></worksheet>";
    const bytes = zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheet), "xl/workbook.xml": strToU8("<workbook/>") });
    const { rows } = parseXlsx(bytes);
    const p = buildPreview({ fileName: "d.xlsx", format: "xlsx", rows, existing: [], generateId: () => "g" });
    expect(p.rows).toHaveLength(0);
    expect(p.invalid[0].error).toMatch(/ISO-8601/);
  });
});

describe("import service (transactional)", () => {
  let db: TestDb;
  beforeEach(async () => {
    db = createTestDb();
    await migrate(db as never);
    h.db = db;
  });

  const preview = async (events: ReturnType<typeof makeEvent>[]) =>
    previewImport({ fileName: "b.json", size: 100, format: "json", content: eventsToJson(events) });

  it("detects formats from the extension and from file signatures", () => {
    expect(detectFormat("A.CSV", new Uint8Array([0]))).toBe("csv");
    expect(detectFormat("a.xlsx", new Uint8Array([0]))).toBe("xlsx");
    expect(detectFormat("noext", new Uint8Array([0x50, 0x4b, 3, 4]))).toBe("xlsx");
    expect(detectFormat("noext", new Uint8Array([0x7b]))).toBe("json");
    expect(detectFormat("noext", new Uint8Array([0x61]))).toBe("csv");
  });

  it("rejects oversized files before parsing", async () => {
    await expect(previewImport({ fileName: "big.csv", size: 6 * 1024 * 1024, format: "csv", content: "" })).rejects.toThrow(/limit/);
  });

  it("adds new events, skips existing ones by default, and never deletes anything", async () => {
    await insertEvent(db, makeEvent({ id: "keep", title: "Local version" }));
    await insertEvent(db, makeEvent({ id: "untouched" }));
    const p = await preview([makeEvent({ id: "keep", title: "File version" }), makeEvent({ id: "fresh" })]);
    const summary = await commitImport(p, "skip");
    expect(summary).toEqual({ added: 1, updated: 0, skipped: 1, invalid: 0 });
    const all = await listEvents(db);
    expect(all.map((e) => e.id).sort()).toEqual(["fresh", "keep", "untouched"]);
    expect(all.find((e) => e.id === "keep")!.title).toBe("Local version");
  });

  it("updates matching ids only when the user chooses update", async () => {
    await insertEvent(db, makeEvent({ id: "keep", title: "Local version" }));
    const p = await preview([makeEvent({ id: "keep", title: "File version" })]);
    expect(await commitImport(p, "update")).toEqual({ added: 0, updated: 1, skipped: 0, invalid: 0 });
    expect((await listEvents(db))[0].title).toBe("File version");
  });

  it("rolls back everything if any write fails: no partial import", async () => {
    await insertEvent(db, makeEvent({ id: "existing" }));
    const p = await preview([makeEvent({ id: "n1" }), makeEvent({ id: "n2" }), makeEvent({ id: "n3" })]);
    let writes = 0;
    db.failWhen((sql) => sql.startsWith("INSERT INTO events") && ++writes === 3);
    await expect(commitImport(p, "skip")).rejects.toThrow("simulated database failure");
    db.failWhen(null);
    expect((await listEvents(db)).map((e) => e.id)).toEqual(["existing"]);
  });

  it("reports invalid rows in the summary but still imports the valid ones", async () => {
    const p = await previewImport({
      fileName: "m.csv", size: 50, format: "csv",
      content: "title,targetDate\nGood,2030-01-01T10:00:00Z\nBad,not-a-date\n",
    });
    expect(await commitImport(p, "skip")).toEqual({ added: 1, updated: 0, skipped: 0, invalid: 1 });
  });
});
