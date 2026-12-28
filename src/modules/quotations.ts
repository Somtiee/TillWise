import { and, asc, desc, eq, exists, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { purchaseOrders, quotationItems, quotations, suppliers } from "@/db/schema";
import { dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatAmount, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger, share } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, contains, idInput, limitInput, noteInput, searchInput } from "./shared";
import { loadProducts, type Product } from "./stock";
import { loadSupplier } from "./suppliers";

const quotationItemInput = z.object({
  productId: idInput.optional().describe("A product already on file, or leave out for something off-catalogue"),
  description: z.string().trim().min(1).max(200).describe("What is being quoted"),
  unit: z.string().trim().min(1).max(40).default("unit").describe("The unit the supplier priced, such as bag or carton"),
  holds: quantityInput.optional().describe("How much of the product's own unit one quoted unit holds, when they differ: a carton of 12 bottles holds 12"),
  quantity: quantityInput,
  unitCost: amountInput,
});

type Item = typeof quotationItems.$inferSelect;
const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What can go straight onto a purchase order, turned into each product's own unit. The rest is named with the reason,
 * so nothing drops off an order quietly.
 */
function toOrder(ctx: TxCtx, items: readonly Item[], catalogue: ReadonlyMap<string, Product>) {
  const lines = new Map<string, { milli: number; totalMinor: number; unitCostMinor: number; mixed: boolean }>();
  const left: string[] = [];
  for (const item of items) {
    const product = item.productId ? catalogue.get(item.productId) : undefined;
    if (!product) left.push(`${item.description} is not one of your products yet`);
    else if (product.archivedAt) left.push(`${product.name} is no longer active`);
    else if (item.baseMilli === null) left.push(`${product.name} is priced per ${item.unit} and you stock it per ${product.unit}, with no conversion saved`);
    else {
      const milli = share(item.quantityMilli, item.baseMilli, 1000);
      const unitCostMinor = share(item.unitCostMinor, 1000, item.baseMilli);
      const line = lines.get(product.id);
      lines.set(product.id, {
        milli: (line?.milli ?? 0) + milli,
        totalMinor: (line?.totalMinor ?? 0) + lineTotal(item.quantityMilli, item.unitCostMinor),
        unitCostMinor,
        mixed: Boolean(line && (line.mixed || line.unitCostMinor !== unitCostMinor)),
      });
    }
  }
  return {
    items: [...lines].map(([productId, line]) => ({
      productId,
      quantity: formatQuantity(line.milli),
      unitCost: formatAmount(line.mixed ? share(line.totalMinor, 1000, line.milli) : line.unitCostMinor, ctx.business.currency),
    })),
    left,
  };
}

const catalogueOf = (ctx: TxCtx, items: readonly Item[]) => {
  const ids = items.flatMap((item) => item.productId ?? []);
  return ids.length ? loadProducts(ctx, ids, { inactive: true }) : Promise.resolve(new Map<string, Product>());
};

