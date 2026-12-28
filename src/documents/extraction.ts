/** What a document says, as found by a reader or confirmed by a person. */
export interface Source {
  /** Page of a PDF, or place in the list of sheets or sections. */
  page: number | null;
  /** The words on the page the value was read from. */
  quote: string;
}

export interface Found<T = string> {
  value: T;
  /** Empty when a person typed the value. */
  source: Source | null;
}

export const EXTRACTED_FIELDS = [
  "supplier", "customer", "invoiceNumber", "invoiceDate", "dueDate", "subtotal", "tax", "total", "paymentTerms",
] as const;
export type FieldName = (typeof EXTRACTED_FIELDS)[number];

export interface ExtractedItem {
  description: string;
  /** Plain decimals, as in "2.5". */
  quantity: string | null;
  unitCost: string | null;
  total: string | null;
  source: Source | null;
}

/** Amounts are plain decimals in major units and dates are YYYY-MM-DD, ready for the forms that use them. */
export type Extraction = { [Name in FieldName]?: Found } & { items: ExtractedItem[] };
