import { and, asc, between, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { accounts, expenseCategories, expenses, suppliers } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, parseAmount } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { accountInput, resolveAccount } from "./accounts";
import { cash, idInput, limitInput, methodInput, noteInput, periodInput, reasonInput, referenceInput, voidedNow } from "./shared";
import { loadSupplier } from "./suppliers";

/** Categories belong to the business, so an unknown one is answered with the list to choose from. */
const categoryInput = z.string().trim().min(1).max(60).describe("Category id from list_expense_categories, such as transport or rent");

async function loadCategory(ctx: TxCtx, slug: string) {
  const rows = await ctx.tx.select().from(expenseCategories).where(isNull(expenseCategories.archivedAt)).orderBy(asc(expenseCategories.createdAt), asc(expenseCategories.name));
  const category = rows.find((row) => row.slug === slug);
  if (!category) throw new AppError("invalid", `There is no expense category "${slug}". Use one of: ${rows.map((row) => row.slug).join(", ")}`);
  return category;
}

export const recordExpense = defineCommand({
  name: "record_expense",
  description: "Record money the business spent on running costs. Not for buying stock to resell (receive_stock) or paying a supplier for it (pay_supplier).",
  input: z.object({
    category: categoryInput,
    description: z.string().trim().min(2).max(200),
    amount: amountInput,
    method: methodInput,
    accountId: accountInput,
    occurredOn: dateInput.optional().describe("Defaults to today"),
    supplierId: idInput.optional().describe("Who was paid, if they are on file"),
    documentRef: referenceInput.optional().describe("Number on the receipt or bill"),
    notes: noteInput.optional(),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const category = await loadCategory(ctx, input.category);
    const account = await resolveAccount(ctx, input.method, input.accountId);
    const supplier = input.supplierId ? await loadSupplier(ctx, input.supplierId) : null;
    const limit = ctx.business.expenseApprovalMinor;
    return {
      input: { ...input, occurredOn, accountId: account.id },
      summary: `Record expense of ${cash(ctx, amountMinor).display} for ${input.description} (${category.name})${supplier ? ` to ${supplier.name}` : ""} by ${input.method} from ${account.name} on ${occurredOn}`,
      sensitive: amountMinor > limit ? `Expenses over ${cash(ctx, limit).display} need the owner's approval` : null,
    };
  },
  async run(ctx, input) {
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    if (amountMinor === 0) throw new AppError("invalid", "Expense must be more than zero");
    if (input.supplierId) await loadSupplier(ctx, input.supplierId);
    const { id: accountId } = await resolveAccount(ctx, input.method, input.accountId);
    const { category, description, method, supplierId } = input;
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const [expense] = await ctx.tx
      .insert(expenses)
      .values({
        businessId: ctx.business.id,
        category,
        description,
        amountMinor,
        method,
        accountId,
        occurredOn,
        supplierId,
        documentRef: input.documentRef || null,
        notes: input.notes || null,
        createdBy: ctx.userId,
      })
      .returning({ id: expenses.id });
    return {
      result: { expenseId: expense!.id, amount: cash(ctx, amountMinor) },
      audit: { action: "expense.recorded", entityType: "expense", entityId: expense!.id, details: { category, description, amountMinor, method, occurredOn } },
    };
  },
});

async function loadPostedExpense(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(expenses).where(eq(expenses.id, id));
  const [expense] = await (lock ? query.for("update") : query);
  if (!expense) throw new AppError("not_found", "Expense not found");
  if (expense.status === "voided") throw new AppError("conflict", "This expense is already voided");
  return expense;
}

export const voidExpense = defineCommand({
  name: "void_expense",
  description: "Reverse an expense recorded by mistake. To correct one, void it and record it again.",
  input: z.object({ expenseId: idInput, reason: reasonInput }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const expense = await loadPostedExpense(ctx, input.expenseId);
    return {
      input,
      summary: `Void expense of ${cash(ctx, expense.amountMinor).display} for ${expense.description} from ${expense.occurredOn}: ${input.reason}`,
      sensitive: "Voiding an expense needs the owner's approval",
    };
  },
  async run(ctx, input) {
    const expense = await loadPostedExpense(ctx, input.expenseId, true);
    await ctx.tx
      .update(expenses)
      .set(voidedNow(ctx, input.reason))
      .where(eq(expenses.id, expense.id));
    return {
      result: { expenseId: expense.id },
      audit: {
        action: "expense.voided",
        entityType: "expense",
        entityId: expense.id,
        details: { amountMinor: expense.amountMinor, reason: input.reason },
      },
    };
  },
});

export const listExpenses = defineQuery({
  name: "list_expenses",
  description: "List individual expenses in a period, newest first. For totals use business_summary; never add these up.",
  input: periodInput.extend({ category: categoryInput.optional(), limit: limitInput }),
  minRole: "manager",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({ expense: expenses, category: expenseCategories.name, account: accounts.name, supplier: suppliers.name })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenseCategories.slug, expenses.category))
      .innerJoin(accounts, eq(accounts.id, expenses.accountId))
      .leftJoin(suppliers, eq(suppliers.id, expenses.supplierId))
      .where(
        and(
          eq(expenses.status, "posted"),
          between(expenses.occurredOn, input.from, input.to),
          input.category ? eq(expenses.category, input.category) : undefined,
        ),
      )
      .orderBy(desc(expenses.occurredOn), desc(expenses.createdAt))
      .limit(input.limit);
    return rows.map(({ expense, category, account, supplier }) => ({
      id: expense.id,
      date: expense.occurredOn,
      category,
      description: expense.description,
      amount: cash(ctx, expense.amountMinor),
      account,
      supplier,
    }));
  },
});

