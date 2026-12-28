import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { payments, purchaseItems, purchases } from "@/db/schema";
import { dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger } from "@/core/money";
import { defineCommand } from "@/core/operations";
import { accountInput, resolveAccount } from "./accounts";
import { countReceived, loadReceivable } from "./orders";
import { insertPayment, lockParty, settle } from "./settlement";
import { cash, idInput, methodInput, nextNumber, noteInput, reasonInput, referenceInput, voidedNow } from "./shared";
import { loadProducts, moveStock, type Product } from "./stock";
import { loadSupplier } from "./suppliers";

const receiveInput = z.object({
  supplierId: idInput.optional().describe("Required when it is not fully paid now"),
  orderId: idInput.optional().describe("The purchase order this delivery fulfils"),
  items: z
    .array(z.object({ productId: idInput, quantity: quantityInput, unitCost: amountInput.optional().describe("Cost of one unit. Defaults to the product's current cost") }))
    .min(1)
    .max(100),
  payment: z
    .object({ method: methodInput, amount: amountInput.optional().describe("Defaults to the full total"), accountId: accountInput })
    .optional()
    .describe("Money paid now. Leave out when the supplier is paid later"),
  reference: referenceInput.optional().describe("The supplier's invoice number"),
  dueOn: dateInput.optional().describe("When the supplier's invoice must be paid"),
  occurredOn: dateInput.optional().describe("Defaults to today"),
  note: noteInput.optional(),
});

function priceDelivery(ctx: TxCtx, input: z.output<typeof receiveInput>, catalogue: Map<string, Product>) {
  const { currency } = ctx.business;
  const lines = input.items.map((item) => {
    const product = catalogue.get(item.productId)!;
    const quantityMilli = parseQuantity(item.quantity);
    const unitCostMinor = item.unitCost === undefined ? product.costPriceMinor : parseAmount(item.unitCost, currency);
    return { product, quantityMilli, unitCostMinor, lineTotalMinor: lineTotal(quantityMilli, unitCostMinor) };
  });
  const totalMinor = safeInteger(lines.reduce((total, line) => total + line.lineTotalMinor, 0));
  const paidMinor = input.payment ? (input.payment.amount ? parseAmount(input.payment.amount, currency) : totalMinor) : 0;
  if (paidMinor > totalMinor) throw new AppError("invalid", "The payment is more than the delivery is worth");
  if (paidMinor < totalMinor && !input.supplierId) throw new AppError("invalid", "Choose the supplier you still owe for this delivery");
  return { lines, totalMinor, paidMinor };
}

const arriving = (input: z.output<typeof receiveInput>, catalogue: Map<string, Product>) =>
  input.items.map(({ productId, quantity }) => ({ productId, name: catalogue.get(productId)!.name, quantityMilli: parseQuantity(quantity) }));

