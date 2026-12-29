/**
 * Google's Gemini by plain HTTP. Google recommends its newer Interactions API, but the Sprites connector refuses that address,
 * so this uses the one it passes on: streamGenerateContent. The whole conversation is sent each time.
 * https://aistudio.google.com/docs/function-calling.md?generate-content=true
 */
import { type Adapter, ModelError, type ModelMessage, type Stop } from "./model";
import { tools } from "./tools";

export const THINKING_LEVELS = ["minimal", "low", "medium", "high", "xhigh"] as const;

interface Part {
  text?: string;
  thought?: boolean;
  /** Its own reasoning, sealed. Google refuses a tool result when the call it answers comes back without it. */
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: unknown };
}
interface GoogleError {
  code?: number;
  status?: string;
  details?: { reason?: string; retryDelay?: string; violations?: { quotaId?: string }[] }[];
}
interface Chunk {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: GoogleError;
}

type Schema = { [key: string]: unknown };
const KEPT = ["type", "enum", "required", "minimum", "maximum"];
/**
 * Gemini reads part of JSON Schema and can refuse a tool list that is too detailed. This keeps what helps it choose the
 * right values. Every rule left out here is still applied when the tool is called.
 */
export function plainSchema(schema: Schema): Schema {
  const plain: Schema = Object.fromEntries(KEPT.filter((key) => key in schema).map((key) => [key, schema[key]]));
  const notes = [schema.description, schema.default !== undefined && `Default: ${JSON.stringify(schema.default)}.`, schema.format === "date" && !schema.description && "YYYY-MM-DD"].filter(Boolean);
  if (notes.length) plain.description = notes.join(" ");
  if (schema.properties) plain.properties = Object.fromEntries(Object.entries(schema.properties as Record<string, Schema>).map(([name, value]) => [name, plainSchema(value)]));
  if (schema.items) plain.items = plainSchema(schema.items as Schema);
  if (schema.anyOf) plain.anyOf = (schema.anyOf as Schema[]).map(plainSchema);
  // An empty text is a real choice here ("clear this field"), but not one Gemini accepts in a list.
  if (schema.const) plain.enum = [schema.const];
  return plain;
}

const declarations = tools.map(({ name, description, input_schema }) => ({ name, description, parametersJsonSchema: plainSchema(input_schema as Schema) }));

/** Turns the shared conversation into Google's. Its own parts go back exactly as they came. */
export function contentsOf(messages: ModelMessage[]): { role: "user" | "model"; parts: object[] }[] {
  const names = new Map<string, string>();
  return messages.map(({ role, content }) => {
    if (role === "assistant") {
      // Plain text with a type is an answer that another model once gave.
      const parts = content.map((block) => ("type" in (block as object) ? { text: (block as { text: string }).text } : (block as Part)));
      for (const { functionCall } of parts as Part[]) if (functionCall) names.set(functionCall.id!, functionCall.name);
      return { role: "model", parts };
    }
    const parts = content.map((block) => {
      if (block.type === "text") return { text: block.text };
      const { tool_use_id: id, content: result, is_error } = block as { tool_use_id: string; content: string; is_error?: boolean };
      return { functionResponse: { id, name: names.get(id), response: is_error ? { error: result } : { result: JSON.parse(result) } } };
    });
    return { role: "user", parts };
  });
}

const STOPS: Record<string, Stop> = {
  STOP: "answer",
  MAX_TOKENS: "too_long",
  CONTINUATION: "too_long",
  ...Object.fromEntries(["SAFETY", "RECITATION", "LANGUAGE", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "ESCALATION"].map((reason) => [reason, "declined" as const])),
};

const LONGEST_WAIT_MS = 20_000;
/** Google's own errors carry an object, the Sprites gateway's a sentence. Only a limit for the whole day means there is nothing left. */
function errorOf(status: number, error: string | GoogleError | undefined): { failed: ModelError; wait?: number } {
  if (typeof error !== "object") return { failed: new ModelError(status, error ?? "") };
  const details = error.details ?? [];
  if (details.some(({ reason }) => reason === "API_KEY_INVALID")) return { failed: new ModelError(401, "api_key_invalid") };
  if (details.some(({ violations }) => violations?.some(({ quotaId }) => quotaId?.includes("PerDay")))) return { failed: new ModelError(status, "quota_exceeded") };
  const asked = parseFloat(details.find(({ retryDelay }) => retryDelay)?.retryDelay ?? "") * 1000;
  return { failed: new ModelError(status, error.status?.toLowerCase() ?? ""), wait: asked || undefined };
}

