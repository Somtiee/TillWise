import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { payments, saleItems, saleReturnItems, saleReturns, sales } from "@/db/schema";
import { dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, parseAmount, parseQuantity, quantityInput, share } from "@/core/money";
import { defineCommand } from "@/core/operations";
import { refundDue, returnValue } from "@/core/sale-math";
import { accountInput, resolveAccount } from "./accounts";
import { loadPostedSale, saleBalance } from "./sales";
import { insertPayment, lockParty, settle } from "./settlement";
import { cash, idInput, methodInput, nextNumber, reasonInput, sum, voidedNow } from "./shared";
import { loadProducts, moveStock } from "./stock";

const returnInput = z.object({
  saleId: idInput,
  items: z
    .array(
      z.object({
        saleItemId: idInput.describe("Item id from get_sale"),
        quantity: quantityInput,
        restock: z.boolean().default(true).describe("False when the goods can't be sold again"),
      }),
    )
    .min(1)
    .max(50),
  reason: reasonInput,
  refund: z
    .object({ method: methodInput, accountId: accountInput, amount: amountInput.optional().describe("Leave out: the system works it out") })
    .optional()
    .describe("How money is given back, when the customer has paid more than the sale is now worth"),
  occurredOn: dateInput.optional().describe("Defaults to today"),
});

async function valueReturn(ctx: TxCtx, sale: typeof sales.$inferSelect, input: z.output<typeof returnInput>) {
  const items = await ctx.tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(saleItems.position);
  const before = await ctx.tx
    .select({ id: saleReturnItems.saleItemId, quantityMilli: sum(saleReturnItems.quantityMilli), netMinor: sum(saleReturnItems.netMinor), taxMinor: sum(saleReturnItems.taxMinor) })
    .from(saleReturnItems)
    .innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId))
    .where(and(eq(saleReturns.saleId, sale.id), eq(saleReturns.status, "posted")))
    .groupBy(saleReturnItems.saleItemId);
  if (new Set(input.items.map((item) => item.saleItemId)).size !== input.items.length) throw new AppError("invalid", "List each item once");
  const value = returnValue(
    sale,
    items,
    new Map(before.map(({ id, ...rest }) => [id, rest])),
    input.items.map((item) => ({ id: item.saleItemId, quantityMilli: parseQuantity(item.quantity), restock: item.restock })),
  );
  const refundMinor = refundDue({ totalMinor: sale.totalMinor, ...(await saleBalance(ctx, sale.id)) }, value.totalMinor);
  return { ...value, refundMinor, sold: new Map(items.map((item) => [item.id, item])) };
}

