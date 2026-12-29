/** Questions a manager asks that no single list answers. Every difference and percentage here is worked out in whole minor units. */
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { products, purchaseItems, purchases, quotationItems, quotations, stockMovements, suppliers } from "@/db/schema";
import { today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { formatQuantity, type Money, safeInteger, share } from "@/core/money";
import { defineQuery } from "@/core/operations";
import { performance, periodBefore } from "@/reports/build";
import { businessSummary } from "./insights";
import { stockValue } from "./inventory";
import { addDays, cash, daysBetween, idInput, limitInput, periodInput } from "./shared";
import { loadProducts } from "./stock";

/** Whole percent, or null when there is nothing to compare with. */
const percentChange = (now: number, before: number) => (before > 0 ? Math.round(((now - before) * 100) / before) : null);

const COMPARED = [
  ["revenue", "Net sales"], ["costOfGoods", "Cost of goods sold"], ["grossProfit", "Gross profit"], ["expenses", "Expenses"], ["netProfit", "Net profit"], ["cashIn", "Money in"], ["cashOut", "Money out"],
] as const;

export const comparePeriods = defineQuery({
  name: "compare_periods",
  description:
    "Sales, gross profit, expenses, net profit and cash for one period beside an earlier one, with each difference already worked out. By default the earlier period is the same days of the month before, or the same number of days just before. Use it for any question about how one period compares with another; never subtract totals yourself.",
  input: periodInput.extend({ beforeFrom: z.iso.date().optional().describe("Only when a particular earlier period was asked for"), beforeTo: z.iso.date().optional() }),
  minRole: "manager",
  async run(ctx, { from, to, beforeFrom, beforeTo }) {
    if (Boolean(beforeFrom) !== Boolean(beforeTo)) throw new AppError("invalid", "Give both days of the earlier period, or neither");
    if (from > to || (beforeFrom && beforeFrom > beforeTo!)) throw new AppError("invalid", "The first day is after the last");
    const earlier = beforeFrom ? { from: beforeFrom, to: beforeTo! } : periodBefore({ from, to });
    type Summary = Record<(typeof COMPARED)[number][0], Money> & { salesCount: number };
    const now = (await businessSummary.run(ctx, { from, to } as never)) as Summary;
    const then = (await businessSummary.run(ctx, earlier as never)) as Summary;
    return {
      period: { from, to },
      before: earlier,
      salesCount: { now: now.salesCount, before: then.salesCount },
      lines: COMPARED.map(([key, label]) => ({
        key, label, now: now[key], before: then[key],
        change: cash(ctx, safeInteger(now[key].minor - then[key].minor)),
        changePercent: percentChange(now[key].minor, then[key].minor),
      })),
    };
  },
});

export const productPerformance = defineQuery({
  name: "product_performance",
  description: "What each product sold in a period: quantity, net sales and estimated gross profit, best first. Use it for best sellers and most profitable products.",
  input: periodInput.extend({ productCategoryId: idInput.optional(), sort: z.enum(["sales", "quantity", "profit"]).default("sales"), limit: limitInput }),
  minRole: "manager",
  async run(ctx, { from, to, productCategoryId, sort, limit }) {
    const rows = await performance(ctx, { from, to }, productCategoryId);
    const by = { sales: (row: (typeof rows)[number]) => row.revenue, quantity: (row: (typeof rows)[number]) => row.quantity, profit: (row: (typeof rows)[number]) => row.revenue - row.cost }[sort];
    return {
      period: { from, to },
      productsSold: rows.length,
      rows: [...rows].sort((a, b) => by(b) - by(a) || a.name.localeCompare(b.name)).slice(0, limit).map((row) => ({
        id: row.id, name: row.name, unit: row.unit, quantity: formatQuantity(row.quantity), sales: cash(ctx, row.revenue), grossProfit: cash(ctx, row.revenue - row.cost),
      })),
    };
  },
});

export const slowProducts = defineQuery({
  name: "slow_products",
  description: "Products in stock that have not sold for a number of days, with when each last sold and the money tied up in it at cost.",
  input: z.object({ days: z.number().int().min(1).max(365).default(30).describe("How long without a sale"), limit: limitInput }),
  minRole: "manager",
  async run(ctx, { days, limit }) {
    const now = today(ctx.business.timezone);
    const since = addDays(now, -days);
    const { onHand, lastSold } = {
      onHand: sql<number>`(select coalesce(sum(m.delta_milli), 0) from stock_movements m where m.business_id = products.business_id and m.product_id = products.id)`.mapWith(safeInteger),
      lastSold: sql<string | null>`(select max(m.occurred_on)::text from stock_movements m where m.business_id = products.business_id and m.product_id = products.id and m.kind = 'sale'
        and not exists (select 1 from sales s where s.business_id = m.business_id and s.id = m.sale_id and s.status = 'voided'))`,
    };
    const rows = await ctx.tx
      .select({ id: products.id, name: products.name, unit: products.unit, createdAt: products.createdAt, onHand, lastSold, value: stockValue })
      .from(products)
      .where(and(isNull(products.archivedAt), gt(onHand, 0), sql`coalesce(${lastSold}, '0001-01-01') < ${since}`))
      .orderBy(desc(stockValue), products.name);
    const slow = rows.map((row) => ({ ...row, added: today(ctx.business.timezone, row.createdAt) }));
    return {
      asOf: now,
      days,
      total: slow.length,
      tiedUp: cash(ctx, safeInteger(slow.reduce((sum, row) => sum + row.value, 0))),
      rows: slow.slice(0, limit).map((row) => ({
        id: row.id, name: row.name, onHand: formatQuantity(row.onHand), unit: row.unit, value: cash(ctx, row.value),
        lastSoldOn: row.lastSold, daysSinceSale: row.lastSold && daysBetween(row.lastSold, now),
        // Too new to call slow.
        recentlyAdded: !row.lastSold && row.added > since,
      })),
    };
  },
});

/** Prices paid for these products on deliveries that stand, newest first, each per the product's own unit. */
async function pricesPaid(ctx: TxCtx, productIds: string[]) {
  if (!productIds.length) return [];
  return ctx.tx
    .select({ productId: purchaseItems.productId, unitCostMinor: purchaseItems.unitCostMinor, on: purchases.receivedOn, purchaseId: purchases.id, number: purchases.number, supplierId: purchases.supplierId, supplier: suppliers.name })
    .from(purchaseItems)
    .innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId))
    .leftJoin(suppliers, eq(suppliers.id, purchases.supplierId))
    .where(and(eq(purchases.status, "received"), inArray(purchaseItems.productId, productIds)))
    .orderBy(desc(purchases.receivedOn), desc(purchases.number));
}

