import { and, asc, eq, ilike, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { customers, payments, sales } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, parseAmount } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, idInput, limitInput, methodInput, nameInput, sum } from "./shared";

/** What each customer owes: posted sales minus posted payments. Negative means they are in credit. */
export function customerBalances(ctx: TxCtx) {
  const sold = ctx.tx
    .select({ customerId: sales.customerId, total: sum(sales.totalMinor).as("sold") })
    .from(sales)
    .where(eq(sales.status, "posted"))
    .groupBy(sales.customerId)
    .as("sold");
  const paid = ctx.tx
    .select({ customerId: payments.customerId, total: sum(payments.amountMinor).as("paid") })
    .from(payments)
    .where(and(eq(payments.status, "posted"), eq(payments.direction, "in")))
    .groupBy(payments.customerId)
    .as("paid");
  const balance = sql<number>`coalesce(${sold.total}, 0) - coalesce(${paid.total}, 0)`.mapWith(Number);
  return { sold, paid, balance };
}

export async function loadCustomer(ctx: TxCtx, id: string) {
  const [customer] = await ctx.tx
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), isNull(customers.archivedAt)));
  if (!customer) throw new AppError("not_found", "Customer not found");
  return customer;
}

export const listCustomers = defineQuery({
  name: "list_customers",
  description:
    "Search customers with the balance each one owes. Use it to resolve a customer name to an id, and to answer who owes money.",
  input: z.object({
    search: z.string().trim().max(100).optional().describe("Part of the customer name"),
    owingOnly: z.boolean().default(false).describe("Only customers who owe money, largest balance first"),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const { sold, paid, balance } = customerBalances(ctx);
    const rows = await ctx.tx
      .select({ id: customers.id, name: customers.name, phone: customers.phone, balance })
      .from(customers)
      .leftJoin(sold, eq(sold.customerId, customers.id))
      .leftJoin(paid, eq(paid.customerId, customers.id))
      .where(
        and(
          isNull(customers.archivedAt),
          input.search ? ilike(customers.name, `%${input.search.replace(/[\\%_]/g, "\\$&")}%`) : undefined,
          input.owingOnly ? sql`${balance} > 0` : undefined,
        ),
      )
      .orderBy(input.owingOnly ? sql`${balance} desc` : asc(customers.name))
      .limit(input.limit);
    return rows.map((row) => ({ ...row, balance: cash(ctx, row.balance) }));
  },
});

export const createCustomer = defineCommand({
  name: "create_customer",
  description: "Add a customer. Search first so the same person is not added twice.",
  input: z.object({
    name: nameInput,
    phone: z.string().trim().max(40).optional(),
    email: z.email().optional(),
    notes: z.string().trim().max(500).optional(),
  }),
  minRole: "staff",
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: `Add customer ${input.name}`, sensitive: null };
  },
  async run(ctx, input) {
    const [customer] = await ctx.tx
      .insert(customers)
      .values({ businessId: ctx.business.id, ...input })
      .returning({ id: customers.id });
    return {
      result: { customerId: customer!.id },
      audit: { action: "customer.created", entityType: "customer", entityId: customer!.id, details: input },
    };
  },
});

export const recordCustomerPayment = defineCommand({
  name: "record_customer_payment",
  description:
    "Record money received from a customer towards what they owe. For money received at the moment of a sale, use record_sale's payment field instead.",
  input: z.object({
    customerId: idInput,
    amount: amountInput,
    method: methodInput,
    occurredOn: dateInput.optional().describe("Defaults to today"),
    note: z.string().trim().max(300).optional(),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const customer = await loadCustomer(ctx, input.customerId);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const amount = cash(ctx, parseAmount(input.amount, ctx.business.currency)).display;
    return {
      input: { ...input, occurredOn },
      summary: `Record ${amount} received from ${customer.name} by ${input.method} on ${occurredOn}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    await loadCustomer(ctx, input.customerId);
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    if (amountMinor === 0) throw new AppError("invalid", "Payment must be more than zero");
    const [payment] = await ctx.tx
      .insert(payments)
      .values({
        businessId: ctx.business.id,
        direction: "in",
        customerId: input.customerId,
        amountMinor,
        method: input.method,
        occurredOn: resolveDate(ctx, input.occurredOn),
        note: input.note,
        createdBy: ctx.userId,
      })
      .returning({ id: payments.id });
    return {
      result: { paymentId: payment!.id },
      audit: { action: "payment.received", entityType: "payment", entityId: payment!.id, details: input },
    };
  },
});
