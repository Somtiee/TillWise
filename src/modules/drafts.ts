/** Sales started and not finished. A draft touches no stock, balance or total until record_sale completes it. */
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { saleDrafts } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery } from "@/core/operations";
import { idInput } from "./shared";

async function loadOpenDraft(ctx: TxCtx, id: string) {
  const [draft] = await ctx.tx.select().from(saleDrafts).where(eq(saleDrafts.id, id)).for("update");
  if (!draft) throw new AppError("not_found", "Draft not found");
  if (draft.status !== "open") throw new AppError("conflict", draft.status === "posted" ? "This draft was already recorded as a sale" : "This draft was discarded");
  return draft;
}

/** Marks a draft as used by a sale. The row lock and the status check stop two people recording the same draft. */
export async function closeDraft(ctx: TxCtx, draftId: string, saleId: string) {
  await loadOpenDraft(ctx, draftId);
  await ctx.tx.update(saleDrafts).set({ status: "posted", saleId, updatedAt: new Date() }).where(eq(saleDrafts.id, draftId));
}

const draftSale = z.object({
  customerId: idInput.optional(),
  items: z.array(z.object({ productId: idInput, quantity: z.string().max(14), unitPrice: z.string().max(18).optional() })).min(1).max(50),
  discount: z.string().max(18).optional(),
  taxRateIds: z.array(idInput).max(5).optional(),
  payment: z.object({ method: z.enum(["cash", "transfer", "card", "other"]), amount: z.string().max(18).optional(), accountId: idInput.optional() }).optional(),
  reference: z.string().max(60).optional(),
  note: z.string().max(300).optional(),
});

export const saveSaleDraft = defineCommand({
  name: "save_sale_draft",
  description: "Keep an unfinished sale to complete later. Nothing is recorded.",
  input: z.object({ draftId: idInput.optional().describe("Replace this draft"), label: z.string().trim().min(1).max(120), sale: draftSale }),
  minRole: "staff",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: `Save draft sale: ${input.label}`, sensitive: null };
  },
  async run(ctx, input) {
    let draftId = input.draftId;
    if (draftId) {
      await loadOpenDraft(ctx, draftId);
      await ctx.tx.update(saleDrafts).set({ label: input.label, input: input.sale, updatedAt: new Date() }).where(eq(saleDrafts.id, draftId));
    } else {
      const [draft] = await ctx.tx.insert(saleDrafts).values({ businessId: ctx.business.id, label: input.label, input: input.sale, createdBy: ctx.userId }).returning({ id: saleDrafts.id });
      draftId = draft!.id;
    }
    return { result: { draftId }, audit: { action: "draft.saved", entityType: "draft", entityId: draftId, details: { label: input.label } } };
  },
});

export const discardSaleDraft = defineCommand({
  name: "discard_sale_draft",
  description: "Throw away a draft sale.",
  input: z.object({ draftId: idInput }),
  minRole: "staff",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: "Discard draft sale", sensitive: null };
  },
  async run(ctx, input) {
    const draft = await loadOpenDraft(ctx, input.draftId);
    await ctx.tx.update(saleDrafts).set({ status: "discarded", updatedAt: new Date() }).where(eq(saleDrafts.id, draft.id));
    return { result: { draftId: draft.id }, audit: { action: "draft.discarded", entityType: "draft", entityId: draft.id, details: { label: draft.label } } };
  },
});

export const listSaleDrafts = defineQuery({
  name: "list_sale_drafts",
  description: "Sales saved to finish later.",
  input: z.object({}),
  minRole: "staff",
  copilot: false,
  async run(ctx) {
    return ctx.tx
      .select({ id: saleDrafts.id, label: saleDrafts.label, sale: saleDrafts.input, savedAt: saleDrafts.updatedAt })
      .from(saleDrafts)
      .where(eq(saleDrafts.status, "open"))
      .orderBy(desc(saleDrafts.updatedAt))
      .limit(50);
  },
});
