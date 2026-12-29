import type { ApprovalItem } from "@/components/approval-slips";

/**
 * Who wrote a reply. "model" is Claude, or another model the owner chose. "records" is worked out by TILLWISE from the
 * records with no model involved. "test" is a fixed reply, such as a question back, from the same built-in answers.
 */
export type Engine = "model" | "records" | "test";

export interface CardRow {
  label: string;
  detail?: string;
  value?: string;
  tone?: "warn" | "danger" | "ok";
  href?: string;
  /** Words copied from a document, shown as a quotation. */
  quote?: string;
}

/** Evidence under an answer. The app builds it from what a tool returned, so a model can neither write nor change it. */
export interface EvidenceCard {
  title: string;
  /** Dates the figures cover. Without them the card says how things stand now. */
  period?: { from: string; to: string };
  figures?: { label: string; value: string; strong?: boolean; note?: string }[];
  rows?: CardRow[];
  /** For things set side by side. */
  table?: { columns: string[]; rows: { cells: string[]; mark?: boolean }[] };
  /** How many rows were left out. */
  more?: number;
  empty?: string;
  notes?: string[];
  link?: { label: string; href: string };
}

/** A finished answer as it was shown, kept so that a conversation can be read again later. */
export interface Shown {
  text: string;
  engine: Engine;
  model?: string;
  cards: EvidenceCard[];
  steps: { name: string; ok: boolean }[];
  approvals: string[];
  unverified: string[];
  suggestions: string[];
}

export type ConversationMessage =
  | { role: "user"; text: string }
  | (Omit<Shown, "approvals"> & { role: "assistant"; approvals: ApprovalItem[]; decided: { summary: string; decision: "approve" | "reject" }[] });

export const shortDate = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.parse(date));
/** "1 to 28 Dec 2026": the first day leaves out whatever it shares with the last. */
export const showPeriod = ({ from, to }: { from: string; to: string }) => {
  if (from === to) return shortDate(from);
  const [day, month] = shortDate(from).split(" ");
  const first = from.slice(0, 7) === to.slice(0, 7) ? day : from.slice(0, 4) === to.slice(0, 4) ? `${day} ${month}` : shortDate(from);
  return `${first} to ${shortDate(to)}`;
};
