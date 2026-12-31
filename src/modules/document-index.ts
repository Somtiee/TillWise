/**
 * Keeping Pinecone's copy in step with the documents. The state of each copy is on the document, beside its own status.
 * The slow part always runs outside a transaction, after the change that called for it is saved.
 */
import { log } from "@/core/log";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { businesses, customers, documentCategories, documentChunks, documents, suppliers } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx, TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery } from "@/core/operations";
import { categoryName, type SearchStatus } from "@/documents/categories";
import { DETAILS, passagesOf } from "@/documents/passages";
import { mayIndex, SEARCH_TERMS } from "@/documents/search-terms";
import { forgetNamespace, keepPassages, pineconeStatus } from "@/integrations/pinecone";
import { tracked } from "./connections";
import { loadDocument } from "./documents";
import { idInput } from "./shared";

export const namespaceOf = (businessId: string) => `biz-${businessId}`;
const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });

/** Both have to be true before a word is sent: the owner allows it, and the connector lets this server in. */
export const searchByMeaning = async (ctx: Ctx) => mayIndex(ctx.business) && (await pineconeStatus()).state === "connected";

const STUCK = sql`now() - interval '5 minutes'`;
const waiting = or(inArray(documents.searchStatus, ["pending", "stale"]), and(eq(documents.searchStatus, "processing"), lt(documents.searchAt, STUCK)));
const live = and(isNotNull(documents.storageId), isNull(documents.archivedAt));
/** Its text arrives when the reading ends, and the end of the reading asks for the indexing. */
const settled = sql`${documents.status} not in ('uploading', 'processing')`;

/** For every change to what the copy says about a document. A copy being made at this moment counts as out of date too. */
export async function outOfDate(ctx: TxCtx, documentId: string) {
  await ctx.tx.update(documents).set({ searchStatus: "stale" }).where(and(eq(documents.id, documentId), inArray(documents.searchStatus, ["indexed", "processing"])));
}

/** Makes the copy of one document if it is waiting for one. Its failures are kept on the document, never thrown. */
async function indexOne(ctx: Ctx, documentId: string): Promise<SearchStatus | null> {
  const claimed = await withTenant(scopeOf(ctx), async (tx) => {
    // Asked again here, because the owner may have switched it off since this work was started.
    const [business] = await tx.select({ preferences: businesses.preferences }).from(businesses).where(eq(businesses.id, ctx.business.id));
    if (!business || !mayIndex({ isDemo: ctx.business.isDemo, preferences: business.preferences })) return null;
    const [claim] = await tx.update(documents).set({ searchStatus: "processing", searchError: null, searchAt: new Date() }).where(and(eq(documents.id, documentId), waiting, live, settled)).returning({ id: documents.id });
    if (!claim) return null;
    const [row] = await tx
      .select({ document: documents, custom: documentCategories.name, supplier: suppliers.name, customer: customers.name })
      .from(documents)
      .leftJoin(documentCategories, eq(documentCategories.id, documents.categoryId))
      .leftJoin(suppliers, eq(suppliers.id, documents.supplierId))
      .leftJoin(customers, eq(customers.id, documents.customerId))
      .where(eq(documents.id, documentId));
    const chunks = await tx.select({ position: documentChunks.position, page: documentChunks.page, content: documentChunks.content }).from(documentChunks).where(eq(documentChunks.documentId, documentId)).orderBy(asc(documentChunks.position));
    return { ...row!, chunks };
  });
  if (!claimed) return null;
  const { document, custom, supplier, customer, chunks } = claimed;
  const finish = (status: SearchStatus, more: { searchError?: string; searchParts?: number }) =>
    withTenant(scopeOf(ctx), async (tx) => {
      // If someone changed the document meanwhile it is "stale" by now, and stays so.
      await tx.update(documents).set({ searchStatus: status, searchAt: new Date(), ...more }).where(and(eq(documents.id, documentId), eq(documents.searchStatus, "processing")));
      const [now] = await tx.select({ status: documents.searchStatus }).from(documents).where(eq(documents.id, documentId));
      return now!.status;
    });
  try {
    // Every passage starts by saying what it is from, so "the rice quotation" finds a price list that never uses either word.
    const heading = [`${custom ?? categoryName(document.kind)}: ${document.title}`, supplier && `Supplier: ${supplier}`, customer && `Customer: ${customer}`, document.reference && `Number: ${document.reference}`, document.documentDate && `Date: ${document.documentDate}`].filter(Boolean).join(". ");
    const about = {
      business_id: ctx.business.id, document_id: document.id, category: document.categoryId ?? document.kind, uploaded_on: document.createdAt.toISOString().slice(0, 10), file_name: document.fileName,
      ...(document.supplierId && { supplier_id: document.supplierId }), ...(document.customerId && { customer_id: document.customerId }), ...(document.documentDate && { document_date: document.documentDate }), ...(document.reference && { reference: document.reference }),
    };
    const records = [
      { id: `${document.id}:${DETAILS}`, text: `${heading}. ${document.notes ?? ""}`.trim(), about },
      ...passagesOf(document.id, chunks).map(({ id, page, text }) => ({ id, text: `${heading}\n${text}`, about: { ...about, ...(page !== null && { page }) } })),
    ];
    await tracked(ctx, "pinecone", "index", () => keepPassages(namespaceOf(ctx.business.id), records));
    return await finish("indexed", { searchParts: records.length });
  } catch (error) {
    if (!(error instanceof AppError)) log("error", "indexing failed", { document: documentId, error });
    return finish("failed", { searchError: error instanceof AppError ? error.message : "Indexing did not work. Try again" });
  }
}

