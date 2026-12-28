import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { customers, reminders, suppliers } from "@/db/schema";
import { dateInput, today } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery } from "@/core/operations";
import { idInput, limitInput, noteInput } from "./shared";

const kinds = z.enum(["follow_up", "overdue_receivable", "supplier_payable", "delivery", "approval", "generic"]);

export const listReminders = defineQuery({
  name: "list_reminders",
  description: "Reminders and follow-ups, soonest first. Only open ones by default.",
  input: z.object({
    show: z.enum(["open", "done", "all"]).default("open"),
    customerId: idInput.optional(),
    supplierId: idInput.optional(),
    kind: kinds.optional(),
    limit: limitInput,
  }),
  minRole: "staff",
  async run(ctx, input) {
    const rows = await ctx.tx
      .select({
        r: reminders,
        customer: { id: customers.id, name: customers.name },
        supplier: { id: suppliers.id, name: suppliers.name },
      })
      .from(reminders)
      .leftJoin(customers, eq(customers.id, reminders.customerId))
      .leftJoin(suppliers, eq(suppliers.id, reminders.supplierId))
      .where(
        and(
          input.show === "open" ? isNull(reminders.doneAt) : input.show === "done" ? isNotNull(reminders.doneAt) : undefined,
          input.customerId ? eq(reminders.customerId, input.customerId) : undefined,
          input.supplierId ? eq(reminders.supplierId, input.supplierId) : undefined,
          input.kind ? eq(reminders.kind, input.kind) : undefined,
        ),
      )
      .orderBy(input.show === "done" ? desc(reminders.doneAt) : asc(reminders.dueOn), desc(reminders.createdAt))
      .limit(input.limit);
    const now = today(ctx.business.timezone);
    return rows.map(({ r, customer, supplier }) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      note: r.note,
      dueOn: r.dueOn,
      overdue: r.doneAt ? false : r.dueOn < now,
      daysUntil: Math.round((Date.parse(r.dueOn) - Date.parse(now)) / 86_400_000),
      customer: customer?.id ? customer : null,
      supplier: supplier?.id ? supplier : null,
      saleId: r.saleId,
      purchaseId: r.purchaseId,
      orderId: r.orderId,
      done: Boolean(r.doneAt),
      doneOn: r.doneAt && today(ctx.business.timezone, r.doneAt),
    }));
  },
});

export const createReminder = defineCommand({
  name: "create_reminder",
  description: "Add a reminder or follow-up, for a customer, a supplier or a task, with a date.",
  input: z.object({
    kind: kinds.default("generic"),
    title: z.string().trim().min(1).max(120),
    note: noteInput.optional(),
    dueOn: dateInput,
    customerId: idInput.optional(),
    supplierId: idInput.optional(),
    saleId: idInput.optional(),
    purchaseId: idInput.optional(),
    orderId: idInput.optional(),
  }),
  minRole: "staff",
  financial: false,
  async prepare(ctx, input) {
    return { input, summary: `Reminder on ${input.dueOn}: ${input.title}`, sensitive: null };
  },
  async run(ctx, input) {
    const [row] = await ctx.tx
      .insert(reminders)
      .values({
        businessId: ctx.business.id,
        kind: input.kind,
        title: input.title,
        note: input.note ?? null,
        dueOn: input.dueOn,
        customerId: input.customerId ?? null,
        supplierId: input.supplierId ?? null,
        saleId: input.saleId ?? null,
        purchaseId: input.purchaseId ?? null,
        orderId: input.orderId ?? null,
        createdBy: ctx.userId,
      })
      .returning({ id: reminders.id });
    return {
      result: { reminderId: row!.id },
      audit: { action: "reminder.created", entityType: "reminder", entityId: row!.id, details: { kind: input.kind, title: input.title, dueOn: input.dueOn } },
    };
  },
});

export const completeReminder = defineCommand({
  name: "complete_reminder",
  description: "Mark a reminder as done.",
  input: z.object({ reminderId: idInput, note: noteInput.optional() }),
  minRole: "staff",
  financial: false,
  async prepare(ctx, input) {
    const [row] = await ctx.tx.select().from(reminders).where(eq(reminders.id, input.reminderId));
    if (!row) throw new AppError("not_found", "Reminder not found");
    if (row.doneAt) throw new AppError("conflict", "Already done");
    return { input, summary: `Mark reminder \"${row.title}\" as done`, sensitive: null };
  },
  async run(ctx, input) {
    const updated = await ctx.tx
      .update(reminders)
      .set({ doneAt: new Date(), doneBy: ctx.userId, note: input.note ?? undefined })
      .where(and(eq(reminders.id, input.reminderId), isNull(reminders.doneAt)))
      .returning({ id: reminders.id });
    if (!updated.length) throw new AppError("conflict", "Reminder already done");
    return { result: { reminderId: input.reminderId }, audit: { action: "reminder.done", entityType: "reminder", entityId: input.reminderId, details: {} } };
  },
});

export const deleteReminder = defineCommand({
  name: "delete_reminder",
  description: "Delete a reminder outright.",
  input: z.object({ reminderId: idInput }),
  minRole: "manager",
  financial: false,
  async prepare(ctx, input) {
    const [row] = await ctx.tx.select().from(reminders).where(eq(reminders.id, input.reminderId));
    if (!row) throw new AppError("not_found", "Reminder not found");
    return { input, summary: `Delete reminder \"${row.title}\"`, sensitive: null };
  },
  async run(ctx, input) {
    await ctx.tx.delete(reminders).where(eq(reminders.id, input.reminderId));
    return { result: { reminderId: input.reminderId }, audit: { action: "reminder.deleted", entityType: "reminder", entityId: input.reminderId, details: {} } };
  },
});
