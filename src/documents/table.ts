/** Spreadsheets as plain rows of text, for reading and for imports. */
import { parse } from "csv-parse/sync";
import { AppError } from "@/core/errors";
import type { ImportSheet } from "@/imports/types";
import { decodeText } from "./inspect";

const MAX_COLUMNS = 80;

/** A number the way a person would type it. JavaScript's own form can say 1e21, or 0.30000000000000004 for a sum. */
function numberText(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Number.isInteger(value)) return value.toLocaleString("en", { useGrouping: false, maximumFractionDigits: 0 });
  return value.toLocaleString("en", { useGrouping: false, maximumFractionDigits: 6, maximumSignificantDigits: 15, roundingPriority: "lessPrecision" });
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return numberText(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  // Excel dates carry no time zone, and arrive as midnight UTC.
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  return String(value).replaceAll("\u0000", "").trim();
}

/** Drops empty rows and columns at the end, and keeps empty ones in the middle so row numbers still match the file. */
function trim(rows: string[][]): string[][] {
  const width = Math.min(MAX_COLUMNS, rows.reduce((most, row) => Math.max(most, row.findLastIndex((cell) => cell !== "") + 1), 0));
  const last = rows.findLastIndex((row) => row.some((cell) => cell !== ""));
  return rows.slice(0, last + 1).map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ""));
}

function delimiterOf(text: string): string {
  const start = text.split(/\r?\n/, 5).join("\n");
  const count = (mark: string) => start.split(mark).length;
  return [",", ";", "\t", "|"].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

export async function readTable(family: "excel" | "csv", bytes: Buffer): Promise<ImportSheet[]> {
  if (family === "csv") {
    const text = decodeText(bytes);
    if (text === null) throw new AppError("invalid", "This file is not readable as text");
    try {
      const rows: string[][] = parse(text, { bom: true, delimiter: delimiterOf(text), relax_column_count: true, relax_quotes: true, skip_empty_lines: false });
      return [{ name: "Sheet 1", rows: trim(rows.map((row) => row.map(cellText))) }];
    } catch (error) {
      throw new AppError("invalid", `This CSV could not be read: ${(error as Error).message.slice(0, 160)}`);
    }
  }
  const { default: readExcelFile } = await import("read-excel-file/node");
  try {
    const sheets = await readExcelFile(bytes);
    return sheets.map(({ sheet, data }) => ({ name: sheet, rows: trim(data.map((row) => row.map(cellText))) }));
  } catch {
    throw new AppError("invalid", "This Excel file could not be read. Open it, save it again as .xlsx and retry");
  }
}
