import { and, asc, between, desc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";
import { accounts, customers, paymentAllocations, payments, saleBalances, saleItems, saleReturnItems, saleReturns, sales, users } from "@/db/schema";
import { type Ctx, dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, share } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { saleTotals } from "@/core/sale-math";
import { accountInput, resolveAccount } from "./accounts";
import { loadCustomer } from "./customers";
import { closeDraft } from "./drafts";
import { insertPayment, lockParty, settle } from "./settlement";
import { cash, idInput, limitInput, methodInput, nextNumber, noteInput, periodInput, reasonInput, referenceInput, voidedNow } from "./shared";
import { findShortages, loadProducts, moveStock, type Product, shortageError, stockOnHand } from "./stock";
import { percent, saleTaxes } from "./taxes";

/** What a sale needs to be saved as a draft, which is everything about it except being recorded. */
export const saleFields = z.object({
  customerId: idInput.optional().describe("Required when the sale is not fully paid now"),
  items: z
    .array(
      z.object({
        productId: idInput,
        quantity: quantityInput,
        unitPrice: amountInput.optional().describe("Only when it differs from the catalogue price"),
      }),
    )
    .min(1)
    .max(50),
  discount: amountInput.optional().describe("Amount taken off the subtotal"),
  tax: amountInput.optional().describe("A tax amount already worked out. Normally leave out and use taxRateIds"),
  taxRateIds: z.array(idInput).max(5).optional().describe("Taxes from list_tax_rates. Leave out for the business's usual taxes, or pass an empty list for none"),
  payment: z
    .object({ method: methodInput, amount: amountInput.optional().describe("Defaults to the full total"), accountId: accountInput })
    .optional()
    .describe("Money received now. Leave out for a sale entirely on credit"),
  occurredOn: dateInput.optional().describe("Defaults to today"),
  reference: referenceInput.optional().describe("Number on the shop's own receipt or invoice"),
  note: noteInput.optional(),
});

const saleInput = saleFields.extend({
  allowNegativeStock: z.boolean().optional().describe("Sell more than the records show in stock. Only after the user was told and explicitly agreed"),
  draftId: idInput.optional().describe("The saved draft this sale completes"),
});
type SaleInput = z.output<typeof saleInput>;

async function priceSale(ctx: TxCtx, input: SaleInput, catalogue: Map<string, Product>) {
  const { currency } = ctx.business;
  const lines = input.items.map((item) => {
    const product = catalogue.get(item.productId)!;
    const quantityMilli = parseQuantity(item.quantity);
    const unitPriceMinor = item.unitPrice ? parseAmount(item.unitPrice, currency) : product.salePriceMinor;
    return {
      product,
      quantityMilli,
      unitPriceMinor,
      lineTotalMinor: lineTotal(quantityMilli, unitPriceMinor),
      lineCostMinor: lineTotal(quantityMilli, product.costPriceMinor),
    };
  });
  const taxes = await saleTaxes(ctx, input.taxRateIds ?? (input.tax === undefined ? undefined : []));
  const totals = saleTotals({
    lines,
    discountMinor: parseAmount(input.discount ?? "0", currency),
    taxRates: taxes,
    typedTaxMinor: parseAmount(input.tax ?? "0", currency),
  });
  const paidMinor = input.payment ? (input.payment.amount ? parseAmount(input.payment.amount, currency) : totals.totalMinor) : 0;
  if (paidMinor > totals.totalMinor) throw new AppError("invalid", "The payment is more than the sale total");
  if (paidMinor < totals.totalMinor && !input.customerId) {
    throw new AppError("invalid", "Choose a customer for a sale that is not fully paid");
  }
  return { lines, totals, paidMinor, taxRateIds: taxes.map((tax) => tax.id) };
}

const takenBy = (lines: { product: Product; quantityMilli: number }[]) =>
  lines.map((line) => ({ productId: line.product.id, kind: "sale" as const, deltaMilli: -line.quantityMilli }));

export const recordSale = defineCommand({
  name: "record_sale",
  description:
    "Record a completed sale. Prices, totals, stock and the customer's balance are calculated by the system. Look up product and customer ids first.",
  input: saleInput,
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const { currency } = ctx.business;
    const ids = input.items.map((item) => item.productId);
    const catalogue = await loadProducts(ctx, ids);
    const customer = input.customerId ? await loadCustomer(ctx, input.customerId) : null;
    const { lines, totals, paidMinor, taxRateIds } = await priceSale(ctx, input, catalogue);
    const shortages = findShortages(catalogue, await stockOnHand(ctx, ids), takenBy(lines));
    if (shortages.length && !input.allowNegativeStock) throw shortageError(shortages);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const account = input.payment && paidMinor ? await resolveAccount(ctx, input.payment.method, input.payment.accountId) : null;

    const items = lines
      .map((line) => `${formatQuantity(line.quantityMilli)} ${line.product.unit} ${line.product.name} at ${cash(ctx, line.unitPriceMinor).display}`)
      .join(", ");
    const owed = totals.totalMinor - paidMinor;
    const parts = [`Sell ${items}${customer ? ` to ${customer.name}` : ""} on ${occurredOn}`];
    if (totals.discountMinor) parts.push(`discount ${cash(ctx, totals.discountMinor).display}`);
    for (const tax of totals.taxLines) parts.push(`${tax.name.toLowerCase() === "tax" ? "tax" : tax.name}${tax.rateMilli ? ` ${percent(tax.rateMilli)}` : ""} ${cash(ctx, tax.amountMinor).display}`);
    parts.push(`total ${cash(ctx, totals.totalMinor).display}`);
    if (account) parts.push(`${cash(ctx, paidMinor).display} paid by ${input.payment!.method} into ${account.name}`);
    if (owed) parts.push(`${cash(ctx, owed).display} on credit`);
    for (const short of shortages) parts.push(`leaves ${short.product} stock at ${short.leaves} ${short.unit}`);

    const repriced = lines.some((line) => line.unitPriceMinor !== line.product.salePriceMinor);
    const reasons = [];
    if (totals.discountMinor || repriced) reasons.push("Discounts and changed prices need the owner's approval");
    if (shortages.length) reasons.push("Selling more than is in stock needs the owner's approval");
    return {
      input: {
        ...input,
        occurredOn,
        taxRateIds,
        payment: account ? { method: input.payment!.method, amount: formatAmount(paidMinor, currency), accountId: account.id } : undefined,
        // Without a shortage the override does nothing, so it is not kept where a later shortage could use it.
        allowNegativeStock: shortages.length ? true : undefined,
        items: input.items.map((item, index) => ({ ...item, unitPrice: formatAmount(lines[index]!.unitPriceMinor, currency) })),
      },
      summary: parts.join("; "),
      sensitive: reasons.join(". ") || null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    if (input.customerId) {
      await loadCustomer(ctx, input.customerId);
      await lockParty(ctx, { customerId: input.customerId });
    }
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId), { lock: true });
    const { lines, paidMinor, totals } = await priceSale(ctx, input, catalogue);
    const occurredOn = resolveDate(ctx, input.occurredOn);

    const [sale] = await ctx.tx
      .insert(sales)
      .values({
        businessId,
        number: await nextNumber(ctx, "sale"),
        customerId: input.customerId,
        occurredOn,
        ...totals,
        reference: input.reference || null,
        note: input.note || null,
        createdBy: ctx.userId,
      })
      .returning({ id: sales.id, number: sales.number });
    const { id: saleId, number } = sale!;
    await ctx.tx.insert(saleItems).values(
      lines.map(({ product, ...line }, position) => ({ businessId, saleId, position, productId: product.id, productName: product.name, ...line })),
    );
    const { shortages } = await moveStock(ctx, takenBy(lines), {
      occurredOn,
      saleId,
      allowNegative: input.allowNegativeStock,
    });
    if (paidMinor > 0) {
      const account = await resolveAccount(ctx, input.payment!.method, input.payment!.accountId);
      await insertPayment(ctx, { direction: "in", customerId: input.customerId, saleId, accountId: account.id, amountMinor: paidMinor, method: input.payment!.method, occurredOn });
    }
    if (input.customerId) await settle(ctx, { customerId: input.customerId });
    if (input.draftId) await closeDraft(ctx, input.draftId, saleId);
    return {
      result: { saleId, number, total: cash(ctx, totals.totalMinor), paid: cash(ctx, paidMinor) },
      audit: {
        action: "sale.recorded",
        entityType: "sale",
        entityId: saleId,
        details: { number, ...totals, paidMinor, ...(shortages.length && { stockOverride: shortages }) },
      },
    };
  },
});

