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
