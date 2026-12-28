/**
 * Finding the figures on an invoice, receipt or quotation. This one uses plain rules: it looks for the usual labels, and
 * keeps a line of goods only when quantity times price really gives the line's total. It proposes; a person decides.
 * An AI reader will be another FieldFinder, and its proposals will go through the same review.
 */
import { AppError } from "@/core/errors";
import { lineTotal, parseAmount, parseQuantity } from "@/core/money";
import type { ExtractedItem, Extraction, FieldName, Found, Source } from "./extraction";
import type { PageText } from "./read";
import { readDate, readDecimal } from "./values";

export interface FindContext {
  kind: string;
  currency: string;
  dateOrder: "dmy" | "mdy";
  businessName: string;
  suppliers: readonly string[];
  customers: readonly string[];
}

export interface FieldFinder {
  name: string;
  /** Null when the document does not look like a paper with figures to check. */
  find(pages: readonly PageText[], context: FindContext): Promise<Extraction | null>;
}

interface Line { page: number | null; text: string; cells: string[] }

const TITLE = /^\W*(tax |sales |proforma |commercial |supplier )?(invoice|receipt|quotation|quote|statement|bill|purchase order|delivery note)\b/i;
const HAS_DIGIT = /\d/;
const DATE = String.raw`\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]{3,9}[\s,-]+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}`;

const sourceOf = (line: Line): Source => ({ page: line.page, quote: line.text.replace(/\s+/g, " ").trim().slice(0, 300) });