export async function loadPostedSale(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(sales).where(eq(sales.id, id));
  const [sale] = await (lock ? query.for("update") : query);
  if (!sale) throw new AppError("not_found", "Sale not found");
  if (sale.status === "voided") throw new AppError("conflict", `Sale #${sale.number} is already voided`);
  return sale;
}

export async function saleBalance(ctx: TxCtx, saleId: string) {
  const [balance] = await ctx.tx.select().from(saleBalances).where(eq(saleBalances.saleId, saleId));
  return balance!;
}

async function requireNoReturns(ctx: TxCtx, saleId: string) {
  const [found] = await ctx.tx.select({ number: saleReturns.number }).from(saleReturns).where(and(eq(saleReturns.saleId, saleId), eq(saleReturns.status, "posted"))).limit(1);
  if (found) throw new AppError("conflict", `Goods from this sale came back (return #${found.number}). Void that return first`);
}

export const voidSale = defineCommand({
  name: "void_sale",
  description:
    "Reverse a sale recorded by mistake: returns the stock and reverses every payment taken for it. To correct a sale, void it and record it again. When a customer really brings goods back, use return_sale.",
  input: z.object({ saleId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId);
    await requireNoReturns(ctx, sale.id);
    return {
      input,
      summary: `Void sale #${sale.number} of ${cash(ctx, sale.totalMinor).display} from ${sale.occurredOn}: ${input.reason}`,
      sensitive: "Voiding a sale needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId, true);
    const party = sale.customerId ? { customerId: sale.customerId } : null;
    if (party) await lockParty(ctx, party);
    await requireNoReturns(ctx, sale.id);
    await ctx.tx.update(sales).set(voidedNow(ctx, input.reason)).where(eq(sales.id, sale.id));
    const reversed = await ctx.tx
      .update(payments)
      .set(voidedNow(ctx, input.reason))
      .where(and(eq(payments.saleId, sale.id), eq(payments.status, "posted")))
      .returning({ id: payments.id });
    const items = await ctx.tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(saleItems.position);
    // An imported sale never took anything off the shelf here, so there is nothing to put back.
    if (!sale.imported) await moveStock(
      ctx,
      items.map((item) => ({ productId: item.productId, kind: "sale_void", deltaMilli: item.quantityMilli, unitCostMinor: share(item.lineCostMinor, 1000, item.quantityMilli) })),
      { occurredOn: today(ctx.business.timezone), saleId: sale.id, reason: input.reason },
    );
    // Money the customer paid towards their balance is theirs still, and now clears something else.
    if (party) await settle(ctx, party);
    return {
      result: { saleId: sale.id, number: sale.number },
      audit: {
        action: "sale.voided",
        entityType: "sale",
        entityId: sale.id,
        details: { number: sale.number, totalMinor: sale.totalMinor, paymentsReversed: reversed.length, reason: input.reason },
      },
    };
  },
});

export type PaidState = "paid" | "part_paid" | "unpaid";
export const paidState = (outstandingMinor: number, paidMinor: number): PaidState => (outstandingMinor <= 0 ? "paid" : paidMinor > 0 ? "part_paid" : "unpaid");

export const listSales = defineQuery({
  name: "list_sales",
  description: "List individual sales in a period, newest first, with what is still owed on each. For totals use business_summary; never add these up.",
  input: periodInput.extend({
    includeVoided: z.boolean().default(false),
    customerId: idInput.optional(),
    owingOnly: z.boolean().default(false).describe("Only sales with money still owed"),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ sale: sales, customer: customers.name, owed: saleBalances.outstandingMinor })
      .from(sales)
      .innerJoin(saleBalances, eq(saleBalances.saleId, sales.id))
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(
        and(
          between(sales.occurredOn, input.from, input.to),
          input.includeVoided ? undefined : eq(sales.status, "posted"),
          input.customerId ? eq(sales.customerId, input.customerId) : undefined,
          input.owingOnly ? gt(saleBalances.outstandingMinor, 0) : undefined,
        ),
      )
      .orderBy(desc(sales.number))
      .limit(input.limit);
    return rows.map(({ sale, customer, owed }) => ({
      id: sale.id,
      number: sale.number,
      date: sale.occurredOn,
      customer,
      total: cash(ctx, sale.totalMinor),
      owed: cash(ctx, owed),
      status: sale.status,
    }));
  },
});

