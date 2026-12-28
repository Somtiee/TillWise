import { and, between, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { customers, payments, saleItems, sales, stockMovements } from "@/db/schema";
import { type Ctx, dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { loadCustomer } from "./customers";
import { loadProducts, type Product, stockOnHand } from "./inventory";
import { cash, idInput, limitInput, methodInput, nextNumber, periodInput, reasonInput } from "./shared";

const saleInput = z.object({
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
  tax: amountInput.optional().describe("Tax amount added on top"),
  payment: z
    .object({ method: methodInput, amount: amountInput.optional().describe("Defaults to the full total") })
    .optional()
    .describe("Money received now. Leave out for a sale entirely on credit"),
  occurredOn: dateInput.optional().describe("Defaults to today"),
  note: z.string().trim().max(300).optional(),
});

function priceSale(ctx: Ctx, input: z.output<typeof saleInput>, catalogue: Map<string, Product>) {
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
  const subtotalMinor = safeInteger(lines.reduce((total, line) => total + line.lineTotalMinor, 0));
  const discountMinor = parseAmount(input.discount ?? "0", currency);
  const taxMinor = parseAmount(input.tax ?? "0", currency);
  if (discountMinor > subtotalMinor) throw new AppError("invalid", "The discount is more than the subtotal");
  const totalMinor = safeInteger(subtotalMinor - discountMinor + taxMinor);
  const paidMinor = input.payment ? (input.payment.amount ? parseAmount(input.payment.amount, currency) : totalMinor) : 0;
  if (paidMinor > totalMinor) throw new AppError("invalid", "The payment is more than the sale total");
  if (paidMinor < totalMinor && !input.customerId) {
    throw new AppError("invalid", "Choose a customer for a sale that is not fully paid");
  }
  return { lines, subtotalMinor, discountMinor, taxMinor, totalMinor, paidMinor };
}

async function requireStock(ctx: TxCtx, lines: { product: Product; quantityMilli: number }[]) {
  const needed = new Map<Product, number>();
  for (const line of lines) needed.set(line.product, (needed.get(line.product) ?? 0) + line.quantityMilli);
  const onHand = await stockOnHand(ctx, [...needed.keys()].map((product) => product.id));
  for (const [product, quantity] of needed) {
    const available = onHand.get(product.id) ?? 0;
    if (quantity > available) {
      throw new AppError(
        "conflict",
        `Not enough ${product.name}: ${formatQuantity(available)} ${product.unit} in stock, ${formatQuantity(quantity)} needed`,
      );
    }
  }
}

export const recordSale = defineCommand({
  name: "record_sale",
  description:
    "Record a completed sale. Prices, totals, stock and the customer's balance are calculated by the system. Look up product and customer ids first.",
  input: saleInput,
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const { currency } = ctx.business;
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId));
    const customer = input.customerId ? await loadCustomer(ctx, input.customerId) : null;
    const priced = priceSale(ctx, input, catalogue);
    await requireStock(ctx, priced.lines);
    const occurredOn = resolveDate(ctx, input.occurredOn);

    const items = priced.lines
      .map((line) => `${formatQuantity(line.quantityMilli)} ${line.product.unit} ${line.product.name} at ${cash(ctx, line.unitPriceMinor).display}`)
      .join(", ");
    const owed = priced.totalMinor - priced.paidMinor;
    const parts = [`Sell ${items}${customer ? ` to ${customer.name}` : ""} on ${occurredOn}`];
    if (priced.discountMinor) parts.push(`discount ${cash(ctx, priced.discountMinor).display}`);
    if (priced.taxMinor) parts.push(`tax ${cash(ctx, priced.taxMinor).display}`);
    parts.push(`total ${cash(ctx, priced.totalMinor).display}`);
    if (priced.paidMinor) parts.push(`${cash(ctx, priced.paidMinor).display} paid by ${input.payment!.method}`);
    if (owed) parts.push(`${cash(ctx, owed).display} on credit`);

    const repriced = priced.lines.some((line) => line.unitPriceMinor !== line.product.salePriceMinor);
    return {
      input: {
        ...input,
        occurredOn,
        items: input.items.map((item, index) => ({
          ...item,
          unitPrice: formatAmount(priced.lines[index]!.unitPriceMinor, currency),
        })),
      },
      summary: parts.join("; "),
      sensitive: priced.discountMinor || repriced ? "Discounts and changed prices need the owner's approval" : null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId), true);
    if (input.customerId) await loadCustomer(ctx, input.customerId);
    const { lines, paidMinor, ...totals } = priceSale(ctx, input, catalogue);
    await requireStock(ctx, lines);
    const occurredOn = resolveDate(ctx, input.occurredOn);

    const [sale] = await ctx.tx
      .insert(sales)
      .values({
        businessId,
        number: await nextNumber(ctx, "sale"),
        customerId: input.customerId,
        occurredOn,
        ...totals,
        note: input.note,
        createdBy: ctx.userId,
      })
      .returning({ id: sales.id, number: sales.number });
    const { id: saleId, number } = sale!;
    await ctx.tx.insert(saleItems).values(
      lines.map(({ product, ...line }) => ({ businessId, saleId, productId: product.id, productName: product.name, ...line })),
    );
    await ctx.tx.insert(stockMovements).values(
      lines.map((line) => ({
        businessId,
        productId: line.product.id,
        kind: "sale" as const,
        deltaMilli: -line.quantityMilli,
        saleId,
        createdBy: ctx.userId,
      })),
    );
    if (paidMinor > 0) {
      await ctx.tx.insert(payments).values({
        businessId,
        direction: "in",
        customerId: input.customerId,
        saleId,
        amountMinor: paidMinor,
        method: input.payment!.method,
        occurredOn,
        createdBy: ctx.userId,
      });
    }
    return {
      result: { saleId, number, total: cash(ctx, totals.totalMinor), paid: cash(ctx, paidMinor) },
      audit: { action: "sale.recorded", entityType: "sale", entityId: saleId, details: { number, ...totals, paidMinor } },
    };
  },
});

