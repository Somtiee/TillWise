/**
 * Records sent from the browser, one at a time, as raw audio bytes. The body never reaches disk: it is read into memory,
 * sent to Deepgram and thrown away. A custom `x-audio` header makes browsers preflight cross-site posts, so this route is
 * CSRF-safe. The transcript comes back to the person; nothing is recorded until they ask for an entry from it.
 */
import { withTenant } from "@/db/tenant";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { maySendVoice } from "@/agent/voice-terms";
import { DAILY_VOICE_MINUTES, recordVoiceUse, voicePermission } from "@/agent/voice";
import { deepgramStatus, listen } from "@/integrations/deepgram";
import { tracked } from "@/modules/connections";
import { voiceVocabulary } from "@/modules/voice-vocabulary";
import { respond } from "../../respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Two minutes of webm at ~24 kbps mono is about 360 KB. Headroom for mp4. */
const MAX_BYTES = 5 * 1024 * 1024;

async function readBody(request: Request): Promise<Uint8Array> {
  if (!request.body) throw new AppError("invalid", "The recording is empty");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) throw new AppError("invalid", `The recording is bigger than ${Math.floor(MAX_BYTES / 1024 / 1024)} MB`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new AppError("invalid", `The recording is bigger than ${Math.floor(MAX_BYTES / 1024 / 1024)} MB`);
    parts.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  return bytes;
}

export async function POST(request: Request) {
  return respond(async () => {
    const ctx = await getCtx();
    if (voicePermission(ctx.business) !== "yes" || !maySendVoice(ctx.business)) throw new AppError("forbidden", "Voice is off for this business. The owner can switch it on in Settings");
    const status = await deepgramStatus();
    if (status.state !== "connected") throw new AppError("unavailable", "Deepgram is not connected on this server");
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("audio/")) throw new AppError("invalid", "Send the recording as its raw bytes with an audio/… content-type");
    if (request.headers.get("x-audio") !== "1") throw new AppError("invalid", "Send an x-audio: 1 header. This keeps cross-site posts out.");
    const bytes = await readBody(request);
    if (!(await recordVoiceUse("listen", 15))) throw new AppError("unavailable", `The server's ${DAILY_VOICE_MINUTES} voice minutes for today are used up. Typing still works`);
    const vocabulary = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => voiceVocabulary({ ...ctx, tx }));
    const transcript = await tracked(ctx, "deepgram", "transcribe", () => listen(bytes, contentType, vocabulary));
    return { transcript: transcript.text, confidence: transcript.confidence, uncertain: transcript.uncertain, durationSeconds: transcript.durationSeconds };
  });
}

export async function GET() {
  return respond(async () => {
    const ctx = await getCtx();
    const status = await deepgramStatus();
    const permission = voicePermission(ctx.business);
    return {
      state: status.state === "connected" && permission === "yes" ? "ready" as const : status.state === "connected" ? permission as "off" | "not_set" : status.state,
      connector: status.state, detail: status.detail, setupUrl: status.setupUrl, permission,
    };
  });
}
