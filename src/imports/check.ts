/**
 * Checks every row of a spreadsheet against the rules the records have to follow, and against what is already here.
 * It changes nothing. The preview and the import itself both run it, so what someone was shown is what gets saved, or
 * the import stops.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/core/errors";
import { lineTotal, parseAmount, parseQuantity, safeInteger } from "@/core/money";
import { saleTotals } from "@/core/sale-math";
import { readDate, readDecimal } from "@/documents/values";
import { IMPORTS } from "./fields";
import type { ImportKind, ImportSettings, ImportSheet } from "./types";

export type RowStatus = "ready" | "update" | "duplicate" | "error" | "excluded";

export interface Problem {
  field: string | null;
  text: string;
}

export interface CheckedRow {
  /** As the spreadsheet numbers it, from 1. */
  number: number;
  /** What each field holds after corrections, as text. */
  values: Record<string, string>;
  status: RowStatus;
  problems: Problem[];
  /** Ready to write. Only on rows that will be saved. For a sale of several rows it is on the first one. */
  plan?: Plan;
  /** The first row of the sale this row belongs to. */
  group?: number;
  fingerprint?: string;
}

interface KnownProduct { id: string; name: string; sku: string | null; barcode: string | null; costPriceMinor: number; hasHistory: boolean; active: boolean }
interface KnownParty { id: string; name: string; phone: string | null; email: string | null }

/** What is already in the records. */
export interface Known {
  currency: string;
  today: string;
  products: KnownProduct[];
  customers: KnownParty[];
  suppliers: KnownParty[];
  expenseCategories: { slug: string; name: string }[];
  /** Fingerprints of rows brought in before whose records still stand. */
  imported: Set<string>;
  sales: { number: number; reference: string | null; occurredOn: string; totalMinor: number; customerId: string | null }[];
  expenses: { occurredOn: string; amountMinor: number; description: string }[];
}

type Method = "cash" | "transfer" | "card" | "other";
export type Plan =
  | { type: "product"; productId?: string; name: string; sku?: string; barcode?: string; category?: string; unit?: string; description?: string; salePriceMinor: number; costPriceMinor: number; openingMilli: number; reorderLevelMilli?: number }
  | { type: "stock"; productId: string; quantityMilli: number; unitCostMinor?: number }
  | { type: "party"; name: string; phone?: string; email?: string; address?: string; notes?: string; contactPerson?: string; category?: string; paymentTerms?: string }
  | { type: "expense"; occurredOn: string; description: string; amountMinor: number; category: string; method: Method; supplierId?: string; documentRef?: string; notes?: string }
  | {
      type: "sale"; occurredOn: string; customerId?: string; reference?: string; method: Method; paidMinor: number; rows: number[];
      totals: ReturnType<typeof saleTotals>;
      lines: { productId: string; productName: string; quantityMilli: number; unitPriceMinor: number; lineTotalMinor: number; lineCostMinor: number }[];
    };

const LIMITS: Record<string, number> = { sku: 60, barcode: 60, unit: 20, phone: 40, reference: 60, description: 1000, notes: 300, address: 300, category: 60 };
const email = z.email();
const key = (text: string | null | undefined) => (text ?? "").toLowerCase().replace(/\s+/g, " ").trim();
/** The last nine digits, which are the same with or without the country code. */
const phoneKey = (text: string | null | undefined) => { const digits = (text ?? "").replace(/\D/g, ""); return digits.length >= 7 ? digits.slice(-9) : ""; };
const hash = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

function indexBy<T>(rows: readonly T[], ...keys: ((row: T) => string)[]): Map<string, T | null> {
  const index = new Map<string, T | null>();
  for (const of of keys) {
    const pass = new Map<string, T | null>();
    // Two records with the same name can't be told apart, which is null here rather than a guess.
    for (const row of rows) if (of(row)) pass.set(of(row), pass.has(of(row)) ? null : row);
    for (const [name, row] of pass) if (!index.has(name)) index.set(name, row);
  }
  return index;
}

