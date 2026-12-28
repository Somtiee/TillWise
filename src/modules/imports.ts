/**
 * Bringing spreadsheets into the records. The cells are copied into a draft, checked as often as needed, and saved in one
 * transaction: either every row that was shown as ready is in, or none is. src/imports/check.ts holds the rules.
 */
import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditEvents, counters, customers, documents, expenseCategories, expenses, importRows, imports, paymentAllocations, payments, productCategories, products, saleItems, sales, suppliers, users,
} from "@/db/schema";
import { today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { type AuditEntry, defineCommand, defineQuery, type Json } from "@/core/operations";
import { checkImport, type Known, type Plan } from "@/imports/check";
import { guessDateOrder, guessSettings, IMPORTS, MAX_IMPORT_ROWS } from "@/imports/fields";
import { IMPORT_KINDS, type ImportSettings, type ImportSheet } from "@/imports/types";
import { loadDocument } from "./documents";
import { settle } from "./settlement";
import { idInput, pageInput, pageSizeInput } from "./shared";
import { moveStock } from "./stock";

type Draft = typeof imports.$inferSelect;
const kindInput = z.enum(IMPORT_KINDS);
const rowInput = z.number().int().min(1).max(100_000);

async function loadImport(ctx: TxCtx, id: string, lock = false): Promise<Draft> {
  const found = ctx.tx.select().from(imports).where(eq(imports.id, id));
  const [draft] = await (lock ? found.for("update") : found);
  if (!draft) throw new AppError("not_found", "Import not found");
  return draft;
}

async function loadOpen(ctx: TxCtx, id: string, lock = false) {
  const draft = await loadImport(ctx, id, lock);
  if (draft.status !== "draft") throw new AppError("conflict", draft.status === "imported" ? "This was already imported" : "This import was discarded");
  return draft;
}

/** Changes whenever the settings do. An approval is for one exact version, so it can't save something nobody saw. */
const versionOf = ({ id, settings }: Pick<Draft, "id" | "settings">) =>
  createHash("sha256").update(JSON.stringify([id, settings.sheet, settings.headerRow, Object.entries(settings.mapping).sort(), settings.dateOrder, settings.onDuplicate, settings.corrections, settings.excluded, settings.allowed])).digest("hex").slice(0, 32);

async function known(ctx: TxCtx, kind: Draft["kind"]): Promise<Known> {
  const { tx } = ctx;
  const needs = (...kinds: string[]) => kinds.includes(kind);
  const party = <T extends typeof customers | typeof suppliers>(table: T) =>
    tx.select({ id: table.id, name: table.name, phone: table.phone, email: table.email }).from(table as typeof customers).where(isNull(table.archivedAt));
  // Rows brought in before count only while the record they became still stands.
  const before = needs("sales", "expenses")
    ? await tx
        .select({ fingerprint: importRows.fingerprint })
        .from(importRows)
        .where(
          and(
            eq(importRows.kind, kind),
            eq(importRows.outcome, "created"),
            kind === "sales"
              ? sql`exists (select 1 from ${sales} where ${sales.businessId} = ${importRows.businessId} and ${sales.id} = ${importRows.recordId} and ${sales.status} = 'posted')`
              : sql`exists (select 1 from ${expenses} where ${expenses.businessId} = ${importRows.businessId} and ${expenses.id} = ${importRows.recordId} and ${expenses.status} = 'posted')`,
          ),
        )
    : [];
  return {
    currency: ctx.business.currency,
    today: today(ctx.business.timezone),
    products: needs("products", "opening_stock", "sales")
      ? await tx
          .select({
            id: products.id, name: products.name, sku: products.sku, barcode: products.barcode, costPriceMinor: products.costPriceMinor,
            active: sql<boolean>`${products.archivedAt} is null`,
            // Names are written out: Drizzle drops the table from a column in a select list, which would compare a row with itself.
            hasHistory: sql<boolean>`exists (select 1 from stock_movements m where m.business_id = products.business_id and m.product_id = products.id)`,
          })
          .from(products)
      : [],
    customers: needs("customers", "sales") ? await party(customers) : [],
    suppliers: needs("suppliers", "expenses") ? await party(suppliers) : [],
    expenseCategories: needs("expenses") ? await tx.select({ slug: expenseCategories.slug, name: expenseCategories.name }).from(expenseCategories).where(isNull(expenseCategories.archivedAt)) : [],
    imported: new Set(before.map((row) => row.fingerprint!)),
    sales: needs("sales") ? await tx.select({ number: sales.number, reference: sales.reference, occurredOn: sales.occurredOn, totalMinor: sales.totalMinor, customerId: sales.customerId }).from(sales).where(eq(sales.status, "posted")) : [],
    expenses: needs("expenses") ? await tx.select({ occurredOn: expenses.occurredOn, amountMinor: expenses.amountMinor, description: expenses.description }).from(expenses).where(eq(expenses.status, "posted")) : [],
  };
}

const kindOf = (draft: Draft) => draft.kind as (typeof IMPORT_KINDS)[number];
const check = async (ctx: TxCtx, draft: Draft) => checkImport(kindOf(draft), draft.sheets[draft.settings.sheet]!, draft.settings, await known(ctx, draft.kind));

export const createImport = defineCommand({
  name: "create_import",
  description: "Start an import from a spreadsheet that was read.",
  input: z.object({ documentId: idInput, kind: kindInput, sheets: z.custom<ImportSheet[]>((value) => Array.isArray(value) && value.length > 0) }),
  minRole: "manager",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(ctx, input) {
    const document = await loadDocument(ctx, input.documentId);
    return { input, summary: `Start importing ${document.title}`, sensitive: null };
  },
  async run(ctx, { documentId, kind, sheets }) {
    await loadDocument(ctx, documentId);
    const settings = guessSettings(kind, sheets, ctx.business.country);
    const [draft] = await ctx.tx.insert(imports).values({ businessId: ctx.business.id, documentId, kind, sheets, settings, createdBy: ctx.userId }).returning({ id: imports.id });
    return { result: { importId: draft!.id }, audit: { action: "import.started", entityType: "import", entityId: draft!.id, details: { documentId, kind } } };
  },
});

export const updateImport = defineCommand({
  name: "update_import",
  description: "Change how a spreadsheet is read, or correct, leave out or allow some of its rows. Nothing is saved to the records.",
  input: z.object({
    importId: idInput,
    sheet: z.number().int().min(0).max(100).optional(),
    headerRow: z.number().int().min(0).max(100).optional(),
    mapping: z.record(z.string(), z.number().int().min(0).max(200)).optional(),
    dateOrder: z.enum(["dmy", "mdy"]).optional(),
    onDuplicate: z.enum(["skip", "update"]).optional(),
    correct: z.object({ row: rowInput, values: z.record(z.string(), z.string().max(1000)) }).optional(),
    exclude: z.array(rowInput).max(MAX_IMPORT_ROWS).optional(),
    include: z.array(rowInput).max(MAX_IMPORT_ROWS).optional(),
    allow: z.array(rowInput).max(MAX_IMPORT_ROWS).optional(),
    disallow: z.array(rowInput).max(MAX_IMPORT_ROWS).optional(),
  }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    await loadOpen(ctx, input.importId);
    return { input, summary: "Change an import", sensitive: null };
  },
  async run(ctx, input) {
    const draft = await loadOpen(ctx, input.importId, true);
    const kind = kindOf(draft);
    let settings: ImportSettings = { ...draft.settings };
    if (input.sheet !== undefined && input.sheet !== settings.sheet) {
      if (!draft.sheets[input.sheet]) throw new AppError("invalid", "There is no such sheet");
      // Row numbers mean something else on another sheet, so nothing said about them carries over.
      settings = { ...guessSettings(kind, draft.sheets, ctx.business.country, input.sheet), onDuplicate: settings.onDuplicate };
    }
    const sheet = draft.sheets[settings.sheet]!;
    if (input.headerRow !== undefined) {
      if (!sheet.rows[input.headerRow]) throw new AppError("invalid", "There is no such row");
      settings.headerRow = input.headerRow;
    }
    const fields = new Set(IMPORTS[kind].fields.map((field) => field.key));
    if (input.mapping) {
      const columns = Object.entries(input.mapping);
      if (columns.some(([field, column]) => !fields.has(field) || column >= (sheet.rows[0]?.length ?? 0))) throw new AppError("invalid", "There is no such column");
      if (input.mapping.date !== settings.mapping.date && !input.dateOrder) settings.dateOrder = guessDateOrder(sheet, { headerRow: settings.headerRow, mapping: input.mapping }, ctx.business.country);
      settings.mapping = input.mapping;
    }
    if (input.dateOrder) settings.dateOrder = input.dateOrder;
    if (input.onDuplicate) settings.onDuplicate = input.onDuplicate;
    if (input.correct) {
      const { row, values } = input.correct;
      if (!sheet.rows[row - 1] || Object.keys(values).some((field) => !fields.has(field))) throw new AppError("invalid", "There is no such row or field");
      settings.corrections = { ...settings.corrections, [row]: { ...settings.corrections[row], ...values } };
    }
    const change = (list: number[], add: number[] = [], remove: number[] = []) => [...new Set([...list, ...add])].filter((row) => !remove.includes(row)).sort((a, b) => a - b);
    settings.excluded = change(settings.excluded, input.exclude, input.include);
    settings.allowed = change(settings.allowed, input.allow, input.disallow);
    await ctx.tx.update(imports).set({ settings, updatedAt: new Date() }).where(eq(imports.id, draft.id));
    const { importId: _, ...details } = input;
    return { result: { importId: draft.id, version: versionOf({ id: draft.id, settings }) }, audit: { action: "import.changed", entityType: "import", entityId: draft.id, details } };
  },
});

export const getImport = defineQuery({
  name: "get_import",
  description: "One import: its columns, and every row with what is wrong with it.",
  input: z.object({ importId: idInput, show: z.enum(["all", "ready", "update", "duplicate", "error", "excluded"]).default("all"), page: pageInput, pageSize: pageSizeInput }),
  minRole: "manager",
  copilot: false,
  async run(ctx, input) {
    const draft = await loadImport(ctx, input.importId);
    const [document] = await ctx.tx.select({ id: documents.id, title: documents.title, fileName: documents.fileName }).from(documents).where(eq(documents.id, draft.documentId));
    const kind = kindOf(draft);
    const { settings, sheets } = draft;
    const sheet = sheets[settings.sheet]!;
    const columns = (sheet.rows[settings.headerRow] ?? []).map((heading, index) => ({
      index,
      heading: heading || `Column ${index + 1}`,
      samples: sheet.rows.slice(settings.headerRow + 1).map((row) => row[index] ?? "").filter(Boolean).slice(0, 3),
    }));
    const base = {
      id: draft.id, kind, status: draft.status, document: document!, settings, columns,
      sheets: sheets.map(({ name, rows }, index) => ({ index, name, rows: rows.length })),
      firstRows: sheet.rows.slice(0, 8).map((row) => row.slice(0, 8)),
      summary: draft.summary, importedAt: draft.importedAt,
    };
    const paged = <T>(rows: T[]) => ({ rows: rows.slice((input.page - 1) * input.pageSize, input.page * input.pageSize), total: rows.length, page: input.page, pageSize: input.pageSize });
    if (draft.status === "imported") {
      const kept = await ctx.tx.select().from(importRows).where(eq(importRows.importId, draft.id)).orderBy(asc(importRows.rowNumber));
      const status = { created: "ready", updated: "update", duplicate: "duplicate", excluded: "excluded" } as const;
      const rows = kept.map((row) => ({ number: row.rowNumber, values: {} as Record<string, string>, status: status[row.outcome as keyof typeof status], problems: row.note ? [{ field: null, text: row.note }] : [] }));
      return { ...base, version: null, counts: null, missing: [], records: 0, ...paged(rows.filter((row) => input.show === "all" || row.status === input.show)) };
    }
    const checked = await check(ctx, draft);
    return {
      ...base, version: versionOf(draft), counts: checked.counts, missing: checked.missing, records: checked.records,
      ...paged(checked.rows.filter((row) => input.show === "all" || row.status === input.show).map(({ plan: _, fingerprint: __, ...row }) => row)),
    };
  },
});

export const listImports = defineQuery({
  name: "list_imports",
  description: "Spreadsheets brought into the records, or waiting to be, newest first.",
  input: z.object({ documentId: idInput.optional(), limit: z.number().int().min(1).max(50).default(10) }),
  minRole: "manager",
  copilot: false,
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ id: imports.id, kind: imports.kind, status: imports.status, summary: imports.summary, at: imports.updatedAt, title: documents.title, documentId: documents.id, by: users.name, email: users.email })
      .from(imports)
      .innerJoin(documents, eq(documents.id, imports.documentId))
      .leftJoin(users, eq(users.id, imports.createdBy))
      .where(input.documentId ? eq(imports.documentId, input.documentId) : undefined)
      .orderBy(desc(imports.updatedAt))
      .limit(input.limit);
    return rows.map(({ by, email, ...row }) => ({ ...row, by: by ?? email }));
  },
});

