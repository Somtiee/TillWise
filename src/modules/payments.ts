import { and, eq, gt, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { customers, paymentAllocations, payments, saleBalances, supplierBalances, suppliers } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, parseAmount } from "@/core/money";
import { defineCommand } from "@/core/operations";
import { accountInput, resolveAccount } from "./accounts";
import { loadPostedSale, saleBalance } from "./sales";
import { insertPayment, lockParty, settle } from "./settlement";
import { cash, idInput, methodInput, noteInput, reasonInput, referenceInput, voidedNow } from "./shared";
import { loadSupplier } from "./suppliers";

/** The fields every payment form shares. */
export const paymentFields = {
  method: methodInput,
  accountId: accountInput,
  occurredOn: dateInput.optional().describe("Defaults to today"),
  reference: referenceInput.optional().describe("Bank or POS reference"),
  note: noteInput.optional(),
};

async function owedOn(ctx: TxCtx, saleId: string, number: number) {
  const { outstandingMinor } = await saleBalance(ctx, saleId);
  if (outstandingMinor <= 0) throw new AppError("conflict", `Sale #${number} is already fully paid`);
  return outstandingMinor;
}

export const recordSalePayment = defineCommand({
  name: "record_sale_payment",
  description: "Record money received for one particular sale that is not fully paid. For money towards a customer's whole balance use record_customer_payment.",
  input: z.object({ saleId: idInput, amount: amountInput.optional().describe("Defaults to everything still owed on the sale"), ...paymentFields }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId);
    const owed = await owedOn(ctx, sale.id, sale.number);
    const amountMinor = input.amount === undefined ? owed : parseAmount(input.amount, ctx.business.currency);
    if (amountMinor > owed) throw new AppError("invalid", `Only ${cash(ctx, owed).display} is still owed on sale #${sale.number}`);
    const account = await resolveAccount(ctx, input.method, input.accountId);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    return {
      input: { ...input, amount: formatAmount(amountMinor, ctx.business.currency), accountId: account.id, occurredOn },
      summary: `Record ${cash(ctx, amountMinor).display} received for sale #${sale.number} by ${input.method} into ${account.name} on ${occurredOn}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId, true);
    if (sale.customerId) await lockParty(ctx, { customerId: sale.customerId });
    const owed = await owedOn(ctx, sale.id, sale.number);
    const amountMinor = input.amount === undefined ? owed : parseAmount(input.amount, ctx.business.currency);
    if (amountMinor > owed) throw new AppError("conflict", `Only ${cash(ctx, owed).display} is still owed on sale #${sale.number}`);
    const { id: accountId } = await resolveAccount(ctx, input.method, input.accountId);
    const { method, occurredOn, reference, note } = input;
    const paymentId = await insertPayment(ctx, { direction: "in", customerId: sale.customerId, saleId: sale.id, accountId, amountMinor, method, occurredOn, reference, note });
    return {
      result: { paymentId, saleId: sale.id, paid: cash(ctx, amountMinor), stillOwed: cash(ctx, owed - amountMinor) },
      audit: { action: "payment.received", entityType: "payment", entityId: paymentId, details: { saleId: sale.id, saleNumber: sale.number, amountMinor, method, reference: reference ?? null } },
    };
  },
});

export const paySupplier = defineCommand({
  name: "pay_supplier",
  description: "Record money paid to a supplier for deliveries already received. It settles what is owed, oldest first, and is not an expense.",
  input: z.object({ supplierId: idInput, amount: amountInput, ...paymentFields }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const supplier = await loadSupplier(ctx, input.supplierId);
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    const [balance] = await ctx.tx.select().from(supplierBalances).where(eq(supplierBalances.supplierId, supplier.id));
    const ahead = amountMinor - Math.max(balance!.balanceMinor, 0);
    const account = await resolveAccount(ctx, input.method, input.accountId);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const { expenseApprovalMinor: limit } = ctx.business;
    return {
      input: { ...input, accountId: account.id, occurredOn },
      summary: `Pay ${supplier.name} ${cash(ctx, amountMinor).display} by ${input.method} from ${account.name} on ${occurredOn}${ahead > 0 ? `; ${cash(ctx, ahead).display} of it is in advance` : ""}`,
      sensitive: amountMinor > limit ? `Supplier payments over ${cash(ctx, limit).display} need the owner's approval` : null,
    };
  },
  async run(ctx, input) {
    const { supplierId, method, occurredOn, reference, note } = input;
    await loadSupplier(ctx, supplierId);
    await lockParty(ctx, { supplierId });
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    const { id: accountId } = await resolveAccount(ctx, method, input.accountId);
    const paymentId = await insertPayment(ctx, { direction: "out", supplierId, accountId, amountMinor, method, occurredOn, reference, note });
    await settle(ctx, { supplierId });
    return {
      result: { paymentId },
      audit: { action: "payment.made", entityType: "payment", entityId: paymentId, details: { supplierId, amountMinor, method, reference: reference ?? null } },
    };
  },
});

async function loadVoidable(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(payments).where(eq(payments.id, id));
  const [payment] = await (lock ? query.for("update") : query);
  if (!payment) throw new AppError("not_found", "Payment not found");
  if (payment.status === "voided") throw new AppError("conflict", "This payment is already voided");
  if (payment.returnId) throw new AppError("conflict", "This refund belongs to a return. Void the return instead");
  if (!payment.customerId && !payment.supplierId) {
    throw new AppError("conflict", `Nobody is on record to owe this money. Void the ${payment.saleId ? "sale" : "delivery"} instead`);
  }
  const [refunded] = await ctx.tx
    .select({ saleId: saleBalances.saleId })
    .from(paymentAllocations)
    .innerJoin(saleBalances, eq(saleBalances.saleId, paymentAllocations.saleId))
    .where(and(eq(paymentAllocations.paymentId, id), isNotNull(paymentAllocations.saleId), gt(saleBalances.refundedMinor, 0)))
    .limit(1);
  if (refunded) throw new AppError("conflict", "Part of this payment was refunded. Void that return first");
  return payment;
}

export const voidPayment = defineCommand({
  name: "void_payment",
  description: "Reverse a payment recorded by mistake, from a customer or to a supplier. What it settled is owed again.",
  input: z.object({ paymentId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const payment = await loadVoidable(ctx, input.paymentId);
    const [party] = payment.customerId
      ? await ctx.tx.select({ name: customers.name }).from(customers).where(eq(customers.id, payment.customerId))
      : await ctx.tx.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, payment.supplierId!));
    return {
      input,
      summary: `Void payment of ${cash(ctx, payment.amountMinor).display} ${payment.direction === "in" ? "from" : "to"} ${party!.name} on ${payment.occurredOn}: ${input.reason}`,
      sensitive: "Voiding a payment needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const { customerId, supplierId } = await loadVoidable(ctx, input.paymentId);
    const party = customerId ? { customerId } : { supplierId: supplierId! };
    await lockParty(ctx, party);
    const payment = await loadVoidable(ctx, input.paymentId, true);
    await ctx.tx.update(payments).set(voidedNow(ctx, input.reason)).where(eq(payments.id, payment.id));
    await settle(ctx, party);
    return {
      result: { paymentId: payment.id },
      audit: { action: "payment.voided", entityType: "payment", entityId: payment.id, details: { direction: payment.direction, amountMinor: payment.amountMinor, reason: input.reason } },
    };
  },
});
