import { and, between, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { expenses } from "@/db/schema";
import { dateInput, resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { amountInput, parseAmount } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, idInput, limitInput, methodInput, periodInput, reasonInput } from "./shared";

const categoryInput = z.enum([
  "rent", "utilities", "salaries", "transport", "supplies", "marketing", "maintenance", "taxes", "bank_charges", "other",
]);

export const recordExpense = defineCommand({
  name: "record_expense",
  description: "Record money the business spent on running costs. Not for buying stock to resell.",
  input: z.object({
    category: categoryInput,
    description: z.string().trim().min(2).max(200),
    amount: amountInput,
    method: methodInput,
    occurredOn: dateInput.optional().describe("Defaults to today"),
  }),
  minRole: "staff",
  financial: true,
  async prepare(ctx, input) {
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const limit = ctx.business.expenseApprovalMinor;
    return {
      input: { ...input, occurredOn },
      summary: `Record expense of ${cash(ctx, amountMinor).display} for ${input.description} (${input.category}) by ${input.method} on ${occurredOn}`,
      sensitive: amountMinor > limit ? `Expenses over ${cash(ctx, limit).display} need the owner's approval` : null,
    };
  },
  async run(ctx, input) {
    const amountMinor = parseAmount(input.amount, ctx.business.currency);
    if (amountMinor === 0) throw new AppError("invalid", "Expense must be more than zero");
    const [expense] = await ctx.tx
      .insert(expenses)
      .values({
        businessId: ctx.business.id,
        category: input.category,
        description: input.description,
        amountMinor,
        method: input.method,
        occurredOn: resolveDate(ctx, input.occurredOn),
        createdBy: ctx.userId,
      })
      .returning({ id: expenses.id });
    return {
      result: { expenseId: expense!.id, amount: cash(ctx, amountMinor) },
      audit: { action: "expense.recorded", entityType: "expense", entityId: expense!.id, details: input },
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
      .set({ status: "voided", voidedAt: new Date(), voidedBy: ctx.userId, voidReason: input.reason })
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
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.status, "posted"),
          between(expenses.occurredOn, input.from, input.to),
          input.category ? eq(expenses.category, input.category) : undefined,
        ),
      )
      .orderBy(desc(expenses.occurredOn), desc(expenses.createdAt))
      .limit(input.limit);
    return rows.map((row) => ({
      id: row.id,
      date: row.occurredOn,
      category: row.category,
      description: row.description,
      amount: cash(ctx, row.amountMinor),
    }));
  },
});
