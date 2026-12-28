import { type AnyColumn, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { counters } from "@/db/schema";
import type { Ctx, TxCtx } from "@/core/context";
import { money, safeInteger } from "@/core/money";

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