/** What follows a label: the rest of its cell, the next cell, or the cell underneath in a table. */
function valuesAfter(lines: Line[], label: RegExp): { value: string; line: Line }[] {
  const found: { value: string; line: Line }[] = [];
  lines.forEach((line, row) => {
    line.cells.forEach((cell, column) => {
      const match = label.exec(cell);
      if (!match) return;
      const rest = cell.slice(match.index + match[0].length).replace(/^[\s:#.\-–]+/, "").trim();
      const beside = line.cells[column + 1]?.replace(/^[\s:#]+/, "").trim();
      const under = lines[row + 1]?.cells[column]?.trim();
      for (const value of [rest, beside, under]) if (value) found.push({ value, line: value === under && value !== beside && value !== rest ? lines[row + 1]! : line });
    });
  });
  return found;
}

function amountOn(line: Line): string | null {
  for (const cell of [...line.cells].reverse()) {
    const whole = readDecimal(cell);
    if (whole !== null) return whole;
    const last = cell.match(/[\d][\d.,]*(?=\D*$)/)?.[0];
    if (last && !cell.trim().endsWith("%")) return readDecimal(last);
  }
  return null;
}

function amountFor(lines: Line[], labels: RegExp[]): Found | undefined {
  for (const label of labels) {
    // The last one on the paper is the final one.
    for (const line of lines.filter((candidate) => label.test(candidate.text)).reverse()) {
      const value = amountOn(line);
      if (value && !value.startsWith("-")) return { value, source: sourceOf(line) };
    }
  }
}

function dateFor(lines: Line[], label: RegExp, order: "dmy" | "mdy"): Found | undefined {
  for (const { value, line } of valuesAfter(lines, label)) {
    const text = value.match(new RegExp(DATE))?.[0];
    const date = text && readDate(text, order);
    if (date) return { value: date, source: sourceOf(line) };
  }
}

const sameWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function known(lines: Line[], names: readonly string[]): Found | undefined {
  // Longest first, so "Northgate Grains" wins over "Northgate".
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const wanted = sameWords(name);
    if (wanted.length < 4) continue;
    const line = lines.find((candidate) => ` ${sameWords(candidate.text)} `.includes(` ${wanted} `));
    if (line) return { value: name, source: sourceOf(line) };
  }
}

function itemOn(line: Line, currency: string): ExtractedItem | null {
  if (/\b(sub\s*-?total|total|vat|tax|balance|amount due|discount|paid|delivery|shipping)\b/i.test(line.cells[0]!)) return null;
  let cells = line.cells;
  if (cells.length < 3) {
    const parts = /^(.*[A-Za-z].*?)\s+(\d[\d,.]*\s*[A-Za-z]*)\s+(\S*\d[\d,.]*)\s+(\S*\d[\d,.]*)$/.exec(line.text.replace(/\t/g, " ").trim());
    if (!parts) return null;
    cells = parts.slice(1) as string[];
  }
  const total = readDecimal(cells.at(-1)!);
  if (!total || total.startsWith("-")) return null;
  const description = cells.slice(0, -1).find((cell) => /\p{L}{2}/u.test(cell) && readDecimal(cell) === null && !/^\d[\d,.]*\s*\p{L}+$/u.test(cell));
  if (!description) return null;
  const numbers = cells.slice(0, -1).flatMap((cell) => readDecimal(cell) ?? readDecimal(cell.match(/^\d[\d,.]*(?=\s*\p{L}+$)/u)?.[0] ?? "") ?? []);
  for (const quantity of numbers) {
    for (const unitCost of numbers) {
      if (numbers.indexOf(quantity) >= numbers.lastIndexOf(unitCost) && quantity !== unitCost) continue;
      if (numbers.length < 2) continue;
      try {
        if (parseQuantity(quantity) > 0 && lineTotal(parseQuantity(quantity), parseAmount(unitCost, currency)) === parseAmount(total, currency)) {
          return { description: description.trim().slice(0, 200), quantity, unitCost, total, source: sourceOf(line) };
        }
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
    }
  }
  return null;
}

export const rulesFinder: FieldFinder = {
  name: "rules",
  async find(pages, context) {
    const lines = pages.flatMap((page) =>
      page.text.split("\n").flatMap((text): Line[] => {
        const cells = text.split("\t").map((cell) => cell.trim()).filter(Boolean);
        return cells.length ? [{ page: page.page, text, cells }] : [];
      }),
    );
    const { currency, dateOrder } = context;
    const fields: Extraction = { items: lines.flatMap((line) => itemOn(line, currency) ?? []).slice(0, 200) };
    const put = (name: FieldName, value: Found | undefined) => value && (fields[name] = value);

    const numbered = valuesAfter(lines, /\b(?:invoice|inv|receipt|bill|quotation|quote|order|ref(?:erence)?|document)\s*(?:no\b|number|num\b|#|ref\b|id\b)\.?/i).find(({ value }) => HAS_DIGIT.test(value.split(/\s/)[0]!));
    put("invoiceNumber", numbered && { value: numbered.value.split(/\s/)[0]!.replace(/[.,;]$/, "").slice(0, 60), source: sourceOf(numbered.line) });
    put("dueDate", dateFor(lines, /\b(?:due date|payment due|due on|due by|pay by|valid until)\b/i, dateOrder));
    put("invoiceDate", dateFor(lines, /\b(?:invoice date|date of issue|issue date|issued on|issued|receipt date|quotation date|date of invoice)\b/i, dateOrder) ?? dateFor(lines.filter((line) => !/\b(due|valid|delivery)\b/i.test(line.text)), /\bdate\b/i, dateOrder));
    put("subtotal", amountFor(lines, [/\bsub\s*-?\s*total\b/i]));
    put("tax", amountFor(lines.filter((line) => !/\b(tax|vat)\s*(id|no|number|reg)|tax invoice/i.test(line.text) && /\d[\d,]*(\.\d+)?\s*$/.test(line.text)), [/\b(?:vat|gst|sales tax|tax)\b/i]));
    put("total", amountFor(lines.filter((line) => !/sub\s*-?\s*total/i.test(line.text)), [/\b(?:grand total|total due|amount due|balance due|total amount|invoice total|total payable)\b/i, /^\W*total\b/i]));
    const terms = valuesAfter(lines, /\b(?:payment terms|terms of payment|terms)\b/i).find(({ value }) => /\p{L}/u.test(value));
    put("paymentTerms", terms && { value: terms.value.slice(0, 120), source: sourceOf(terms.line) });

    const named = (label: RegExp) => {
      const hit = valuesAfter(lines, label).find(({ value }) => /\p{L}{2}/u.test(value) && !/^(address|phone|tel|email|date|invoice)\b/i.test(value));
      return hit && { value: hit.value.slice(0, 120), source: sourceOf(hit.line) };
    };
    const ours = sameWords(context.businessName);
    const incoming = context.kind.startsWith("supplier") || ["expense_receipt", "delivery_note"].includes(context.kind);
    const firstLine = lines.slice(0, 6).find((line) => /\p{L}{3}/u.test(line.cells[0]!) && !TITLE.test(line.cells[0]!) && !HAS_DIGIT.test(line.cells[0]!) && sameWords(line.cells[0]!) !== ours);
    const letterhead = incoming && firstLine ? { value: firstLine.cells[0]!.slice(0, 120), source: sourceOf(firstLine) } : undefined;
    put("supplier", known(lines, context.suppliers) ?? named(/\b(?:supplier|vendor|seller|from)\s*(?:name)?\s*:/i) ?? letterhead);
    put("customer", known(lines, context.customers) ?? named(/\b(?:bill(?:ed)? to|sold to|invoice to|customer|client)\s*(?:name)?\s*:?/i));

    const figures = Boolean(fields.total || fields.items.length || (fields.invoiceNumber && fields.invoiceDate));
    return figures ? fields : null;
  },
};
