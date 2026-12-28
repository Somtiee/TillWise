import { and, asc, desc, eq, gt, ilike, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { customerBalances, customers } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, parseAmount } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { accountInput, resolveAccount } from "./accounts";
import { insertPayment, lockParty, settle } from "./settlement";
import { cash, contains, idInput, limitInput, methodInput, nameInput, noteInput, referenceInput, searchInput } from "./shared";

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
    search: searchInput.optional().describe("Part of the customer name or phone number"),
    owingOnly: z.boolean().default(false).describe("Only customers who owe money, largest balance first"),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const { balanceMinor } = customerBalances;
    const rows = await ctx.tx
      .select({ id: customers.id, name: customers.name, phone: customers.phone, balance: balanceMinor })
      .from(customers)
      .innerJoin(customerBalances, eq(customerBalances.customerId, customers.id))
      .where(
        and(
          isNull(customers.archivedAt),
          input.search ? or(ilike(customers.name, contains(input.search)), ilike(customers.phone, contains(input.search))) : undefined,
          input.owingOnly ? gt(balanceMinor, 0) : undefined,
        ),
      )
      .orderBy(input.owingOnly ? desc(balanceMinor) : asc(customers.name))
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
    "Record money received from a customer towards what they owe. It clears their oldest unpaid sales first. For money received at the moment of a sale, use record_sale's payment field instead.",
  input: z.object({
    customerId: idInput,
    amount: amountInput,
    method: methodInput,
    accountId: accountInput,
    occurredOn: dateInput.optional().describe("Defaults to today"),
    reference: referenceInput.optional().describe("Bank or POS reference"),
    note: noteInput.optional(),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const customer = await loadCustomer(ctx, input.customerId);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const amount = cash(ctx, parseAmount(input.amount, ctx.business.currency)).display;
    const account = await resolveAccount(ctx, input.method, input.accountId);
    return {
      input: { ...input, accountId: account.id, occurredOn },
      summary: `Record ${amount} received from ${customer.name} by ${input.method} into ${account.name} on ${occurredOn}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const { customerId, method, occurredOn, reference, note } = input;
    await loadCustomer(ctx, customerId);
    await lockParty(ctx, { customerId });
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    const { id: accountId } = await resolveAccount(ctx, method, input.accountId);
    const paymentId = await insertPayment(ctx, { direction: "in", customerId, accountId, amountMinor, method, occurredOn, reference, note });
    await settle(ctx, { customerId });
    return {
      result: { paymentId },
      audit: { action: "payment.received", entityType: "payment", entityId: paymentId, details: { customerId, amountMinor, method, reference: reference ?? null } },
    };
  },
});
