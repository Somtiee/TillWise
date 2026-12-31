import { type AnyColumn, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { counters } from "@/db/schema";
import type { Ctx, TxCtx } from "@/core/context";
import { money, parseAmount, safeInteger } from "@/core/money";

export const idInput = z.uuid();
export const reasonInput = z.string().trim().min(3).max(300);
export const nameInput = z.string().trim().min(1).max(120);
export const methodInput = z.enum(["cash", "transfer", "card", "other"]);
export const noteInput = z.string().trim().max(300);
export const referenceInput = z.string().trim().max(60);
export const searchInput = z.string().trim().max(100);
export const pageInput = z.number().int().min(1).max(10_000).default(1);
export const pageSizeInput = z.number().int().min(1).max(200).default(25);
export const limitInput = z.number().int().min(1).max(100).default(20);
export const periodInput = z.object({
  from: z.iso.date().describe("First day, inclusive"),
  to: z.iso.date().describe("Last day, inclusive"),
});

export const cash = (ctx: Ctx, minor: number) => money(minor, ctx.business.currency);

/** An amount as it was read off a document, in minor units. Null when it is not an amount in this currency. */
export function amountRead(ctx: Ctx, value: string | null | undefined): number | null {
  try {
    return value ? parseAmount(value, ctx.business.currency) : null;
  } catch {
    return null;
  }
}

/** SUM that comes back as a checked integer instead of a numeric string. */
export const sum = (expression: AnyColumn | SQL) =>
  sql<number>`coalesce(sum(${expression}), 0)`.mapWith((value) => safeInteger(value));

/** A LIKE pattern for text someone typed, with its wildcards taken literally. */
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/** Who, when and why, for the void columns every posted record shares. */
export const voidedNow = (ctx: Ctx, reason: string) => ({
  status: "voided" as const,
  voidedAt: new Date(),
  voidedBy: ctx.userId,
  voidReason: reason,
});

export async function nextNumber(ctx: TxCtx, name: string): Promise<number> {
  const [row] = await ctx.tx
    .insert(counters)
    .values({ businessId: ctx.business.id, name, value: 1 })
    .onConflictDoUpdate({ target: [counters.businessId, counters.name], set: { value: sql`${counters.value} + 1` } })
    .returning({ value: counters.value });
  return row!.value;
}

export const AGE_BUCKETS = ["current", "1-30", "31-60", "61-90", "over-90"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

const DAY_MS = 86_400_000;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

const bucketOf = (late: number): AgeBucket => (late <= 0 ? "current" : late <= 30 ? "1-30" : late <= 60 ? "31-60" : late <= 90 ? "61-90" : "over-90");

/** Sorts what is owed by how late it is, by the business's own calendar. The buckets always add up to the total. */
export function age<T extends { owedMinor: number; dueOn: string }>(ctx: Ctx, rows: readonly T[], now: string) {
  const buckets = Object.fromEntries(AGE_BUCKETS.map((bucket) => [bucket, 0])) as Record<AgeBucket, number>;
  const aged = rows.map(({ owedMinor, ...row }) => {
    const daysLate = Math.max(0, daysBetween(row.dueOn, now));
    const bucket = bucketOf(daysLate);
    buckets[bucket] = safeInteger(buckets[bucket] + owedMinor);
    return { ...row, daysLate, bucket, owed: cash(ctx, owedMinor) };
  });
  const total = safeInteger(rows.reduce((sum, row) => sum + row.owedMinor, 0));
  return {
    total: cash(ctx, total),
    overdue: cash(ctx, total - buckets.current),
    buckets: AGE_BUCKETS.map((bucket) => ({ bucket, total: cash(ctx, buckets[bucket]) })),
    rows: aged.sort((a, b) => b.daysLate - a.daysLate || b.owed.minor - a.owed.minor),
  };
}

/** One line for each customer or supplier in an aged list, so nobody has to add up their sales or bills. Most overdue first. */
export function perParty<R extends { owed: { minor: number }; daysLate: number }>(ctx: Ctx, rows: readonly R[], partyOf: (row: R) => { id: string; name: string }) {
  const parties = new Map<string, { name: string; owed: number; overdue: number; open: number; late: number; oldestDaysLate: number }>();
  for (const row of rows) {
    const { id, name } = partyOf(row);
    const sum = parties.get(id) ?? { name, owed: 0, overdue: 0, open: 0, late: 0, oldestDaysLate: 0 };
    sum.owed = safeInteger(sum.owed + row.owed.minor);
    sum.open += 1;
    if (row.daysLate > 0) {
      sum.overdue = safeInteger(sum.overdue + row.owed.minor);
      sum.late += 1;
      sum.oldestDaysLate = Math.max(sum.oldestDaysLate, row.daysLate);
    }
    parties.set(id, sum);
  }
  return [...parties]
    .map(([id, sum]) => ({ id, ...sum, owed: cash(ctx, sum.owed), overdue: cash(ctx, sum.overdue), notYetDue: cash(ctx, sum.owed - sum.overdue) }))
    .sort((a, b) => b.overdue.minor - a.overdue.minor || b.owed.minor - a.owed.minor);
}

/** Fields someone cleared on a form become empty in the record. Fields left out stay as they are. */
export const emptyToNull = (fields: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => [key, value === "" ? null : value]));
