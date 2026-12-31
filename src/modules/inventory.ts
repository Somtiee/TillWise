import { and, asc, count, desc, eq, gte, ilike, isNotNull, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { movementKindEnum, productCategories, productImages, products, purchases, saleReturns, sales, stockMovements, users } from "@/db/schema";
import { dateInput, resolveDate, today, type TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import { AppError } from "@/core/errors";
import { amountInput, formatQuantity, lineTotal, parseAmount, parseQuantity, quantityInput, safeInteger, stockInput } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, contains, idInput, limitInput, nameInput, pageInput, pageSizeInput, reasonInput, searchInput, sum } from "./shared";
import { findShortages, loadProduct, loadProducts, moveStock, shortageError, stockOnHand } from "./stock";

// Drizzle leaves the table name off columns in a query on one table, which a subquery would misread. So it is written out.
const onHand = sql<number>`coalesce((select sum(m.delta_milli) from stock_movements m where m.business_id = products.business_id and m.product_id = products.id), 0)`.mapWith(safeInteger);
/** Stock at average cost, rounded per product. Stock recorded below zero is a mistake to fix, not a negative asset. */
export const stockValue = sql<number>`round(greatest(${onHand}, 0)::numeric * ${products.costPriceMinor} / 1000)`.mapWith(safeInteger);
const latestImage = sql<string | null>`(select i.id from product_images i where i.business_id = products.business_id and i.product_id = products.id order by i.created_at desc limit 1)`;

const matches = (search: string) =>
  or(ilike(products.name, contains(search)), ilike(products.sku, contains(search)), eq(products.barcode, search));

const STOCK_FILTERS = {
  low: sql`${onHand} <= ${products.reorderLevelMilli}`,
  out: sql`${onHand} <= 0`,
  in: sql`${onHand} > 0`,
} satisfies Record<string, SQL>;

export const listProducts = defineQuery({
  name: "list_products",
  description:
    "Search products and services with their current price, stock on hand and reorder level. Use it to resolve a product name to its id before recording a sale, and to answer stock questions.",
  input: z.object({
    search: searchInput.optional().describe("Part of the product name or code, or a whole barcode"),
    lowStockOnly: z.boolean().default(false).describe("Only products at or below their reorder level"),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ product: products, onHand })
      .from(products)
      .where(and(isNull(products.archivedAt), input.search ? matches(input.search) : undefined, input.lowStockOnly ? STOCK_FILTERS.low : undefined))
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

type ProductRow = { product: typeof products.$inferSelect; category: string | null; onHand: number; value: number; imageId: string | null };

function describe(ctx: TxCtx, { product, category, onHand: quantity, value, imageId }: ProductRow) {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    categoryId: product.categoryId,
    category,
    unit: product.unit,
    active: product.archivedAt === null,
    price: cash(ctx, product.salePriceMinor),
    onHand: formatQuantity(quantity),
    reorderLevel: formatQuantity(product.reorderLevelMilli),
    lowStock: quantity <= product.reorderLevelMilli,
    imageId,
    // What goods cost is between the owner and the managers.
    ...(can(ctx, "see_finances") && { cost: cash(ctx, product.costPriceMinor), value: cash(ctx, value) }),
  };
}

const rowFields = { product: products, category: productCategories.name, onHand, value: stockValue, imageId: latestImage };

const SORTS = {
  name: asc(products.name),
  price: desc(products.salePriceMinor),
  stock: asc(onHand),
  value: desc(stockValue),
  newest: desc(products.createdAt),
  popular: sql`(select count(*) from stock_movements m where m.business_id = products.business_id and m.product_id = products.id and m.kind = 'sale' and m.occurred_on > current_date - 60) desc`,
} satisfies Record<string, SQL>;

export const productCatalogue = defineQuery({
  name: "product_catalogue",
  description: "The product catalogue page: search, filters, sorting and pages.",
  input: z.object({
    search: searchInput.optional(),
    category: z.union([idInput, z.literal("none")]).optional(),
    stock: z.enum(["low", "out", "in"]).optional(),
    status: z.enum(["active", "inactive", "all"]).default("active"),
    sort: z.enum(["name", "price", "stock", "value", "newest", "popular"]).default("name"),
    page: pageInput,
    pageSize: pageSizeInput,
  }),
  minRole: "staff",
  copilot: false,
  async run(ctx, input) {
    const where = and(
      input.search ? matches(input.search) : undefined,
      input.category === "none" ? isNull(products.categoryId) : input.category ? eq(products.categoryId, input.category) : undefined,
      input.stock ? STOCK_FILTERS[input.stock] : undefined,
      input.status === "all" ? undefined : input.status === "active" ? isNull(products.archivedAt) : isNotNull(products.archivedAt),
    );
    const [{ total }] = (await ctx.tx.select({ total: count() }).from(products).where(where)) as [{ total: number }];
    const rows = await ctx.tx
      .select(rowFields)
      .from(products)
      .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
      .where(where)
      .orderBy(SORTS[input.sort], asc(products.name), asc(products.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { rows: rows.map((row) => describe(ctx, row)), total, page: input.page, pageSize: input.pageSize };
  },
});

/** The figures at the top of the stock pages. Value is for managers and owners. */
export const stockOverview = defineQuery({
  name: "stock_overview",
  description: "How many products there are, how many are low or out of stock, and what the stock on the shelf is worth at cost.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    const active = sql`${products.archivedAt} is null`;
    const [row] = await ctx.tx
      .select({
        products: sql`count(*) filter (where ${active})`.mapWith(Number),
        inactive: sql`count(*) filter (where not ${active})`.mapWith(Number),
        low: sql`count(*) filter (where ${active} and ${STOCK_FILTERS.low} and not ${STOCK_FILTERS.out})`.mapWith(Number),
        out: sql`count(*) filter (where ${active} and ${STOCK_FILTERS.out})`.mapWith(Number),
        value: sum(stockValue),
        atPrice: sum(sql`round(greatest(${onHand}, 0)::numeric * ${products.salePriceMinor} / 1000)`),
      })
      .from(products);
    const { value, atPrice, ...counts } = row!;
    return { ...counts, ...(can(ctx, "see_finances") && { valueAtCost: cash(ctx, value), valueAtPrice: cash(ctx, atPrice) }) };
  },
});

export const getProduct = defineQuery({
  name: "get_product",
  description: "One product in full: prices, stock, category and how much of it sold in the last 30 days.",
  input: z.object({ productId: idInput }),
  minRole: "staff",
  async run(ctx, input) {
    const [row] = await ctx.tx.select(rowFields).from(products).leftJoin(productCategories, eq(productCategories.id, products.categoryId)).where(eq(products.id, input.productId));
    if (!row) throw new AppError("not_found", "Product not found");
    const now = today(ctx.business.timezone);
    const since = new Date(Date.parse(now) - 29 * 86_400_000).toISOString().slice(0, 10);
    const [sold] = await ctx.tx
      .select({ total: sum(sql`-${stockMovements.deltaMilli}`) })
      .from(stockMovements)
      .where(and(eq(stockMovements.productId, input.productId), sql`${stockMovements.kind} in ('sale', 'sale_void', 'return', 'return_void')`, gte(stockMovements.occurredOn, since)));
    return {
      ...describe(ctx, row),
      description: row.product.description,
      createdAt: row.product.createdAt,
      updatedAt: row.product.updatedAt,
      soldLast30Days: formatQuantity(Math.max(sold!.total, 0)),
    };
  },
});

const movementKindInput = z.enum(movementKindEnum.enumValues);

export const listStockMovements = defineQuery({
  name: "list_stock_movements",
  description: "The stock ledger, newest first: every change to stock with its reason, who made it and the balance after it.",
  input: z.object({
    productId: idInput.optional(),
    kind: movementKindInput.optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
    page: pageInput,
    pageSize: pageSizeInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const where = and(
      input.productId ? eq(stockMovements.productId, input.productId) : undefined,
      input.kind ? eq(stockMovements.kind, input.kind) : undefined,
      input.from ? gte(stockMovements.occurredOn, input.from) : undefined,
      input.to ? lte(stockMovements.occurredOn, input.to) : undefined,
    );
    const [{ total }] = (await ctx.tx.select({ total: count() }).from(stockMovements).where(where)) as [{ total: number }];
    // Movements made together share a timestamp, so the id settles their order in both places.
    const balance = sql`(select sum(b.delta_milli) from stock_movements b where b.business_id = ${stockMovements.businessId} and b.product_id = ${stockMovements.productId} and (b.created_at, b.id) <= (${stockMovements.createdAt}, ${stockMovements.id}))`.mapWith(safeInteger);
    const rows = await ctx.tx
      .select({
        movement: stockMovements,
        balance,
        product: products.name,
        unit: products.unit,
        sale: sales.number,
        purchase: purchases.number,
        returned: saleReturns.number,
        by: users.name,
        email: users.email,
        reversed: sql<boolean>`exists (select 1 from stock_movements r where r.business_id = ${stockMovements.businessId} and r.reverses_id = ${stockMovements.id})`,
      })
      .from(stockMovements)
      .innerJoin(products, eq(products.id, stockMovements.productId))
      .leftJoin(sales, eq(sales.id, stockMovements.saleId))
      .leftJoin(purchases, eq(purchases.id, stockMovements.purchaseId))
      .leftJoin(saleReturns, eq(saleReturns.id, stockMovements.returnId))
      .leftJoin(users, eq(users.id, stockMovements.createdBy))
      .where(where)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return {
      rows: rows.map(({ movement, ...row }) => ({
        id: movement.id,
        date: movement.occurredOn,
        at: movement.createdAt,
        kind: movement.kind,
        productId: movement.productId,
        product: row.product,
        unit: row.unit,
        change: `${movement.deltaMilli > 0 ? "+" : ""}${formatQuantity(movement.deltaMilli)}`,
        after: formatQuantity(row.balance),
        reason: movement.reason,
        reference: row.returned ? `Return ${row.returned}` : row.sale ? `Sale ${row.sale}` : row.purchase ? `Delivery ${row.purchase}` : null,
        saleId: movement.saleId,
        purchaseId: movement.purchaseId,
        by: row.by ?? row.email,
        reversible: movement.kind === "damage" && !row.reversed,
        ...(can(ctx, "see_finances") && { value: cash(ctx, movementValue(movement)) }),
      })),
      total,
      page: input.page,
      pageSize: input.pageSize,
    };
  },
});

function movementValue({ deltaMilli, unitCostMinor }: { deltaMilli: number; unitCostMinor: number }) {
  const size = lineTotal(Math.abs(deltaMilli), unitCostMinor);
  return deltaMilli < 0 ? -size : size;
}

/** Codes are unique within a business. Checked first so that the message can name the product that has it. */
async function requireFreeCodes(ctx: TxCtx, codes: { sku?: string | null; barcode?: string | null }, exceptId?: string) {
  for (const [column, label, value] of [[products.sku, "code", codes.sku], [products.barcode, "barcode", codes.barcode]] as const) {
    if (!value) continue;
    const [taken] = await ctx.tx.select({ id: products.id, name: products.name }).from(products).where(eq(column, value));
    if (taken && taken.id !== exceptId) throw new AppError("conflict", `The ${label} ${value} is already used by ${taken.name}`);
  }
}

async function requireCategory(ctx: TxCtx, id: string) {
  const [category] = await ctx.tx.select().from(productCategories).where(eq(productCategories.id, id));
  if (!category) throw new AppError("not_found", "Category not found");
  return category;
}

const codeInput = z.string().trim().max(60);

export const createProduct = defineCommand({
  name: "create_product",
  description: "Add a product to the catalogue, optionally with the stock already on the shelf.",
  input: z.object({
    name: nameInput,
    sku: codeInput.optional().describe("The shop's own unique code"),
    barcode: codeInput.optional(),
    categoryId: idInput.optional().describe("From list_product_categories"),
    description: z.string().trim().max(1000).optional(),
    unit: z.string().trim().min(1).max(20).default("unit").describe("How it is counted: unit, kg, bag, litre"),
    salePrice: amountInput,
    costPrice: amountInput,
    openingStock: stockInput.default("0"),
    reorderLevel: stockInput.default("0").describe("Warn when stock falls to this level"),
  }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const { currency } = ctx.business;
    const price = cash(ctx, parseAmount(input.salePrice, currency)).display;
    const cost = cash(ctx, parseAmount(input.costPrice, currency)).display;
    await requireFreeCodes(ctx, input);
    return {
      input,
      summary: `Add product ${input.name}: sells at ${price}, costs ${cost}, opening stock ${input.openingStock} ${input.unit}`,
      sensitive: null,
    };
  },
  async run(ctx, input) {
    const { id: businessId, currency } = ctx.business;
    await requireFreeCodes(ctx, input);
    if (input.categoryId) await requireCategory(ctx, input.categoryId);
    const [product] = await ctx.tx
      .insert(products)
      .values({
        businessId,
        name: input.name,
        sku: input.sku || null,
        barcode: input.barcode || null,
        categoryId: input.categoryId,
        description: input.description || null,
        unit: input.unit,
        salePriceMinor: parseAmount(input.salePrice, currency),
        costPriceMinor: parseAmount(input.costPrice, currency),
        reorderLevelMilli: parseQuantity(input.reorderLevel),
      })
      .returning({ id: products.id });
    const productId = product!.id;
    const opening = parseQuantity(input.openingStock);
    if (opening > 0) await moveStock(ctx, [{ productId, kind: "opening", deltaMilli: opening }], { occurredOn: today(ctx.business.timezone), reason: "Opening stock" });
    return {
      result: { productId },
      audit: { action: "product.created", entityType: "product", entityId: productId, details: input },
    };
  },
});

export const updateProduct = defineCommand({
  name: "update_product",
  description:
    "Change a product's details or prices. Send only what changes; an empty text clears it. Past sales keep the price and cost they had. For quantities use receive_stock, record_stock_loss or adjust_stock.",
  input: z.object({
    productId: idInput,
    name: nameInput.optional(),
    sku: codeInput.optional(),
    barcode: codeInput.optional(),
    categoryId: idInput.nullable().optional(),
    description: z.string().trim().max(1000).optional(),
    unit: z.string().trim().min(1).max(20).optional(),
    salePrice: amountInput.optional(),
    costPrice: amountInput.optional().describe("Corrects the average cost, which revalues the stock on the shelf"),
    reorderLevel: stockInput.optional(),
  }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { inactive: true });
    const changed = await productChanges(ctx, product, input);
    const price = (minor: unknown) => cash(ctx, minor as number).display;
    const list = Object.entries(changed.after).map(([field, value]) => {
      if (field === "salePriceMinor") return `price ${price(product.salePriceMinor)} to ${price(value)}`;
      if (field === "costPriceMinor") return `cost ${price(product.costPriceMinor)} to ${price(value)}`;
      if (field === "reorderLevelMilli") return `reorder at ${formatQuantity(value as number)}`;
      return field === "categoryId" ? "category" : field;
    });
    return {
      input,
      summary: `Change ${product.name}: ${list.join(", ")}`,
      sensitive: "costPriceMinor" in changed.after ? "Changing a cost revalues stock, which needs the owner's approval" : null,
    };
  },
  async run(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { lock: true, inactive: true });
    const { before, after } = await productChanges(ctx, product, input);
    await ctx.tx.update(products).set({ ...after, updatedAt: new Date() }).where(eq(products.id, product.id));
    return { result: { productId: product.id }, audit: { action: "product.changed", entityType: "product", entityId: product.id, details: { before, after } } };
  },
});

async function productChanges(ctx: TxCtx, product: typeof products.$inferSelect, input: Record<string, any>) {
  const { currency } = ctx.business;
  const wanted = {
    name: input.name,
    sku: input.sku === "" ? null : input.sku,
    barcode: input.barcode === "" ? null : input.barcode,
    categoryId: input.categoryId,
    description: input.description === "" ? null : input.description,
    unit: input.unit,
    salePriceMinor: input.salePrice === undefined ? undefined : parseAmount(input.salePrice, currency),
    costPriceMinor: input.costPrice === undefined ? undefined : parseAmount(input.costPrice, currency),
    reorderLevelMilli: input.reorderLevel === undefined ? undefined : parseQuantity(input.reorderLevel),
  } satisfies Partial<typeof products.$inferInsert>;
  const fields = (Object.keys(wanted) as (keyof typeof wanted)[]).filter((field) => wanted[field] !== undefined && wanted[field] !== product[field]);
  if (!fields.length) throw new AppError("conflict", "Nothing would change");
  await requireFreeCodes(ctx, wanted, product.id);
  if (wanted.categoryId) await requireCategory(ctx, wanted.categoryId);
  return {
    before: Object.fromEntries(fields.map((field) => [field, product[field]])),
    after: Object.fromEntries(fields.map((field) => [field, wanted[field]])) as Partial<typeof products.$inferInsert>,
  };
}

export const updateProducts = defineCommand({
  name: "update_products",
  description: "Change several products at once: make them active or inactive, or move them to a category. An inactive product keeps its history and stock but can't be sold.",
  input: z
    .object({ productIds: z.array(idInput).min(1).max(200), active: z.boolean().optional(), categoryId: idInput.nullable().optional() }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const found = [...(await loadProducts(ctx, input.productIds, { inactive: true })).values()];
    const parts = [];
    if (input.active !== undefined) parts.push(input.active ? "make active" : "make inactive");
    if (input.categoryId !== undefined) parts.push(input.categoryId ? `move to ${(await requireCategory(ctx, input.categoryId)).name}` : "remove from their category");
    if (!parts.length) throw new AppError("invalid", "Choose what to change");
    const names = found.slice(0, 3).map((product) => product.name).join(", ");
    return { input, summary: `${found.length} ${found.length === 1 ? "product" : "products"} (${names}${found.length > 3 ? " and others" : ""}): ${parts.join("; ")}`, sensitive: null };
  },
  async run(ctx, input) {
    const found = await loadProducts(ctx, input.productIds, { lock: true, inactive: true });
    if (input.categoryId) await requireCategory(ctx, input.categoryId);
    for (const product of found.values()) {
      await ctx.tx
        .update(products)
        .set({
          ...(input.categoryId !== undefined && { categoryId: input.categoryId }),
          ...(input.active !== undefined && { archivedAt: input.active ? null : (product.archivedAt ?? new Date()) }),
          updatedAt: new Date(),
        })
        .where(eq(products.id, product.id));
    }
    const ids = [...found.keys()];
    return {
      result: { changed: ids.length },
      audit: { action: "products.changed", entityType: "product", entityId: ids[0]!, details: { productIds: ids, active: input.active ?? null, categoryId: input.categoryId ?? null } },
    };
  },
});

export const listProductCategories = defineQuery({
  name: "list_product_categories",
  description: "Product categories with how many products each holds.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    return ctx.tx
      .select({ id: productCategories.id, name: productCategories.name, products: count(products.id) })
      .from(productCategories)
      .leftJoin(products, and(eq(products.categoryId, productCategories.id), isNull(products.archivedAt)))
      .groupBy(productCategories.id)
      .orderBy(asc(productCategories.name));
  },
});

export const saveProductCategory = defineCommand({
  name: "save_product_category",
  description: "Add a product category, or rename one.",
  input: z.object({ categoryId: idInput.optional().describe("Leave out to add a new one"), name: z.string().trim().min(1).max(60) }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const old = input.categoryId ? await requireCategory(ctx, input.categoryId) : null;
    return { input, summary: old ? `Rename category ${old.name} to ${input.name}` : `Add category ${input.name}`, sensitive: null };
  },
  async run(ctx, input) {
    const [taken] = await ctx.tx.select().from(productCategories).where(sql`lower(${productCategories.name}) = lower(${input.name})`);
    if (taken && taken.id !== input.categoryId) throw new AppError("conflict", `There is already a category called ${input.name}`);
    const [row] = input.categoryId
      ? await ctx.tx.update(productCategories).set({ name: input.name }).where(eq(productCategories.id, input.categoryId)).returning()
      : await ctx.tx.insert(productCategories).values({ businessId: ctx.business.id, name: input.name }).returning();
    if (!row) throw new AppError("not_found", "Category not found");
    return { result: { categoryId: row.id }, audit: { action: input.categoryId ? "category.renamed" : "category.created", entityType: "product_category", entityId: row.id, details: { name: row.name } } };
  },
});

export const adjustStock = defineCommand({
  name: "adjust_stock",
  description:
    "Correct stock after a physical count. Pass the quantity actually counted; the difference is calculated. Not for sales, deliveries, or goods known to be damaged or lost.",
  input: z.object({
    productId: idInput,
    countedQuantity: stockInput.describe("Quantity physically counted, as a plain decimal string"),
    reason: reasonInput.describe("Why the count differs, e.g. miscounted"),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const product = await loadProduct(ctx, input.productId);
    const current = (await stockOnHand(ctx, [product.id])).get(product.id) ?? 0;
    return {
      input,
      summary: `Set ${product.name} stock to ${input.countedQuantity} ${product.unit} (records show ${formatQuantity(current)}): ${input.reason}`,
      sensitive: "Stock corrections need the owner's approval",
    };
  },
  async run(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { lock: true });
    const before = (await stockOnHand(ctx, [product.id])).get(product.id) ?? 0;
    const after = parseQuantity(input.countedQuantity);
    if (before === after) throw new AppError("conflict", "Stock already matches that count");
    await moveStock(ctx, [{ productId: product.id, kind: "adjustment", deltaMilli: after - before }], {
      occurredOn: today(ctx.business.timezone),
      reason: input.reason,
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

export const recordStockLoss = defineCommand({
  name: "record_stock_loss",
  description: "Take damaged, expired, stolen or lost goods out of stock. Their cost counts against the period's surplus.",
  input: z.object({
    productId: idInput,
    quantity: quantityInput,
    reason: reasonInput.describe("What happened, e.g. Expired, Torn bag, Stolen"),
    occurredOn: dateInput.optional().describe("Defaults to today"),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { inactive: true });
    const quantityMilli = parseQuantity(input.quantity);
    const short = findShortages(new Map([[product.id, product]]), await stockOnHand(ctx, [product.id]), [{ productId: product.id, deltaMilli: -quantityMilli }]);
    if (short.length) throw shortageError(short);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    return {
      input: { ...input, occurredOn },
      summary: `Write off ${formatQuantity(quantityMilli)} ${product.unit} ${product.name}, worth ${cash(ctx, lineTotal(quantityMilli, product.costPriceMinor)).display} at cost, on ${occurredOn}: ${input.reason}`,
      sensitive: "Writing off stock needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const quantityMilli = parseQuantity(input.quantity);
    const { movementIds } = await moveStock(ctx, [{ productId: input.productId, kind: "damage", deltaMilli: -quantityMilli }], {
      occurredOn: resolveDate(ctx, input.occurredOn),
      reason: input.reason,
    });
    return {
      result: { movementId: movementIds[0] },
      audit: { action: "stock.lost", entityType: "product", entityId: input.productId, details: { movementId: movementIds[0], quantity: formatQuantity(quantityMilli), reason: input.reason } },
    };
  },
});

export const reverseStockLoss = defineCommand({
  name: "reverse_stock_loss",
  description: "Put back goods written off by mistake. Find the movement with list_stock_movements.",
  input: z.object({ movementId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const { movement, product } = await loadLoss(ctx, input.movementId);
    return {
      input,
      summary: `Put back ${formatQuantity(-movement.deltaMilli)} ${product.unit} ${product.name} written off on ${movement.occurredOn}: ${input.reason}`,
      sensitive: "Stock corrections need the owner's approval",
    };
  },
  async run(ctx, input) {
    const { movement, product } = await loadLoss(ctx, input.movementId, true);
    await moveStock(ctx, [{ productId: product.id, kind: "correction", deltaMilli: -movement.deltaMilli, unitCostMinor: movement.unitCostMinor, reversesId: movement.id }], {
      occurredOn: today(ctx.business.timezone),
      reason: input.reason,
    });
    return {
      result: { productId: product.id },
      audit: { action: "stock.loss_reversed", entityType: "product", entityId: product.id, details: { movementId: movement.id, quantity: formatQuantity(-movement.deltaMilli), reason: input.reason } },
    };
  },
});

async function loadLoss(ctx: TxCtx, id: string, lock = false) {
  const [movement] = await ctx.tx.select().from(stockMovements).where(and(eq(stockMovements.id, id), eq(stockMovements.kind, "damage")));
  if (!movement) throw new AppError("not_found", "That write-off was not found");
  // The lock on the product makes two people reversing the same loss take turns; the unique key is the last word.
  const product = await loadProduct(ctx, movement.productId, { lock, inactive: true });
  const [undone] = await ctx.tx.select({ id: stockMovements.id }).from(stockMovements).where(eq(stockMovements.reversesId, id));
  if (undone) throw new AppError("conflict", "These goods were already put back");
  return { movement, product };
}

const MAX_IMAGE_BYTES = 300_000;

/** The picture's real type, read from its first bytes. What the browser claims is not trusted. */
function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export const setProductImage = defineCommand({
  name: "set_product_image",
  description: "Give a product a picture, or remove it.",
  input: z.object({ productId: idInput, image: z.base64().max(Math.ceil(MAX_IMAGE_BYTES / 3) * 4, "Choose a smaller picture").nullable() }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { inactive: true });
    return { input, summary: `${input.image ? "Set" : "Remove"} the picture of ${product.name}`, sensitive: null };
  },
  async run(ctx, input) {
    const product = await loadProduct(ctx, input.productId, { lock: true, inactive: true });
    await ctx.tx.delete(productImages).where(eq(productImages.productId, product.id));
    if (input.image) {
      const bytes = Buffer.from(input.image, "base64");
      const mimeType = imageType(bytes);
      if (!mimeType) throw new AppError("invalid", "Use a JPEG, PNG or WebP picture");
      await ctx.tx.insert(productImages).values({ businessId: ctx.business.id, productId: product.id, mimeType, bytes });
    }
    return { result: { productId: product.id }, audit: { action: input.image ? "product.image_set" : "product.image_removed", entityType: "product", entityId: product.id, details: {} } };
  },
});

/** Not registered: pictures are bytes, served by /api/products/images/[id]. Row-level security still limits it to the business. */
export async function readProductImage(ctx: TxCtx, id: string) {
  const [image] = await ctx.tx.select({ mimeType: productImages.mimeType, bytes: productImages.bytes }).from(productImages).where(eq(productImages.id, id));
  return image ?? null;
}
