/**
 * Google's Gemini through its Interactions API, by plain HTTP. The whole conversation is sent each time with store: false,
 * so Google is asked to keep no copy of it for later.
 * https://aistudio.google.com/docs/function-calling#stateless-function-calling
 */
import { type Adapter, ModelError, type ModelMessage, type Stop, type ToolCall } from "./model";
import { tools } from "./tools";

export const THINKING_LEVELS = ["minimal", "low", "medium", "high", "xhigh"] as const;

interface Step {
  type: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  signature?: string;
  content?: { type: string; text?: string }[];
  summary?: unknown[];
}
interface Event {
  event_type: string;
  index?: number;
  step?: Step;
  delta?: { type: string; text?: string; arguments?: string; signature?: string; content?: unknown };
  interaction?: { status: string };
  error?: { code?: string };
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

const declarations = tools.map(({ name, description, input_schema }) => ({ type: "function", name, description, parameters: plainSchema(input_schema as Schema) }));

const text = (value: string) => [{ type: "text", text: value }];

export function stepsOf(messages: ModelMessage[]): object[] {
  return messages.flatMap(({ role, content }): object[] => {
    // Its own steps go back exactly as they came. Plain text is an answer that another model once gave.
    if (role === "assistant") return content.map((block) => ((block as { type: string }).type === "text" ? { type: "model_output", content: [block] } : (block as object)));
    const words = content.flatMap((block) => (block.type === "text" ? text(block.text) : []));
    const results = content.flatMap((block) =>
      block.type === "tool_result" ? [{ type: "function_result", call_id: block.tool_use_id, result: text(block.content as string), is_error: block.is_error ?? false }] : [],
    );
    return words.length ? [...results, { type: "user_input", content: words }] : results;
  });
}

const BLOCKED = ["safety", "recitation", "language", "prohibited_content", "spii", "blocklist", "content_blocked"];
const GARBLED = ["malformed_function_call", "malformed_tool_call", "unexpected_tool_call", "too_many_tool_calls", "missing_thought_signature"];
/** An error inside a stream has a code and no HTTP status. */
const STATUS: Record<string, number> = {
  invalid_request: 400, failed_precondition: 400, authentication: 401, payment_required: 402, permission_denied: 403, not_found: 404, model_not_found: 404,
  rate_limit_exceeded: 429, quota_exceeded: 429, too_many_requests: 429, service_unavailable: 503, deadline_exceeded: 504, gateway_timeout: 504,
};

/** Google's own errors carry an object, the Sprites gateway's a word. */
function codeOf(body: string): string {
  try {
    const { error } = JSON.parse(body) as { error?: string | { code?: unknown; status?: string } };
    if (typeof error === "string") return error;
    return typeof error?.code === "string" ? error.code : (error?.status?.toLowerCase() ?? "");
  } catch {
    return "";
  }
}

async function* eventsOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Event> {
  let buffer = "";
  for await (const chunk of body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)) {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (data.startsWith("{")) yield JSON.parse(data) as Event;
    }
  }
}

const TIMEOUT_MS = 180_000;
/** The free plan allows few requests a minute, and one question takes several. A short wait is usually enough. */
const waits = () => (process.env.NODE_ENV === "test" ? [1, 1] : [2_000, 6_000]);

export function geminiAdapter(address: string, model: string, thinking_level: (typeof THINKING_LEVELS)[number]): Adapter {
  async function send(request: object, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const again = waits();
    for (;;) {
      let failed: ModelError;
      try {
        // The gateway adds the key.
        const response = await fetch(`${address}/v1beta/interactions?alt=sse`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), signal });
        if (response.ok && response.body) return response.body;
        failed = new ModelError(response.status, codeOf(await response.text()));
      } catch (error) {
        if (signal.aborted && signal.reason?.name !== "TimeoutError") throw error;
        throw new ModelError(undefined, "no_answer");
      }
      const passing = (failed.status === 429 && failed.code !== "quota_exceeded") || [500, 503, 504].includes(failed.status!) && !failed.code.startsWith("connection_refresh");
      const wait = passing ? again.shift() : undefined;
      if (wait === undefined) throw failed;
      await new Promise((done) => setTimeout(done, wait));
    }
  }

  return {
    format: "gemini",
    async *ask({ system, messages }) {
      const stopped = new AbortController();
      const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(TIMEOUT_MS)]);
      const steps: Step[] = [];
      const typed: string[] = [];
      let status = "";
      const end = (stop: Stop, calls: ToolCall[] = []) => ({ stop, calls, content: steps.filter(Boolean) });
      try {
        const body = await send({ model, store: false, stream: true, system_instruction: system, input: stepsOf(messages), tools: declarations, generation_config: { thinking_level, max_output_tokens: 16_000 } }, signal);
        for await (const { event_type, index = 0, step, delta, interaction, error } of eventsOf(body)) {
          if (event_type === "error") {
            const code = error?.code ?? "";
            if (BLOCKED.includes(code)) return end("declined");
            if (GARBLED.includes(code)) return end("unfinished");
            throw new ModelError(STATUS[code] ?? 500, code);
          }
          if (event_type === "interaction.completed") status = interaction!.status;
          if (event_type === "step.start") steps[index] = step!;
          const open = steps[index];
          if (event_type !== "step.delta" || !open) continue;
          if (delta!.type === "text" && delta!.text) {
            const last = (open.content ??= []).at(-1);
            if (last?.type === "text") last.text += delta!.text;
            else open.content.push({ type: "text", text: delta!.text });
            yield delta!.text;
          }
          if (delta!.type === "arguments_delta") typed[index] = (typed[index] ?? "") + (delta!.arguments ?? "");
          if (delta!.type === "thought_signature") open.signature = (open.signature ?? "") + (delta!.signature ?? "");
          if (delta!.type === "thought_summary") (open.summary ??= []).push(delta!.content);
        }
        for (const [index, json] of typed.entries()) if (json) steps[index]!.arguments = JSON.parse(json);
      } catch (error) {
        // Tool details that are not whole JSON, or a line that is not.
        if (error instanceof SyntaxError) return end("unfinished");
        if (error instanceof ModelError || stopped.signal.aborted) throw error;
        throw new ModelError(undefined, "dropped");
      } finally {
        // Also when the person presses Stop, so that nothing goes on being written for nobody.
        stopped.abort();
      }
      const calls = steps.filter((step) => step?.type === "function_call").map(({ id, name, arguments: input }) => ({ id: id!, name: name!, input: input ?? {} }));
      if (status === "requires_action" && calls.length) return end("tools", calls);
      if (status === "completed") return end("answer");
      return end(status === "incomplete" ? "too_long" : "unfinished");
    },
  };
}
