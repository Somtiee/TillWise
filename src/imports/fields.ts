/** What each kind of import can bring in, and the headings people usually give those columns. Shared by the server and the screens. */
import type { ImportKind, ImportSettings, ImportSheet } from "./types";
import { readDate } from "@/documents/values";

export type FieldType = "text" | "amount" | "quantity" | "date" | "method";

export interface ImportField {
  key: string;
  label: string;
  type: FieldType;
  required?: true;
  hint?: string;
  /** Other headings for the same thing, in lower case. */
  names: string[];
  example: string;
}

export interface ImportSpec {
  title: string;
  /** What the records are called: "3 products". */
  one: string;
  many: string;
  about: string;
  fields: ImportField[];
}

const PRODUCT = ["product", "product name", "item", "item name", "goods", "description of goods", "article"];
const DATE = ["date", "day", "transaction date"];
const PHONE = ["phone", "phone number", "mobile", "tel", "telephone", "whatsapp", "contact number", "gsm"];
const EMAIL = ["email", "e-mail", "email address", "mail"];
const NOTES = ["notes", "note", "comment", "comments", "remark", "remarks"];
const METHOD = ["payment method", "method", "mode of payment", "payment mode", "paid by", "payment type"];

export const IMPORTS: Record<ImportKind, ImportSpec> = {
  products: {
    title: "Products",
    one: "product",
    many: "products",
    about: "Your price list, with the stock you have now if you know it.",
    fields: [
      { key: "name", label: "Product name", type: "text", required: true, names: ["name", ...PRODUCT, "description"], example: "Rice 50kg" },
      { key: "sku", label: "Product code", type: "text", names: ["sku", "code", "product code", "item code", "item no", "item number", "product id", "ref"], example: "RICE-50" },
      { key: "barcode", label: "Barcode", type: "text", names: ["barcode", "bar code", "ean", "upc", "gtin"], example: "" },
      { key: "category", label: "Category", type: "text", names: ["category", "group", "department", "type", "class"], hint: "New categories are created", example: "Grains" },
      { key: "unit", label: "Unit", type: "text", names: ["unit", "uom", "unit of measure", "measure", "pack"], hint: "How it is counted. Empty means unit", example: "bag" },
      { key: "salePrice", label: "Selling price", type: "amount", required: true, names: ["selling price", "sale price", "price", "unit price", "retail price", "sell price", "sales price", "sp", "retail"], example: "68000" },
      { key: "costPrice", label: "Cost price", type: "amount", required: true, names: ["cost price", "cost", "unit cost", "buying price", "purchase price", "cp", "buy price", "wholesale price"], hint: "Profit cannot be worked out without it", example: "62000" },
      { key: "openingStock", label: "In stock now", type: "quantity", names: ["opening stock", "stock", "quantity", "qty", "in stock", "on hand", "stock on hand", "quantity in stock", "qty in stock", "quantity in shop", "qty in shop", "current stock", "balance"], example: "24" },
      { key: "reorderLevel", label: "Low stock level", type: "quantity", names: ["reorder level", "low stock level", "minimum stock", "min stock", "reorder point", "minimum"], example: "5" },
      { key: "description", label: "Description", type: "text", names: ["description", "details", ...NOTES], example: "" },
    ],
  },
  opening_stock: {
    title: "Opening stock",
    one: "stock count",
    many: "stock counts",
    about: "How much of each product is on the shelf, for products that have no stock history yet.",
    fields: [
      { key: "product", label: "Product name, code or barcode", type: "text", required: true, names: [...PRODUCT, "name", "sku", "code", "product code", "barcode"], example: "RICE-50" },
      { key: "quantity", label: "Quantity", type: "quantity", required: true, names: ["quantity", "qty", "stock", "opening stock", "in stock", "qty in stock", "qty in shop", "on hand", "count", "balance"], example: "24" },
      { key: "unitCost", label: "Cost of one", type: "amount", names: ["unit cost", "cost", "cost price", "buying price", "purchase price"], hint: "Empty keeps the product's cost", example: "62000" },
    ],
  },
  customers: {
    title: "Customers",
    one: "customer",
    many: "customers",
    about: "Names and contact details. What they owe comes with their past sales.",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, names: ["name", "customer", "customer name", "client", "full name", "business name", "contact name"], example: "Mama Nkechi Stores" },
      { key: "phone", label: "Phone", type: "text", names: PHONE, example: "0803 000 0000" },
      { key: "email", label: "Email", type: "text", names: EMAIL, example: "" },
      { key: "address", label: "Address", type: "text", names: ["address", "location", "delivery address"], example: "" },
      { key: "notes", label: "Notes", type: "text", names: NOTES, example: "" },
    ],
  },
  suppliers: {
    title: "Suppliers",
    one: "supplier",
    many: "suppliers",
    about: "Names, contact details and payment terms.",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, names: ["name", "supplier", "supplier name", "vendor", "vendor name", "company", "company name"], example: "Northgate Grains" },
      { key: "phone", label: "Phone", type: "text", names: PHONE, example: "0901 000 0000" },
      { key: "email", label: "Email", type: "text", names: EMAIL, example: "" },
      { key: "contactPerson", label: "Contact person", type: "text", names: ["contact person", "contact", "representative", "rep", "contact name"], example: "Bisi" },
      { key: "address", label: "Address", type: "text", names: ["address", "location"], example: "" },
      { key: "category", label: "What they supply", type: "text", names: ["category", "supplies", "type", "products"], example: "Grains" },
      { key: "paymentTerms", label: "Payment terms", type: "text", names: ["payment terms", "terms", "credit terms"], example: "30 days" },
      { key: "notes", label: "Notes", type: "text", names: NOTES, example: "" },
    ],
  },
  sales: {
    title: "Past sales",
    one: "sale",
    many: "sales",
    about: "Sales from before you used TILLWISE. They count in reports and in what customers owe. Stock and account balances are left alone.",
    fields: [
      { key: "date", label: "Date", type: "date", required: true, names: [...DATE, "sale date", "sales date", "invoice date", "sold on"], example: "2026-10-05" },
      { key: "reference", label: "Receipt or invoice number", type: "text", names: ["receipt no", "receipt number", "invoice no", "invoice number", "reference", "ref", "receipt", "invoice", "sale id", "order no", "order number", "transaction id"], hint: "Rows with the same number become one sale", example: "R-1001" },
      { key: "customer", label: "Customer name or phone", type: "text", names: ["customer", "customer name", "client", "buyer", "sold to", "customer phone"], hint: "Must already be a customer. Empty means walk-in", example: "Mama Nkechi Stores" },
      { key: "product", label: "Product name, code or barcode", type: "text", required: true, names: [...PRODUCT, "sku", "code", "product code", "barcode", "description"], example: "RICE-50" },
      { key: "quantity", label: "Quantity", type: "quantity", required: true, names: ["quantity", "qty", "units", "quantity sold", "qty sold"], example: "2" },
      { key: "unitPrice", label: "Price of one", type: "amount", required: true, names: ["unit price", "price", "selling price", "rate", "sale price"], example: "68000" },
      { key: "unitCost", label: "Cost of one", type: "amount", names: ["unit cost", "cost", "cost price"], hint: "Empty uses the product's cost today", example: "62000" },
      { key: "discount", label: "Discount on the sale", type: "amount", names: ["discount"], example: "0" },
      { key: "tax", label: "Tax on the sale", type: "amount", names: ["tax", "vat", "gst"], example: "0" },
      { key: "paid", label: "Amount paid", type: "amount", names: ["paid", "amount paid", "payment", "deposit", "paid amount", "amount received"], hint: "For the whole sale. Empty means fully paid", example: "136000" },
      { key: "method", label: "Payment method", type: "method", names: METHOD, hint: "Cash, transfer or card. Empty means other", example: "transfer" },
    ],
  },
  expenses: {
    title: "Past expenses",
    one: "expense",
    many: "expenses",
    about: "Running costs from before you used TILLWISE. They count in reports. Account balances are left alone.",
    fields: [
      { key: "date", label: "Date", type: "date", required: true, names: [...DATE, "expense date", "paid on"], example: "2026-10-05" },
      { key: "description", label: "What it was for", type: "text", required: true, names: ["description", "details", "expense", "item", "purpose", "narration", "particulars", "name"], example: "Generator diesel" },
      { key: "amount", label: "Amount", type: "amount", required: true, names: ["amount", "cost", "total", "value", "amount spent", "price", "debit"], example: "45000" },
      { key: "category", label: "Category", type: "text", names: ["category", "type", "expense type", "expense category", "account", "class"], hint: "One of your expense categories. Empty means other", example: "Fuel" },
      { key: "method", label: "Payment method", type: "method", names: METHOD, example: "cash" },
      { key: "supplier", label: "Paid to", type: "text", names: ["supplier", "vendor", "paid to", "payee"], hint: "Must already be a supplier", example: "" },
      { key: "reference", label: "Receipt number", type: "text", names: ["reference", "ref", "receipt no", "receipt number", "receipt", "voucher", "voucher no"], example: "" },
      { key: "notes", label: "Notes", type: "text", names: NOTES, example: "" },
    ],
  },
};