/** After a change to one document. Does nothing where searching by meaning is off, and the document stays marked as waiting. */
export async function refreshCopy(ctx: Ctx, documentId: string): Promise<void> {
  if (!(await searchByMeaning(ctx))) return;
  // Changed while it was being indexed: once more is enough, because the next change asks again.
  if ((await indexOne(ctx, documentId)) === "stale") await indexOne(ctx, documentId);
}

/** Everything still waiting, newest first. Stops at the first failure that would meet every other document as well. */
async function catchUp(ctx: Ctx): Promise<void> {
  if (!(await searchByMeaning(ctx))) return;
  const ids = await withTenant(scopeOf(ctx), (tx) => tx.select({ id: documents.id }).from(documents).where(and(waiting, live, settled)).orderBy(desc(documents.createdAt)).limit(2_000));
  for (const { id } of ids) if ((await indexOne(ctx, id)) === "failed") return;
}

const underway = async (ctx: Ctx) =>
  withTenant(scopeOf(ctx), async (tx) => (await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.searchStatus, "processing"), sql`${documents.searchAt} > now() - interval '1 minute'`)).limit(1)).length > 0);

async function requireOn(ctx: Ctx) {
  if (!mayIndex(ctx.business)) throw new AppError("invalid", "Search by meaning is off for this business. The owner can switch it on in Settings, under Connections");
  const { state, detail } = await pineconeStatus();
  if (state !== "connected") throw new AppError("unavailable", `Pinecone is not ready. ${detail}`);
}

async function loadLive(ctx: TxCtx, documentId: string) {
  const document = await loadDocument(ctx, documentId);
  if (!document.storageId || document.archivedAt) throw new AppError("conflict", "Only a stored document that is not archived can be indexed");
  if (document.status === "processing") throw new AppError("conflict", "This document is still being read. It is indexed right after");
  return document;
}

export const indexBusinessDocument = defineCommand({
  name: "index_business_document",
  description: "Add one document that is not indexed yet, or whose indexing failed, to the search by meaning. It changes no record and takes a few seconds in the background.",
  input: z.object({ documentId: idInput }),
  minRole: "staff",
  financial: false,
  harmless: () => true,
  async prepare(ctx, input) {
    await requireOn(ctx);
    const document = await loadLive(ctx, input.documentId);
    if (document.searchStatus === "indexed") throw new AppError("conflict", "It is indexed already. Use reindex_document to do it again");
    return { input, summary: `Index ${document.title}`, sensitive: null };
  },
  run: (ctx, { documentId }) => markWaiting(ctx, documentId, "document.index_asked"),
  afterwards: (ctx, { documentId }) => refreshCopy(ctx, documentId),
});

export const reindexDocument = defineCommand({
  name: "reindex_document",
  description: "Index one document for the search by meaning again, when its copy is out of date, failed, or cannot be found. It changes no record.",
  input: z.object({ documentId: idInput }),
  minRole: "staff",
  financial: false,
  harmless: () => true,
  async prepare(ctx, input) {
    await requireOn(ctx);
    const document = await loadLive(ctx, input.documentId);
    return { input, summary: `Index ${document.title} again`, sensitive: null };
  },
  run: (ctx, { documentId }) => markWaiting(ctx, documentId, "document.reindex_asked"),
  afterwards: (ctx, { documentId }) => refreshCopy(ctx, documentId),
});