export const priceHistory = defineQuery({
  name: "quotation_price_history",
  description: "One supplier quotation beside what the business has actually paid for the same products before: last price, lowest price, and the difference per unit already worked out.",
  input: z.object({ quotationId: idInput }),
  minRole: "manager",
  async run(ctx, { quotationId }) {
    const [quotation] = await ctx.tx
      .select({ id: quotations.id, quotedOn: quotations.quotedOn, status: quotations.status, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(quotations).innerJoin(suppliers, eq(suppliers.id, quotations.supplierId)).where(eq(quotations.id, quotationId));
    if (!quotation) throw new AppError("not_found", "Quotation not found");
    const items = await ctx.tx.select().from(quotationItems).where(eq(quotationItems.quotationId, quotationId)).orderBy(quotationItems.position);
    const ids = [...new Set(items.flatMap((item) => item.productId ?? []))];
    const catalogue = await loadProducts(ctx, ids, { inactive: true });
    const paid = await pricesPaid(ctx, ids);
    return {
      ...quotation,
      lines: items.map((item) => {
        const product = item.productId ? catalogue.get(item.productId)! : null;
        const line = { name: product?.name ?? item.description, productId: item.productId, unit: product?.unit ?? item.unit };
        // The supplier's box of 12 has to be a price per tin before it can stand beside what was paid per tin.
        if (!product || item.baseMilli === null) return { ...line, quoted: cash(ctx, item.unitCostMinor), unit: item.unit, lastPaid: null, why: product ? `Quoted per ${item.unit}, with no conversion to ${product.unit}` : "Not matched to one of your products" };
        const quotedMinor = share(item.unitCostMinor, 1000, item.baseMilli);
        const history = paid.filter((row) => row.productId === item.productId);
        const [last] = history;
        if (!last) return { ...line, quoted: cash(ctx, quotedMinor), lastPaid: null, why: "Never bought before" };
        const lowest = history.reduce((best, row) => (row.unitCostMinor < best.unitCostMinor ? row : best));
        return {
          ...line,
          quoted: cash(ctx, quotedMinor),
          lastPaid: cash(ctx, last.unitCostMinor),
          lastPaidOn: last.on,
          lastSupplier: last.supplier ?? "Someone not on file",
          lastDelivery: { id: last.purchaseId, number: last.number },
          lowestPaid: cash(ctx, lowest.unitCostMinor),
          lowestPaidOn: lowest.on,
          timesBought: history.length,
          change: cash(ctx, safeInteger(quotedMinor - last.unitCostMinor)),
          changePercent: percentChange(quotedMinor, last.unitCostMinor),
          why: null,
        };
      }),
    };
  },
});

/** What was last paid for a product, for drafting an order at a price that is on record. */
export const lastPrices = defineQuery({
  name: "last_prices_paid",
  description: "The last price paid for each of these products, when, and to whom. Use it to fill in unit costs on a purchase order when nobody gave a price.",
  input: z.object({ productIds: z.array(idInput).min(1).max(50), supplierId: idInput.optional().describe("Prefer what this supplier charged") }),
  minRole: "manager",
  async run(ctx, { productIds, supplierId }) {
    const catalogue = await loadProducts(ctx, productIds, { inactive: true });
    const paid = await pricesPaid(ctx, productIds);
    return [...new Set(productIds)].map((id) => {
      const product = catalogue.get(id)!;
      const mine = paid.filter((row) => row.productId === id);
      const last = mine.find((row) => supplierId && row.supplierId === supplierId) ?? mine[0];
      return { productId: id, name: product.name, unit: product.unit, unitCost: cash(ctx, last?.unitCostMinor ?? product.costPriceMinor), paidOn: last?.on ?? null, supplier: last?.supplier ?? null, from: last ? ("delivery" as const) : ("catalogue" as const) };
    });
  },
});
