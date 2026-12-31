/**
 * Pinecone, through the Sprites connector. It turns passages of text into vectors and finds the ones nearest in meaning to a
 * question. The gateway adds the API key, so none is held here.
 *
 * Every business has a namespace of its own and a search names exactly one, so another business's passages are never even
 * looked at. The words themselves are not stored there: a match is only an id, and the text is read from Postgres under
 * the business's own scope.
 *
 * https://docs.pinecone.io/guides/search/semantic-search
 */
import { log } from "@/core/log";
import { z } from "zod";
import { AppError } from "@/core/errors";
import { connectorUrl, connectorStatus } from "./gateway";

const VERSION = "2026-10";
const MODEL = "llama-text-embed-v2";
/** The most that may go in one request when Pinecone does the embedding. */
const BATCH = 96;
const TIMEOUT_MS = 20_000;
const READY_WITHIN_MS = 90_000;

export const PINECONE = ["pinecone"] as const;
export const pineconeStatus = () => connectorStatus(PINECONE, "Pinecone");
export const indexName = () => process.env.PINECONE_INDEX?.trim() || "tillwise-documents";

export interface PassageRecord {
  id: string;
  text: string;
  /** Kept beside the vector, for narrowing a search. */
  about: Record<string, string | number>;
}
export interface Match {
  id: string;
  score: number;
  about: Record<string, unknown>;
}

const description = z.looseObject({
  status: z.looseObject({ ready: z.boolean().nullish(), state: z.string().nullish() }).nullish(),
  schema: z.looseObject({ fields: z.record(z.string(), z.looseObject({ embed: z.unknown() })) }).nullish(),
});
const found = z.object({ matches: z.array(z.looseObject({ _id: z.string(), _score: z.number() })) });
const problem = z.looseObject({ error: z.looseObject({ code: z.string().nullish(), reason: z.string().nullish() }).nullish() });

/** An index is made once and then stays, so once seen ready it is not asked about again until the server restarts. */
let ready: string | null = null;
export const forgetIndex = () => { ready = null; };

async function refused(action: string, response: Response): Promise<AppError> {
  const text = (await response.text().catch(() => "")).slice(0, 2_000);
  let reason: string | null | undefined;
  try {
    reason = problem.safeParse(JSON.parse(text)).data?.error?.reason;
  } catch {
    // Some refusals are plain words.
  }
  const { status } = response;
  log("error", "partner refused", { partner: "Pinecone", action, status, said: text.slice(0, 300) });
  if (status === 401) return new AppError("unavailable", "Pinecone does not accept the key on this connection. The owner has to connect it again on Fly.io");
  if (status === 429 && reason === "MONTHLY_LIMIT_EXCEEDED") return new AppError("unavailable", "This month's free Pinecone allowance is used up. Search by words still works");
  if (status === 429) return new AppError("unavailable", "Pinecone is busy. Try again in a minute");
  if (status === 403) return new AppError("unavailable", `Pinecone does not let this connection ${action}. Its key or its plan does not allow it`);
  if (status === 404) return new AppError("not_found", "The search index is not there");
  if (status >= 500) return new AppError("unavailable", "Pinecone is having trouble. Try again in a few minutes");
  return new AppError("unavailable", `Pinecone could not ${action} (it answered ${status})`);
}

async function call(path: string, body?: unknown): Promise<Response> {
  const base = await connectorUrl(PINECONE);
  const ask = () =>
    fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-pinecone-api-version": VERSION, ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  try {
    const response = await ask();
    if (![502, 503, 504].includes(response.status)) return response;
    // The gateway or Pinecone stumbled. Everything asked for here can safely be asked for twice.
    await new Promise((resolve) => setTimeout(resolve, 500));
    return await ask();
  } catch {
    throw new AppError("unavailable", "Pinecone did not answer. Try again in a moment");
  }
}

const space = (namespace: string) => `/indexes/${indexName()}/namespaces/${encodeURIComponent(namespace)}/documents`;

/** Makes the index the first time, and waits until it can be used. */
export async function ensureIndex(): Promise<void> {
  const name = indexName();
  if (ready === name) return;
  const until = Date.now() + READY_WITHIN_MS;
  let made = false;
  let pause = 250;
  for (;;) {
    const response = await call(`/indexes/${name}`);
    if (response.ok) {
      const index = description.safeParse(await response.json().catch(() => null)).data;
      if (!index?.schema?.fields.text?.embed) throw new AppError("unavailable", `The Pinecone index called ${name} was not made by TILLWISE. Choose another name in PINECONE_INDEX`);
      if (index.status?.ready) break;
    } else if (response.status === 404 && !made) {
      made = true;
      const created = await call("/indexes", {
        name,
        deployment: { deployment_type: "managed", cloud: "aws", region: "us-east-1" },
        schema: { fields: { text: { type: "string", embed: { model: MODEL }, store_text: false } } },
      });
      // Two servers can get here together. The one that comes second is told that it exists, which is as good.
      if (!created.ok && created.status !== 409) throw await refused("make the search index", created);
    } else if (response.status !== 404) throw await refused("open the search index", response);
    if (Date.now() > until) throw new AppError("unavailable", "Pinecone is still preparing the search index. Try again in a few minutes");
    await new Promise((resolve) => setTimeout(resolve, pause));
    pause = Math.min(pause * 2, 4_000);
  }
  ready = name;
}

export async function keepPassages(namespace: string, records: PassageRecord[]): Promise<void> {
  await ensureIndex();
  for (let at = 0; at < records.length; at += BATCH) {
    const response = await call(`${space(namespace)}/upsert`, { documents: records.slice(at, at + BATCH).map(({ id, text, about }) => ({ ...about, _id: id, text })) });
    if (response.status === 404) forgetIndex();
    if (!response.ok) throw await refused("index the text", response);
  }
}

/** Nearest in meaning first. `filter` narrows inside the namespace and never widens it. */
export async function nearest(namespace: string, query: string, filter: Record<string, unknown>, limit: number): Promise<Match[]> {
  const response = await call(`${space(namespace)}/search`, {
    top_k: limit, score_by: [{ type: "embed", fields: ["text"], query: query.slice(0, 1_000) }], filter, include_fields: ["business_id", "document_id"],
  });
  // Nothing was ever indexed.
  if (response.status === 404) return [];
  if (!response.ok) throw await refused("search", response);
  const result = found.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new AppError("unavailable", "Pinecone gave an answer TILLWISE does not understand");
  return result.data.matches.map(({ _id, _score, ...about }) => ({ id: _id, score: _score, about }));
}

export async function forgetNamespace(namespace: string): Promise<void> {
  const response = await call(`${space(namespace)}/delete`, { delete_all: true });
  if (!response.ok && response.status !== 404) throw await refused("delete the indexed text", response);
}
