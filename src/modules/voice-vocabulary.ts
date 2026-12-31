/** Product, customer and expense names this person can see, so Deepgram hears them better. Called inside a tenant transaction. */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { customers, expenseCategories, products, suppliers } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import type { VoiceVocabulary } from "@/integrations/deepgram";

export async function voiceVocabulary(ctx: TxCtx): Promise<VoiceVocabulary> {
  const limit = (table: typeof products) => ctx.tx.select({ name: table.name }).from(table).where(isNull(table.archivedAt)).orderBy(asc(table.name)).limit(40);
  const [p, c, e] = await Promise.all([
    limit(products),
    ctx.tx.select({ name: customers.name }).from(customers).where(isNull(customers.archivedAt)).orderBy(asc(customers.name)).limit(40),
    ctx.tx.select({ name: expenseCategories.name }).from(expenseCategories).where(isNull(expenseCategories.archivedAt)).orderBy(asc(expenseCategories.name)).limit(30),
  ]);
  const terms = [...new Set([...p.map((r) => r.name), ...c.map((r) => r.name), ...e.map((r) => r.name)].filter((n) => n && n.length <= 60))];
  if (can(ctx, "manage_suppliers")) {
    const s = await ctx.tx.select({ name: suppliers.name }).from(suppliers).where(isNull(suppliers.archivedAt)).orderBy(asc(suppliers.name)).limit(30);
    for (const row of s) if (!terms.includes(row.name)) terms.push(row.name);
  }
  return { terms: terms.slice(0, 50) };
}
