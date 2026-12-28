import { and, between, count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { approvals, auditEvents, customers, expenses, payments, saleItems, sales, users } from "@/db/schema";
import { defineQuery } from "@/core/operations";
import { customerBalances } from "./customers";
import { cash, limitInput, periodInput, sum } from "./shared";

/**
 * The one place business totals are calculated. The dashboard, reports and copilot all quote it,
 * so they can never disagree.
 */
export const businessSummary = defineQuery({
  name: "business_summary",
  description:
    "Exact totals for a period: revenue, cost of goods, gross profit, expenses, net profit and cash in and out, plus what customers owe right now. Always use this for totals and profit questions.",
  input: periodInput,
  minRole: "manager",
  async run(ctx, { from, to }) {
    const { tx } = ctx;
    const postedSales = and(eq(sales.status, "posted"), between(sales.occurredOn, from, to));
    const [sold] = await tx
      .select({ count: count(), total: sum(sales.totalMinor), tax: sum(sales.taxMinor) })
      .from(sales)
      .where(postedSales);
    const [cost] = await tx
      .select({ total: sum(saleItems.lineCostMinor) })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(postedSales);
    const byCategory = await tx
      .select({ category: expenses.category, total: sum(expenses.amountMinor) })
      .from(expenses)
      .where(and(eq(expenses.status, "posted"), between(expenses.occurredOn, from, to)))
      .groupBy(expenses.category)
      .orderBy(desc(sum(expenses.amountMinor)));
    const [moved] = await tx
      .select({
        in: sum(sql`case when ${payments.direction} = 'in' then ${payments.amountMinor} else 0 end`),
        out: sum(sql`case when ${payments.direction} = 'out' then ${payments.amountMinor} else 0 end`),
      })
      .from(payments)
      .where(and(eq(payments.status, "posted"), between(payments.occurredOn, from, to)));

    const balances = customerBalances(ctx);
    const [receivable] = await tx
      .select({ total: sum(sql`greatest(${balances.balance}, 0)`) })
      .from(customers)
      .leftJoin(balances.sold, eq(balances.sold.customerId, customers.id))
      .leftJoin(balances.paid, eq(balances.paid.customerId, customers.id));

    const revenue = sold!.total - sold!.tax;
    const spent = byCategory.reduce((total, row) => total + row.total, 0);
    const grossProfit = revenue - cost!.total;
    return {
      period: { from, to },
      salesCount: sold!.count,
      revenue: cash(ctx, revenue),
      taxCollected: cash(ctx, sold!.tax),
      costOfGoods: cash(ctx, cost!.total),
      grossProfit: cash(ctx, grossProfit),
      expenses: cash(ctx, spent),
      expensesByCategory: byCategory.map((row) => ({ category: row.category, total: cash(ctx, row.total) })),
      netProfit: cash(ctx, grossProfit - spent),
      cashIn: cash(ctx, moved!.in),
      cashOut: cash(ctx, moved!.out + spent),
      customersOweNow: cash(ctx, receivable!.total),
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
      .select({ date: sales.occurredOn, total: sum(sql`${sales.totalMinor} - ${sales.taxMinor}`) })
      .from(sales)
      .where(and(eq(sales.status, "posted"), between(sales.occurredOn, from, to)))
      .groupBy(sales.occurredOn);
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
    return ctx.tx
      .select({
        id: approvals.id,
        summary: approvals.summary,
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
          ctx.role === "owner" ? undefined : eq(approvals.requestedBy, ctx.userId),
        ),
      )
      .orderBy(desc(approvals.createdAt))
      .limit(input.limit);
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
