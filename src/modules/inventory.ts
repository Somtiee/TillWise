import { and, asc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { products, stockMovements } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatQuantity, parseAmount, parseQuantity } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, idInput, limitInput, nameInput, reasonInput, sum } from "./shared";

export type Product = typeof products.$inferSelect;

/**
 * Loads active products. With `lock`, takes row locks in a fixed order, so concurrent sales of the
 * same product queue up instead of both passing the stock check.
 */
export async function loadProducts(ctx: TxCtx, ids: string[], lock = false): Promise<Map<string, Product>> {
  const unique = [...new Set(ids)];
  const query = ctx.tx
    .select()
    .from(products)
    .where(and(inArray(products.id, unique), isNull(products.archivedAt)))
    .orderBy(asc(products.id));
  const rows = await (lock ? query.for("update") : query);
  const found = new Map(rows.map((row) => [row.id, row]));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length) throw new AppError("not_found", `Product not found: ${missing.join(", ")}`);
  return found;
}

export async function stockOnHand(ctx: TxCtx, productIds: string[]): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .select({ productId: stockMovements.productId, onHand: sum(stockMovements.deltaMilli) })
    .from(stockMovements)
    .where(inArray(stockMovements.productId, productIds))
    .groupBy(stockMovements.productId);
  return new Map(rows.map((row) => [row.productId, row.onHand]));
}

export const listProducts = defineQuery({
  name: "list_products",
  description:
    "Search products and services with their current price, stock on hand and reorder level. Use it to resolve a product name to its id before recording a sale, and to answer stock questions.",
  input: z.object({
    search: z.string().trim().max(100).optional().describe("Part of the product name"),
    lowStockOnly: z.boolean().default(false).describe("Only products at or below their reorder level"),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const onHand = sum(stockMovements.deltaMilli);
    const rows = await ctx.tx
      .select({ product: products, onHand })
      .from(products)
      .leftJoin(stockMovements, eq(stockMovements.productId, products.id))
      .where(
        and(
          isNull(products.archivedAt),
          input.search ? ilike(products.name, `%${input.search.replace(/[\\%_]/g, "\\$&")}%`) : undefined,
        ),
      )
      .groupBy(products.id)
      .having(input.lowStockOnly ? sql`${onHand} <= ${products.reorderLevelMilli}` : undefined)
      .orderBy(asc(products.name))
      .limit(input.limit);
    return rows.map(({ product, onHand: quantity }) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      unit: product.unit,
      price: cash(ctx, product.salePriceMinor),
      onHand: formatQuantity(quantity),
      reorderLevel: formatQuantity(product.reorderLevelMilli),
      lowStock: quantity <= product.reorderLevelMilli,
    }));
  },
});

const stockQuantity = z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, "Use a plain decimal such as 2.5");

export const createProduct = defineCommand({
  name: "create_product",
  description: "Add a product to the catalogue, optionally with the stock already on the shelf.",
  input: z.object({
    name: nameInput,
    sku: z.string().trim().min(1).max(60).optional(),
    unit: z.string().trim().min(1).max(20).default("unit").describe("How it is counted: unit, kg, bag, litre"),
    salePrice: amountInput,
    costPrice: amountInput,
    openingStock: stockQuantity.default("0"),
    reorderLevel: stockQuantity.default("0").describe("Warn when stock falls to this level"),
  }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const { currency } = ctx.business;
    const price = cash(ctx, parseAmount(input.salePrice, currency)).display;
    const cost = cash(ctx, parseAmount(input.costPrice, currency)).display;
    return {
      input,
      summary: `Add product ${input.name}: sells at ${price}, costs ${cost}, opening stock ${input.openingStock} ${input.unit}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const { id: businessId, currency } = ctx.business;
    const [product] = await ctx.tx
      .insert(products)
      .values({
        businessId,
        name: input.name,
        sku: input.sku,
        unit: input.unit,
        salePriceMinor: parseAmount(input.salePrice, currency),
        costPriceMinor: parseAmount(input.costPrice, currency),
        reorderLevelMilli: parseQuantity(input.reorderLevel),
      })
      .onConflictDoNothing()
      .returning({ id: products.id });
    if (!product) throw new AppError("conflict", `SKU ${input.sku} is already in use`);
    const opening = parseQuantity(input.openingStock);
    if (opening > 0) {
      await ctx.tx.insert(stockMovements).values({
        businessId,
        productId: product.id,
        kind: "opening",
        deltaMilli: opening,
        createdBy: ctx.userId,
      });
    }
    return {
      result: { productId: product.id },
      audit: { action: "product.created", entityType: "product", entityId: product.id, details: input },
    };
  },
});

export const adjustStock = defineCommand({
  name: "adjust_stock",
  description:
    "Correct stock after a physical count. Pass the quantity actually counted; the difference is calculated. Not for sales or deliveries.",
  input: z.object({
    productId: idInput,
    countedQuantity: stockQuantity.describe("Quantity physically counted, as a plain decimal string"),
    reason: reasonInput.describe("Why the count differs, e.g. damaged, expired, miscounted"),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const product = (await loadProducts(ctx, [input.productId])).get(input.productId)!;
    const current = (await stockOnHand(ctx, [product.id])).get(product.id) ?? 0;
    return {
      input,
      summary: `Set ${product.name} stock to ${input.countedQuantity} ${product.unit} (records show ${formatQuantity(current)}): ${input.reason}`,
      sensitive: "Stock corrections need the owner's approval",
    };
  },
  async run(ctx, input) {
    const product = (await loadProducts(ctx, [input.productId], true)).get(input.productId)!;
    const before = (await stockOnHand(ctx, [product.id])).get(product.id) ?? 0;
    const after = parseQuantity(input.countedQuantity);
    if (before === after) throw new AppError("conflict", "Stock already matches that count");
    await ctx.tx.insert(stockMovements).values({
      businessId: ctx.business.id,
      productId: product.id,
      kind: "adjustment",
      deltaMilli: after - before,
      reason: input.reason,
      createdBy: ctx.userId,
    });
    return {
      result: { productId: product.id, before: formatQuantity(before), after: formatQuantity(after) },
      audit: {
        action: "stock.adjusted",
        entityType: "product",
        entityId: product.id,
        details: { before: formatQuantity(before), after: formatQuantity(after), reason: input.reason },
      },
    };
  },
});
