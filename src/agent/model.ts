/** What every model adapter gives and takes. Nothing outside an adapter knows which company's format is on the wire. */
import type Anthropic from "@anthropic-ai/sdk";

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** Why a model stopped. Tool calls may be run only after "tools": in every other case they may be cut short. */
export type Stop = "answer" | "tools" | "declined" | "too_long" | "unfinished";

export interface ModelReply {
  stop: Stop;
  calls: ToolCall[];
  /** Stored exactly as the model gave it, because its own reasoning has to be sent back untouched. */
  content: unknown[];
}

/** Questions and tool results are kept in one shape for every model. */
export type UserBlock = Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaToolResultBlockParam;
export type ModelMessage = { role: "user"; content: UserBlock[] } | { role: "assistant"; content: unknown[] };

export type Format = "messages" | "gemini";
export interface ModelRequest {
  system: string;
  messages: ModelMessage[];
}
export interface Adapter {
  format: Format;
  /** Yields the answer as it is written. */
  ask(request: ModelRequest): AsyncGenerator<string, ModelReply>;
}

/** Which model family wrote a stored answer. One family can't read another's reasoning or tool calls. */
export const formatOf = (content: unknown[]): Format =>
  content.some((block) => ["model_output", "thought", "function_call"].includes((block as { type: string }).type)) ? "gemini" : "messages";

/** A request that did not lead to an answer. No status means that nothing answered at all. */
export class ModelError extends Error {
  constructor(readonly status: number | undefined, readonly code: string) {
    super(`Model request failed: ${status ?? "no answer"} ${code}`);
  }
}
