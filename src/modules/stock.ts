/**
 * The only place stock changes. Every movement goes through `moveStock`, which locks the products, refuses to go below
 * zero, writes the ledger and keeps each product's average cost in step.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { type movementKindEnum, products, stockMovements } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { formatQuantity } from "@/core/money";
import { averageCost } from "@/core/sale-math";
import { sum } from "./shared";

export type Product = typeof products.$inferSelect;
export type MovementKind = (typeof movementKindEnum.enumValues)[number];

/**
 * Loads products by id. With `lock`, takes row locks in a fixed order, so concurrent sales of the same product queue
 * up instead of both passing the stock check.
 */
export async function loadProducts(ctx: TxCtx, ids: string[], options: { lock?: boolean; inactive?: boolean } = {}): Promise<Map<string, Product>> {
  const unique = [...new Set(ids)];
  const query = ctx.tx
    .select()
    .from(products)
    .where(and(inArray(products.id, unique), options.inactive ? undefined : isNull(products.archivedAt)))
    .orderBy(asc(products.id));
  const rows = await (options.lock ? query.for("update") : query);
  const found = new Map(rows.map((row) => [row.id, row]));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length) throw new AppError("not_found", `Product not found, or no longer active: ${missing.join(", ")}`);
  return found;
}

export const loadProduct = async (ctx: TxCtx, id: string, options?: { lock?: boolean; inactive?: boolean }) =>
  (await loadProducts(ctx, [id], options)).get(id)!;

export async function stockOnHand(ctx: TxCtx, productIds: string[]): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .select({ productId: stockMovements.productId, onHand: sum(stockMovements.deltaMilli) })
    .from(stockMovements)
    .where(inArray(stockMovements.productId, productIds))
    .groupBy(stockMovements.productId);
  return new Map(rows.map((row) => [row.productId, row.onHand]));
}

export interface Shortage {
  product: string;
  unit: string;
  inStock: string;
  needed: string;
  /** What the record will show if it goes ahead anyway. */
  leaves: string;
}

/** Products that would be taken below zero, added up across lines that repeat a product. */
export function findShortages(
  catalogue: ReadonlyMap<string, Product>,
  onHand: ReadonlyMap<string, number>,
  moves: readonly { productId: string; deltaMilli: number }[],
): Shortage[] {
  const change = new Map<string, number>();
  for (const move of moves) change.set(move.productId, (change.get(move.productId) ?? 0) + move.deltaMilli);
  return [...change].flatMap(([productId, delta]) => {
    const available = onHand.get(productId) ?? 0;
    if (delta >= 0 || available + delta >= 0) return [];
    const { name, unit } = catalogue.get(productId)!;
    return [{ product: name, unit, inStock: formatQuantity(available), needed: formatQuantity(-delta), leaves: formatQuantity(available + delta) }];
  });
}

export const shortageError = ([first]: Shortage[]) =>
  new AppError("conflict", `Not enough ${first!.product}: ${first!.inStock} ${first!.unit} in stock, ${first!.needed} needed`);

export interface Move {
  productId: string;
  kind: MovementKind;
  deltaMilli: number;
  /**
   * What one unit costs, when it is not simply the current average: a delivery at a new price, or goods coming back at
   * the cost they left with. Giving it moves the product's average.
   */
  unitCostMinor?: number;
  reversesId?: string;
}

export async function moveStock(
  ctx: TxCtx,
  moves: readonly Move[],
  shared: { occurredOn: string; reason?: string; saleId?: string; purchaseId?: string; returnId?: string; allowNegative?: boolean },
): Promise<{ shortages: Shortage[]; movementIds: string[] }> {
  const { allowNegative = false, ...columns } = shared;
  const ids = moves.map((move) => move.productId);
  const catalogue = await loadProducts(ctx, ids, { lock: true, inactive: true });
  const onHand = await stockOnHand(ctx, ids);
  const shortages = findShortages(catalogue, onHand, moves);
  if (shortages.length && !allowNegative) throw shortageError(shortages);

  const cost = new Map([...catalogue.values()].map((product) => [product.id, product.costPriceMinor]));
  const rows = moves.map(({ unitCostMinor, ...move }) => {
    const before = onHand.get(move.productId) ?? 0;
    const current = cost.get(move.productId)!;
    if (unitCostMinor !== undefined) cost.set(move.productId, averageCost(before, current, move.deltaMilli, unitCostMinor));
    onHand.set(move.productId, before + move.deltaMilli);
    return { businessId: ctx.business.id, ...move, ...columns, unitCostMinor: unitCostMinor ?? current, createdBy: ctx.userId };
  });
  const inserted = await ctx.tx.insert(stockMovements).values(rows).returning({ id: stockMovements.id });
  for (const [id, costPriceMinor] of cost) {
    if (costPriceMinor !== catalogue.get(id)!.costPriceMinor) {
      await ctx.tx.update(products).set({ costPriceMinor, updatedAt: new Date() }).where(eq(products.id, id));
    }
  }
  return { shortages, movementIds: inserted.map((row) => row.id) };
}