async function markWaiting(ctx: TxCtx, documentId: string, action: string) {
  const document = await loadLive(ctx, documentId);
  const searchStatus = document.searchParts === null ? "pending" : "stale";
  await ctx.tx.update(documents).set({ searchStatus, searchError: null }).where(eq(documents.id, documentId));
  return { result: { documentId, searchStatus }, audit: { action, entityType: "document", entityId: documentId, details: {} } };
}

export const indexWaitingDocuments = defineCommand({
  name: "index_waiting_documents",
  description: "Index every document that waits for it or failed before.",
  input: z.object({}),
  minRole: "manager",
  copilot: false,
  financial: false,
  // It refreshes the search copy of documents the owner already agreed to index, so scheduled work may ask for it.
  harmless: () => true,
  async prepare(ctx, input) {
    await requireOn(ctx);
    return { input, summary: "Index the documents that are waiting", sensitive: null };
  },
  async run(ctx) {
    await ctx.tx.update(documents).set({ searchStatus: "pending", searchError: null }).where(eq(documents.searchStatus, "failed"));
    const [total] = await ctx.tx.select({ waiting: count() }).from(documents).where(and(waiting, live));
    return { result: { waiting: total!.waiting }, audit: { action: "document_search.catch_up", entityType: "business", entityId: ctx.business.id, details: { waiting: total!.waiting } } };
  },
  afterwards: (ctx) => catchUp(ctx),
});

export const setDocumentSearch = defineCommand({
  name: "set_document_search",
  description: "Allow or stop sending this business's documents to Pinecone, for searching by meaning.",
  input: z.object({ on: z.boolean(), agreedTo: z.string().max(40).optional().describe("The terms the owner was shown and ticked") }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    if (input.on) {
      const { state, detail } = await pineconeStatus();
      if (state !== "connected") throw new AppError("unavailable", `Pinecone is not ready. ${detail}`);
      if (input.agreedTo !== SEARCH_TERMS.id) throw new AppError("conflict", "The terms have changed. Open this page again and read them before you switch it on");
    }
    return { input, summary: input.on ? "Switch search by meaning on" : "Switch search by meaning off", sensitive: null };
  },
  async run(ctx, { on }) {
    const documentSearch = on ? SEARCH_TERMS.id : "off";
    await ctx.tx.update(businesses).set({ preferences: sql`${businesses.preferences} || ${JSON.stringify({ documentSearch })}::jsonb` }).where(eq(businesses.id, ctx.business.id));
    return { result: { on }, audit: { action: on ? "business.document_search_allowed" : "business.document_search_stopped", entityType: "business", entityId: ctx.business.id, details: { terms: documentSearch } } };
  },
  async afterwards(ctx, { on }) {
    const now: Ctx = { ...ctx, business: { ...ctx.business, preferences: { ...ctx.business.preferences, documentSearch: on ? SEARCH_TERMS.id : "off" } } };
    if (on) return catchUp(now);
    // Only what is really gone is shown as gone. If this fails, the documents still say "indexed" and the page offers it again.
    if ((await pineconeStatus()).state !== "connected") return;
    // One that is on its way now would land after the deleting, so it is waited for. No new one starts.
    for (let tries = 0; tries < 30 && (await underway(ctx)); tries += 1) await new Promise((resolve) => setTimeout(resolve, 1_000));
    await tracked(now, "pinecone", "clear", () => forgetNamespace(namespaceOf(ctx.business.id)));
    await withTenant(scopeOf(ctx), (tx) => tx.update(documents).set({ searchStatus: "pending", searchParts: null, searchError: null, searchAt: null }));
  },
});

export const documentSearchStatus = defineQuery({
  name: "document_search_status",
  description: "Whether documents can be searched by meaning, and how many are indexed.",
  input: z.object({}),
  minRole: "staff",
  copilot: false,
  gather: () => pineconeStatus(),
  async run(ctx, _input, gathered) {
    const connector = gathered as Awaited<ReturnType<typeof pineconeStatus>>;
    const rows = await ctx.tx.select({ status: documents.searchStatus, total: count(), at: sql<string | null>`max(${documents.searchAt})` }).from(documents).where(live).groupBy(documents.searchStatus);
    const by = (status: SearchStatus) => rows.find((row) => row.status === status)?.total ?? 0;
    const allowed = mayIndex(ctx.business);
    return {
      on: allowed && connector.state === "connected", allowed, state: connector.state,
      counts: { indexed: by("indexed"), waiting: by("pending") + by("stale"), processing: by("processing"), failed: by("failed") },
    };
  },
});
