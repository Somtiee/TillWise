import { and, asc, desc, eq, gt, ilike, isNull } from "drizzle-orm";
import { z } from "zod";
import { purchaseBalances, purchaseItems, purchases, supplierBalances, suppliers, users } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { formatQuantity } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, contains, idInput, limitInput, nameInput, searchInput } from "./shared";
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
      .select({ purchase: purchases, supplier: { id: suppliers.id, name: suppliers.name }, paid: purchaseBalances.paidMinor, owed: purchaseBalances.outstandingMinor, by: { name: users.name, email: users.email } })
      .from(purchases)
      .innerJoin(purchaseBalances, eq(purchaseBalances.purchaseId, purchases.id))
      .leftJoin(suppliers, eq(suppliers.id, purchases.supplierId))
      .leftJoin(users, eq(users.id, purchases.createdBy))
      .where(eq(purchases.id, input.purchaseId));
    if (!row) throw new AppError("not_found", "Delivery not found");
    const { purchase, supplier, paid, owed, by } = row;
    const items = await ctx.tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id)).orderBy(purchaseItems.position);
    const catalogue = await loadProducts(ctx, items.map((item) => item.productId), { inactive: true });
    return {
      id: purchase.id,
      number: purchase.number,
      date: purchase.receivedOn ?? purchase.orderedOn,
      recordedAt: purchase.createdAt,
      recordedBy: by?.name ?? by?.email ?? null,
      supplier: supplier?.id ? supplier : null,
      reference: purchase.reference,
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
