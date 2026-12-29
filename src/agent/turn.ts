import type Anthropic from "@anthropic-ai/sdk";
import { asc, eq, sql } from "drizzle-orm";
import { conversations, messages } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import type { Outcome } from "@/core/operations";
import { evidenceFor } from "./evidence";
import type { TurnEvent } from "./events";
import { findUngroundedAmounts } from "./grounding";
import { systemPrompt, turnContext } from "./prompt";
import { dailyLimit, dailyLimitReached, type LiveModel, liveModel, modelAnswered, modelFailed } from "./provider";
import { answerFromRecords } from "./records";
import type { Engine, Shown } from "./shown";
import { callTool, toolBlock, tools } from "./tools";

const MAX_STEPS = 12;

export type { TurnEvent };
type ModelMessage = Anthropic.Beta.BetaMessageParam;
interface Row {
  role: "user" | "assistant";
  content: unknown;
  engine: Engine;
  shown?: Shown | { text: string };
}

const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });
const words = (text: string) => [{ type: "text" as const, text }];

/** A stored conversation. Rows are only ever added at the end. */
class Transcript {
  private constructor(private ctx: Ctx, readonly id: string, private rows: Row[]) {}

  static async open(ctx: Ctx, conversationId: string | undefined, title: string) {
    return withTenant(scopeOf(ctx), async (tx) => {
      if (!conversationId) {
        const [created] = await tx.insert(conversations).values({ businessId: ctx.business.id, userId: ctx.userId, title: title.slice(0, 80) }).returning({ id: conversations.id });
        return new Transcript(ctx, created!.id, []);
      }
      const [found] = await tx.select().from(conversations).where(eq(conversations.id, conversationId));
      // Conversations are private to the person who started them, even within a business.
      if (found?.userId !== ctx.userId) throw new AppError("not_found", "Conversation not found");
      const rows = await tx
        .select({ role: messages.role, content: messages.content, engine: messages.engine, shown: messages.shown })
        .from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.position));
      return new Transcript(ctx, conversationId, rows as Row[]);
    });
  }

  async add(...added: Row[]) {
    const values = added.map((row, index) => ({ ...row, businessId: this.ctx.business.id, conversationId: this.id, position: this.rows.length + index }));
    await withTenant(scopeOf(this.ctx), async (tx) => {
      const saved = await tx.insert(messages).values(values).onConflictDoNothing().returning({ id: messages.id });
      // Thrown inside the transaction, so a clash with a second tab stores nothing at all.
      if (saved.length !== values.length) throw new AppError("conflict", "This conversation is already answering a message");
    });
    this.rows.push(...added);
  }

  /** What the model is sent. Answers TILLWISE gave without it are not put in its mouth. */
  history(): ModelMessage[] {
    return this.rows.filter((row) => row.engine === "model").map(({ role, content }) => ({ role, content }) as ModelMessage);
  }

  /** The last question to the model, if it is this one and was never answered. */
  unanswered(text: string): Row[] | null {
    const at = this.rows.findLastIndex((row) => row.shown);
    const last = this.rows[at];
    return last?.role === "user" && last.engine === "model" && last.shown!.text === text ? this.rows.slice(at + 1) : null;
  }
}

/** Everything the model was given as fact: tool results and what the user typed. */
function sourcesOf(history: ModelMessage[]): string[] {
  return history.flatMap(({ role, content }) => {
    if (role !== "user") return [];
    if (typeof content === "string") return [content];
    return content.flatMap((block) => {
      if (block.type === "text") return [block.text];
      return block.type === "tool_result" && typeof block.content === "string" ? [block.content] : [];
    });
  });
}

type Pending = Extract<Outcome, { status: "pending_approval" }>;
const approvalEvent = ({ approvalId, summary, level, preview }: Pending): TurnEvent => ({
  type: "approval",
  approval: { id: approvalId, summary, level, preview, requestedVia: "agent", requestedBy: "you", requestedByMe: true },
});

/** Proposals already filed for a question that then failed. Asking again must show them, not file them twice. */
function filedIn(rows: Row[]): Pending[] {
  return rows.flatMap(({ role, content }) =>
    role !== "user" ? [] : (content as Anthropic.Beta.BetaContentBlockParam[]).flatMap((block) => {
      if (block.type !== "tool_result" || block.is_error || typeof block.content !== "string") return [];
      const value = JSON.parse(block.content) as Partial<Pending> | null;
      return value?.status === "pending_approval" ? [value as Pending] : [];
    }),
  );
}

