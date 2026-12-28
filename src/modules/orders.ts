import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { purchaseOrderItems, purchaseOrders, purchases, quotations, suppliers, users } from "@/db/schema";
import { dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, idInput, limitInput, nextNumber, noteInput, reasonInput, voidedNow } from "./shared";
import { loadProducts } from "./stock";
import { loadSupplier } from "./suppliers";

const orderItemInput = z.object({
  productId: idInput,
  quantity: quantityInput,
  unitCost: amountInput,
});

const createOrderInput = z.object({
  supplierId: idInput,
  quotationId: idInput.optional(),
  expectedOn: dateInput.optional(),
  deliveryFee: amountInput.optional(),
  paymentTerms: z.string().trim().max(120).optional(),
  note: noteInput.optional(),
  items: z.array(orderItemInput).min(1).max(100),
});

export const listOrders = defineQuery({
  name: "list_purchase_orders",
  description: "Purchase orders, newest first, with how much has arrived.",
  input: z.object({ supplierId: idInput.optional(), openOnly: z.boolean().default(false), limit: limitInput }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ o: purchaseOrders, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(
        and(
          input.supplierId ? eq(purchaseOrders.supplierId, input.supplierId) : undefined,
          input.openOnly ? inArray(purchaseOrders.status, ["draft", "approved", "sent", "partial"]) : undefined,
        ),
      )
      .orderBy(desc(purchaseOrders.number))
      .limit(input.limit);
    if (!rows.length) return [];
    const ids = rows.map((row) => row.o.id);
    const items = await ctx.tx
      .select()
      .from(purchaseOrderItems)
      .where(inArray(purchaseOrderItems.orderId, ids));
    const progress = new Map<string, { ordered: number; received: number; lines: number }>();
    for (const item of items) {
      const entry = progress.get(item.orderId) ?? { ordered: 0, received: 0, lines: 0 };
      entry.ordered += item.orderedMilli;
      entry.received += Math.min(item.receivedMilli, item.orderedMilli);
      entry.lines += 1;
      progress.set(item.orderId, entry);
    }
    return rows.map(({ o, supplier }) => {
      const p = progress.get(o.id) ?? { ordered: 1, received: 0, lines: 0 };
      return {
        id: o.id,
        number: o.number,
        supplier,
        orderedOn: o.orderedOn,
        expectedOn: o.expectedOn,
        status: o.status,
        total: cash(ctx, o.totalMinor),
        lineCount: p.lines,
        percentReceived: p.ordered ? Math.round((p.received / p.ordered) * 100) : 0,
      };
    });
  },
});