export const listQuotations = defineQuery({
  name: "list_quotations",
  description: "Open and recently closed quotations from suppliers, newest first.",
  input: z.object({
    search: searchInput.optional().describe("Part of a supplier or product name"),
    supplierId: idInput.optional(),
    openOnly: z.boolean().default(false),
    limit: limitInput,
  }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ q: quotations, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(quotations)
      .innerJoin(suppliers, eq(suppliers.id, quotations.supplierId))
      .where(
        and(
          input.supplierId ? eq(quotations.supplierId, input.supplierId) : undefined,
          input.openOnly ? eq(quotations.status, "open") : undefined,
          input.search
            ? or(
                ilike(suppliers.name, contains(input.search)),
                exists(ctx.tx.select({ id: quotationItems.id }).from(quotationItems).where(and(eq(quotationItems.quotationId, quotations.id), ilike(quotationItems.description, contains(input.search))))),
              )
            : undefined,
        ),
      )
      .orderBy(desc(quotations.quotedOn), desc(quotations.createdAt))
      .limit(input.limit);
    if (!rows.length) return [];
    const ids = rows.map((row) => row.q.id);
    const items = await ctx.tx
      .select()
      .from(quotationItems)
      .where(inArray(quotationItems.quotationId, ids))
      .orderBy(asc(quotationItems.position));
    const byQuotation = new Map<string, typeof items>();
    for (const item of items) {
      const list = byQuotation.get(item.quotationId) ?? [];
      list.push(item);
      byQuotation.set(item.quotationId, list);
    }
    const now = today(ctx.business.timezone);
    return rows.map(({ q, supplier }) => {
      const lines = byQuotation.get(q.id) ?? [];
      const subtotal = safeInteger(lines.reduce((sum, line) => sum + lineTotal(line.quantityMilli, line.unitCostMinor), 0));
      const total = subtotal + q.deliveryFeeMinor;
      return {
        id: q.id,
        supplier,
        quotedOn: q.quotedOn,
        validUntil: q.validUntil,
        deliveryDays: q.deliveryDays,
        deliveryFee: cash(ctx, q.deliveryFeeMinor),
        paymentTerms: q.paymentTerms,
        conditions: q.conditions,
        status: q.status,
        expired: q.validUntil !== null && q.validUntil < now,
        notes: q.notes,
        lineCount: lines.length,
        subtotal: cash(ctx, subtotal),
        total: cash(ctx, total),
      };
    });
  },
});

export const getQuotation = defineQuery({
  name: "get_quotation",
  description: "One quotation with its lines.",
  input: z.object({ quotationId: idInput }),
  minRole: "manager",
  async run(ctx, input) {
    const [row] = await ctx.tx
      .select({ q: quotations, supplier: { id: suppliers.id, name: suppliers.name, phone: suppliers.phone, email: suppliers.email } })
      .from(quotations)
      .innerJoin(suppliers, eq(suppliers.id, quotations.supplierId))
      .where(eq(quotations.id, input.quotationId));
    if (!row) throw new AppError("not_found", "Quotation not found");
    const items = await ctx.tx
      .select()
      .from(quotationItems)
      .where(eq(quotationItems.quotationId, input.quotationId))
      .orderBy(asc(quotationItems.position));
    const catalogue = await catalogueOf(ctx, items);
    const orders = await ctx.tx.select({ id: purchaseOrders.id, number: purchaseOrders.number, status: purchaseOrders.status }).from(purchaseOrders).where(eq(purchaseOrders.quotationId, input.quotationId)).orderBy(asc(purchaseOrders.number));
    const subtotal = safeInteger(items.reduce((sum, line) => sum + lineTotal(line.quantityMilli, line.unitCostMinor), 0));
    const total = subtotal + row.q.deliveryFeeMinor;
    return {
      id: row.q.id,
      supplier: row.supplier,
      quotedOn: row.q.quotedOn,
      validUntil: row.q.validUntil,
      deliveryFee: cash(ctx, row.q.deliveryFeeMinor),
      deliveryDays: row.q.deliveryDays,
      paymentTerms: row.q.paymentTerms,
      conditions: row.q.conditions,
      status: row.q.status,
      expired: row.q.validUntil !== null && row.q.validUntil < today(ctx.business.timezone),
      notes: row.q.notes,
      order: { ...toOrder(ctx, items, catalogue), deliveryFee: row.q.deliveryFeeMinor ? formatAmount(row.q.deliveryFeeMinor, ctx.business.currency) : undefined, paymentTerms: row.q.paymentTerms },
      orders,
      items: items.map((item) => ({
        id: item.id,
        productId: item.productId,
        name: item.productId ? catalogue.get(item.productId)?.name ?? item.description : item.description,
        description: item.description,
        unit: item.unit,
        quantity: formatQuantity(item.quantityMilli),
        holds: item.productId && item.baseMilli !== null && !sameUnit(item.unit, catalogue.get(item.productId)!.unit) ? `${formatQuantity(item.baseMilli)} ${catalogue.get(item.productId)!.unit}` : null,
        quantityMilli: item.quantityMilli,
        unitCost: cash(ctx, item.unitCostMinor),
        unitCostMinor: item.unitCostMinor,
        total: cash(ctx, lineTotal(item.quantityMilli, item.unitCostMinor)),
      })),
      subtotal: cash(ctx, subtotal),
      total: cash(ctx, total),
    };
  },
});

