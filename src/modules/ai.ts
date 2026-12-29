/** The owner's yes or no to a model reading this business's records. What it means is in src/agent/terms.ts. */
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { businesses } from "@/db/schema";
import { currentTerms, permissionOf } from "@/agent/terms";
import { AppError } from "@/core/errors";
import { defineCommand } from "@/core/operations";

export const setAiAnswers = defineCommand({
  name: "set_ai_answers",
  description: "Allow or stop AI answers for this business.",
  input: z.object({ on: z.boolean(), agreedTo: z.string().max(40).optional().describe("The terms the owner was shown and ticked") }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    if (input.on) {
      const terms = currentTerms();
      if (!terms) throw new AppError("unavailable", "No AI model is switched on for this server yet");
      if (permissionOf(ctx.business) === "country") throw new AppError("invalid", "This AI plan can't be used for a business in your country");
      if (input.agreedTo !== terms.id) throw new AppError("conflict", "The terms have changed. Open settings again and read them before you switch AI on");
    }
    return { input, summary: input.on ? "Switch AI answers on" : "Switch AI answers off", sensitive: null };
  },
  async run(ctx, { on, agreedTo }) {
    const ai = on ? agreedTo! : "off";
    await ctx.tx.update(businesses).set({ preferences: sql`${businesses.preferences} || ${JSON.stringify({ ai })}::jsonb` }).where(eq(businesses.id, ctx.business.id));
    return { result: { on }, audit: { action: on ? "business.ai_allowed" : "business.ai_stopped", entityType: "business", entityId: ctx.business.id, details: { terms: ai } } };
  },
});