export interface Checked {
  rows: CheckedRow[];
  counts: Record<RowStatus, number>;
  /** Required fields that have no column yet. Nothing can be checked until they do. */
  missing: string[];
  /** How many records would be saved. For sales this is fewer than the rows. */
  records: number;
}

export function checkImport(kind: ImportKind, sheet: ImportSheet, settings: ImportSettings, known: Known): Checked {
  const { fields } = IMPORTS[kind];
  const { mapping, corrections } = settings;
  const missing = fields.filter((field) => field.required && mapping[field.key] === undefined).map((field) => field.label);
  const [excluded, allowed] = [new Set(settings.excluded), new Set(settings.allowed)];
  const rows: CheckedRow[] = [];
  const parsed = new Map<number, Record<string, any>>();

  for (let index = settings.headerRow + 1; index < sheet.rows.length; index++) {
    const cells = sheet.rows[index]!;
    if (!cells.some(Boolean)) continue;
    const number = index + 1;
    const values: Record<string, string> = {};
    const problems: Problem[] = [];
    const read: Record<string, any> = {};
    for (const field of fields) {
      const column = mapping[field.key];
      const value = corrections[number]?.[field.key] ?? (column === undefined ? "" : (cells[column] ?? ""));
      values[field.key] = value;
      const wrong = (text: string) => problems.push({ field: field.key, text: `${field.label}: ${text}` });
      if (!value.trim()) {
        if (field.required) wrong("missing");
        continue;
      }
      try {
        if (field.type === "text") {
          const limit = LIMITS[field.key] ?? 120;
          if (value.length > limit) wrong(`longer than ${limit} letters`);
          else read[field.key] = value.replace(/\s+/g, " ").trim();
        } else if (field.type === "date") {
          const date = readDate(value, settings.dateOrder);
          if (!date) wrong(`"${value}" is not a date`);
          else if (date > known.today) wrong(`${date} is in the future`);
          else read[field.key] = date;
        } else if (field.type === "method") {
          read[field.key] = /cash/i.test(value) ? "cash" : /transfer|bank|ussd|wire|mobile|momo|m-?pesa/i.test(value) ? "transfer" : /card|pos|visa|master|verve/i.test(value) ? "card" : "other";
        } else {
          const decimal = readDecimal(value);
          if (decimal === null) wrong(`"${value}" is not a number`);
          else if (decimal.startsWith("-")) wrong("can't be below zero");
          else read[field.key] = field.type === "amount" ? parseAmount(decimal, known.currency) : parseQuantity(decimal);
        }
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        wrong(error.message.replace(/^\w+ "[^"]*" /, ""));
      }
    }
    if (/^(grand |sub ?)?totals?\b/i.test(values[fields.find((field) => field.type === "text" && field.required)?.key ?? ""] ?? "")) problems.push({ field: null, text: "This looks like a total, not a record. Leave it out" });
    if (read.email && !email.safeParse(read.email).success) problems.push({ field: "email", text: `Email: "${read.email}" is not an email address` });
    parsed.set(number, read);
    // Whatever is wrong with a row someone left out no longer matters.
    rows.push(excluded.has(number) ? { number, values, problems: [], status: "excluded" } : { number, values, problems, status: problems.length ? "error" : "ready" });
  }

  if (!missing.length) CHECKS[kind](rows.filter((row) => row.status !== "excluded"), (row) => parsed.get(row.number)!, known, settings);
  // Saying yes to one row of a sale says yes to the sale.
  const allowedSales = new Set(rows.filter((row) => row.group && allowed.has(row.number)).map((row) => row.group));
  for (const row of rows) {
    if (row.status === "duplicate" && (allowed.has(row.number) || allowedSales.has(row.group)) && (row.plan || row.group)) row.status = "ready";
    if (row.status !== "ready" && row.status !== "update") delete row.plan;
  }
  const counts: Record<RowStatus, number> = { ready: 0, update: 0, duplicate: 0, error: 0, excluded: 0 };
  for (const row of rows) counts[row.status] += 1;
  return { rows, counts, missing, records: missing.length ? 0 : rows.filter((row) => row.plan).length };
}

type Check = (rows: CheckedRow[], read: (row: CheckedRow) => Record<string, any>, known: Known, settings: ImportSettings) => void;

const fail = (row: CheckedRow, field: string | null, text: string) => {
  row.problems.push({ field, text });
  row.status = "error";
};
const repeat = (row: CheckedRow, text: string) => {
  row.problems.push({ field: null, text });
  row.status = "duplicate";
};

/** Finds a product by code, then barcode, then name. */
function productFinder(known: Known) {
  const index = indexBy(known.products, (product) => key(product.sku), (product) => key(product.barcode), (product) => key(product.name));
  return (row: CheckedRow, text: string): KnownProduct | null => {
    const found = index.get(key(text));
    if (found) return found;
    fail(row, "product", found === null ? `Product: more than one product is called "${text}". Use its code` : `Product: "${text}" is not in your products. Import or add it first`);
    return null;
  };
}

const products: Check = (rows, read, known, settings) => {
  const bySku = indexBy(known.products, (product) => key(product.sku));
  const byBarcode = indexBy(known.products, (product) => key(product.barcode));
  const byName = indexBy(known.products, (product) => key(product.name));
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "error") continue;
    const { name, sku, barcode, category, unit, salePrice, costPrice, openingStock, reorderLevel, description } = read(row);
    const codes = [sku && `code:${key(sku)}`, barcode && `barcode:${key(barcode)}`].filter(Boolean) as string[];
    const earlier = codes.map((code) => seen.get(code)).find(Boolean);
    if (earlier) { fail(row, codes.length && seen.get(`code:${key(sku)}`) ? "sku" : "barcode", `The same code or barcode is on row ${earlier}`); continue; }
    const sameName = seen.get(`name:${key(name)}`);
    for (const code of [...codes, `name:${key(name)}`]) if (!seen.has(code)) seen.set(code, row.number);

    const matches = [sku && bySku.get(key(sku)), barcode && byBarcode.get(key(barcode))].filter(Boolean) as KnownProduct[];
    if (matches.length === 2 && matches[0] !== matches[1]) { fail(row, "sku", `The code belongs to ${matches[0]!.name} but the barcode belongs to ${matches[1]!.name}`); continue; }
    const named = byName.get(key(name));
    const existing = matches[0] ?? named ?? null;
    row.plan = { type: "product", name, sku, barcode, category, unit, description, salePriceMinor: salePrice, costPriceMinor: costPrice, openingMilli: openingStock ?? 0, reorderLevelMilli: reorderLevel };
    if (existing && settings.onDuplicate === "update") {
      const twice = seen.get(`id:${existing.id}`);
      if (twice) { fail(row, "name", `Row ${twice} already changes ${existing.name}`); continue; }
      seen.set(`id:${existing.id}`, row.number);
      row.status = "update";
      row.plan.productId = existing.id;
      row.problems.push({ field: null, text: `Updates ${existing.name}. Its stock is left alone` });
    } else if (matches[0]) {
      // The code can only belong to one product, so this can never be added as a second one.
      repeat(row, `Already here: ${matches[0].name}`);
      delete row.plan;
    } else if (existing || named === null) repeat(row, `Already here: ${existing?.name ?? name}`);
    else if (sameName) repeat(row, `Same name as row ${sameName}`);
  }
};

