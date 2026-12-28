import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { taxRates } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { formatQuantity, parseRate } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { idInput } from "./shared";

export const percent = (rateMilli: number) => `${formatQuantity(rateMilli)}%`;

/** The taxes to add to a sale. With no ids given, the ones the business adds to every sale. */
export async function saleTaxes(ctx: TxCtx, ids: string[] | undefined) {
  if (ids?.length === 0) return [];
  const rows = await ctx.tx
    .select()
    .from(taxRates)
    .where(ids ? inArray(taxRates.id, ids) : and(eq(taxRates.byDefault, true), isNull(taxRates.archivedAt)))
    .orderBy(asc(taxRates.createdAt));
  if (ids && rows.length !== new Set(ids).size) throw new AppError("not_found", "Tax not found");
  return rows;
}

export const listTaxRates = defineQuery({
  name: "list_tax_rates",
  description: "Taxes this business set up to add to sales, with their percentage. Empty when it has set up none.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    const rows = await ctx.tx.select().from(taxRates).where(isNull(taxRates.archivedAt)).orderBy(asc(taxRates.createdAt));
    return rows.map((row) => ({ id: row.id, name: row.name, rate: percent(row.rateMilli), rateMilli: row.rateMilli, byDefault: row.byDefault }));
  },
});

export const createTaxRate = defineCommand({
  name: "create_tax_rate",
  description: "Set up a tax to add to sales.",
  input: z.object({
    name: z.string().trim().min(1).max(40),
    rate: z.string().regex(/^\d{1,3}(\.\d{1,3})?$/, "Use a percentage such as 7.5"),
    byDefault: z.boolean().default(true),
  }),
  minRole: "owner",
  copilot: false,
  financial: true,
  async prepare(_ctx, input) {
    return { input, summary: `Add tax ${input.name} at ${input.rate}%${input.byDefault ? " to every new sale" : ""}`, sensitive: null };
  },
  async run(ctx, input) {
    const rateMilli = parseRate(input.rate);
    if (rateMilli < 1 || rateMilli > 100_000) throw new AppError("invalid", "The rate must be more than 0% and at most 100%");
    const [tax] = await ctx.tx.insert(taxRates).values({ businessId: ctx.business.id, name: input.name, rateMilli, byDefault: input.byDefault }).returning({ id: taxRates.id });
    return { result: { taxRateId: tax!.id }, audit: { action: "tax.created", entityType: "tax", entityId: tax!.id, details: { name: input.name, rateMilli, byDefault: input.byDefault } } };
  },
});

/** A rate never changes once made, so a sale waiting for approval keeps the percentage that was shown. */
export const updateTaxRate = defineCommand({
  name: "update_tax_rate",
  description: "Choose whether a tax is added to every new sale, or remove it from use. Past sales keep theirs. For a new percentage, remove it and add another.",
  input: z.object({ taxRateId: idInput, byDefault: z.boolean().optional(), remove: z.boolean().default(false) }),
  minRole: "owner",
  copilot: false,
  financial: true,
  async prepare(ctx, input) {
    const [tax] = await saleTaxes(ctx, [input.taxRateId]);
    return { input, summary: input.remove ? `Stop using tax ${tax!.name}` : `${input.byDefault ? "Add" : "Do not add"} ${tax!.name} to every new sale`, sensitive: null };
  },
  async run(ctx, input) {
    const [tax] = await saleTaxes(ctx, [input.taxRateId]);
    await ctx.tx
      .update(taxRates)
      .set({ byDefault: input.byDefault ?? tax!.byDefault, ...(input.remove && { archivedAt: new Date() }) })
      .where(eq(taxRates.id, tax!.id));
    return { result: { taxRateId: tax!.id }, audit: { action: "tax.changed", entityType: "tax", entityId: tax!.id, details: { name: tax!.name, byDefault: input.byDefault ?? tax!.byDefault, removed: input.remove } } };
  },
});
