/** The owner's yes or no to sending recordings and briefing text from this business to Deepgram. */
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { businesses } from "@/db/schema";
import { AppError } from "@/core/errors";
import { defineCommand } from "@/core/operations";
import { VOICE_TERMS } from "@/agent/voice-terms";

export const setVoice = defineCommand({
  name: "set_voice",
  description: "Allow or stop voice (speech into text, briefings read aloud) for this business.",
  input: z.object({ on: z.boolean(), agreedTo: z.string().max(40).optional().describe("The terms the owner was shown and ticked") }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    if (input.on && input.agreedTo !== VOICE_TERMS.id) throw new AppError("conflict", "The terms have changed. Open settings again and read them before you switch voice on");
    return { input, summary: input.on ? "Switch voice on" : "Switch voice off", sensitive: null };
  },
  async run(ctx, { on, agreedTo }) {
    const voice = on ? agreedTo! : "off";
    await ctx.tx.update(businesses).set({ preferences: sql`${businesses.preferences} || ${JSON.stringify({ voice })}::jsonb` }).where(eq(businesses.id, ctx.business.id));
    return { result: { on }, audit: { action: on ? "business.voice_allowed" : "business.voice_stopped", entityType: "business", entityId: ctx.business.id, details: { terms: voice } } };
  },
});