export const receiveStock = defineCommand({
  name: "receive_stock",
  description:
    "Record goods bought to resell when they arrive. Adds the stock, updates each product's average cost, and records what was paid and what is still owed to the supplier. This is stock, not an expense.",
  input: receiveInput,
  minRole: "manager",
  financial: true,
  async prepare(ctx, asked) {
    const { currency, expenseApprovalMinor: limit } = ctx.business;
    const catalogue = await loadProducts(ctx, asked.items.map((item) => item.productId));
    const against = asked.orderId ? await loadReceivable(ctx, asked.orderId, asked.supplierId, arriving(asked, catalogue)) : null;
    const input = against ? { ...asked, supplierId: against.order.supplierId } : asked;
    const supplier = input.supplierId ? await loadSupplier(ctx, input.supplierId) : null;
    const { lines, totalMinor, paidMinor } = priceDelivery(ctx, input, catalogue);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const account = paidMinor ? await resolveAccount(ctx, input.payment!.method, input.payment!.accountId) : null;
    const items = lines.map((line) => `${formatQuantity(line.quantityMilli)} ${line.product.unit} ${line.product.name} at ${cash(ctx, line.unitCostMinor).display}`).join(", ");
    const parts = [`Receive ${items}${supplier ? ` from ${supplier.name}` : ""}${against ? ` for PO #${against.order.number}` : ""} on ${occurredOn}`, `total ${cash(ctx, totalMinor).display}`];
    if (account) parts.push(`${cash(ctx, paidMinor).display} paid by ${input.payment!.method} from ${account.name}`);
    if (totalMinor > paidMinor) parts.push(`${cash(ctx, totalMinor - paidMinor).display} still to pay`);
    return {
      input: {
        ...input,
        occurredOn,
        payment: account ? { method: input.payment!.method, amount: formatAmount(paidMinor, currency), accountId: account.id } : undefined,
        items: input.items.map((item, index) => ({ ...item, unitCost: formatAmount(lines[index]!.unitCostMinor, currency) })),
      },
      summary: parts.join("; "),
      sensitive: totalMinor > limit ? `Deliveries over ${cash(ctx, limit).display} need the owner's approval` : null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const against = input.orderId ? await loadReceivable(ctx, input.orderId, input.supplierId, arriving(input, await loadProducts(ctx, input.items.map((item) => item.productId))), true) : null;
    const party = input.supplierId ? { supplierId: input.supplierId } : null;
    if (party) {
      await loadSupplier(ctx, party.supplierId);
      await lockParty(ctx, party);
    }
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId), { lock: true });
    const { lines, totalMinor, paidMinor } = priceDelivery(ctx, input, catalogue);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const [purchase] = await ctx.tx
      .insert(purchases)
      .values({
        businessId,
        number: await nextNumber(ctx, "purchase"),
        supplierId: input.supplierId,
        orderId: input.orderId ?? null,
        reference: input.reference || null,
        note: input.note || null,
        status: "received",
        orderedOn: occurredOn,
        receivedOn: occurredOn,
        dueOn: input.dueOn ?? null,
        totalMinor,
        createdBy: ctx.userId,
      })
      .returning({ id: purchases.id, number: purchases.number });
    const { id: purchaseId, number } = purchase!;
    await ctx.tx.insert(purchaseItems).values(lines.map(({ product, ...line }, position) => ({ businessId, purchaseId, position, productId: product.id, ...line })));
    await moveStock(
      ctx,
      lines.map((line) => ({ productId: line.product.id, kind: "purchase", deltaMilli: line.quantityMilli, unitCostMinor: line.unitCostMinor })),
      { occurredOn, purchaseId },
    );
    if (paidMinor) {
      const account = await resolveAccount(ctx, input.payment!.method, input.payment!.accountId);
      await insertPayment(ctx, { direction: "out", supplierId: input.supplierId, purchaseId, accountId: account.id, amountMinor: paidMinor, method: input.payment!.method, occurredOn });
    }
    if (against) await countReceived(ctx, against.order.id, against.coming);
    if (party) await settle(ctx, party);
    return {
      result: { purchaseId, number, total: cash(ctx, totalMinor), paid: cash(ctx, paidMinor) },
      audit: { action: "purchase.received", entityType: "purchase", entityId: purchaseId, details: { number, totalMinor, paidMinor, reference: input.reference ?? null } },
    };
  },
});

async function loadReceived(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(purchases).where(eq(purchases.id, id));
  const [purchase] = await (lock ? query.for("update") : query);
  if (!purchase) throw new AppError("not_found", "Delivery not found");
  if (purchase.status !== "received") throw new AppError("conflict", `Delivery #${purchase.number} is already voided`);
  return purchase;
}

