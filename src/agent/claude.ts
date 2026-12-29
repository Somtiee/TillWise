/** Claude, and any other service that speaks the same Messages interface. */
import Anthropic from "@anthropic-ai/sdk";
import { type Adapter, ModelError, type Stop } from "./model";
import { tools } from "./tools";

type Extras = Partial<Parameters<Anthropic["beta"]["messages"]["stream"]>[0]>;

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export const claudeExtras = (effort: (typeof EFFORTS)[number]): Extras => ({
  // A saved conversation is continued after the tools or the instructions have been improved. Claude then leaves out
  // its own earlier reasoning instead of refusing the conversation.
  thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
  output_config: { effort },
  cache_control: { type: "ephemeral" },
  fallbacks: "default",
  betas: ["thinking-binding-controls-2026-08-01", "server-side-fallback-2026-07-01"],
});

const STOPS: Record<string, Stop> = { end_turn: "answer", tool_use: "tools", refusal: "declined", max_tokens: "too_long" };

export function messagesAdapter(baseURL: string, model: string, extras: Extras = {}): Adapter {
  // The gateway replaces this placeholder with the real credential. The SDK will not send a request without a key.
  const client = new Anthropic({ baseURL, apiKey: "sprites", authToken: null });
  return {
    format: "messages",
    async *ask({ system, messages }) {
      try {
        const stream = client.beta.messages.stream({ model, max_tokens: 16_000, ...extras, system, tools, messages: messages as Anthropic.Beta.BetaMessageParam[] });
        for await (const event of stream) if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
        const { stop_reason, content } = await stream.finalMessage();
        return {
          stop: STOPS[stop_reason ?? ""] ?? "unfinished",
          calls: content.flatMap((block) => (block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [])),
          content,
        };
      } catch (error) {
        if (!(error instanceof Anthropic.APIError)) throw error;
        throw new ModelError(error.status, error.errorCode ?? JSON.stringify(error.error ?? ""));
      }
    },
  };
}