const openingStock: Check = (rows, read, known) => {
  const find = productFinder(known);
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "error") continue;
    const { product: text, quantity, unitCost } = read(row);
    const product = find(row, text);
    if (!product) continue;
    if (quantity === 0) fail(row, "quantity", "Quantity: nothing to add");
    else if (seen.has(product.id)) fail(row, "product", `${product.name} is already on row ${seen.get(product.id)}`);
    else if (product.hasHistory) fail(row, "product", `${product.name} already has stock records. Correct it with a stock count instead`);
    else row.plan = { type: "stock", productId: product.id, quantityMilli: quantity, unitCostMinor: unitCost };
    if (!seen.has(product.id)) seen.set(product.id, row.number);
  }
};

const parties = (of: "customers" | "suppliers"): Check => (rows, read, known) => {
  const names = indexBy(known[of], (party) => key(party.name));
  const contacts = indexBy(known[of], (party) => phoneKey(party.phone) && `p${phoneKey(party.phone)}`, (party) => (party.email ? `e${key(party.email)}` : ""));
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "error") continue;
    const values = read(row) as { name: string; phone?: string; email?: string };
    const keys = [`n${key(values.name)}`, values.phone && phoneKey(values.phone) && `p${phoneKey(values.phone)}`, values.email && `e${key(values.email)}`].filter(Boolean) as string[];
    row.plan = { type: "party", ...values };
    const existing = keys.slice(1).map((contact) => contacts.get(contact)).find(Boolean) ?? names.get(key(values.name));
    const earlier = keys.map((name) => seen.get(name)).find(Boolean);
    if (existing || existing === null) repeat(row, `Already here: ${existing?.name ?? values.name}${existing?.phone ? `, ${existing.phone}` : ""}`);
    else if (earlier) repeat(row, `Same name, phone or email as row ${earlier}`);
    for (const name of keys) if (!seen.has(name)) seen.set(name, row.number);
  }
};

