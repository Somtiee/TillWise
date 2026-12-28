import Anthropic from "@anthropic-ai/sdk";
import { asc, eq } from "drizzle-orm";
import { conversations, messages } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { copilotSettings } from "./client";
import { findUngroundedAmounts } from "./grounding";
import { systemPrompt, turnContext } from "./prompt";
import { runTool, tools } from "./tools";

const MAX_STEPS = 12;

export type TurnEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; ok: boolean }
  | { type: "approval"; approvalId: string; level: "confirm" | "owner"; summary: string }
  | { type: "done"; conversationId: string; unverifiedAmounts: string[] };

const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });

async function openConversation(ctx: Ctx, conversationId: string | undefined, title: string) {
  return withTenant(scopeOf(ctx), async (tx) => {
    if (!conversationId) {
      const [created] = await tx
        .insert(conversations)
        .values({ businessId: ctx.business.id, userId: ctx.userId, title: title.slice(0, 80) })
        .returning({ id: conversations.id });
      return { id: created!.id, history: [] as Anthropic.MessageParam[] };
    }
    const [found] = await tx.select().from(conversations).where(eq(conversations.id, conversationId));
    // Conversations are private to the person who started them, even within a business.
    if (found?.userId !== ctx.userId) throw new AppError("not_found", "Conversation not found");
    const rows = await tx
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.position));
    return { id: conversationId, history: rows as Anthropic.MessageParam[] };
  });
}

async function append(ctx: Ctx, conversationId: string, history: Anthropic.MessageParam[], added: Anthropic.MessageParam[]) {
  const rows = added.map((message, index) => ({
    businessId: ctx.business.id,
    conversationId,
    position: history.length + index,
    role: message.role as "user" | "assistant",
    content: message.content,
  }));
  await withTenant(scopeOf(ctx), async (tx) => {
    const saved = await tx.insert(messages).values(rows).onConflictDoNothing().returning({ id: messages.id });
    // Thrown inside the transaction, so a clash with a second tab stores nothing at all.
    if (saved.length !== rows.length) throw new AppError("conflict", "This conversation is already answering a message");
  });
  history.push(...added);
}

/** Everything the model was given as fact: tool results and what the user typed. */
function sourcesOf(history: Anthropic.MessageParam[]): string[] {
  return history.flatMap(({ role, content }) => {
    if (role !== "user") return [];
    if (typeof content === "string") return [content];
    return content.flatMap((block) => {
      if (block.type === "text") return [block.text];
      return block.type === "tool_result" && typeof block.content === "string" ? [block.content] : [];
    });
  });
}

/**
 * One user message through to the copilot's final answer. The stored transcript is only ever
 * appended to, and a tool call is always stored together with its result, so a crash part-way
 * leaves a history that can still be continued.
 */
export async function* runTurn(
  requestCtx: Ctx,
  client: Anthropic,
  input: { conversationId?: string; text: string },
): AsyncGenerator<TurnEvent> {
  const conversation = await openConversation(requestCtx, input.conversationId, input.text);
  const { id: conversationId, history } = conversation;
  const ctx: Ctx = { ...requestCtx, conversationId };
  await append(ctx, conversationId, history, [
    { role: "user", content: [{ type: "text", text: turnContext(ctx) }, { type: "text", text: input.text }] },
  ]);

  const { model, effort } = copilotSettings();
  let answer = "";
  for (let step = 0; step < MAX_STEPS; step++) {
    let reply: Anthropic.Message;
    try {
      const stream = client.messages.stream({
        model,
        max_tokens: 16_000,
        thinking: { type: "adaptive" },
        output_config: { effort },
        cache_control: { type: "ephemeral" },
        system: systemPrompt(ctx),
        tools,
        messages: history,
      });
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          answer += event.delta.text;
          yield { type: "text", text: event.delta.text };
        }
      }
      reply = await stream.finalMessage();
    } catch (error) {
      if (!(error instanceof Anthropic.APIError)) throw error;
      console.error("Claude request failed", error.status, error.message);
      throw new AppError("unavailable", "The copilot can't be reached right now. Your records are not affected.");
    }

    // Tool calls are complete only when the model stopped to use them. Anything else that was cut
    // short is dropped, not stored and not run.
    if (reply.stop_reason === "end_turn") {
      await append(ctx, conversationId, history, [{ role: "assistant", content: reply.content }]);
      const unverifiedAmounts = findUngroundedAmounts(answer, sourcesOf(history), ctx.business.currency);
      yield { type: "done", conversationId, unverifiedAmounts };
      return;
    }
    if (reply.stop_reason !== "tool_use") {
      throw new AppError("unavailable", `The copilot could not finish its answer (${reply.stop_reason})`);
    }

    const calls = reply.content.filter((block) => block.type === "tool_use");
    const runs = await Promise.all(calls.map((call) => runTool(ctx, call)));
    await append(ctx, conversationId, history, [
      { role: "assistant", content: reply.content },
      { role: "user", content: runs.map((run) => run.block) },
    ]);
    for (const [index, { block, outcome }] of runs.entries()) {
      yield { type: "tool", name: calls[index]!.name, ok: !block.is_error };
      if (outcome?.status === "pending_approval") {
        yield { type: "approval", approvalId: outcome.approvalId, level: outcome.level, summary: outcome.summary };
      }
    }
  }
  throw new AppError("unavailable", "The copilot took too many steps. Try a more specific question.");
}
