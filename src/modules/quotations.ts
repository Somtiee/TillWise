import { and, asc, desc, eq, ilike, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { products, quotationItems, quotations, suppliers } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, contains, idInput, limitInput, noteInput, searchInput } from "./shared";
import { loadProducts } from "./stock";
import { loadSupplier } from "./suppliers";

const quotationItemInput = z.object({
  productId: idInput.optional().describe("A product already on file, or leave out for something off-catalogue"),
  description: z.string().trim().min(1).max(200).describe("What is being quoted"),
  unit: z.string().trim().min(1).max(40).default("unit"),
  quantity: quantityInput,
  unitCost: amountInput,
});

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
          input.search ? ilike(suppliers.name, contains(input.search)) : undefined,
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
    const catalogue = items.some((item) => item.productId)
      ? await loadProducts(ctx, items.map((item) => item.productId).filter((id): id is string => Boolean(id)), { inactive: true })
      : new Map();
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
      notes: row.q.notes,
      items: items.map((item) => ({
        id: item.id,
        productId: item.productId,
        name: item.productId ? catalogue.get(item.productId)?.name ?? item.description : item.description,
        description: item.description,
        unit: item.unit,
        quantity: formatQuantity(item.quantityMilli),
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
        unit: item.unit || "unit",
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

export const compareQuotations = defineQuery({
  name: "compare_quotations",
  description: "Line up two or more quotations side by side so you can pick the best offer.",
  input: z.object({ quotationIds: z.array(idInput).min(2).max(6) }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ q: quotations, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(quotations)
      .innerJoin(suppliers, eq(suppliers.id, quotations.supplierId))
      .where(inArray(quotations.id, input.quotationIds));
    const items = await ctx.tx
      .select()
      .from(quotationItems)
      .where(inArray(quotationItems.quotationId, input.quotationIds))
      .orderBy(asc(quotationItems.position));
    const products = new Map<string, { name: string; unit: string | null }>();
    const bySupplier = new Map<string, Map<string, { quantity: string; unit: string; unitCost: number; lineTotal: number }>>();
    const key = (item: typeof items[number]) => item.productId ?? `desc:${item.description.toLowerCase()}`;
    for (const item of items) {
      const k = key(item);
      const existing = products.get(k);
      if (!existing) products.set(k, { name: item.productId ? item.description : item.description, unit: item.unit });
      const supplierMap = bySupplier.get(item.quotationId) ?? new Map();
      const total = lineTotal(item.quantityMilli, item.unitCostMinor);
      supplierMap.set(k, { quantity: formatQuantity(item.quantityMilli), unit: item.unit, unitCost: item.unitCostMinor, lineTotal: total });
      bySupplier.set(item.quotationId, supplierMap);
    }
    const quotes = rows.map(({ q, supplier }) => {
      const supplierItems = bySupplier.get(q.id) ?? new Map();
      let subtotal = 0;
      for (const line of supplierItems.values()) subtotal += line.lineTotal;
      const total = subtotal + q.deliveryFeeMinor;
      return {
        id: q.id,
        supplier,
        quotedOn: q.quotedOn,
        validUntil: q.validUntil,
        deliveryDays: q.deliveryDays,
        deliveryFee: cash(ctx, q.deliveryFeeMinor),
        deliveryFeeMinor: q.deliveryFeeMinor,
        paymentTerms: q.paymentTerms,
        conditions: q.conditions,
        subtotal: cash(ctx, subtotal),
        subtotalMinor: subtotal,
        total: cash(ctx, total),
        totalMinor: total,
        items: supplierItems,
      };
    });
    const totals = quotes.map((q) => q.totalMinor);
    const lowest = totals.length ? Math.min(...totals) : 0;
    const lines = [...products.entries()].map(([k, product]) => {
      const perQuote = quotes.map((q) => {
        const line = q.items.get(k);
        if (!line) return { quotationId: q.id, missing: true as const };
        return {
          quotationId: q.id,
          missing: false as const,
          quantity: line.quantity,
          unit: line.unit,
          unitCost: cash(ctx, line.unitCost),
          unitCostMinor: line.unitCost,
          total: cash(ctx, line.lineTotal),
          totalMinor: line.lineTotal,
        };
      });
      const costs = perQuote.filter((cell) => !cell.missing).map((cell) => cell.unitCostMinor);
      const unitsOfferedHere = new Set(perQuote.filter((cell) => !cell.missing).map((cell) => cell.unit));
      return {
        key: k,
        name: product.name,
        unit: product.unit,
        mixedUnits: unitsOfferedHere.size > 1,
        lowest: costs.length ? Math.min(...costs) : null,
        highest: costs.length ? Math.max(...costs) : null,
        cells: perQuote,
      };
    });
    return {
      quotes: quotes.map(({ items: _items, ...q }) => ({ ...q, isLowestTotal: q.totalMinor === lowest, savingsVsHighest: cash(ctx, Math.max(0, Math.max(...totals) - q.totalMinor)) })),
      lines,
    };
  },
});

export const updateQuotationStatus = defineCommand({
  name: "update_quotation_status",
  description: "Mark a quotation as accepted, declined or expired.",
  input: z.object({
    quotationId: idInput,
    status: z.enum(["open", "accepted", "declined", "expired"]),
  }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const [row] = await ctx.tx.select().from(quotations).where(eq(quotations.id, input.quotationId));
    if (!row) throw new AppError("not_found", "Quotation not found");
    return { input, summary: `Mark quotation ${row.id.slice(0, 8)} as ${input.status}`, sensitive: null };
  },
  async run(ctx, input) {
    await ctx.tx.update(quotations).set({ status: input.status }).where(eq(quotations.id, input.quotationId));
    return {
      result: { quotationId: input.quotationId, status: input.status },
      audit: { action: "quotation.status", entityType: "quotation", entityId: input.quotationId, details: { status: input.status } },
    };
  },
});
