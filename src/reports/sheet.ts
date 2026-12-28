/** The same report as a spreadsheet, with real numbers and dates in the cells so that it can be worked with. */
import { toCsv } from "@/core/csv";
import { formatAmount, formatQuantity } from "@/core/money";
import type { ReportOptions } from "./catalogue";
import type { Cell, ColumnType, ReportDoc, ReportStamp } from "./doc";
import { isNumeric, showFact, showWhen } from "./format";

const plain = (value: Cell | undefined, type: ColumnType, currency: string): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (type === "money") return formatAmount(value, currency);
  return type === "quantity" || type === "percent" ? formatQuantity(value) : String(value);
};

const DATES = { long: "d mmm yyyy", numeric: "dd/mm/yyyy", iso: "yyyy-mm-dd" } as const;
const HEAD = { fontWeight: "bold", backgroundColor: "#e7ebff", textColor: "#12152b" } as const;

export async function reportXlsx(doc: ReportDoc, stamp: ReportStamp, options: Pick<ReportOptions, "dateStyle" | "moneyStyle">): Promise<Buffer> {
  const { default: writeExcelFile } = await import("write-excel-file/node");
  const { currency } = doc;
  const decimals = formatAmount(0, currency).split(".")[1]?.length ?? 0;
  const amount = `#,##0${decimals ? `.${"0".repeat(decimals)}` : ""}`;
  const cell = (value: Cell | undefined, type: ColumnType, more: object = {}) => {
    if (value === null || value === undefined) return Object.keys(more).length ? { value: "", type: String, ...more } : null;
    if (typeof value === "string") {
      // Text is marked as text, so a name that starts with = is never run as a formula.
      return type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? { value: new Date(`${value}T00:00:00Z`), type: Date, format: DATES[options.dateStyle], align: "left", ...more } : { value, type: String, ...more };
    }
    if (type === "percent") return { value: Number(plain(value, type, currency)) / 100, type: Number, format: "0.0%", ...more };
    return { value: Number(plain(value, type, currency)), type: Number, format: type === "money" ? amount : type === "quantity" ? "#,##0.###" : "#,##0", ...more };
  };
  const text = (value: string, more: object = {}) => ({ value, type: String, ...more });

  const when = showWhen(doc, stamp, options.dateStyle);
  const cover: unknown[][] = [
    [text(doc.business.name, { fontWeight: "bold", fontSize: 14 })],
    [text(doc.title, { fontWeight: "bold", fontSize: 12, textColor: "#2743d3" })],
    ...(doc.business.isDemo ? [[text("Demo shop. Every name and figure here is invented.", { textColor: "#8a4b00" })]] : []),
    [],
    [text("Reference"), text(`${stamp.reference}${stamp.revision > 1 ? `, revision ${stamp.revision}` : ""}`)],
    ...(when ? [[text("Period"), text(when)]] : []),
    ...(doc.status ? [[text("Status"), text(doc.status.label)]] : []),
    [text("Currency"), text(currency)],
    [text("Made"), text(new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: stamp.timezone }).format(stamp.generatedAt))],
    [text("Made by"), text(stamp.generatedBy)],
    ...doc.parties.flatMap((party) => [[text(party.label), text(party.name, { fontWeight: "bold" })], ...party.lines.map((line) => [null, text(line)])]),
    ...doc.facts.map((fact) => [text(fact.label), text(showFact(fact, options.dateStyle))]),
    ...(doc.summary.length || doc.totals.length ? [[]] : []),
    ...[...doc.summary, ...doc.totals].map((item) => [text(item.label, item.strong ? { fontWeight: "bold" } : {}), cell(item.value, item.type, { align: "right", ...(item.strong && { fontWeight: "bold" }) })]),
    ...(doc.notes.length ? [[], ...doc.notes.map((note) => [text(note)])] : []),
  ];

  const names = new Set(["summary"]);
  const sheetName = (title: string) => {
    const base = title.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Sheet";
    let name = base;
    for (let copy = 2; names.has(name.toLowerCase()); copy++) name = `${base} ${copy}`;
    names.add(name.toLowerCase());
    return name;
  };
  const sheets = doc.sections.map(({ title, columns, rows, totals, empty }) => ({
    sheet: sheetName(title),
    stickyRowsCount: 1,
    columns: columns.map((column, index) => ({ width: Math.min(48, Math.max(10, column.label.length + 3, ...rows.slice(0, 400).map((row) => plain(row[index], column.type, currency).length + (isNumeric(column.type) ? 5 : 2)))) })),
    data: [
      columns.map((column) => text(column.type === "money" ? `${column.label} (${currency})` : column.label, { ...HEAD, align: isNumeric(column.type) ? "right" : "left", wrap: true })),
      ...(rows.length ? rows.map((row) => columns.map((column, index) => cell(row[index], column.type))) : [[text(empty || "Nothing to show")]]),
      ...(totals ? [columns.map((column, index) => cell(totals[index], column.type, { fontWeight: "bold", topBorderStyle: "thin" }))] : []),
    ],
  }));
  const all = [{ sheet: "Summary", columns: [{ width: 30 }, { width: 34 }], showGridLines: false, data: cover }, ...sheets];
  return writeExcelFile(all as never, { fontFamily: "Arial", fontSize: 10 } as never).toBuffer();
}

/** Plain values under plain headings, one block after another when a report has several tables. */
export function reportCsv(doc: ReportDoc, stamp: ReportStamp): string {
  const { currency } = doc;
  const blocks = doc.sections.map(({ title, columns, rows, totals }) => [
    ...(doc.sections.length > 1 ? [[title]] : []),
    columns.map((column) => (column.type === "money" ? `${column.label} (${currency})` : column.type === "percent" ? `${column.label} (%)` : column.label)),
    ...rows.map((row) => columns.map((column, index) => plain(row[index], column.type, currency))),
    ...(totals && doc.sections.length > 1 ? [columns.map((column, index) => plain(totals[index], column.type, currency))] : []),
  ]);
  const sums = [...doc.summary, ...doc.totals].map((item) => [item.type === "money" ? `${item.label} (${currency})` : item.label, plain(item.value, item.type, currency)]);
  // One table alone is left bare, so that another program can read it straight in.
  if (blocks.length === 1 && !doc.totals.length) return toCsv(blocks[0]!);
  const when = showWhen(doc, stamp, "iso");
  const head = [[doc.title, stamp.reference], [doc.business.name], ...(when ? [["Period", when]] : []), ...sums];
  return toCsv([...head, ...blocks.flatMap((block) => [[], ...block])]);
}
