import { and, asc, desc, eq, gt, ilike, isNull } from "drizzle-orm";
import { z } from "zod";
import { purchaseBalances, purchaseItems, purchaseOrders, purchases, supplierBalances, suppliers, users } from "@/db/schema";
import { today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { formatQuantity } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { age, cash, contains, emptyToNull, idInput, limitInput, nameInput, perParty, searchInput } from "./shared";
import { loadProducts } from "./stock";

export async function loadSupplier(ctx: TxCtx, id: string) {
  const [supplier] = await ctx.tx.select().from(suppliers).where(and(eq(suppliers.id, id), isNull(suppliers.archivedAt)));
  if (!supplier) throw new AppError("not_found", "Supplier not found");
  return supplier;
}

export const listSuppliers = defineQuery({
  name: "list_suppliers",
  description: "Search suppliers with what the business owes each one. Use it to resolve a supplier name to an id.",
  input: z.object({
    search: searchInput.optional().describe("Part of the supplier name"),
    owedOnly: z.boolean().default(false).describe("Only suppliers the business owes, largest first"),
    limit: limitInput,
  }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone, email: suppliers.email, balance: supplierBalances.balanceMinor })
      .from(suppliers)
      .innerJoin(supplierBalances, eq(supplierBalances.supplierId, suppliers.id))
      .where(
        and(
          isNull(suppliers.archivedAt),
          input.search ? ilike(suppliers.name, contains(input.search)) : undefined,
          input.owedOnly ? gt(supplierBalances.balanceMinor, 0) : undefined,
        ),
      )
      .orderBy(input.owedOnly ? desc(supplierBalances.balanceMinor) : asc(suppliers.name))
      .limit(input.limit);
    return rows.map(({ balance, ...row }) => ({ ...row, weOwe: cash(ctx, balance) }));
  },
});

export const createSupplier = defineCommand({
  name: "create_supplier",
  description: "Add a supplier. Search first so the same one is not added twice.",
  input: z.object({ name: nameInput, phone: z.string().trim().max(40).optional(), email: z.email().optional() }),
  minRole: "manager",
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: `Add supplier ${input.name}`, sensitive: null };
  },
  async run(ctx, input) {
    const [supplier] = await ctx.tx.insert(suppliers).values({ businessId: ctx.business.id, ...input }).returning({ id: suppliers.id });
    return { result: { supplierId: supplier!.id }, audit: { action: "supplier.created", entityType: "supplier", entityId: supplier!.id, details: input } };
  },
});

export const listPurchases = defineQuery({
  name: "list_purchases",
  description: "Deliveries received from suppliers, newest first, with what is still owed on each.",
  input: z.object({ supplierId: idInput.optional(), owedOnly: z.boolean().default(false), limit: limitInput }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ purchase: purchases, supplier: suppliers.name, owed: purchaseBalances.outstandingMinor })
      .from(purchases)
      .innerJoin(purchaseBalances, eq(purchaseBalances.purchaseId, purchases.id))
      .leftJoin(suppliers, eq(suppliers.id, purchases.supplierId))
      .where(and(input.supplierId ? eq(purchases.supplierId, input.supplierId) : undefined, input.owedOnly ? gt(purchaseBalances.outstandingMinor, 0) : undefined))
      .orderBy(desc(purchases.number))
      .limit(input.limit);
    return rows.map(({ purchase, supplier, owed }) => ({
      id: purchase.id,
      number: purchase.number,
      date: purchase.receivedOn ?? purchase.orderedOn,
      supplier,
      reference: purchase.reference,
      total: cash(ctx, purchase.totalMinor),
      owed: cash(ctx, owed),
      status: purchase.status,
    }));
  },
});

export const getPurchase = defineQuery({
  name: "get_purchase",
  description: "One delivery in full: what came, at what cost, and what is still owed.",
  input: z.object({ purchaseId: idInput }),
  minRole: "manager",
  async run(ctx, input) {
    const [row] = await ctx.tx
      .select({ purchase: purchases, supplier: { id: suppliers.id, name: suppliers.name }, order: { id: purchaseOrders.id, number: purchaseOrders.number }, paid: purchaseBalances.paidMinor, owed: purchaseBalances.outstandingMinor, by: { email: users.email, name: users.name } })
      .from(purchases)
      .innerJoin(purchaseBalances, eq(purchaseBalances.purchaseId, purchases.id))
      .leftJoin(suppliers, eq(suppliers.id, purchases.supplierId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchases.orderId))
      .leftJoin(users, eq(users.id, purchases.createdBy))
      .where(eq(purchases.id, input.purchaseId));
    if (!row) throw new AppError("not_found", "Delivery not found");
    const { purchase, supplier, order, paid, owed, by } = row;
    const items = await ctx.tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id)).orderBy(purchaseItems.position);
    const catalogue = await loadProducts(ctx, items.map((item) => item.productId), { inactive: true });
    return {
      id: purchase.id,
      number: purchase.number,
      date: purchase.receivedOn ?? purchase.orderedOn,
      recordedAt: purchase.createdAt,
      recordedBy: by?.name ?? by?.email ?? null,
      supplier: supplier?.id ? supplier : null,
      order: order?.id ? order : null,
      reference: purchase.reference,
      invoice: purchase.invoiceTotalMinor === null ? null : { total: cash(ctx, purchase.invoiceTotalMinor), invoicedOn: purchase.invoicedOn, differsBy: purchase.invoiceTotalMinor === purchase.totalMinor ? null : cash(ctx, purchase.invoiceTotalMinor - purchase.totalMinor) },
      dueOn: purchase.dueOn,
      note: purchase.note,
      status: purchase.status,
      voidReason: purchase.voidReason,
      items: items.map((item) => {
        const product = catalogue.get(item.productId)!;
        return { id: item.id, productId: product.id, name: product.name, unit: product.unit, quantity: formatQuantity(item.quantityMilli), unitCost: cash(ctx, item.unitCostMinor), total: cash(ctx, item.lineTotalMinor) };
      }),
      total: cash(ctx, purchase.totalMinor),
      paid: cash(ctx, paid),
      owed: cash(ctx, owed),
    };
  },
});

