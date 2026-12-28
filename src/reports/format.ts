/** How a value in a report is written, for the screen and the PDF alike. */
import { today } from "@/core/context";
import { formatAmount, formatQuantity, money } from "@/core/money";
import { isSnapshot, type ReportOptions } from "./catalogue";
import type { Cell, ColumnType, Fact, ReportDoc, ReportStamp } from "./doc";

export function showDate(date: string, style: ReportOptions["dateStyle"]): string {
  if (style === "iso") return date;
  if (style === "numeric") return date.split("-").reverse().join("/");
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.parse(date));
}

export function showMoney(minor: number, currency: string, style: ReportOptions["moneyStyle"]): string {
  if (style === "symbol") return money(minor, currency).display;
  const plain = formatAmount(Math.abs(minor), currency).replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",");
  return `${minor < 0 ? "-" : ""}${style === "code" ? `${currency} ` : ""}${plain}`;
}

export function showCell(value: Cell | undefined, type: ColumnType, currency: string, options: Pick<ReportOptions, "dateStyle" | "moneyStyle">): string {
  if (value === null || value === undefined) return "";
  // The word "Total" can stand in a column of dates.
  if (typeof value === "string") return type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? showDate(value, options.dateStyle) : value;
  if (type === "money") return showMoney(value, currency, options.moneyStyle);
  if (type === "quantity") return formatQuantity(value).replace(/\B(?=(\d{3})+(?=\.|$))/, ",");
  if (type === "percent") return `${formatQuantity(value)}%`;
  return value.toLocaleString("en");
}

export const showRange = (from: string, to: string, style: ReportOptions["dateStyle"]) => (from === to ? showDate(from, style) : `${showDate(from, style)} to ${showDate(to, style)}`);

/** The days a report covers, or the moment it describes. Papers about one record have neither. */
export function showWhen(doc: Pick<ReportDoc, "kind" | "period">, at: Pick<ReportStamp, "generatedAt" | "timezone">, style: ReportOptions["dateStyle"]): string | null {
  if (doc.period) return showRange(doc.period.from, doc.period.to, style);
  return isSnapshot(doc.kind) ? `As at ${showDate(today(at.timezone, at.generatedAt), style)}` : null;
}

export function showFact({ value, type }: Fact, style: ReportOptions["dateStyle"]): string {
  if (type === "date") return showDate(value, style);
  if (type === "range") return showRange(...(value.split("|") as [string, string]), style);
  return value;
}

export const isNumeric = (type: ColumnType) => type !== "text" && type !== "date";

/** Leaves out what someone chose not to include. What is saved and sent is exactly this. */
export function trimDoc(doc: ReportDoc, { hiddenSections, hiddenColumns }: Pick<ReportOptions, "hiddenSections" | "hiddenColumns">): ReportDoc {
  return {
    ...doc,
    summary: hiddenSections.includes("summary") ? [] : doc.summary,
    sections: doc.sections.flatMap((section) => {
      if (hiddenSections.includes(section.key)) return [];
      const kept = section.columns.map((column, index) => (hiddenColumns.includes(`${section.key}.${column.key}`) ? -1 : index)).filter((index) => index >= 0);
      if (!kept.length) return [];
      const pick = (row: Cell[]) => kept.map((index) => row[index] ?? null);
      return [{ ...section, columns: kept.map((index) => section.columns[index]!), rows: section.rows.map(pick), ...(section.totals && { totals: pick(section.totals) }) }];
    }),
  };
}

export const fileStem = (doc: Pick<ReportDoc, "title" | "business">, reference: string, revision: number) =>
  `${doc.business.isDemo ? "DEMO " : ""}${reference}${revision > 1 ? ` (revision ${revision})` : ""} ${doc.title}`.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120);
