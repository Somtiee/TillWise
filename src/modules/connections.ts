/** What is known about the services TILLWISE uses for this business: how each last answered, in words that are safe to show. */
import { log } from "@/core/log";
import { and, asc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { connectionActivity, documents } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx, TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery } from "@/core/operations";
import { idInput } from "./shared";

export type Provider = "box" | "pinecone" | "deepgram" | "workos";
export type Work = "upload" | "version" | "download" | "check" | "index" | "search" | "clear" | "transcribe" | "speak" | "invite" | "revoke" | "remove";

const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });

/** Not a command, because it is not part of the business's records: it would bury their history under every download. */
async function note(ctx: Ctx, provider: Provider, operation: Work, error: string | null) {
  const now = new Date();
  const outcome = error === null ? { lastOkAt: now } : { lastError: error.slice(0, 300), lastErrorAt: now };
  await withTenant(scopeOf(ctx), (tx) =>
    tx.insert(connectionActivity)
      .values({ businessId: ctx.business.id, provider, operation, succeeded: error === null ? 1 : 0, ...outcome })
      .onConflictDoUpdate({
        target: [connectionActivity.businessId, connectionActivity.provider, connectionActivity.operation],
        set: { ...outcome, ...(error === null && { succeeded: sql`${connectionActivity.succeeded} + 1` }) },
      }),
  );
}

/** Does something with a partner's service and keeps note of how it went. Only an AppError's words are kept, because those are TILLWISE's own. */
export async function tracked<T>(ctx: Ctx, provider: Provider, operation: Work, work: () => Promise<T>): Promise<T> {
  const keep = (error: string | null) => note(ctx, provider, operation, error).catch((failure) => log("error", "connection activity was not noted", { error: failure }));
  try {
    const result = await work();
    await keep(null);
    return result;
  } catch (error) {
    await keep(error instanceof AppError ? error.message : "It failed in a way TILLWISE did not expect");
    throw error;
  }
}

export const connectionHistory = defineQuery({
  name: "connection_history",
  description: "How the connected services last answered for this business.",
  input: z.object({}),
  minRole: "manager",
  copilot: false,
  async run(ctx) {
    const rows = await ctx.tx.select().from(connectionActivity).orderBy(asc(connectionActivity.provider), asc(connectionActivity.operation));
    const [files] = await ctx.tx
      .select({ inBox: sql<number>`count(*) filter (where ${documents.storageProvider} = 'box')::int`, elsewhere: sql<number>`count(*) filter (where ${documents.storageProvider} <> 'box')::int` })
      .from(documents).where(isNotNull(documents.storageId));
    return { activity: rows.map(({ provider, operation, succeeded, lastOkAt, lastError, lastErrorAt }) => ({ provider, operation, succeeded, lastOkAt, lastError, lastErrorAt })), files: files! };
  },
});

/** For a run of files being moved. Oldest first, so a second try goes on where the last one stopped. */
export const filesOutside = async (ctx: TxCtx, provider: string, limit: number) =>
  ctx.tx
    .select({ id: documents.id, fileName: documents.fileName, kind: documents.kind, mimeType: documents.mimeType, sha256: documents.sha256, provider: documents.storageProvider, storageId: documents.storageId })
    .from(documents).where(and(isNotNull(documents.storageId), ne(documents.storageProvider, provider))).orderBy(asc(documents.createdAt)).limit(limit);

/** Internal: src/documents/move.ts has copied the bytes and checked them. */
export const relocateDocument = defineCommand({
  name: "relocate_document",
  description: "Note that a document's file is now kept somewhere else.",
  input: z.object({ documentId: idInput, from: z.string().min(1), storageProvider: z.string().min(1), storageId: z.string().min(1) }),
  minRole: "owner",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: "Move a file", sensitive: null };
  },
  async run(ctx, { documentId, from, storageProvider, storageId }) {
    const [moved] = await ctx.tx.update(documents).set({ storageProvider, storageId, updatedAt: new Date() }).where(and(eq(documents.id, documentId), eq(documents.storageProvider, from))).returning({ id: documents.id });
    if (!moved) throw new AppError("conflict", "This file was already moved");
    return { result: { documentId }, audit: { action: "document.moved", entityType: "document", entityId: documentId, details: { from, to: storageProvider } } };
  },
});