export const saveQuotation = defineCommand({
  name: "save_quotation",
  description: "Record a quotation received from a supplier, so it can be compared against others.",
  input: z.object({
    supplierId: idInput,
    quotedOn: dateInput.optional().describe("Defaults to today"),
    validUntil: dateInput.optional(),
    deliveryDays: z.number().int().min(0).max(365).optional(),
    deliveryFee: amountInput.optional(),
    paymentTerms: z.string().trim().max(120).optional(),
    conditions: z.string().trim().max(600).optional(),
    notes: noteInput.optional(),
    items: z.array(quotationItemInput).min(1).max(100),
  }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const supplier = await loadSupplier(ctx, input.supplierId);
    const quotedOn = resolveDate(ctx, input.quotedOn);
    if (input.validUntil && input.validUntil < quotedOn) throw new AppError("invalid", "The quotation cannot run out before the day it was given");
    const catalogue = await loadProducts(ctx, input.items.flatMap((item) => item.productId ?? []));
    for (const { productId, unit, holds } of input.items) {
      const product = productId ? catalogue.get(productId)! : null;
      if (holds && product && sameUnit(unit, product.unit) && parseQuantity(holds) !== 1000) throw new AppError("invalid", `${product.name} is stocked per ${product.unit}, so one ${unit} cannot hold ${holds}`);
    }
    return {
      input: { ...input, quotedOn },
      summary: `Save quotation from ${supplier.name} dated ${quotedOn} with ${input.items.length} line${input.items.length > 1 ? "s" : ""}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const businessId = ctx.business.id;
    const supplier = await loadSupplier(ctx, input.supplierId);
    const quotedOn = resolveDate(ctx, input.quotedOn);
    const deliveryFeeMinor = input.deliveryFee ? parseAmount(input.deliveryFee, ctx.business.currency) : 0;
    const catalogue = await loadProducts(ctx, input.items.flatMap((item) => item.productId ?? []));
    const [row] = await ctx.tx
      .insert(quotations)
      .values({
        businessId,
        supplierId: supplier.id,
        quotedOn,
        validUntil: input.validUntil ?? null,
        deliveryDays: input.deliveryDays ?? null,
        deliveryFeeMinor,
        paymentTerms: input.paymentTerms ?? null,
        conditions: input.conditions ?? null,
        notes: input.notes ?? null,
        createdBy: ctx.userId,
      })
      .returning({ id: quotations.id });
    const quotationId = row!.id;
    await ctx.tx.insert(quotationItems).values(
      input.items.map((item, position) => ({
        businessId,
        quotationId,
        position,
        productId: item.productId ?? null,
        description: item.description,
        unit: item.unit,
        baseMilli: !item.productId ? null : sameUnit(item.unit, catalogue.get(item.productId)!.unit) ? 1000 : item.holds ? parseQuantity(item.holds) : null,
        quantityMilli: parseQuantity(item.quantity),
        unitCostMinor: parseAmount(item.unitCost, ctx.business.currency),
      })),
    );
    return {
      result: { quotationId },
      audit: { action: "quotation.saved", entityType: "quotation", entityId: quotationId, details: { supplierId: supplier.id, lineCount: input.items.length } },
    };
  },
});

interface CompareCell {
  quantityMilli: number;
  totalMinor: number;
  unit: string;
  unitCostMinor: number;
  /** Quantity in the shared unit, times 1000. Null when no conversion is known. */
  base: bigint | null;
}

/** a is cheaper than b, for the same amount of goods. Compared as whole-number fractions, so nothing is rounded first. */
const cheaper = (a: CompareCell, b: CompareCell) => BigInt(a.totalMinor) * b.base! < BigInt(b.totalMinor) * a.base!;

export const compareQuotations = defineQuery({
  name: "compare_quotations",
  description:
    "Line up two to six quotations side by side. Costs are only compared when every supplier's unit is the same or has a conversion, and totals only when each quotation covers the same goods. It never picks a best supplier: price is one fact beside delivery time, terms and conditions.",
  input: z.object({ quotationIds: z.array(idInput).min(2).max(6) }),
  minRole: "manager",
  async run(ctx, input) {
    const ids = [...new Set(input.quotationIds)];
    if (ids.length < 2) throw new AppError("invalid", "Choose two different quotations");
    const found = await ctx.tx
      .select({ q: quotations, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(quotations)
      .innerJoin(suppliers, eq(suppliers.id, quotations.supplierId))
      .where(inArray(quotations.id, ids));
    if (found.length !== ids.length) throw new AppError("not_found", "Quotation not found");
    const rows = ids.map((id) => found.find((row) => row.q.id === id)!);
    const items = await ctx.tx.select().from(quotationItems).where(inArray(quotationItems.quotationId, ids)).orderBy(asc(quotationItems.position));
    const catalogue = await catalogueOf(ctx, items);

    // The same product, or the same words for something off the catalogue, is one line. Lines a quotation repeats add up.
    const lines = new Map<string, { name: string; unit: string | null; items: Item[] }>();
    for (const item of items) {
      const product = item.productId ? catalogue.get(item.productId)! : null;
      const key = product?.id ?? `text:${item.description.trim().toLowerCase()}`;
      const line = lines.get(key) ?? { name: product?.name ?? item.description, unit: product?.unit ?? null, items: [] };
      line.items.push(item);
      lines.set(key, line);
    }

    const why: string[] = [];
    const compared = [...lines].map(([key, line]) => {
      const inOwnUnit = line.unit !== null && line.items.every((item) => item.baseMilli !== null);
      const oneUnit = line.items.every((item) => sameUnit(item.unit, line.items[0]!.unit));
      const comparable = inOwnUnit || oneUnit;
      const unit = inOwnUnit ? line.unit! : line.items[0]!.unit;
      const cells = rows.map(({ q }): CompareCell | null => {
        const theirs = line.items.filter((item) => item.quotationId === q.id);
        if (!theirs.length) return null;
        const quantityMilli = theirs.reduce((sum, item) => sum + item.quantityMilli, 0);
        const totalMinor = safeInteger(theirs.reduce((sum, item) => sum + lineTotal(item.quantityMilli, item.unitCostMinor), 0));
        return {
          quantityMilli,
          totalMinor,
          unit: theirs.every((item) => sameUnit(item.unit, theirs[0]!.unit)) ? theirs[0]!.unit : "mixed units",
          unitCostMinor: theirs.every((item) => item.unitCostMinor === theirs[0]!.unitCostMinor) ? theirs[0]!.unitCostMinor : share(totalMinor, 1000, quantityMilli),
          base: comparable ? theirs.reduce((sum, item) => sum + BigInt(item.quantityMilli) * BigInt(inOwnUnit ? item.baseMilli! : 1000), 0n) : null,
        };
      });
      const quoted = cells.filter((cell) => cell !== null);
      const least = comparable && quoted.length > 1 ? quoted.reduce((best, cell) => (cheaper(cell, best) ? cell : best)) : null;
      const allSame = least !== null && quoted.every((cell) => !cheaper(least, cell));
      rows.forEach(({ supplier }, index) => !cells[index] && why.push(`${supplier.name} did not quote ${line.name}`));
      if (!comparable) why.push(`${line.name} is quoted in different units with no conversion saved`);
      else if (quoted.length > 1 && quoted.some((cell) => cell.base !== quoted[0]!.base)) why.push(`The quantities of ${line.name} are different`);
      return {
        key,
        name: line.name,
        comparable,
        unit: comparable ? unit : null,
        cells: cells.map((cell, index) => {
          const quotationId = rows[index]!.q.id;
          if (!cell) return { quotationId, missing: true as const };
          return {
            quotationId,
            missing: false as const,
            quantity: formatQuantity(cell.quantityMilli),
            unit: cell.unit,
            unitCost: cash(ctx, cell.unitCostMinor),
            // Shown only when the supplier's own unit is not the one being compared.
            perUnit: cell.base && !sameUnit(cell.unit, unit) ? cash(ctx, safeInteger((BigInt(cell.totalMinor) * 2_000_000n + cell.base) / (2n * cell.base))) : null,
            total: cash(ctx, cell.totalMinor),
            isLowest: least !== null && !allSame && !cheaper(least, cell),
          };
        }),
      };
    });

    const now = today(ctx.business.timezone);
    const quotes = rows.map(({ q, supplier }) => {
      const theirs = items.filter((item) => item.quotationId === q.id);
      const subtotalMinor = safeInteger(theirs.reduce((sum, item) => sum + lineTotal(item.quantityMilli, item.unitCostMinor), 0));
      return { q, supplier, theirs, subtotalMinor, totalMinor: safeInteger(subtotalMinor + q.deliveryFeeMinor) };
    });
    const totalsComparable = why.length === 0;
    const lowest = Math.min(...quotes.map((quote) => quote.totalMinor));
    const allSame = quotes.every((quote) => quote.totalMinor === lowest);
    const days = quotes.flatMap((quote) => quote.q.deliveryDays ?? []);
    const fastest = days.length === quotes.length && new Set(days).size > 1 ? Math.min(...days) : null;
    return {
      totalsComparable,
      /** Why the totals cannot be set against each other. */
      why,
      quotes: quotes.map(({ q, supplier, theirs, subtotalMinor, totalMinor }) => ({
        id: q.id,
        supplier,
        status: q.status,
        expired: q.validUntil !== null && q.validUntil < now,
        quotedOn: q.quotedOn,
        validUntil: q.validUntil,
        deliveryDays: q.deliveryDays,
        isFastest: fastest !== null && q.deliveryDays === fastest,
        deliveryFee: cash(ctx, q.deliveryFeeMinor),
        paymentTerms: q.paymentTerms,
        conditions: q.conditions,
        subtotal: cash(ctx, subtotalMinor),
        total: cash(ctx, totalMinor),
        isLowestTotal: totalsComparable && !allSame && totalMinor === lowest,
        aboveLowest: totalsComparable && totalMinor > lowest ? cash(ctx, totalMinor - lowest) : null,
        order: { ...toOrder(ctx, theirs, catalogue), deliveryFee: q.deliveryFeeMinor ? formatAmount(q.deliveryFeeMinor, ctx.business.currency) : undefined, paymentTerms: q.paymentTerms },
      })),
      lines: compared,
    };
  },
});

export const updateQuotationStatus = defineCommand({
  name: "update_quotation_status",
  description: "Mark a quotation as declined or expired, or open it again. Ordering from a quotation accepts it.",
  input: z.object({ quotationId: idInput, status: z.enum(["open", "declined", "expired"]) }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const quotation = await loadUndecided(ctx, input.quotationId);
    const supplier = await loadSupplier(ctx, quotation.supplierId);
    return { input, summary: `Mark the quotation from ${supplier.name} dated ${quotation.quotedOn} as ${input.status}`, sensitive: null };
  },
  async run(ctx, input) {
    const { status: before } = await loadUndecided(ctx, input.quotationId, true);
    await ctx.tx.update(quotations).set({ status: input.status }).where(eq(quotations.id, input.quotationId));
    return {
      result: { quotationId: input.quotationId, status: input.status },
      audit: { action: "quotation.status", entityType: "quotation", entityId: input.quotationId, details: { before, status: input.status } },
    };
  },
});

/** An accepted quotation has an order behind it, so only cancelling the order opens it again. */
async function loadUndecided(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(quotations).where(eq(quotations.id, id));
  const [quotation] = await (lock ? query.for("update") : query);
  if (!quotation) throw new AppError("not_found", "Quotation not found");
  if (quotation.status === "accepted") throw new AppError("conflict", "An order was made from this quotation. Cancel the order to open it again");
  return quotation;
}