export const discardImport = defineCommand({
  name: "discard_import",
  description: "Give up on an import that was not saved.",
  input: z.object({ importId: idInput }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    await loadOpen(ctx, input.importId);
    return { input, summary: "Discard an import", sensitive: null };
  },
  async run(ctx, input) {
    const draft = await loadOpen(ctx, input.importId, true);
    await ctx.tx.update(imports).set({ status: "discarded", updatedAt: new Date() }).where(eq(imports.id, draft.id));
    return { result: { importId: draft.id }, audit: { action: "import.discarded", entityType: "import", entityId: draft.id, details: {} } };
  },
});

const amount = (records: number, kind: (typeof IMPORT_KINDS)[number]) => `${records} ${records === 1 ? IMPORTS[kind].one : IMPORTS[kind].many}`;

export const runImport = defineCommand({
  name: "run_import",
  description: "Save the rows of a checked import.",
  input: z.object({ importId: idInput, version: z.string().max(40) }),
  minRole: "manager",
  copilot: false,
  financial: true,
  async prepare(ctx, input) {
    const draft = await loadOpen(ctx, input.importId);
    const kind = kindOf(draft);
    if (versionOf(draft) !== input.version) throw new AppError("conflict", "This import has changed since you checked it. Look at it again");
    const { missing, records, counts } = await check(ctx, draft);
    if (missing.length) throw new AppError("invalid", `Choose a column for: ${missing.join(", ")}`);
    if (!records) throw new AppError("invalid", "There is nothing to import. Correct a row, or allow one that looks like a duplicate");
    const left = counts.error + counts.duplicate + counts.excluded;
    const [document] = await ctx.tx.select({ fileName: documents.fileName }).from(documents).where(eq(documents.id, draft.documentId));
    return {
      input,
      summary: `Import ${amount(records, kind)} from ${document!.fileName}${left ? `, leaving out ${left} ${left === 1 ? "row" : "rows"}` : ""}`,
      sensitive: kind === "customers" || kind === "suppliers" ? null : "Importing records that carry money or stock needs the owner's approval",
    };
  },
  async run(ctx, input) {
    // One import at a time for each business, so that two of the same file can't both find nothing there.
    await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`import:${ctx.business.id}`}, 0))`);
    const draft = await loadOpen(ctx, input.importId, true);
    if (versionOf(draft) !== input.version) throw new AppError("conflict", "This import has changed since it was checked. Look at it again");
    const kind = kindOf(draft);
    // Checked again here, because the records may have moved on since the preview.
    const { rows, missing, counts, records } = await check(ctx, draft);
    if (missing.length || !records) throw new AppError("conflict", "There is nothing left to import. Look at it again");
    const planned = rows.filter((row) => row.plan).map((row) => ({ number: row.number, plan: row.plan! }));
    const saved = await save(ctx, kind, planned);
    const plans = new Map(planned.map((row) => [row.number, row.plan]));
    await inChunks(rows, (some) =>
      ctx.tx.insert(importRows).values(
        some.map((row) => {
          const record = saved.get(row.group ?? row.number);
          const done = record && (row.status === "ready" || row.status === "update");
          return {
            businessId: ctx.business.id, importId: draft.id, rowNumber: row.number, kind,
            outcome: done ? (row.status === "update" ? "updated" : "created") : row.status === "duplicate" ? "duplicate" : "excluded",
            fingerprint: done ? row.fingerprint : null,
            recordType: done ? record.entityType : null,
            recordId: done ? record.entityId : null,
            note: row.problems.map((problem) => problem.text).join(". ") || null,
          };
        }),
      ),
    );
    await inChunks([...saved.values()], (some) =>
      ctx.tx.insert(auditEvents).values(some.map((entry) => ({ businessId: ctx.business.id, actor: ctx.via, userId: ctx.userId, ...entry, details: { ...entry.details, importId: draft.id } }))),
    );
    const updated = [...plans.values()].filter((plan) => plan.type === "product" && plan.productId).length;
    const summary = { created: saved.size - updated, updated, duplicates: counts.duplicate, errors: counts.error, excluded: counts.excluded, rows: rows.length };
    await ctx.tx.update(imports).set({ status: "imported", summary, importedAt: new Date(), importedBy: ctx.userId, updatedAt: new Date() }).where(eq(imports.id, draft.id));
    return { result: { importId: draft.id, ...summary }, audit: { action: "import.saved", entityType: "import", entityId: draft.id, details: { kind, documentId: draft.documentId, ...summary } } };
  },
});

async function inChunks<T>(rows: readonly T[], work: (some: T[]) => PromiseLike<unknown>, size = 400) {
  for (let at = 0; at < rows.length; at += size) await work(rows.slice(at, at + size));
}

type Planned<T extends Plan["type"]> = { number: number; plan: Extract<Plan, { type: T }> };
type Saved = Map<number, AuditEntry>;

/** Writes the plans, all of one kind. Answers with the record each row became. */
async function save(ctx: TxCtx, kind: Draft["kind"], rows: { number: number; plan: Plan }[]): Promise<Saved> {
  if (kind === "products") return saveProducts(ctx, rows as Planned<"product">[]);
  if (kind === "opening_stock") return saveStock(ctx, rows as Planned<"stock">[]);
  if (kind === "sales") return saveSales(ctx, rows as Planned<"sale">[]);
  if (kind === "expenses") return saveExpenses(ctx, rows as Planned<"expense">[]);
  return saveParties(ctx, rows as Planned<"party">[], kind === "customers");
}

async function saveProducts(ctx: TxCtx, rows: Planned<"product">[]): Promise<Saved> {
  const { tx } = ctx;
  const businessId = ctx.business.id;
  const saved: Saved = new Map();
  const wanted = new Map(rows.flatMap(({ plan }) => (plan.category ? [[plan.category.toLowerCase(), plan.category] as const] : [])));
  if (wanted.size) await tx.insert(productCategories).values([...wanted.values()].map((name) => ({ businessId, name }))).onConflictDoNothing();
  const categories = new Map((await tx.select().from(productCategories)).map((category) => [category.name.toLowerCase(), category.id]));
  const categoryOf = (plan: { category?: string }) => (plan.category ? categories.get(plan.category.toLowerCase()) : undefined);

  const added = rows.filter(({ plan }) => !plan.productId).map(({ number, plan }) => ({ number, plan, id: randomUUID() }));
  await inChunks(added, (some) =>
    tx.insert(products).values(
      some.map(({ id, plan }) => ({
        id, businessId, name: plan.name, sku: plan.sku ?? null, barcode: plan.barcode ?? null, categoryId: categoryOf(plan) ?? null, description: plan.description ?? null,
        unit: plan.unit ?? "unit", salePriceMinor: plan.salePriceMinor, costPriceMinor: plan.costPriceMinor, reorderLevelMilli: plan.reorderLevelMilli ?? 0,
      })),
    ),
  );
  const opening = added.filter(({ plan }) => plan.openingMilli > 0);
  await inChunks(opening, (some) =>
    moveStock(ctx, some.map(({ id, plan }) => ({ productId: id, kind: "opening" as const, deltaMilli: plan.openingMilli })), { occurredOn: today(ctx.business.timezone), reason: "Opening stock, imported" }),
  );
  for (const { number, plan, id } of added) saved.set(number, { action: "product.created", entityType: "product", entityId: id, details: { ...plan } });

  for (const { number, plan } of rows) {
    if (!plan.productId) continue;
    const [before] = await tx.select().from(products).where(eq(products.id, plan.productId)).for("update");
    // Only what the spreadsheet says something about changes. Stock never does.
    const after = {
      name: plan.name, salePriceMinor: plan.salePriceMinor, costPriceMinor: plan.costPriceMinor,
      ...(plan.sku && { sku: plan.sku }), ...(plan.barcode && { barcode: plan.barcode }), ...(plan.unit && { unit: plan.unit }), ...(plan.description && { description: plan.description }),
      ...(plan.category && { categoryId: categoryOf(plan) }), ...(plan.reorderLevelMilli !== undefined && { reorderLevelMilli: plan.reorderLevelMilli }),
    };
    await tx.update(products).set({ ...after, updatedAt: new Date() }).where(eq(products.id, plan.productId));
    saved.set(number, { action: "product.changed", entityType: "product", entityId: plan.productId, details: { before: Object.fromEntries(Object.keys(after).map((field) => [field, before![field as keyof typeof after]])), after } });
  }
  return saved;
}

async function saveStock(ctx: TxCtx, rows: Planned<"stock">[]): Promise<Saved> {
  await inChunks(rows, (some) =>
    moveStock(ctx, some.map(({ plan }) => ({ productId: plan.productId, kind: "opening" as const, deltaMilli: plan.quantityMilli, unitCostMinor: plan.unitCostMinor })), { occurredOn: today(ctx.business.timezone), reason: "Opening stock, imported" }),
  );
  return new Map(rows.map(({ number, plan }) => [number, { action: "stock.opened", entityType: "product", entityId: plan.productId, details: { ...plan } }]));
}

async function saveParties(ctx: TxCtx, rows: Planned<"party">[], areCustomers: boolean): Promise<Saved> {
  const entries = rows.map(({ number, plan: { type: _, ...fields } }) => ({ number, fields, id: randomUUID() }));
  await inChunks(entries, (some) => {
    const values = some.map(({ id, fields }) => ({ id, businessId: ctx.business.id, ...fields }));
    return areCustomers ? ctx.tx.insert(customers).values(values) : ctx.tx.insert(suppliers).values(values);
  });
  const entityType = areCustomers ? "customer" : "supplier";
  return new Map(entries.map(({ number, fields, id }) => [number, { action: `${entityType}.created`, entityType, entityId: id, details: fields as Json }]));
}

async function saveExpenses(ctx: TxCtx, rows: Planned<"expense">[]): Promise<Saved> {
  const entries = rows.map(({ number, plan: { type: _, ...fields } }) => ({ number, fields, id: randomUUID() }));
  await inChunks(entries, (some) => ctx.tx.insert(expenses).values(some.map(({ id, fields }) => ({ id, businessId: ctx.business.id, ...fields, imported: true, accountId: null, createdBy: ctx.userId }))));
  return new Map(entries.map(({ number, fields, id }) => [number, { action: "expense.recorded", entityType: "expense", entityId: id, details: { ...fields, imported: true } }]));
}

/** Past sales count in totals and debts. They move no stock and touch no account, because both were counted after them. */
async function saveSales(ctx: TxCtx, rows: Planned<"sale">[]): Promise<Saved> {
  const { tx } = ctx;
  const businessId = ctx.business.id;
  const owners = [...new Set(rows.flatMap(({ plan }) => plan.customerId ?? []))];
  // The same order for everyone, so two people paying and importing can't wait for each other forever.
  if (owners.length) await tx.select({ id: customers.id }).from(customers).where(inArray(customers.id, owners)).orderBy(asc(customers.id)).for("no key update");
  const [last] = await tx
    .insert(counters)
    .values({ businessId, name: "sale", value: rows.length })
    .onConflictDoUpdate({ target: [counters.businessId, counters.name], set: { value: sql`${counters.value} + ${rows.length}` } })
    .returning({ value: counters.value });
  const ordered = [...rows].sort((a, b) => a.plan.occurredOn.localeCompare(b.plan.occurredOn) || a.number - b.number);
  const entries = ordered.map(({ number, plan }, index) => ({ row: number, plan, id: randomUUID(), paymentId: randomUUID(), number: last!.value - rows.length + 1 + index }));
  await inChunks(entries, async (some) => {
    await tx.insert(sales).values(some.map(({ id, number, plan }) => ({ id, businessId, number, customerId: plan.customerId ?? null, occurredOn: plan.occurredOn, ...plan.totals, reference: plan.reference ?? null, note: null, imported: true, createdBy: ctx.userId })));
    await inChunks(some.flatMap(({ id, plan }) => plan.lines.map((line, position) => ({ businessId, saleId: id, position, ...line }))), (lines) => tx.insert(saleItems).values(lines));
    const paid = some.filter(({ plan }) => plan.paidMinor > 0);
    if (!paid.length) return;
    await tx.insert(payments).values(
      paid.map(({ id, paymentId, plan }) => ({ id: paymentId, businessId, direction: "in" as const, customerId: plan.customerId ?? null, saleId: id, accountId: null, imported: true, amountMinor: plan.paidMinor, method: plan.method, occurredOn: plan.occurredOn, createdBy: ctx.userId })),
    );
    await tx.insert(paymentAllocations).values(paid.map(({ id, paymentId, plan }) => ({ businessId, paymentId, saleId: id, amountMinor: plan.paidMinor })));
  });
  // Money a customer had left over now clears what these sales say they owe.
  for (const customerId of owners) await settle(ctx, { customerId });
  return new Map(entries.map(({ row, id, number, plan }) => [row, { action: "sale.recorded", entityType: "sale", entityId: id, details: { number, ...plan.totals, paidMinor: plan.paidMinor, imported: true } }]));
}

/** Every row that was left out, as it was in the file, with its reason. */
export async function errorReport(ctx: TxCtx, id: string) {
  const draft = await loadImport(ctx, id);
  const sheet = draft.sheets[draft.settings.sheet]!;
  const left =
    draft.status === "imported"
      ? (await ctx.tx.select().from(importRows).where(and(eq(importRows.importId, id), inArray(importRows.outcome, ["duplicate", "excluded"]))).orderBy(asc(importRows.rowNumber))).map((row) => ({ number: row.rowNumber, why: row.outcome === "duplicate" ? "Duplicate" : row.note ? "Problem" : "Left out", text: row.note ?? "Left out by hand" }))
      : (await check(ctx, draft)).rows
          .filter((row) => ["duplicate", "error", "excluded"].includes(row.status))
          .map((row) => ({ number: row.number, why: { duplicate: "Duplicate", error: "Problem" }[row.status as string] ?? "Left out", text: row.problems.map((problem) => problem.text).join(". ") || "Left out by hand" }));
  const headings = sheet.rows[draft.settings.headerRow] ?? [];
  return {
    name: `import-problems-${draft.kind.replace("_", "-")}.csv`,
    rows: [["Row", "What happened", "Why", ...headings], ...left.map((row) => [row.number, row.why, row.text, ...(sheet.rows[row.number - 1] ?? [])])],
  };
}