export const MAX_IMPORT_ROWS = 2_000;
const plain = (text: string) => text.toLowerCase().replace(/\(.*?\)|[*:#₦$€£₵]/g, " ").replace(/[._/\\-]+/g, " ").replace(/\s+/g, " ").trim();

/** How sure we are that a heading names a field: the exact words, then the same words inside a longer heading. */
function fit(heading: string, field: ImportField): number {
  const words = plain(heading);
  if (!words) return 0;
  const names = [plain(field.label), ...field.names.map(plain)];
  const exact = names.indexOf(words);
  if (exact >= 0) return 100 - exact;
  return names.some((name) => name.length > 3 && ` ${words} `.includes(` ${name} `)) ? 40 : 0;
}

export function guessMapping(kind: ImportKind, headings: readonly string[]): Record<string, number> {
  const pairs = IMPORTS[kind].fields.flatMap((field) => headings.map((heading, column) => ({ key: field.key, column, score: fit(heading, field) }))).filter((pair) => pair.score);
  pairs.sort((a, b) => b.score - a.score || a.column - b.column);
  const mapping: Record<string, number> = {};
  const used = new Set<number>();
  for (const { key, column } of pairs) {
    if (key in mapping || used.has(column)) continue;
    mapping[key] = column;
    used.add(column);
  }
  return mapping;
}

/** The row that names the columns is the one, near the top, whose words fit best. Titles above it are common. */
function guessHeaderRow(kind: ImportKind, sheet: ImportSheet): number {
  let best = { row: Math.max(0, sheet.rows.findIndex((row) => row.some(Boolean))), score: 0 };
  sheet.rows.slice(0, 15).forEach((row, index) => {
    const score = Object.keys(guessMapping(kind, row)).length;
    if (score > best.score) best = { row: index, score };
  });
  return best.row;
}

export function guessSettings(kind: ImportKind, sheets: readonly ImportSheet[], country: string, sheet?: number): ImportSettings {
  const found = sheets.map((candidate, index) => {
    const headerRow = guessHeaderRow(kind, candidate);
    const mapping = guessMapping(kind, candidate.rows[headerRow] ?? []);
    return { index, headerRow, mapping, score: candidate.rows.length > headerRow + 1 ? Object.keys(mapping).length : -1 };
  });
  const chosen = sheet === undefined ? found.reduce((best, next) => (next.score > best.score ? next : best)) : found[sheet]!;
  return {
    sheet: chosen.index,
    headerRow: chosen.headerRow,
    mapping: chosen.mapping,
    dateOrder: guessDateOrder(sheets[chosen.index]!, chosen, country),
    onDuplicate: "skip",
    corrections: {},
    excluded: [],
    allowed: [],
  };
}

/** One date such as 25/03 settles the question for the whole column. Otherwise, the way the country writes them. */
export function guessDateOrder(sheet: ImportSheet, { headerRow, mapping }: Pick<ImportSettings, "headerRow" | "mapping">, country: string): "dmy" | "mdy" {
  const usual = ["US", "PH"].includes(country) ? "mdy" : "dmy";
  if (mapping.date === undefined) return usual;
  const dates = sheet.rows.slice(headerRow + 1).map((row) => row[mapping.date!] ?? "").filter(Boolean);
  const clear = (order: "dmy" | "mdy") => dates.filter((date) => readDate(date, order)).length;
  const [dmy, mdy] = [clear("dmy"), clear("mdy")];
  return dmy === mdy ? usual : dmy > mdy ? "dmy" : "mdy";
}