/** One question through to its answer, by the owner's chosen model when there is one and from the records otherwise. */
export async function* runTurn(requestCtx: Ctx, input: { conversationId?: string; text: string; withoutAi?: boolean }): AsyncGenerator<TurnEvent> {
  const model = input.withoutAi ? null : await liveModel();
  if (model && !(await countQuestion(requestCtx))) throw dailyLimitReached();

  const transcript = await Transcript.open(requestCtx, input.conversationId, input.text);
  const ctx: Ctx = { ...requestCtx, conversationId: transcript.id };
  const engine: Engine = model ? "model" : "records";
  const shown: Shown = { text: "", engine, model: model?.name, cards: [], steps: [], approvals: [], unverified: [], suggestions: [] };

  const earlier = model && transcript.unanswered(input.text);
  if (!earlier) {
    await transcript.add({ role: "user", engine, shown: { text: input.text }, content: model ? [...words(turnContext(ctx)), ...words(input.text)] : words(input.text) });
  }
  yield { type: "start", conversationId: transcript.id, engine, model: model?.name };
  for (const pending of earlier ? filedIn(earlier) : []) yield keep(shown, approvalEvent(pending));

  for await (const event of model ? askModel(ctx, model, transcript, shown) : fromRecords(ctx, transcript, shown, input.text)) yield keep(shown, event);
  yield { type: "done", conversationId: transcript.id, engine: shown.engine, model: shown.model, unverifiedAmounts: shown.unverified, suggestions: shown.suggestions };
}

/** The saved answer is made of exactly what was sent to the screen. */
function keep(shown: Shown, event: TurnEvent): TurnEvent {
  if (event.type === "text") shown.text += event.text;
  if (event.type === "card") shown.cards.push(event.card);
  if (event.type === "approval") shown.approvals.push(event.approval.id);
  if (event.type === "tool" && event.state !== "running") shown.steps.push({ name: event.name, ok: event.state === "done" });
  return event;
}

const countQuestion = (ctx: Ctx) =>
  withTenant(scopeOf(ctx), async (tx) => (await tx.execute<{ allowed: boolean }>(sql`select app_count_paid_question(${dailyLimit()}) as allowed`)).rows[0]!.allowed);

async function* fromRecords(ctx: Ctx, transcript: Transcript, shown: Shown, text: string): AsyncGenerator<TurnEvent> {
  const reply = yield* answerFromRecords(ctx, text);
  yield { type: "text", text: reply.text };
  shown.engine = reply.engine;
  shown.suggestions = reply.suggestions ?? [];
  await transcript.add({ role: "assistant", engine: reply.engine, content: words(reply.text), shown });
}

/** A tool call is always stored together with its result, so a crash part-way leaves a history that can be continued. */
async function* askModel(ctx: Ctx, model: LiveModel, transcript: Transcript, shown: Shown): AsyncGenerator<TurnEvent> {
  const system = systemPrompt(ctx);
  for (let step = 0; step < MAX_STEPS; step++) {
    let reply: Anthropic.Beta.BetaMessage;
    try {
      const stream = model.stream({ system, tools, messages: transcript.history() });
      let begun = false;
      for await (const event of stream) {
        if (event.type !== "content_block_delta" || event.delta.type !== "text_delta") continue;
        const gap = !begun && shown.text ? "\n\n" : "";
        begun = true;
        yield { type: "text", text: gap + event.delta.text };
      }
      reply = await stream.finalMessage();
      modelAnswered();
    } catch (error) {
      throw modelFailed(error);
    }

    if (reply.stop_reason === "end_turn") {
      shown.unverified = findUngroundedAmounts(shown.text, sourcesOf(transcript.history()), ctx.business.currency);
      await transcript.add({ role: "assistant", engine: "model", content: reply.content, shown });
      return;
    }
    // Tool calls are complete only when the model stopped to use them. Anything cut short is dropped, not stored and not run.
    if (reply.stop_reason !== "tool_use") {
      const why: Record<string, string> = { refusal: `${model.name} declined to answer that.`, max_tokens: "The answer was too long to finish. Ask for a smaller part of it." };
      throw new AppError("unavailable", `${why[reply.stop_reason ?? ""] ?? `${model.name} could not finish its answer. Try again.`} Nothing was changed.`);
    }

    const calls = reply.content.filter((block) => block.type === "tool_use");
    for (const { id, name } of calls) yield { type: "tool", id, name, state: "running" };
    const results = await Promise.all(calls.map((call) => callTool(ctx, call)));
    await transcript.add(
      { role: "assistant", engine: "model", content: reply.content },
      { role: "user", engine: "model", content: results.map((result, index) => toolBlock(calls[index]!.id, result)) },
    );
    for (const [index, result] of results.entries()) {
      const { id, name, input } = calls[index]!;
      yield { type: "tool", id, name, state: result.ok ? "done" : "failed" };
      if (!result.ok) continue;
      const card = evidenceFor(ctx, name, input, result.value);
      if (card) yield { type: "card", card };
      if (result.outcome?.status === "pending_approval") yield approvalEvent(result.outcome);
    }
  }
  throw new AppError("unavailable", "The copilot took too many steps. Try a more specific question.");
}