const parsed = (body: string): Chunk => {
  try {
    return JSON.parse(body) as Chunk;
  } catch {
    return {};
  }
};

async function* chunksOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Chunk> {
  let buffer = "";
  for await (const text of body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)) {
    buffer += text;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) if (line.startsWith("data:")) yield JSON.parse(line.slice(5)) as Chunk;
  }
}

const TIMEOUT_MS = 180_000;
/** Google is often busy for a few seconds, and the free plan allows few requests a minute. A short wait is usually enough. */
const waits = () => (process.env.NODE_ENV === "test" ? [1, 1, 1] : [1_500, 4_000, 9_000]);

export function geminiAdapter(address: string, model: string, thinkingLevel: (typeof THINKING_LEVELS)[number]): Adapter {
  async function send(request: object, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const again = waits();
    for (;;) {
      let response: Response;
      try {
        // The gateway adds the key.
        response = await fetch(`${address}/v1beta/models/${model}:streamGenerateContent?alt=sse`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), signal });
        if (response.ok && response.body) return response.body;
      } catch (error) {
        if (signal.aborted && signal.reason?.name !== "TimeoutError") throw error;
        throw new ModelError(undefined, "no_answer");
      }
      const { failed, wait = 0 } = errorOf(response.status, parsed(await response.text().catch(() => "")).error);
      const passing = failed.code !== "quota_exceeded" && !failed.code.startsWith("connection_refresh") && [429, 500, 503, 504].includes(failed.status!);
      const next = passing && wait <= LONGEST_WAIT_MS ? again.shift() : undefined;
      if (next === undefined) throw failed;
      await new Promise((done) => setTimeout(done, Math.max(next, wait)));
      signal.throwIfAborted();
    }
  }

  return {
    format: "gemini",
    async *ask({ system, messages }) {
      const stopped = new AbortController();
      const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(TIMEOUT_MS)]);
      const content: Part[] = [];
      let finish = "";
      let blocked = false;
      try {
        const body = await send(
          {
            // Otherwise Google keeps a copy of every request for the owner of the key.
            store: false,
            systemInstruction: { parts: [{ text: system }] },
            contents: contentsOf(messages),
            tools: [{ functionDeclarations: declarations }],
            generationConfig: { maxOutputTokens: 16_000, thinkingConfig: { thinkingLevel } },
          },
          signal,
        );
        for await (const { candidates, promptFeedback, error } of chunksOf(body)) {
          if (error) throw errorOf(error.code ?? 500, error).failed;
          if (promptFeedback?.blockReason) blocked = true;
          const candidate = candidates?.[0];
          if (candidate?.finishReason) finish = candidate.finishReason;
          for (const part of candidate?.content?.parts ?? []) {
            if (part.functionCall) part.functionCall.id ??= `call_${content.length}`;
            const last = content.at(-1);
            const plain = (some?: Part) => typeof some?.text === "string" && !some.thoughtSignature && !some.thought;
            if (plain(part) && !part.text) continue;
            // Pieces of one text are joined. A piece with a signature stays by itself, because the two belong together.
            if (plain(part) && plain(last)) last!.text += part.text!;
            else content.push({ ...part });
            if (part.text && !part.thought) yield part.text;
          }
        }
      } catch (error) {
        // A line that is not whole.
        if (error instanceof SyntaxError) return { stop: "unfinished", calls: [], content };
        if (error instanceof ModelError || stopped.signal.aborted) throw error;
        throw new ModelError(undefined, "dropped");
      } finally {
        // Also when the person presses Stop, so that nothing goes on being written for nobody.
        stopped.abort();
      }
      const stop = blocked ? "declined" : (STOPS[finish] ?? "unfinished");
      const calls = content.flatMap(({ functionCall: call }) => (call ? [{ id: call.id!, name: call.name, input: call.args ?? {} }] : []));
      return stop === "answer" && calls.length ? { stop: "tools", calls, content } : { stop, calls: [], content };
    },
  };
}