export const voidPurchase = defineCommand({
  name: "void_purchase",
  description: "Reverse a delivery recorded by mistake: takes its stock back out and reverses the payment made for it.",
  input: z.object({ purchaseId: idInput, reason: reasonInput }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const purchase = await loadReceived(ctx, input.purchaseId);
    return {
      input,
      summary: `Void delivery #${purchase.number} of ${cash(ctx, purchase.totalMinor).display} from ${purchase.receivedOn}: ${input.reason}`,
      sensitive: "Voiding a delivery needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const purchase = await loadReceived(ctx, input.purchaseId, true);
    const items = await ctx.tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id)).orderBy(purchaseItems.position);
    if (purchase.orderId) {
      const back = new Map<string, number>();
      for (const item of items) back.set(item.productId, (back.get(item.productId) ?? 0) - item.quantityMilli);
      await countReceived(ctx, purchase.orderId, back);
    }
    const party = purchase.supplierId ? { supplierId: purchase.supplierId } : null;
    if (party) await lockParty(ctx, party);
    const { status: _, ...voided } = voidedNow(ctx, input.reason);
    await ctx.tx.update(purchases).set({ status: "voided", ...voided }).where(eq(purchases.id, purchase.id));
    await ctx.tx.update(payments).set({ status: "voided", ...voided }).where(and(eq(payments.purchaseId, purchase.id), eq(payments.status, "posted")));
    await moveStock(
      ctx,
      items.map((item) => ({ productId: item.productId, kind: "purchase_void", deltaMilli: -item.quantityMilli, unitCostMinor: item.unitCostMinor })),
      { occurredOn: today(ctx.business.timezone), purchaseId: purchase.id, reason: input.reason },
    );
    if (party) await settle(ctx, party);
    return {
      result: { purchaseId: purchase.id, number: purchase.number },
      audit: { action: "purchase.voided", entityType: "purchase", entityId: purchase.id, details: { number: purchase.number, totalMinor: purchase.totalMinor, reason: input.reason } },
    };
  },
});

export const recordSupplierInvoice = defineCommand({
  name: "record_supplier_invoice",
  description:
    "Record the invoice a supplier sent for a delivery already received: its number, dates and total. It adds no stock, no expense and no second debt. What is owed stays the value of the goods received, and a different invoice total is pointed out.",
  input: z.object({
    purchaseId: idInput,
    reference: referenceInput.min(1).describe("The supplier's invoice number"),
    invoicedOn: dateInput.optional().describe("The date on the invoice"),
    dueOn: dateInput.optional().describe("When it must be paid"),
    total: amountInput.optional().describe("The total the invoice asks for"),
  }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const purchase = await loadReceived(ctx, input.purchaseId);
    const totalMinor = input.total ? parseAmount(input.total, ctx.business.currency) : purchase.totalMinor;
    if (input.invoicedOn && input.dueOn && input.dueOn < input.invoicedOn) throw new AppError("invalid", "The invoice cannot be due before its own date");
    const gap = totalMinor - purchase.totalMinor;
    const differs = gap ? `. It is ${cash(ctx, Math.abs(gap)).display} ${gap > 0 ? "more" : "less"} than the goods received, so check it with the supplier` : "";
    return {
      input: { ...input, total: formatAmount(totalMinor, ctx.business.currency) },
      summary: `Record invoice ${input.reference} of ${cash(ctx, totalMinor).display} for delivery #${purchase.number}${input.dueOn ? `, due ${input.dueOn}` : ""}${differs}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const purchase = await loadReceived(ctx, input.purchaseId, true);
    if (purchase.supplierId) {
      const [other] = await ctx.tx
        .select({ number: purchases.number })
        .from(purchases)
        .where(and(eq(purchases.supplierId, purchase.supplierId), eq(purchases.reference, input.reference), eq(purchases.status, "received"), ne(purchases.id, purchase.id)));
      if (other) throw new AppError("conflict", `Invoice ${input.reference} is already recorded for delivery #${other.number}. If one invoice covers both, add to its number, such as ${input.reference}/2`);
    }
    const invoiceTotalMinor = parseAmount(input.total!, ctx.business.currency);
    const values = { reference: input.reference, invoicedOn: input.invoicedOn ?? null, dueOn: input.dueOn ?? null, invoiceTotalMinor };
    await ctx.tx.update(purchases).set(values).where(eq(purchases.id, purchase.id));
    return {
      result: { purchaseId: purchase.id, number: purchase.number },
      audit: { action: "purchase.invoiced", entityType: "purchase", entityId: purchase.id, details: { number: purchase.number, before: { reference: purchase.reference, dueOn: purchase.dueOn, invoiceTotalMinor: purchase.invoiceTotalMinor }, ...values } },
    };
  },
});