export const returnSale = defineCommand({
  name: "return_sale",
  description:
    "Record goods a customer brought back. Works out their value after the sale's discount and tax, puts them back in stock, and refunds anything paid beyond what the sale is now worth. Get item ids from get_sale.",
  input: returnInput,
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    if (occurredOn < sale.occurredOn) throw new AppError("invalid", "A return can't be dated before its sale");
    const value = await valueReturn(ctx, sale, input);
    const units = await loadProducts(ctx, [...value.sold.values()].map((item) => item.productId), { inactive: true });
    const list = value.items
      .map((item) => {
        const line = value.sold.get(item.saleItemId)!;
        return `${formatQuantity(item.quantityMilli)} ${units.get(line.productId)!.unit} ${line.productName}${item.restocked ? "" : " (not put back in stock)"}`;
      })
      .join(", ");
    const parts = [`Return ${list} from sale #${sale.number}, worth ${cash(ctx, value.totalMinor).display}`];
    let refund: typeof input.refund;
    if (value.refundMinor) {
      const method = input.refund?.method ?? "cash";
      const account = await resolveAccount(ctx, method, input.refund?.accountId);
      refund = { method, accountId: account.id, amount: formatAmount(value.refundMinor, ctx.business.currency) };
      parts.push(`refund ${cash(ctx, value.refundMinor).display} by ${method} from ${account.name}`);
    } else {
      parts.push("no refund due, it comes off what is owed");
    }
    return { input: { ...input, occurredOn, refund }, summary: `${parts.join("; ")}: ${input.reason}`, sensitive: "Returns and refunds need the owner's approval" };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const sale = await loadPostedSale(ctx, input.saleId, true);
    if (sale.customerId) await lockParty(ctx, { customerId: sale.customerId });
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const { items, sold, ...value } = await valueReturn(ctx, sale, input);
    const shown = input.refund?.amount ? parseAmount(input.refund.amount, ctx.business.currency) : 0;
    if (value.refundMinor !== shown) throw new AppError("conflict", "This sale changed after the return was worked out. Start the return again");

    const [made] = await ctx.tx
      .insert(saleReturns)
      .values({ businessId, number: await nextNumber(ctx, "return"), saleId: sale.id, customerId: sale.customerId, occurredOn, ...value, reason: input.reason, createdBy: ctx.userId })
      .returning({ id: saleReturns.id, number: saleReturns.number });
    const { id: returnId, number } = made!;
    await ctx.tx.insert(saleReturnItems).values(items.map((item) => ({ businessId, returnId, productId: sold.get(item.saleItemId)!.productId, ...item })));
    const back = items.filter((item) => item.restocked);
    if (back.length) {
      await moveStock(
        ctx,
        back.map((item) => {
          const line = sold.get(item.saleItemId)!;
          return { productId: line.productId, kind: "return", deltaMilli: item.quantityMilli, unitCostMinor: share(line.lineCostMinor, 1000, line.quantityMilli) };
        }),
        { occurredOn, saleId: sale.id, returnId, reason: input.reason },
      );
    }
    if (value.refundMinor) {
      const { method, accountId } = input.refund!;
      const account = await resolveAccount(ctx, method, accountId);
      await insertPayment(ctx, { direction: "out", customerId: sale.customerId, saleId: sale.id, returnId, accountId: account.id, amountMinor: value.refundMinor, method, occurredOn });
    }
    return {
      result: { returnId, number, total: cash(ctx, value.totalMinor), refund: cash(ctx, value.refundMinor) },
      audit: { action: "sale.returned", entityType: "return", entityId: returnId, details: { number, saleId: sale.id, saleNumber: sale.number, ...value, reason: input.reason } },
    };
  },
});

async function loadPostedReturn(ctx: TxCtx, id: string) {
  const [row] = await ctx.tx.select().from(saleReturns).where(eq(saleReturns.id, id));
  if (!row) throw new AppError("not_found", "Return not found");
  if (row.status === "voided") throw new AppError("conflict", `Return #${row.number} is already voided`);
  return row;
}

export const voidReturn = defineCommand({
  name: "void_return",
  description: "Reverse a return recorded by mistake: takes the goods back out of stock and reverses its refund.",
  input: z.object({ returnId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const row = await loadPostedReturn(ctx, input.returnId);
    return { input, summary: `Void return #${row.number} of ${cash(ctx, row.totalMinor).display} from ${row.occurredOn}: ${input.reason}`, sensitive: "Voiding a return needs the owner's approval" };
  },
  async run(ctx, input) {
    const { saleId } = await loadPostedReturn(ctx, input.returnId);
    // Locking the sale first is what makes returns of one sale take turns, so the status is read again after it.
    const sale = await loadPostedSale(ctx, saleId, true);
    if (sale.customerId) await lockParty(ctx, { customerId: sale.customerId });
    const row = await loadPostedReturn(ctx, input.returnId);
    await ctx.tx.update(saleReturns).set(voidedNow(ctx, input.reason)).where(eq(saleReturns.id, row.id));
    await ctx.tx.update(payments).set(voidedNow(ctx, input.reason)).where(and(eq(payments.returnId, row.id), eq(payments.status, "posted")));
    const items = await ctx.tx.select().from(saleReturnItems).where(and(eq(saleReturnItems.returnId, row.id), eq(saleReturnItems.restocked, true)));
    if (items.length) {
      await moveStock(
        ctx,
        items.map((item) => ({ productId: item.productId, kind: "return_void", deltaMilli: -item.quantityMilli, unitCostMinor: share(item.costMinor, 1000, item.quantityMilli) })),
        { occurredOn: today(ctx.business.timezone), saleId, returnId: row.id, reason: input.reason },
      );
    }
    if (sale.customerId) await settle(ctx, { customerId: sale.customerId });
    return {
      result: { returnId: row.id, number: row.number },
      audit: { action: "return.voided", entityType: "return", entityId: row.id, details: { number: row.number, saleId, totalMinor: row.totalMinor, refundMinor: row.refundMinor, reason: input.reason } },
    };
  },
});