const expenses: Check = (rows, read, known) => {
  const categories = indexBy(known.expenseCategories, (category) => key(category.slug), (category) => key(category.name));
  const suppliers = indexBy(known.suppliers, (supplier) => key(supplier.name));
  const here = new Set(known.expenses.map((expense) => hash(expense.occurredOn, expense.amountMinor, key(expense.description))));
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "error") continue;
    const { date, description, amount, category = "other", method = "other", supplier, reference, notes } = read(row);
    const found = categories.get(key(category));
    const paidTo = supplier ? suppliers.get(key(supplier)) : undefined;
    if (amount === 0) fail(row, "amount", "Amount: must be more than zero");
    if (description.length > 200 || description.length < 2) fail(row, "description", "What it was for: use between 2 and 200 letters");
    if (!found) fail(row, "category", `Category: "${category}" is not one of yours. Use one of: ${known.expenseCategories.map((item) => item.name).join(", ")}`);
    if (supplier && !paidTo) fail(row, "supplier", `Paid to: "${supplier}" is not in your suppliers. Add them first, or clear it`);
    if ((row.status as RowStatus) === "error") continue;
    row.fingerprint = hash("expense", date, amount, key(description));
    row.plan = { type: "expense", occurredOn: date, description, amountMinor: amount, category: found!.slug, method, supplierId: paidTo?.id, documentRef: reference, notes };
    const same = hash(date, amount, key(description));
    if (known.imported.has(row.fingerprint)) repeat(row, "This expense was imported before");
    else if (here.has(same)) repeat(row, "The same expense, on the same day, is already recorded");
    else if (seen.has(same)) repeat(row, `Exactly the same as row ${seen.get(same)}`);
    else seen.set(same, row.number);
  }
};