async function loadPostedSale(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(sales).where(eq(sales.id, id));
  const [sale] = await (lock ? query.for("update") : query);
  if (!sale) throw new AppError("not_found", "Sale not found");
  if (sale.status === "voided") throw new AppError("conflict", `Sale #${sale.number} is already voided`);
  return sale;
}

export const voidSale = defineCommand({
  name: "void_sale",
  description:
    "Reverse a sale recorded by mistake: returns the stock and reverses the payment taken with it. To correct a sale, void it and record it again.",
  input: z.object({ saleId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const sale = await loadPostedSale(ctx, input.saleId);
    return {
      input,
      summary: `Void sale #${sale.number} of ${cash(ctx, sale.totalMinor).display} from ${sale.occurredOn}: ${input.reason}`,
      sensitive: "Voiding a sale needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const sale = await loadPostedSale(ctx, input.saleId, true);
    const voided = { status: "voided" as const, voidedAt: new Date(), voidedBy: ctx.userId, voidReason: input.reason };
    await ctx.tx.update(sales).set(voided).where(eq(sales.id, sale.id));
    await ctx.tx.update(payments).set(voided).where(and(eq(payments.saleId, sale.id), eq(payments.status, "posted")));
    const items = await ctx.tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    await ctx.tx.insert(stockMovements).values(
      items.map((item) => ({
        businessId,
        productId: item.productId,
        kind: "sale_void" as const,
        deltaMilli: item.quantityMilli,
        saleId: sale.id,
        reason: input.reason,
        createdBy: ctx.userId,
      })),
    );
    return {
      result: { saleId: sale.id, number: sale.number },
      audit: {
        action: "sale.voided",
        entityType: "sale",
        entityId: sale.id,
        details: { number: sale.number, totalMinor: sale.totalMinor, reason: input.reason },
      },
    };
  },
});

export const listSales = defineQuery({
  name: "list_sales",
  description: "List individual sales in a period, newest first. For totals use business_summary; never add these up.",
  input: periodInput.extend({ includeVoided: z.boolean().default(false), limit: limitInput }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ sale: sales, customer: customers.name })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(
        and(
          between(sales.occurredOn, input.from, input.to),
          input.includeVoided ? undefined : eq(sales.status, "posted"),
        ),
      )
      .orderBy(desc(sales.number))
      .limit(input.limit);
    return rows.map(({ sale, customer }) => ({
      id: sale.id,
      number: sale.number,
      date: sale.occurredOn,
      customer,
      total: cash(ctx, sale.totalMinor),
      status: sale.status,
    }));
  },
});