export const updateSupplier = defineCommand({
  name: "update_supplier",
  description: "Update a supplier's details.",
  input: z.object({
    supplierId: idInput,
    name: nameInput.optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.email().or(z.literal("")).optional(),
    contactPerson: z.string().trim().max(120).optional(),
    address: z.string().trim().max(300).optional(),
    category: z.string().trim().max(60).optional(),
    paymentTerms: z.string().trim().max(120).optional(),
    status: z.enum(["active", "inactive"]).optional(),
    notes: z.string().trim().max(500).optional(),
  }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const supplier = await loadSupplier(ctx, input.supplierId);
    return { input, summary: `Update supplier ${supplier.name}`, sensitive: null };
  },
  async run(ctx, input) {
    const { supplierId, email, ...rest } = input;
    const updates = emptyToNull({ ...rest, email });
    await ctx.tx.update(suppliers).set(updates).where(and(eq(suppliers.id, supplierId), isNull(suppliers.archivedAt)));
    return { result: { supplierId }, audit: { action: "supplier.updated", entityType: "supplier", entityId: supplierId, details: updates } };
  },
});

export const getSupplier = defineQuery({
  name: "get_supplier",
  description: "One supplier's full profile, with the outstanding balance owed and recent activity.",
  input: z.object({ supplierId: idInput }),
  minRole: "manager",
  async run(ctx, input) {
    const [row] = await ctx.tx
      .select({ supplier: suppliers, balance: supplierBalances.balanceMinor })
      .from(suppliers)
      .innerJoin(supplierBalances, eq(supplierBalances.supplierId, suppliers.id))
      .where(eq(suppliers.id, input.supplierId));
    if (!row) throw new AppError("not_found", "Supplier not found");
    return {
      id: row.supplier.id,
      name: row.supplier.name,
      phone: row.supplier.phone,
      email: row.supplier.email,
      notes: row.supplier.notes,
      contactPerson: row.supplier.contactPerson,
      address: row.supplier.address,
      category: row.supplier.category,
      paymentTerms: row.supplier.paymentTerms,
      status: row.supplier.status,
      archivedAt: row.supplier.archivedAt,
      createdAt: row.supplier.createdAt,
      balance: cash(ctx, row.balance),
      balanceMinor: row.balance,
    };
  },
});

/** Unpaid deliveries. One with no due date counts as due the day it arrived. */
export const openBills = (ctx: TxCtx) =>
  ctx.tx
    .select({ purchaseId: purchases.id, number: purchases.number, date: purchases.receivedOn, orderedOn: purchases.orderedOn, reference: purchases.reference, due: purchases.dueOn, supplier: { id: suppliers.id, name: suppliers.name }, owedMinor: purchaseBalances.outstandingMinor })
    .from(purchases)
    .innerJoin(purchaseBalances, eq(purchaseBalances.purchaseId, purchases.id))
    .innerJoin(suppliers, eq(suppliers.id, purchases.supplierId))
    .where(and(eq(purchases.status, "received"), gt(purchaseBalances.outstandingMinor, 0)))
    .orderBy(asc(purchases.receivedOn), asc(purchases.number))
    .then((rows) => rows.map(({ due, orderedOn, date, ...row }) => ({ ...row, date: date ?? orderedOn, dueOn: due ?? date ?? orderedOn, hasDueDate: due !== null })));

export const supplierPayables = defineQuery({
  name: "supplier_payables",
  description: "Every supplier bill not fully paid, how late it is, the total owed in each age group, and what each supplier is owed and how much of it is late.",
  input: z.object({}),
  minRole: "manager",
  async run(ctx) {
    const bills = await openBills(ctx);
    // Paying a supplier clears their oldest bills first, so each row also says what they are owed altogether.
    const owes = new Map<string, number>();
    for (const bill of bills) owes.set(bill.supplier.id, (owes.get(bill.supplier.id) ?? 0) + bill.owedMinor);
    const aged = age(ctx, bills.map((bill) => ({ ...bill, supplier: { ...bill.supplier, owes: cash(ctx, owes.get(bill.supplier.id)!).display } })), today(ctx.business.timezone));
    return { ...aged, bySupplier: perParty(ctx, aged.rows, (row) => row.supplier) };
  },
});
