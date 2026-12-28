import { and, asc, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { products, purchaseOrderItems, purchaseOrders, quotationItems, quotations, suppliers, users } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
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
      .select({ o: purchaseOrders, supplier: suppliers, by: { name: users.name, email: users.email } })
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
      approvedAt: row.o.approvedAt,
      sentAt: row.o.sentAt,
      closedAt: row.o.closedAt,
      voidedAt: row.o.voidedAt,
      voidReason: row.o.voidReason,
      createdBy: row.by?.name ?? row.by?.email ?? null,
      percentReceived: orderedQty ? Math.round((receivedQty / orderedQty) * 100) : 0,
    };
  },
});

function totalFor(ctx: TxCtx, items: z.output<typeof orderItemInput>[], deliveryFeeMinor: number) {
  const lines = items.map((item) => ({
    productId: item.productId,
    orderedMilli: parseQuantity(item.quantity),
    unitCostMinor: parseAmount(item.unitCost, ctx.business.currency),
  }));
  const linesWithTotals = lines.map((line) => ({ ...line, lineTotalMinor: lineTotal(line.orderedMilli, line.unitCostMinor) }));
  const subtotal = safeInteger(linesWithTotals.reduce((sum, line) => sum + line.lineTotalMinor, 0));
  const totalMinor = safeInteger(subtotal + deliveryFeeMinor);
  return { lines: linesWithTotals, subtotal, totalMinor };
}

export const createOrder = defineCommand({
  name: "create_purchase_order",
  description: "Create a draft purchase order. It does not add stock; receive goods against it when they arrive.",
  input: createOrderInput,
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const supplier = await loadSupplier(ctx, input.supplierId);
    await loadProducts(ctx, input.items.map((item) => item.productId));
    const deliveryFeeMinor = input.deliveryFee ? parseAmount(input.deliveryFee, ctx.business.currency) : 0;
    const { totalMinor } = totalFor(ctx, input.items, deliveryFeeMinor);
    const orderedOn = resolveDate(ctx, undefined);
    return {
      input: { ...input, deliveryFee: input.deliveryFee ? formatAmount(deliveryFeeMinor, ctx.business.currency) : undefined },
      summary: `Draft purchase order to ${supplier.name} for ${input.items.length} line${input.items.length > 1 ? "s" : ""}, total ${cash(ctx, totalMinor).display}, placed ${orderedOn}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const supplier = await loadSupplier(ctx, input.supplierId);
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId));
    const deliveryFeeMinor = input.deliveryFee ? parseAmount(input.deliveryFee, ctx.business.currency) : 0;
    const { lines, totalMinor } = totalFor(ctx, input.items, deliveryFeeMinor);
    const orderedOn = resolveDate(ctx, undefined);
    const [order] = await ctx.tx
      .insert(purchaseOrders)
      .values({
        businessId,
        number: await nextNumber(ctx, "purchase_order"),
        supplierId: supplier.id,
        quotationId: input.quotationId ?? null,
        status: "draft",
        orderedOn,
        expectedOn: input.expectedOn ?? null,
        deliveryFeeMinor,
        paymentTerms: input.paymentTerms ?? null,
        note: input.note ?? null,
        totalMinor,
        createdBy: ctx.userId,
      })
      .returning({ id: purchaseOrders.id, number: purchaseOrders.number });
    const orderId = order!.id;
    await ctx.tx.insert(purchaseOrderItems).values(
      lines.map((line, position) => ({
        businessId,
        orderId,
        position,
        productId: line.productId,
        orderedMilli: line.orderedMilli,
        unitCostMinor: line.unitCostMinor,
        lineTotalMinor: line.lineTotalMinor,
        receivedMilli: 0,
      })),
    );
    // Linking a quotation means we accept it.
    if (input.quotationId) {
      await ctx.tx.update(quotations).set({ status: "accepted" }).where(eq(quotations.id, input.quotationId));
    }
    const summaryItems = lines
      .map((line) => `${formatQuantity(line.orderedMilli)} ${catalogue.get(line.productId)?.unit ?? "unit"} ${catalogue.get(line.productId)?.name ?? "item"}`)
      .join(", ");
    return {
      result: { orderId, number: order!.number, total: cash(ctx, totalMinor) },
      audit: { action: "purchase_order.created", entityType: "purchase_order", entityId: orderId, details: { number: order!.number, supplierId: supplier.id, totalMinor, items: summaryItems } },
    };
  },
});

async function loadOrder(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  const [order] = await (lock ? query.for("update") : query);
  if (!order) throw new AppError("not_found", "Purchase order not found");
  return order;
}

export const approveOrder = defineCommand({
  name: "release_purchase_order",
  description: "Release a draft purchase order so it can be sent to the supplier.",
  input: z.object({ orderId: idInput }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId);
    if (order.status !== "draft") throw new AppError("conflict", `PO #${order.number} is not a draft`);
    return { input, summary: `Approve purchase order #${order.number}`, sensitive: null };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, true);
    if (order.status !== "draft") throw new AppError("conflict", `PO #${order.number} is not a draft`);
    await ctx.tx.update(purchaseOrders).set({ status: "approved", approvedAt: new Date(), approvedBy: ctx.userId }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.approved", entityType: "purchase_order", entityId: order.id, details: { number: order.number } } };
  },
});

export const sendOrder = defineCommand({
  name: "send_purchase_order",
  description: "Mark an approved purchase order as sent to the supplier.",
  input: z.object({ orderId: idInput }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId);
    if (!["approved", "draft"].includes(order.status)) throw new AppError("conflict", `PO #${order.number} cannot be sent`);
    return { input, summary: `Mark purchase order #${order.number} as sent`, sensitive: null };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, true);
    await ctx.tx.update(purchaseOrders).set({ status: "sent", sentAt: new Date() }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.sent", entityType: "purchase_order", entityId: order.id, details: { number: order.number } } };
  },
});

export const closeOrder = defineCommand({
  name: "close_purchase_order",
  description: "Close a partially-delivered purchase order, so no more goods are expected against it.",
  input: z.object({ orderId: idInput, reason: reasonInput }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId);
    if (!["partial", "sent", "approved"].includes(order.status)) throw new AppError("conflict", `PO #${order.number} cannot be closed from ${order.status}`);
    return { input, summary: `Close purchase order #${order.number}: ${input.reason}`, sensitive: null };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, true);
    await ctx.tx.update(purchaseOrders).set({ status: "closed", closedAt: new Date(), note: input.reason }).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.closed", entityType: "purchase_order", entityId: order.id, details: { number: order.number, reason: input.reason } } };
  },
});

export const voidOrder = defineCommand({
  name: "void_purchase_order",
  description: "Cancel a purchase order that no longer applies. Does not touch received deliveries.",
  input: z.object({ orderId: idInput, reason: reasonInput }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const order = await loadOrder(ctx, input.orderId);
    if (order.status === "voided") throw new AppError("conflict", `PO #${order.number} is already voided`);
    if (order.status === "received") throw new AppError("conflict", `PO #${order.number} is already fully received`);
    return { input, summary: `Cancel purchase order #${order.number}: ${input.reason}`, sensitive: "Cancelling an active order needs the owner's approval" };
  },
  async run(ctx, input) {
    const order = await loadOrder(ctx, input.orderId, true);
    await ctx.tx.update(purchaseOrders).set(voidedNow(ctx, input.reason)).where(eq(purchaseOrders.id, order.id));
    return { result: { orderId: order.id }, audit: { action: "purchase_order.voided", entityType: "purchase_order", entityId: order.id, details: { number: order.number, reason: input.reason } } };
  },
});