export const getOrder = defineQuery({
  name: "get_purchase_order",
  description: "One purchase order in full: lines, delivery progress, outstanding quantity.",
  input: z.object({ orderId: idInput }),
  minRole: "manager",
  async run(ctx, input) {
    const [row] = await ctx.tx
      .select({ o: purchaseOrders, supplier: suppliers, by: { email: users.email, name: users.name } })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .leftJoin(users, eq(users.id, purchaseOrders.createdBy))
      .where(eq(purchaseOrders.id, input.orderId));
    if (!row) throw new AppError("not_found", "Purchase order not found");
    const items = await ctx.tx
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.orderId, input.orderId))
      .orderBy(asc(purchaseOrderItems.position));
    const catalogue = await loadProducts(ctx, items.map((item) => item.productId), { inactive: true });
    const lines = items.map((item) => {
      const product = catalogue.get(item.productId)!;
      const outstandingMilli = Math.max(0, item.orderedMilli - item.receivedMilli);
      return {
        id: item.id,
        productId: product.id,
        name: product.name,
        unit: product.unit,
        ordered: formatQuantity(item.orderedMilli),
        orderedMilli: item.orderedMilli,
        received: formatQuantity(item.receivedMilli),
        receivedMilli: item.receivedMilli,
        outstanding: formatQuantity(outstandingMilli),
        outstandingMilli,
        unitCost: cash(ctx, item.unitCostMinor),
        lineTotal: cash(ctx, item.lineTotalMinor),
      };
    });
    const deliveries = await ctx.tx
      .select({ id: purchases.id, number: purchases.number, receivedOn: purchases.receivedOn, reference: purchases.reference, status: purchases.status, totalMinor: purchases.totalMinor })
      .from(purchases)
      .where(eq(purchases.orderId, input.orderId))
      .orderBy(asc(purchases.number));
    const orderedQty = items.reduce((sum, item) => sum + item.orderedMilli, 0);
    const receivedQty = items.reduce((sum, item) => sum + Math.min(item.receivedMilli, item.orderedMilli), 0);
    const subtotal = safeInteger(items.reduce((sum, item) => sum + item.lineTotalMinor, 0));
    return {
      id: row.o.id,
      number: row.o.number,
      status: row.o.status,
      supplier: { id: row.supplier.id, name: row.supplier.name, phone: row.supplier.phone, email: row.supplier.email },
      orderedOn: row.o.orderedOn,
      expectedOn: row.o.expectedOn,
      deliveryFee: cash(ctx, row.o.deliveryFeeMinor),
      paymentTerms: row.o.paymentTerms,
      note: row.o.note,
      total: cash(ctx, row.o.totalMinor),
      subtotal: cash(ctx, subtotal),
      quotationId: row.o.quotationId,
      items: lines,
      deliveries: deliveries.map(({ totalMinor, ...delivery }) => ({ ...delivery, total: cash(ctx, totalMinor) })),
      approvedAt: row.o.approvedAt,
      sentAt: row.o.sentAt,
      closedAt: row.o.closedAt,
      closeReason: row.o.closeReason,
      voidedAt: row.o.voidedAt,
      voidReason: row.o.voidReason,
      createdBy: row.by?.name ?? row.by?.email ?? null,
      percentReceived: orderedQty ? Math.round((receivedQty / orderedQty) * 100) : 0,
    };
  },
});

function totalFor(ctx: TxCtx, items: z.output<typeof orderItemInput>[], deliveryFeeMinor: number) {
  const lines = items.map((item) => {
    const orderedMilli = parseQuantity(item.quantity);
    const unitCostMinor = parseAmount(item.unitCost, ctx.business.currency);
    return { productId: item.productId, orderedMilli, unitCostMinor, lineTotalMinor: lineTotal(orderedMilli, unitCostMinor) };
  });
  const subtotal = safeInteger(lines.reduce((sum, line) => sum + line.lineTotalMinor, 0));
  return { lines, totalMinor: safeInteger(subtotal + deliveryFeeMinor) };
}

/** The quotation an order is made from: still open, and from the supplier being ordered from. */
async function loadOpenQuotation(ctx: TxCtx, id: string, supplierId: string, lock = false) {
  const query = ctx.tx.select().from(quotations).where(eq(quotations.id, id));
  const [quotation] = await (lock ? query.for("update") : query);
  if (!quotation) throw new AppError("not_found", "Quotation not found");
  if (quotation.supplierId !== supplierId) throw new AppError("invalid", "That quotation is from a different supplier");
  if (quotation.status !== "open") throw new AppError("conflict", `That quotation is already ${quotation.status}`);
  return quotation;
}

