/** Saved copilot conversations, for the screens. Each one is private to the person who had it, even inside a business. */
import { and, asc, desc, eq, exists, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { ConversationMessage, Shown } from "@/agent/shown";
import { approvals, conversations, messages, users } from "@/db/schema";
import { AppError } from "@/core/errors";
import { defineQuery } from "@/core/operations";
import { visiblePreview } from "@/core/preview";
import { idInput, limitInput } from "./shared";

export const listConversations = defineQuery({
  name: "list_conversations",
  description: "Your own conversations with the copilot, newest first.",
  input: z.object({ limit: limitInput }),
  minRole: "staff",
  copilot: false,
  async run(ctx, input) {
    return ctx.tx
      .select({ id: conversations.id, title: conversations.title, at: conversations.createdAt })
      .from(conversations)
      .where(
        and(
          eq(conversations.userId, ctx.userId),
          exists(ctx.tx.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversations.id), isNotNull(messages.shown)))),
        ),
      )
      .orderBy(desc(conversations.createdAt))
      .limit(input.limit);
  },
});

export const getConversation = defineQuery({
  name: "get_conversation",
  description: "One of your own conversations as it was shown, with what has happened since to anything it proposed.",
  input: z.object({ conversationId: idInput }),
  minRole: "staff",
  copilot: false,
  async run(ctx, input) {
    const [conversation] = await ctx.tx.select().from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.userId, ctx.userId)));
    if (!conversation) throw new AppError("not_found", "Conversation not found");
    const rows = await ctx.tx
      .select({ role: messages.role, shown: messages.shown })
      .from(messages)
      .where(and(eq(messages.conversationId, conversation.id), isNotNull(messages.shown)))
      .orderBy(asc(messages.position));
    const ids = rows.flatMap((row) => (row.role === "assistant" ? (row.shown as Shown).approvals : []));
    const proposals = ids.length
      ? await ctx.tx.select({ approval: approvals, email: users.email }).from(approvals).innerJoin(users, eq(users.id, approvals.requestedBy)).where(inArray(approvals.id, ids))
      : [];
    const thread: ConversationMessage[] = [];
    for (const { role, shown } of rows) {
      if (role === "user") {
        const { text } = shown as { text: string };
        const last = thread.at(-1);
        // A question asked again after a failure is one question.
        if (last?.role !== "user" || last.text !== text) thread.push({ role, text });
        continue;
      }
      const answer = shown as Shown;
      const mine = answer.approvals.flatMap((id) => proposals.find(({ approval }) => approval.id === id) ?? []);
      thread.push({
        ...answer,
        role: "assistant",
        approvals: mine
          .filter(({ approval }) => approval.status === "pending")
          .map(({ approval, email }) => ({
            id: approval.id, summary: approval.summary, level: approval.level, preview: visiblePreview(ctx, approval.preview),
            requestedVia: approval.requestedVia, requestedBy: email, requestedByMe: approval.requestedBy === ctx.userId,
          })),
        decided: mine
          .filter(({ approval }) => approval.status !== "pending")
          .map(({ approval }) => ({ summary: approval.summary, decision: approval.status === "rejected" ? ("reject" as const) : ("approve" as const) })),
      });
    }
    return { id: conversation.id, title: conversation.title, messages: thread };
  },
});