/** Everything about one sale, for its page and its receipt. */
export const getSale = defineQuery({
  name: "get_sale",
  description: "One sale in full: items, discount, taxes, payments, returns and what is still owed.",
  input: z.object({ saleId: idInput }),
  minRole: "staff",
  async run(ctx, input) {
    const { tx } = ctx;
    const [row] = await tx
      .select({ sale: sales, customer: { id: customers.id, name: customers.name, phone: customers.phone }, by: { email: users.email, name: users.name } })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .leftJoin(users, eq(users.id, sales.createdBy))
      .where(eq(sales.id, input.saleId));
    if (!row) throw new AppError("not_found", "Sale not found");
    const { sale, customer, by } = row;
    const isManager = can(ctx, "see_finances");
    const balance = await saleBalance(ctx, sale.id);
    const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(saleItems.position);
    const units = new Map([...(await loadProducts(ctx, items.map((item) => item.productId), { inactive: true })).values()].map((product) => [product.id, product.unit]));
    const returns = await tx.select().from(saleReturns).where(eq(saleReturns.saleId, sale.id)).orderBy(asc(saleReturns.number));
    const back = returns.length ? await tx.select().from(saleReturnItems).where(inArray(saleReturnItems.returnId, returns.map((item) => item.id))) : [];
    const posted = new Set(returns.filter((item) => item.status === "posted").map((item) => item.id));
    const paid = await salePayments(ctx, sale.id);
    const returnedOf = (itemId: string) => back.filter((item) => item.saleItemId === itemId && posted.has(item.returnId)).reduce((total, item) => total + item.quantityMilli, 0);
    return {
      id: sale.id,
      number: sale.number,
      date: sale.occurredOn,
      recordedAt: sale.createdAt,
      recordedBy: by?.name ?? by?.email ?? null,
      customer: customer?.id ? customer : null,
      reference: sale.reference,
      note: sale.note,
      imported: sale.imported,
      status: sale.status,
      voidReason: sale.voidReason,
      paidState: paidState(balance.outstandingMinor, balance.paidMinor),
      items: items.map((item) => ({
        id: item.id,
        productId: item.productId,
        name: item.productName,
        unit: units.get(item.productId)!,
        quantity: formatQuantity(item.quantityMilli),
        returned: formatQuantity(returnedOf(item.id)),
        returnable: formatQuantity(sale.status === "posted" ? item.quantityMilli - returnedOf(item.id) : 0),
        unitPrice: cash(ctx, item.unitPriceMinor),
        total: cash(ctx, item.lineTotalMinor),
      })),
      subtotal: cash(ctx, sale.subtotalMinor),
      discount: cash(ctx, sale.discountMinor),
      taxes: (sale.taxLines.length || !sale.taxMinor ? sale.taxLines : [{ name: "Tax", amountMinor: sale.taxMinor }]).map((tax) => ({
        name: tax.name,
        rate: "rateMilli" in tax && tax.rateMilli ? percent(tax.rateMilli) : null,
        amount: cash(ctx, tax.amountMinor),
      })),
      total: cash(ctx, sale.totalMinor),
      returned: cash(ctx, balance.returnedMinor),
      paid: cash(ctx, balance.paidMinor),
      refunded: cash(ctx, balance.refundedMinor),
      owed: cash(ctx, balance.outstandingMinor),
      payments: paid,
      returns: returns.map((item) => ({ id: item.id, number: item.number, date: item.occurredOn, total: cash(ctx, item.totalMinor), refund: cash(ctx, item.refundMinor), reason: item.reason, status: item.status })),
      ...(isManager && saleProfit(ctx, sale, items, returns)),
    };
  },
});

