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
import { type Format, formatOf, type ModelMessage, type ModelReply, type UserBlock } from "./model";
import { dailyLimit, type LiveModel, liveModel, modelAnswered, modelFailed } from "./provider";
import { answerFromRecords } from "./records";
import type { Engine, Shown } from "./shown";
import { callTool, toolBlock } from "./tools";

const MAX_STEPS = 12;

export type { TurnEvent };
interface Row {
  role: "user" | "assistant";
  content: unknown[];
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

  get length() {
    return this.rows.length;
  }

  /**
   * What the model is sent. Answers TILLWISE gave without it are not put in its mouth, and where another company's model
   * answered it is given the words but not the workings, which it could not read.
   */
  history(format: Format): ModelMessage[] {
    const asked = this.rows.filter((row) => row.engine === "model");
    const starts = asked.flatMap((row, index) => (row.role === "user" && row.shown ? [index] : []));
    return starts.flatMap((start, index) => {
      const turn = asked.slice(start, starts[index + 1]);
      const last = turn.at(-1)!;
      const rows = turn.every((row) => row.role === "user" || formatOf(row.content) === format)
        ? turn
        : [turn[0]!, ...(last.role === "assistant" && last.shown ? [{ ...last, content: words(last.shown.text) }] : [])];
      return rows.map(({ role, content }) => ({ role, content }) as ModelMessage);
    });
  }

  /** What came after the last question to the model, if it is this one and was never answered. */
  unanswered(text: string, format: Format): Row[] | null {
    const at = this.rows.findLastIndex((row) => row.shown);
    const last = this.rows[at];
    if (last?.role !== "user" || last.engine !== "model" || last.shown!.text !== text) return null;
    const since = this.rows.slice(at + 1);
    return since.every((row) => row.role === "user" || formatOf(row.content) === format) ? since : null;
  }
}

/** Everything the model was given as fact: tool results and what the user typed. */
function sourcesOf(history: ModelMessage[]): string[] {
  return history.flatMap(({ role, content }) => {
    if (role !== "user") return [];
    return content.flatMap((block) => {
      if (block.type === "text") return [block.text];
      return block.type === "tool_result" && typeof block.content === "string" ? [block.content] : [];
    });
  });
}

type Pending = Extract<Outcome, { status: "pending_approval" }>;
const approvalEvent = ({ approvalId, summary, level, preview }: Pending): TurnEvent => ({
  type: "approval",
  approval: { id: approvalId, summary, level, preview, requestedVia: "agent", requestedBy: "you", requestedByMe: true, canApprove: level === "confirm", canReject: true },
});

/** Proposals already filed for a question that then failed. Asking again must show them, not file them twice. */
function filedIn(rows: Row[]): Pending[] {
  return rows.flatMap(({ role, content }) =>
    role !== "user" ? [] : (content as UserBlock[]).flatMap((block) => {
      if (block.type !== "tool_result" || block.is_error || typeof block.content !== "string") return [];
      const value = JSON.parse(block.content) as Partial<Pending> | null;
      return value?.status === "pending_approval" ? [value as Pending] : [];
    }),
  );
}

/** One question through to its answer, by a model when this business may use one and from the records otherwise. */
export async function* runTurn(requestCtx: Ctx, input: { conversationId?: string; text: string; withoutAi?: boolean }): AsyncGenerator<TurnEvent> {
  const live = input.withoutAi ? null : await liveModel(requestCtx.business);
  const model = live && !live.usedUp && (await countQuestion(requestCtx)) ? live : null;

  const transcript = await Transcript.open(requestCtx, input.conversationId, input.text);
  const ctx: Ctx = { ...requestCtx, conversationId: transcript.id };
  const engine: Engine = model ? "model" : "records";
  const shown: Shown = { text: "", engine, model: model?.name, cards: [], steps: [], approvals: [], unverified: [], suggestions: [] };

  const earlier = model && transcript.unanswered(input.text, model.adapter.format);
  if (!earlier) {
    await transcript.add({ role: "user", engine, shown: { text: input.text }, content: model ? [...words(turnContext(ctx)), ...words(input.text)] : words(input.text) });
  }
  yield { type: "start", conversationId: transcript.id, engine, model: model?.name };
  for (const pending of earlier ? filedIn(earlier) : []) yield keep(shown, approvalEvent(pending));

  const answered = model ? yield* kept(shown, askModel(ctx, model, transcript, shown)) : false;
  if (!answered) yield* kept(shown, fromRecords(ctx, transcript, shown, input.text, live?.name));
  yield { type: "done", conversationId: transcript.id, engine: shown.engine, model: shown.model, unverifiedAmounts: shown.unverified, suggestions: shown.suggestions };
}