export const createOrder = defineCommand({
  name: "create_purchase_order",
  description: "Create a draft purchase order. It adds no stock and owes nothing: a person approves it, and goods are received against it when they arrive.",
  input: createOrderInput,
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const supplier = await loadSupplier(ctx, input.supplierId);
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId));
    const twice = input.items.find((item, index) => input.items.findIndex((other) => other.productId === item.productId) !== index);
    if (twice) throw new AppError("invalid", `${catalogue.get(twice.productId)!.name} is on the order twice. Put it on one line`);
    const quotation = input.quotationId ? await loadOpenQuotation(ctx, input.quotationId, supplier.id) : null;
    const { currency, timezone } = ctx.business;
    const deliveryFeeMinor = input.deliveryFee ? parseAmount(input.deliveryFee, currency) : 0;
    const { totalMinor } = totalFor(ctx, input.items, deliveryFeeMinor);
    const count = input.items.length;
    const expired = quotation?.validUntil && quotation.validUntil < today(timezone) ? `. The quotation ran out on ${quotation.validUntil}, so check the supplier still honours it` : "";
    return {
      input: { ...input, deliveryFee: input.deliveryFee ? formatAmount(deliveryFeeMinor, currency) : undefined },
      summary: `Draft purchase order to ${supplier.name} for ${count} product${count > 1 ? "s" : ""}, total ${cash(ctx, totalMinor).display}${expired}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const supplier = await loadSupplier(ctx, input.supplierId);
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId));
    if (input.quotationId) await loadOpenQuotation(ctx, input.quotationId, supplier.id, true);
    const deliveryFeeMinor = input.deliveryFee ? parseAmount(input.deliveryFee, ctx.business.currency) : 0;
    const { lines, totalMinor } = totalFor(ctx, input.items, deliveryFeeMinor);
    const [order] = await ctx.tx
      .insert(purchaseOrders)
      .values({
        businessId,
        number: await nextNumber(ctx, "purchase_order"),
        supplierId: supplier.id,
        quotationId: input.quotationId ?? null,
        status: "draft",
        orderedOn: resolveDate(ctx, undefined),
        expectedOn: input.expectedOn ?? null,
        deliveryFeeMinor,
        paymentTerms: input.paymentTerms ?? null,
        note: input.note ?? null,
        totalMinor,
        createdBy: ctx.userId,
      })
      .returning({ id: purchaseOrders.id, number: purchaseOrders.number });
    const { id: orderId, number } = order!;
    await ctx.tx.insert(purchaseOrderItems).values(lines.map((line, position) => ({ businessId, orderId, position, ...line })));
    // Ordering from a quotation accepts it.
    if (input.quotationId) await ctx.tx.update(quotations).set({ status: "accepted" }).where(eq(quotations.id, input.quotationId));
    const items = lines.map((line) => `${formatQuantity(line.orderedMilli)} ${catalogue.get(line.productId)!.unit} ${catalogue.get(line.productId)!.name}`).join(", ");
    return {
      result: { orderId, number, total: cash(ctx, totalMinor) },
      audit: { action: "purchase_order.created", entityType: "purchase_order", entityId: orderId, details: { number, supplierId: supplier.id, totalMinor, items } },
    };
  },
});

type OrderStatus = (typeof purchaseOrders.$inferSelect)["status"];

/** Checked when asked, and again under the lock when it runs, because an approval can wait while the order moves on. */
async function loadOrder(ctx: TxCtx, id: string, from: readonly OrderStatus[], refusal: string, lock = false) {
  const query = ctx.tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  const [order] = await (lock ? query.for("update") : query);
  if (!order) throw new AppError("not_found", "Purchase order not found");
  if (!from.includes(order.status)) throw new AppError("conflict", `PO #${order.number} is ${order.status}. ${refusal}`);
  return order;
}

const APPROVE = [["draft"], "Only a draft can be approved"] as const;
const SEND = [["approved"], "Only an approved order can be sent"] as const;
const CLOSE = [["approved", "sent", "partial"], "Only an order still waiting for goods can be closed"] as const;
const VOID = [["draft", "approved", "sent"], "Only an order with nothing received can be cancelled. Close it instead"] as const;

/**
 * The control on buying: a manager drafts, the owner agrees. A manager's request waits in the owner's approvals. The
 * copilot has no tool for it, so it can draft an order and never commit the business to one.
 */
export const approveOrder = defineCommand({
  name: "approve_purchase_order",
  description: "Approve a draft purchase order so it can be sent to the supplier.",
  input: z.object({ orderId: idInput }),
  minRole: "manager",
  copilot: false,
  financial: true,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...APPROVE);
    const supplier = await loadSupplier(ctx, order.supplierId);
    return { input, summary: `Approve purchase order #${order.number} to ${supplier.name} for ${cash(ctx, order.totalMinor).display}`, sensitive: "Purchase orders need the owner's approval" };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...APPROVE, true);
    await ctx.tx.update(purchaseOrders).set({ status: "approved", approvedAt: new Date(), approvedBy: ctx.userId }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.approved", entityType: "purchase_order", entityId: order.id, details: { number: order.number, totalMinor: order.totalMinor } } };
  },
});