export const listExpenseCategories = defineQuery({
  name: "list_expense_categories",
  description: "The business's own expense categories. Use the id as record_expense's category.",
  input: z.object({ includeHidden: z.boolean().default(false) }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select()
      .from(expenseCategories)
      .where(input.includeHidden ? undefined : isNull(expenseCategories.archivedAt))
      // "Other" is where people end up, not where they start.
      .orderBy(sql`${expenseCategories.slug} = 'other'`, asc(expenseCategories.createdAt), asc(expenseCategories.name));
    return rows.map((row) => ({ id: row.slug, name: row.name, hidden: row.archivedAt !== null }));
  },
});

async function requireFreeName(ctx: TxCtx, name: string, exceptSlug?: string) {
  const rows = await ctx.tx.select().from(expenseCategories).where(sql`lower(${expenseCategories.name}) = lower(${name})`);
  if (rows.some((row) => row.slug !== exceptSlug)) throw new AppError("conflict", `There is already a category called ${name}`);
}

export const createExpenseCategory = defineCommand({
  name: "create_expense_category",
  description: "Add an expense category.",
  input: z.object({ name: z.string().trim().min(2).max(40) }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: `Add expense category ${input.name}`, sensitive: null };
  },
  async run(ctx, input) {
    await requireFreeName(ctx, input.name);
    const base = input.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "category";
    const taken = await ctx.tx.select({ slug: expenseCategories.slug }).from(expenseCategories);
    let slug = base;
    for (let next = 2; taken.some((row) => row.slug === slug); next++) slug = `${base}_${next}`;
    await ctx.tx.insert(expenseCategories).values({ businessId: ctx.business.id, slug, name: input.name });
    return { result: { category: slug }, audit: { action: "category.created", entityType: "expense_category", entityId: ctx.business.id, details: { category: slug, name: input.name } } };
  },
});

export const updateExpenseCategory = defineCommand({
  name: "update_expense_category",
  description: "Rename an expense category, or hide one that is no longer used. Expenses already recorded keep it.",
  input: z.object({ category: z.string().max(60), name: z.string().trim().min(2).max(40).optional(), hidden: z.boolean().optional() }),
  minRole: "manager",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: input.name ? `Rename expense category to ${input.name}` : `${input.hidden ? "Hide" : "Show"} expense category`, sensitive: null };
  },
  async run(ctx, input) {
    if (input.name) await requireFreeName(ctx, input.name, input.category);
    const [row] = await ctx.tx
      .update(expenseCategories)
      .set({ ...(input.name && { name: input.name }), ...(input.hidden !== undefined && { archivedAt: input.hidden ? new Date() : null }) })
      .where(eq(expenseCategories.slug, input.category))
      .returning();
    if (!row) throw new AppError("not_found", "Category not found");
    return { result: { category: row.slug }, audit: { action: "category.changed", entityType: "expense_category", entityId: ctx.business.id, details: { category: row.slug, name: row.name, hidden: row.archivedAt !== null } } };
  },
});
