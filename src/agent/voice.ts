/** Config, limits and permission for voice. */
import { sql } from "drizzle-orm";
import type { Business } from "@/core/context";
import { withTenant } from "@/db/tenant";
import { maySendVoice } from "./voice-terms";

/** Minutes a day: recordings and briefings together, for the whole server. Keeps the free credit safe. */
export const DAILY_VOICE_MINUTES = Number(process.env.VOICE_DAILY_MINUTES ?? "30");

export type VoicePermission = "yes" | "off" | "not_set";
export function voicePermission(business: Pick<Business, "isDemo" | "preferences">): VoicePermission {
  if (business.isDemo) return business.preferences.voice === "off" ? "off" : "yes";
  const stored = business.preferences.voice;
  if (!stored) return "not_set";
  return maySendVoice(business) ? "yes" : "off";
}

/** A piece of voice work, for the whole app. False if the day's budget is spent. Takes seconds and rounds up to a minute. */
export async function recordVoiceUse(work: "listen" | "speak", seconds: number): Promise<boolean> {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return withTenant({ businessId: null, userId: null }, async (tx) => {
    for (let taken = 0; taken < minutes; taken++) {
      const { rows } = await tx.execute<{ taken: boolean }>(sql`select app_count_voice(${work}, ${DAILY_VOICE_MINUTES}) as taken`);
      if (!rows[0]?.taken) return false;
    }
    return true;
  });
}
