import { and, between, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  accountBalances, approvals, auditEvents, customerBalances, expenseCategories, expenses, payments, products, saleItems, saleReturns, sales, stockMovements, supplierBalances, users,
} from "@/db/schema";
import { defineQuery, mayDecide } from "@/core/operations";
import { can } from "@/core/permissions";
import { visiblePreview } from "@/core/preview";
import { stockValue } from "./inventory";
import { cash, limitInput, periodInput, sum } from "./shared";

/**
 * The one place business totals are calculated. The dashboard, reports and copilot all quote it, so they can never
 * disagree. docs/ACCOUNTING.md explains each figure in words.
 *
 * Profit and cash are two separate questions. Profit counts a sale on the day it is made, paid or not. Cash counts
 * money on the day it moves. Moving money between the business's own accounts is neither, and paying a supplier for
 * stock is cash out but never an expense: the stock becomes a cost when it is sold.
 */
export const businessSummary = defineQuery({
  name: "business_summary",
  description:
    "Exact totals for a period: gross and net sales, cost of goods, gross profit, expenses, stock written off and net profit (an estimate of the operating surplus), plus cash in and out. Also what customers owe, what suppliers are owed, stock value and recorded cash right now. Always use this for totals and profit questions.",
  input: periodInput,
  minRole: "manager",
  async run(ctx, { from, to }) {
    const { tx } = ctx;
    const postedSales = and(eq(sales.status, "posted"), between(sales.occurredOn, from, to));
    const [sold] = await tx
      .select({ count: count(), subtotal: sum(sales.subtotalMinor), discount: sum(sales.discountMinor), tax: sum(sales.taxMinor) })
      .from(sales)
      .where(postedSales);
    const [cost] = await tx
      .select({ total: sum(saleItems.lineCostMinor) })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(postedSales);
    const [back] = await tx
      .select({ net: sum(saleReturns.netMinor), tax: sum(saleReturns.taxMinor), cost: sum(saleReturns.costMinor) })
      .from(saleReturns)
      .where(and(eq(saleReturns.status, "posted"), between(saleReturns.occurredOn, from, to)));
    const byCategory = await tx
      .select({ category: expenseCategories.name, total: sum(expenses.amountMinor) })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenseCategories.slug, expenses.category))
      .where(and(eq(expenses.status, "posted"), between(expenses.occurredOn, from, to)))
      .groupBy(expenseCategories.name)
      .orderBy(desc(sum(expenses.amountMinor)));
    const value = sql`round(${stockMovements.deltaMilli}::numeric * ${stockMovements.unitCostMinor} / 1000)`;
    const [stock] = await tx
      .select({
        lost: sum(sql`case when ${stockMovements.kind} <> 'adjustment' then -${value} else 0 end`),
        counted: sum(sql`case when ${stockMovements.kind} = 'adjustment' then ${value} else 0 end`),
      })
      .from(stockMovements)
      .where(and(inArray(stockMovements.kind, ["damage", "correction", "adjustment"]), between(stockMovements.occurredOn, from, to)));
    const [moved] = await tx
      .select({
        in: sum(sql`case when ${payments.direction} = 'in' then ${payments.amountMinor} else 0 end`),
        refunds: sum(sql`case when ${payments.returnId} is not null then ${payments.amountMinor} else 0 end`),
        suppliers: sum(sql`case when ${payments.direction} = 'out' and ${payments.returnId} is null then ${payments.amountMinor} else 0 end`),
      })
      .from(payments)
      .where(and(eq(payments.status, "posted"), between(payments.occurredOn, from, to)));

    const owedOnly = (balance: typeof customerBalances.balanceMinor | typeof supplierBalances.balanceMinor) => sum(sql`greatest(${balance}, 0)`);
    const [receivable] = await tx.select({ total: owedOnly(customerBalances.balanceMinor) }).from(customerBalances);
    const [payable] = await tx.select({ total: owedOnly(supplierBalances.balanceMinor) }).from(supplierBalances);
    const [shelf] = await tx.select({ total: sum(stockValue) }).from(products);
    const [held] = await tx.select({ total: sum(accountBalances.balanceMinor) }).from(accountBalances);

    const revenue = sold!.subtotal - sold!.discount - back!.net;
    const costOfGoods = cost!.total - back!.cost;
    const grossProfit = revenue - costOfGoods;
    const spent = byCategory.reduce((total, row) => total + row.total, 0);
    const cashOut = moved!.refunds + moved!.suppliers + spent;
    return {
      period: { from, to },
      salesCount: sold!.count,
      grossSales: cash(ctx, sold!.subtotal),
      discounts: cash(ctx, sold!.discount),
      returns: cash(ctx, back!.net),
      revenue: cash(ctx, revenue),
      taxCollected: cash(ctx, sold!.tax - back!.tax),
      costOfGoods: cash(ctx, costOfGoods),
      grossProfit: cash(ctx, grossProfit),
      expenses: cash(ctx, spent),
      expensesByCategory: byCategory.map((row) => ({ category: row.category, total: cash(ctx, row.total) })),
      stockWrittenOff: cash(ctx, stock!.lost),
      netProfit: cash(ctx, grossProfit - spent - stock!.lost),
      stockCountCorrections: cash(ctx, stock!.counted),
      cashIn: cash(ctx, moved!.in),
      cashOut: cash(ctx, cashOut),
      refundsPaid: cash(ctx, moved!.refunds),
      suppliersPaid: cash(ctx, moved!.suppliers),
      netCash: cash(ctx, moved!.in - cashOut),
      customersOweNow: cash(ctx, receivable!.total),
      suppliersOwedNow: cash(ctx, payable!.total),
      stockValueNow: cash(ctx, shelf!.total),
      cashHeldNow: cash(ctx, held!.total),
    };
  },
});