export const sendOrder = defineCommand({
  name: "send_purchase_order",
  description: "Note that a person has sent an approved purchase order to the supplier. TILLWISE sends nothing itself.",
  input: z.object({ orderId: idInput }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...SEND);
    return { input, summary: `Mark purchase order #${order.number} as sent`, sensitive: null };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...SEND, true);
    await ctx.tx.update(purchaseOrders).set({ status: "sent", sentAt: new Date() }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.sent", entityType: "purchase_order", entityId: order.id, details: { number: order.number } } };
  },
});

export const closeOrder = defineCommand({
  name: "close_purchase_order",
  description: "Close a purchase order whose remaining goods will not come. What was received stays.",
  input: z.object({ orderId: idInput, reason: reasonInput }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...CLOSE);
    return { input, summary: `Close purchase order #${order.number}: ${input.reason}`, sensitive: null };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...CLOSE, true);
    await ctx.tx.update(purchaseOrders).set({ status: "closed", closedAt: new Date(), closeReason: input.reason }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.closed", entityType: "purchase_order", entityId: order.id, details: { number: order.number, reason: input.reason } } };
  },
});

export const voidOrder = defineCommand({
  name: "void_purchase_order",
  description: "Cancel a purchase order before anything has arrived against it.",
  input: z.object({ orderId: idInput, reason: reasonInput }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...VOID);
    return { input, summary: `Cancel purchase order #${order.number}: ${input.reason}`, sensitive: order.status === "draft" ? null : "Cancelling an approved order needs the owner's approval" };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, ...VOID, true);
    await ctx.tx.update(purchaseOrders).set(voidedNow(ctx, input.reason)).where(eq(purchaseOrders.id, order.id));
    if (order.quotationId) await ctx.tx.update(quotations).set({ status: "open" }).where(and(eq(quotations.id, order.quotationId), eq(quotations.status, "accepted")));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.voided", entityType: "purchase_order", entityId: order.id, details: { number: order.number, reason: input.reason } } };
  },
});

const RECEIVABLE = [["approved", "sent", "partial"], "Goods can only be received against an approved order that is still open"] as const;

/** An order that can take a delivery, with its lines. Refuses goods that were not ordered, and more than is still to come. */
export async function loadReceivable(ctx: TxCtx, orderId: string, supplierId: string | undefined, received: readonly { productId: string; name: string; quantityMilli: number }[], lock = false) {
  const order = await loadOrder(ctx, orderId, ...RECEIVABLE, lock);
  if (supplierId && supplierId !== order.supplierId) throw new AppError("invalid", `PO #${order.number} was placed with a different supplier`);
  const items = await ctx.tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.orderId, orderId)).orderBy(asc(purchaseOrderItems.position));
  const coming = new Map<string, number>();
  for (const { productId, name, quantityMilli } of received) {
    const line = items.find((item) => item.productId === productId);
    if (!line) throw new AppError("invalid", `${name} is not on PO #${order.number}. Record it as a separate delivery`);
    const total = (coming.get(productId) ?? 0) + quantityMilli;
    const left = line.orderedMilli - line.receivedMilli;
    if (total > left) throw new AppError("invalid", `Only ${formatQuantity(left)} of ${name} is still to come on PO #${order.number}. Record any extra as a separate delivery`);
    coming.set(productId, total);
  }
  return { order, items, coming };
}

/** Adds to what has arrived on an order (or takes it back out when a delivery is voided) and moves its status along. */
export async function countReceived(ctx: TxCtx, orderId: string, change: ReadonlyMap<string, number>) {
  const [order] = await ctx.tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, orderId)).for("update");
  if (!order) throw new AppError("not_found", "Purchase order not found");
  const items = await ctx.tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.orderId, orderId));
  for (const item of items) {
    const delta = change.get(item.productId);
    if (!delta) continue;
    item.receivedMilli = Math.max(0, item.receivedMilli + delta);
    await ctx.tx.update(purchaseOrderItems).set({ receivedMilli: item.receivedMilli }).where(eq(purchaseOrderItems.id, item.id));
  }
  // An order someone closed stays closed.
  if (order.status === "closed" || order.status === "voided") return;
  const status = items.every((item) => item.receivedMilli >= item.orderedMilli) ? "received" : items.some((item) => item.receivedMilli > 0) ? "partial" : order.sentAt ? "sent" : "approved";
  await ctx.tx.update(purchaseOrders).set({ status }).where(eq(purchaseOrders.id, orderId));
}
