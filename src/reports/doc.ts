/**
 * One document, whatever it will be saved as. The screen, the PDF, the spreadsheet and the CSV are all drawn from this,
 * so they always say the same thing. Values are raw (minor units, thousandths) and are formatted only when drawn.
 */
export type ColumnType = "text" | "date" | "money" | "quantity" | "number" | "percent";
export type Cell = string | number | null;

export interface Column {
  key: string;
  label: string;
  type: ColumnType;
}

export interface Section {
  key: string;
  title: string;
  note?: string;
  columns: Column[];
  rows: Cell[][];
  /** One value per column, already worked out from the records. Empty for a list that has no total. */
  totals?: Cell[];
  empty: string;
}

export interface Fact {
  label: string;
  /** A "range" is two dates with a bar between them. */
  value: string;
  type?: "date" | "range";
}

export interface Figure {
  label: string;
  value: Cell;
  type: ColumnType;
  strong?: boolean;
}

export interface Party {
  label: string;
  name: string;
  lines: string[];
}

export interface ReportDoc {
  kind: string;
  title: string;
  business: { name: string; address: string | null; phone: string | null; email: string | null; taxNumber: string | null; isDemo: boolean };
  currency: string;
  period: { from: string; to: string } | null;
  status: { label: string; tone: "ok" | "warn" | "danger" | "neutral" } | null;
  parties: Party[];
  facts: Fact[];
  /** Headline figures, shown first. */
  summary: Figure[];
  sections: Section[];
  /** The sum at the foot of an invoice, order or quotation. */
  totals: Figure[];
  notes: string[];
}

/** What the reader needs besides the figures. It changes with every copy, so it is kept apart from them. */
export interface ReportStamp {
  reference: string;
  revision: number;
  generatedAt: Date;
  generatedBy: string;
  timezone: string;
}