const MAX_DAYS = 92;
const DAY_MS = 86_400_000;

/** The same rules as businessSummary, split by day: the days of a period always add up to its totals. */
export const dailyTotals = defineQuery({
  name: "daily_totals",
  description:
    "Revenue, money in and money out for each day of a period of up to 92 days. Use it for trends and for the best or worst day. For the period's totals use business_summary; never add these up.",
  input: periodInput.refine(({ from, to }) => Date.parse(to) - Date.parse(from) < MAX_DAYS * DAY_MS, {
    message: `Choose at most ${MAX_DAYS} days`,
  }),
  minRole: "manager",
  async run(ctx, { from, to }) {
    const { tx } = ctx;
    const sold = await tx
      .select({ date: sales.occurredOn, total: sum(sql`${sales.subtotalMinor} - ${sales.discountMinor}`) })
      .from(sales)
      .where(and(eq(sales.status, "posted"), between(sales.occurredOn, from, to)))
      .groupBy(sales.occurredOn);
    const back = await tx
      .select({ date: saleReturns.occurredOn, total: sum(saleReturns.netMinor) })
      .from(saleReturns)
      .where(and(eq(saleReturns.status, "posted"), between(saleReturns.occurredOn, from, to)))
      .groupBy(saleReturns.occurredOn);
    const moved = await tx
      .select({ date: payments.occurredOn, direction: payments.direction, total: sum(payments.amountMinor) })
      .from(payments)
      .where(and(eq(payments.status, "posted"), between(payments.occurredOn, from, to)))
      .groupBy(payments.occurredOn, payments.direction);
    const spent = await tx
      .select({ date: expenses.occurredOn, total: sum(expenses.amountMinor) })
      .from(expenses)
      .where(and(eq(expenses.status, "posted"), between(expenses.occurredOn, from, to)))
      .groupBy(expenses.occurredOn);

    const days = new Map<string, { revenue: number; in: number; out: number }>();
    for (let at = Date.parse(from); at <= Date.parse(to); at += DAY_MS) {
      days.set(new Date(at).toISOString().slice(0, 10), { revenue: 0, in: 0, out: 0 });
    }
    for (const row of sold) days.get(row.date)!.revenue += row.total;
    for (const row of back) days.get(row.date)!.revenue -= row.total;
    for (const row of moved) days.get(row.date)![row.direction] += row.total;
    for (const row of spent) days.get(row.date)!.out += row.total;
    return [...days].map(([date, day]) => ({
      date,
      revenue: cash(ctx, day.revenue),
      cashIn: cash(ctx, day.in),
      cashOut: cash(ctx, day.out),
    }));
  },
});

export const listApprovals = defineQuery({
  name: "list_approvals",
  description: "List requests waiting for a person to approve or confirm.",
  input: z.object({ status: z.enum(["pending", "executed", "rejected"]).default("pending"), limit: limitInput }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({
        id: approvals.id,
        summary: approvals.summary,
        preview: approvals.preview,
        level: approvals.level,
        status: approvals.status,
        requestedVia: approvals.requestedVia,
        requestedBy: users.email,
        requestedByMe: sql<boolean>`${approvals.requestedBy} = ${ctx.userId}`,
        createdAt: approvals.createdAt,
      })
      .from(approvals)
      .innerJoin(users, eq(users.id, approvals.requestedBy))
      .where(
        and(
          eq(approvals.status, input.status),
          ctx.role === "owner" ? undefined : or(eq(approvals.requestedBy, ctx.userId), can(ctx, "approve_requests") ? eq(approvals.level, "owner") : undefined),
        ),
      )
      .orderBy(desc(approvals.createdAt))
      .limit(input.limit);
    return rows.map((row) => {
      const request = { isRequester: row.requestedByMe, level: row.level };
      return { ...row, preview: visiblePreview(ctx, row.preview), canApprove: mayDecide(ctx, request, "approve"), canReject: mayDecide(ctx, request, "reject") };
    });
  },
});

export const listActivity = defineQuery({
  name: "list_activity",
  description: "Audit history: who changed what, and when, newest first.",
  input: z.object({ entityId: z.uuid().optional().describe("Only events about this record"), limit: limitInput }),
  minRole: "manager",
  async run(ctx, input) {
    return ctx.tx
      .select({
        action: auditEvents.action,
        actor: auditEvents.actor,
        user: users.email,
        entityType: auditEvents.entityType,
        entityId: auditEvents.entityId,
        details: auditEvents.details,
        at: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.userId))
      .where(input.entityId ? eq(auditEvents.entityId, input.entityId) : undefined)
      .orderBy(desc(auditEvents.createdAt))
      .limit(input.limit);
  },
});
