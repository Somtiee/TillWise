/**
 * The Deepgram connector, reached through the Sprites gateway. TILLWISE never holds a Deepgram key: it is set on
 * Fly.io. The upstream is `/v1/listen` for speech to text and `/v1/speak` for text to speech.
 */
import { log } from "@/core/log";
import { z } from "zod";
import type { Business } from "@/core/context";
import { AppError } from "@/core/errors";
import { connectorStatus, connectorUrl } from "./gateway";

export const deepgramStatus = () => connectorStatus(["deepgram"], "Deepgram");

const NAMES = ["deepgram"] as const;

/** Keeping the Model Improvement Program off. We also send `mip_opt_out=true` on every call, which does the same. */
const EXTRA = { headers: {}, listen: { smart_format: true, punctuate: true, numerals: true, mip_opt_out: true, model: "nova-3", language: "en" } } as const;

const response = z.looseObject({
  metadata: z.looseObject({ duration: z.number().optional() }).optional(),
  results: z.looseObject({
    channels: z.array(z.looseObject({
      alternatives: z.array(z.looseObject({
        transcript: z.string().default(""),
        confidence: z.number().default(0),
        words: z.array(z.looseObject({ word: z.string(), punctuated_word: z.string().optional(), confidence: z.number().default(1), start: z.number().optional() })).default([]),
      })).min(1),
    })).min(1),
  }),
});

export interface Transcript {
  text: string;
  confidence: number;
  words: { word: string; confidence: number }[];
  /** Very low-confidence words to flag back to the person. */
  uncertain: string[];
  durationSeconds: number;
}

/** The product, customer and expense names this person may see, so Deepgram can hear them. */
export interface VoiceVocabulary { terms: string[] }

const kept = new Set(["audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/aac", "audio/flac"]);

export async function listen(audio: Uint8Array, mimeType: string, vocabulary: VoiceVocabulary): Promise<Transcript> {
  if (!kept.has(mimeType.split(";")[0]!.trim())) throw new AppError("invalid", `Deepgram doesn't take ${mimeType}`);
  const base = (await connectorUrl(NAMES)).replace(/\/$/, "");
  const params = new URLSearchParams({ model: EXTRA.listen.model, language: EXTRA.listen.language, smart_format: "true", punctuate: "true", numerals: "true", mip_opt_out: "true", tag: "tillwise" });
  // nova-3 lets us add product and customer names, and takes repeated keyterm params.
  for (const term of vocabulary.terms.slice(0, 50)) params.append("keyterm", term);
  const url = `${base}/v1/listen?${params.toString()}`;
  let answer: Response;
  try {
    answer = await fetch(url, { method: "POST", headers: { "content-type": mimeType }, body: audio as BodyInit, signal: AbortSignal.timeout(90_000) });
  } catch (error) {
    throw new AppError("unavailable", error instanceof Error && /abort/i.test(error.message) ? "Deepgram did not answer in time" : "Deepgram could not be reached");
  }
  if (!answer.ok) throw new AppError(answer.status === 402 ? "unavailable" : answer.status === 429 ? "unavailable" : "unavailable", await plainError(answer, "Deepgram"));
  const parsed = response.safeParse(await answer.json());
  if (!parsed.success) throw new AppError("unavailable", "Deepgram's answer was not in the shape we know");
  const alternative = parsed.data.results.channels[0]!.alternatives[0]!;
  return {
    text: alternative.transcript.trim(),
    confidence: alternative.confidence,
    words: alternative.words.map((w) => ({ word: w.punctuated_word ?? w.word, confidence: w.confidence })),
    uncertain: [...new Set(alternative.words.filter((w) => w.confidence < 0.6).map((w) => (w.punctuated_word ?? w.word).replace(/[.,!?]$/, "")))],
    durationSeconds: parsed.data.metadata?.duration ?? 0,
  };
}

export const SPEAK_LIMIT = 2000;

/** One voice from Aura-2. Aura is English; the default for en. */
const voiceOf = (_business: Pick<Business, "country">) => "aura-2-thalia-en";

export async function speak(text: string, business: Pick<Business, "country">): Promise<{ bytes: Buffer; contentType: string }> {
  const trimmed = text.trim();
  if (!trimmed) throw new AppError("invalid", "There is no text to read");
  if (trimmed.length > SPEAK_LIMIT) throw new AppError("invalid", `The text is longer than ${SPEAK_LIMIT} characters`);
  const base = (await connectorUrl(NAMES)).replace(/\/$/, "");
  const params = new URLSearchParams({ model: voiceOf(business), encoding: "mp3", mip_opt_out: "true" });
  let answer: Response;
  try {
    answer = await fetch(`${base}/v1/speak?${params.toString()}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: trimmed }), signal: AbortSignal.timeout(90_000) });
  } catch {
    throw new AppError("unavailable", "Deepgram could not be reached");
  }
  if (!answer.ok) throw new AppError("unavailable", await plainError(answer, "Deepgram"));
  const bytes = Buffer.from(await answer.arrayBuffer());
  return { bytes, contentType: answer.headers.get("content-type") || "audio/mpeg" };
}

async function plainError(answer: Response, who: string): Promise<string> {
  const body = await answer.text().catch(() => "");
  if (answer.status === 401 || answer.status === 403) return `${who} refused this server's key`;
  if (answer.status === 402) return `${who} ran out of credit`;
  if (answer.status === 429) return `${who} has had too many requests. Try again in a moment`;
  if (answer.status >= 500) return `${who} is not well right now (${answer.status})`;
  if (body) log("error", "partner refused", { partner: who, status: answer.status, said: body.slice(0, 300) });
  if (answer.status === 400 && /corrupt|unsupported/i.test(body)) return "The recording was too short or the file was not complete. Record again, a little longer, and stop when you are done.";
  return `${who} did not accept this request (${answer.status})`;
}
