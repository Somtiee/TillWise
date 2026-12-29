/** The kinds of document every business has. A business can add its own beside these. */
export const CATEGORIES = [
  { key: "sales_invoice", label: "Sales invoices", one: "Sales invoice", staff: true },
  { key: "sales_receipt", label: "Sales receipts", one: "Sales receipt", staff: true },
  { key: "supplier_invoice", label: "Supplier invoices", one: "Supplier invoice" },
  { key: "supplier_quotation", label: "Supplier quotations", one: "Supplier quotation" },
  { key: "purchase_order", label: "Purchase orders", one: "Purchase order" },
  { key: "delivery_note", label: "Delivery notes", one: "Delivery note", staff: true },
  { key: "expense_receipt", label: "Expense receipts", one: "Expense receipt" },
  { key: "bank_statement", label: "Bank statements", one: "Bank statement" },
  { key: "contract", label: "Contracts and agreements", one: "Contract or agreement" },
  { key: "financial_report", label: "Financial reports", one: "Financial report" },
  { key: "product_record", label: "Product records", one: "Product record", staff: true },
  { key: "general", label: "General business documents", one: "General document" },
] as const;

export type CategoryKey = (typeof CATEGORIES)[number]["key"];
export const CATEGORY_KEYS = CATEGORIES.map((category) => category.key) as [CategoryKey, ...CategoryKey[]];

/** What staff may open besides their own uploads. The rest shows supplier terms, costs or money. */
export const STAFF_CATEGORIES: CategoryKey[] = CATEGORIES.filter((category) => "staff" in category).map((category) => category.key);

/** Papers with a number, a date and a total on them, which are worth reading and checking. */
export const READABLE_CATEGORIES: readonly string[] = ["sales_invoice", "sales_receipt", "supplier_invoice", "supplier_quotation", "purchase_order", "delivery_note", "expense_receipt"];

export const categoryName = (key: string) => CATEGORIES.find((category) => category.key === key)?.one ?? "Document";

export const STATUS_LABELS = {
  uploading: "Uploading",
  uploaded: "Uploaded",
  queued: "Queued",
  processing: "Processing",
  awaiting_review: "Awaiting review",
  approved: "Approved",
  linked: "Linked",
  failed: "Failed",
} as const;
export type DocumentStatus = keyof typeof STATUS_LABELS;

/** The copy used for searching by meaning, which is separate from the document itself. */
export const SEARCH_LABELS = {
  pending: "Not indexed yet",
  processing: "Indexing",
  indexed: "Indexed",
  stale: "Needs indexing again",
  failed: "Indexing failed",
} as const;
export type SearchStatus = keyof typeof SEARCH_LABELS;

export const LINK_TYPES = ["sale", "purchase", "order", "quotation", "expense", "product"] as const;
export type LinkType = (typeof LINK_TYPES)[number];