async function* kept<Result>(shown: Shown, events: AsyncGenerator<TurnEvent, Result>): AsyncGenerator<TurnEvent, Result> {
  try {
    for (;;) {
      const { done, value } = await events.next();
      if (done) return value;
      yield keep(shown, value);
    }
  } finally {
    // Stops the model too when the person presses Stop.
    await events.return(undefined as never);
  }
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

/** `usedUp` names the model that would have answered if there were questions left for it. */
async function* fromRecords(ctx: Ctx, transcript: Transcript, shown: Shown, text: string, usedUp?: string): AsyncGenerator<TurnEvent, void> {
  const reply = yield* answerFromRecords(ctx, text);
  yield { type: "text", text: (usedUp ? `There are no ${usedUp} questions left for now, so TILLWISE answered this one without AI.\n\n` : "") + reply.text };
  shown.engine = reply.engine;
  shown.model = undefined;
  shown.suggestions = reply.suggestions ?? [];
  await transcript.add({ role: "assistant", engine: reply.engine, content: words(reply.text), shown });
}

/**
 * A tool call is always stored together with its result, so a crash part-way leaves a history that can be continued.
 * Returns false when the provider had no questions left and nothing had been shown, so TILLWISE can answer instead.
 */
async function* askModel(ctx: Ctx, model: LiveModel, transcript: Transcript, shown: Shown): AsyncGenerator<TurnEvent, boolean> {
  const system = systemPrompt(ctx);
  for (let step = 0; step < MAX_STEPS; step++) {
    let reply: ModelReply;
    const answer = model.adapter.ask({ system, messages: transcript.history(model.adapter.format) });
    try {
      let begun = false;
      for (;;) {
        const { done, value } = await answer.next();
        if (done) {
          reply = value;
          break;
        }
        const gap = !begun && shown.text ? "\n\n" : "";
        begun = true;
        yield { type: "text", text: gap + value };
      }
      modelAnswered();
    } catch (failure) {
      const { state, error } = modelFailed(failure);
      if (state === "usage_limit" && !shown.text && !shown.steps.length && !shown.approvals.length) return false;
      throw error;
    } finally {
      await answer.return(undefined as never);
    }

    if (reply.stop === "answer" && shown.text.trim()) {
      shown.unverified = findUngroundedAmounts(shown.text, sourcesOf(transcript.history(model.adapter.format)), ctx.business.currency);
      await transcript.add({ role: "assistant", engine: "model", content: reply.content, shown });
      return true;
    }
    // Tool calls are complete only when the model stopped to use them. Anything cut short is dropped, not stored and not run.
    if (reply.stop !== "tools") {
      const why: Record<string, string> = { declined: `${model.name} declined to answer that.`, too_long: "The answer was too long to finish. Ask for a smaller part of it." };
      throw new AppError("unavailable", `${why[reply.stop] ?? `${model.name} could not finish its answer. Try again.`} Nothing was changed.`);
    }

    const { calls } = reply;
    // Not every provider's ids are unique for good, and a repeated one would replay an older request.
    const keys = calls.map(({ id }) => `${transcript.id}:${transcript.length}:${id}`);
    for (const [index, { name }] of calls.entries()) yield { type: "tool", id: keys[index]!, name, state: "running" };
    const results = await Promise.all(calls.map((call, index) => callTool(ctx, { ...call, id: keys[index]! })));
    await transcript.add(
      { role: "assistant", engine: "model", content: reply.content },
      { role: "user", engine: "model", content: results.map((result, index) => toolBlock(calls[index]!.id, result)) },
    );
    for (const [index, result] of results.entries()) {
      const { name, input } = calls[index]!;
      yield { type: "tool", id: keys[index]!, name, state: result.ok ? "done" : "failed" };
      if (!result.ok) continue;
      const card = evidenceFor(ctx, name, input, result.value);
      if (card) yield { type: "card", card };
      if (result.outcome?.status === "pending_approval") yield approvalEvent(result.outcome);
    }
  }
  throw new AppError("unavailable", "The copilot took too many steps. Try a more specific question.");
}