const sales: Check = (rows, read, known) => {
  const find = productFinder(known);
  const customers = indexBy(known.customers, (customer) => key(customer.name), (customer) => phoneKey(customer.phone));
  // Rows that carry the same receipt number are the lines of one sale.
  const groups = new Map<string, CheckedRow[]>();
  for (const row of rows) {
    const reference = key(row.values.reference);
    const name = reference ? `r${reference}` : `n${row.number}`;
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  const references = new Map(known.sales.flatMap((sale) => (sale.reference ? [[key(sale.reference), sale.number] as const] : [])));
  const alike = new Map(known.sales.map((sale) => [hash(sale.occurredOn, sale.totalMinor, sale.customerId), sale.number]));
  const seen = new Map<string, number>();
  for (const group of groups.values()) {
    const first = group[0]!;
    const whole: Record<string, any> = {};
    for (const row of group) {
      row.group = first.number;
      const values = read(row);
      if (values.quantity === 0) fail(row, "quantity", "Quantity: must be more than zero");
      for (const name of ["date", "customer", "discount", "tax", "paid", "method"]) {
        if (values[name] === undefined) continue;
        if (whole[name] !== undefined && whole[name] !== values[name]) fail(row, name, `Different from row ${first.number}, which has the same receipt number`);
        whole[name] ??= values[name];
      }
    }
    const lines = group.flatMap((row) => {
      const { product: text, quantity, unitPrice, unitCost } = read(row);
      const product = text ? find(row, text) : null;
      if (!product || !quantity || unitPrice === undefined) return [];
      return [{ productId: product.id, productName: product.name, quantityMilli: quantity as number, unitPriceMinor: unitPrice as number, lineTotalMinor: lineTotal(quantity, unitPrice), lineCostMinor: lineTotal(quantity, unitCost ?? product.costPriceMinor) }];
    });
    const customer = whole.customer ? (customers.get(key(whole.customer)) ?? customers.get(phoneKey(whole.customer) || "-")) : undefined;
    if (whole.customer && !customer) fail(first, "customer", `Customer: "${whole.customer}" is not in your customers. Import or add them first, or clear it`);
    if (group.some((row) => row.status === "error")) {
      // Half a sale would be a wrong sale, so its other rows wait too.
      for (const row of group) if (row.status !== "error") fail(row, null, "Another row of the same sale needs attention");
      continue;
    }
    let totals;
    try {
      totals = saleTotals({ lines, discountMinor: whole.discount ?? 0, taxRates: [], typedTaxMinor: whole.tax });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      for (const row of group) fail(row, "discount", error.message);
      continue;
    }
    const paidMinor: number = whole.paid ?? totals.totalMinor;
    if (paidMinor > totals.totalMinor) fail(first, "paid", "Amount paid: more than the sale comes to");
    else if (paidMinor < totals.totalMinor && !customer) fail(first, "customer", "Customer: needed because the sale is not fully paid");
    if ((first.status as RowStatus) === "error") {
      for (const row of group.slice(1)) fail(row, null, "Another row of the same sale needs attention");
      continue;
    }
    const reference = read(first).reference as string | undefined;
    const fingerprint = hash("sale", whole.date, key(reference), customer?.id ?? null, lines.map((line) => [line.productId, line.quantityMilli, line.unitPriceMinor]), totals.totalMinor);
    const similar = hash(whole.date, totals.totalMinor, customer?.id ?? null);
    const [byReference, byLikeness] = [reference && references.get(key(reference)), alike.get(similar)];
    const words = known.imported.has(fingerprint) ? "This sale was imported before"
      : byReference ? `Sale ${byReference} already has this receipt number`
      : byLikeness ? `Sale ${byLikeness} has the same day, customer and total`
      : seen.has(fingerprint) ? `Exactly the same as row ${seen.get(fingerprint)}` : null;
    if (!seen.has(fingerprint)) seen.set(fingerprint, first.number);
    for (const row of group) {
      row.fingerprint = fingerprint;
      if (words) repeat(row, words);
    }
    first.plan = { type: "sale", occurredOn: whole.date, customerId: customer?.id, reference, method: whole.method ?? "other", paidMinor: safeInteger(paidMinor), rows: group.map((row) => row.number), totals, lines };
  }
};

const CHECKS: Record<ImportKind, Check> = { products, opening_stock: openingStock, customers: parties("customers"), suppliers: parties("suppliers"), sales, expenses };
