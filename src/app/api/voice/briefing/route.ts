/** Reads the briefing aloud. Short, cached per business for a minute, so a browser retry doesn't charge twice. */
import { createHash } from "node:crypto";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { runQuery } from "@/core/operations";
import { DAILY_VOICE_MINUTES, recordVoiceUse, voicePermission } from "@/agent/voice";
import { deepgramStatus, speak } from "@/integrations/deepgram";
import { dailyBriefing } from "@/modules/briefing";
import { tracked } from "@/modules/connections";
import { errorBody } from "../../respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Cached { expires: number; bytes: Buffer; contentType: string; etag: string }
const cache = new Map<string, Cached>();

export async function GET(request: Request) {
  try {
    const ctx = await getCtx();
    const status = await deepgramStatus();
    if (status.state !== "connected") throw new AppError("unavailable", "Deepgram is not connected on this server");
    if (voicePermission(ctx.business) !== "yes") throw new AppError("forbidden", "Voice is off for this business");
    const briefing = await runQuery(ctx, dailyBriefing, {}) as { spoken: string };
    const digest = createHash("sha256").update(ctx.business.id).update("\0").update(briefing.spoken).digest("hex").slice(0, 16);
    const etag = `"${digest}"`;
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } });
    const cached = cache.get(ctx.business.id);
    if (cached && cached.etag === etag && cached.expires > Date.now()) {
      return new Response(cached.bytes as BodyInit, { headers: { "content-type": cached.contentType, "cache-control": "private, max-age=60", etag } });
    }
    if (!(await recordVoiceUse("speak", 15))) throw new AppError("unavailable", `The server's ${DAILY_VOICE_MINUTES} voice minutes for today are used up`);
    const audio = await tracked(ctx, "deepgram", "speak", () => speak(briefing.spoken, ctx.business));
    cache.set(ctx.business.id, { expires: Date.now() + 60_000, bytes: audio.bytes, contentType: audio.contentType, etag });
    return new Response(audio.bytes as BodyInit, { headers: { "content-type": audio.contentType, "cache-control": "private, max-age=60", etag } });
  } catch (error) {
    const body = errorBody(error);
    return Response.json(body, { status: body.error.code === "internal" ? 500 : body.error.code === "unauthenticated" ? 401 : body.error.code === "forbidden" ? 403 : 409 });
  }
}