function saleProfit(ctx: Ctx, sale: typeof sales.$inferSelect, items: (typeof saleItems.$inferSelect)[], returns: (typeof saleReturns.$inferSelect)[]) {
  if (sale.status === "voided") return { cost: cash(ctx, 0), profit: cash(ctx, 0) };
  const posted = returns.filter((item) => item.status === "posted");
  const cost = items.reduce((total, item) => total + item.lineCostMinor, 0) - posted.reduce((total, item) => total + item.costMinor, 0);
  const net = sale.subtotalMinor - sale.discountMinor - posted.reduce((total, item) => total + item.netMinor, 0);
  return { cost: cash(ctx, cost), profit: cash(ctx, net - cost) };
}

/** Money that settled this sale, including parts of larger payments towards the customer's balance. */
async function salePayments(ctx: TxCtx, saleId: string) {
  const rows = await ctx.tx
    .select({ payment: payments, amount: paymentAllocations.amountMinor, account: accounts.name })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .leftJoin(accounts, eq(accounts.id, payments.accountId))
    .where(eq(paymentAllocations.saleId, saleId))
    .orderBy(asc(payments.occurredOn), asc(payments.createdAt));
  return rows.map(({ payment, amount, account }) => ({
    id: payment.id,
    date: payment.occurredOn,
    amount: cash(ctx, amount),
    partOf: amount < payment.amountMinor ? cash(ctx, payment.amountMinor) : null,
    method: payment.method,
    account,
    reference: payment.reference,
    status: payment.status,
  }));
}
