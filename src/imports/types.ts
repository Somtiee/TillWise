export const IMPORT_KINDS = ["products", "opening_stock", "customers", "suppliers", "sales", "expenses"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Cells as text. Dates are YYYY-MM-DD and numbers are plain decimals, whatever the file used. */
export interface ImportSheet {
  name: string;
  rows: string[][];
}

export interface ImportSettings {
  sheet: number;
  /** Position of the row that names the columns, from 0. */
  headerRow: number;
  /** Field name to column position. */
  mapping: Record<string, number>;
  /** How dates like 03/04/2026 are read. */
  dateOrder: "dmy" | "mdy";
  /** What to do with a product that is already here. */
  onDuplicate: "skip" | "update";
  /** Row number to the fields someone typed over. */
  corrections: Record<string, Record<string, string>>;
  /** Rows to leave out. */
  excluded: number[];
  /** Rows that look like something already here, which someone said to bring in anyway. */
  allowed: number[];
}
