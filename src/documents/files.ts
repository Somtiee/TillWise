/** Fetching and moving the bytes of documents already found under the business's own scope. */
import { log } from "@/core/log";
import { createHash, randomUUID } from "node:crypto";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { withTenant } from "@/db/tenant";
import { filesOutside, relocateDocument, tracked, type Work } from "@/modules/connections";
import { locateFile } from "@/modules/documents";
import { currentStore, type FileStore, storeNamed } from "@/storage";
import type { NewFile, StoredFile } from "@/storage/types";
import { boxStore } from "@/storage/box";
import type { CategoryKey } from "./categories";

const atBox = <T>(ctx: Ctx, store: Pick<FileStore, "name">, operation: Work, work: () => Promise<T>) => (store.name === "box" ? tracked(ctx, "box", operation, work) : work());

const locate = (ctx: Ctx, documentId: string) => withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => locateFile({ ...ctx, tx }, documentId));

/** The bytes, exactly as they were uploaded. Anything else is refused, because a changed invoice is worse than a missing one. */
export async function openFile(ctx: Ctx, file: Awaited<ReturnType<typeof locateFile>>): Promise<Buffer> {
  const store = storeNamed(file.provider);
  return atBox(ctx, store, "download", async () => {
    const bytes = await store.get(file.storageId);
    if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new AppError("conflict", "The stored file is not the one that was uploaded. It may have been changed outside TILLWISE");
    return bytes;
  });
}

export async function openDocument(ctx: Ctx, documentId: string) {
  const file = await locate(ctx, documentId);
  return { ...file, bytes: await openFile(ctx, file) };
}

/** `after` is the id of the file this one is a newer version of. If that one is gone, this becomes a file of its own. */
export async function storeFile(ctx: Ctx, file: NewFile, after?: { provider: string; storageId: string }): Promise<{ provider: string; storageId: string }> {
  const store = currentStore();
  if (after?.provider === store.name && store.putVersion) {
    try {
      return { provider: store.name, storageId: await atBox(ctx, store, "version", () => store.putVersion!(after.storageId, file)) };
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "not_found") throw error;
    }
  }
  return { provider: store.name, storageId: await atBox(ctx, store, "upload", () => store.put(file)) };
}

export interface Original {
  store: string;
  /** Null for a store that has nothing to say beyond "it is there". */
  file: Omit<StoredFile, "sha1"> | null;
}

/** Asks the store itself whether the original is still there, without fetching it. */
export async function originalOf(ctx: Ctx, documentId: string): Promise<Original> {
  const file = await locate(ctx, documentId);
  const store = storeNamed(file.provider);
  const ask = store.about;
  if (!ask) {
    await store.get(file.storageId);
    return { store: store.name, file: null };
  }
  const { sha1: _, ...found } = await atBox(ctx, store, "check", () => ask(file.storageId));
  return { store: store.name, file: found };
}

/** Makes this business's folders in Box, and compares what is in them with what TILLWISE believes is there. */
export async function checkBox(ctx: Ctx): Promise<{ found: number; expected: number; missing: { id: string; title: string }[] }> {
  const files = await tracked(ctx, "box", "check", () => boxStore({ folderId: process.env.BOX_FOLDER_ID || "0" }).list(ctx.business.id));
  // The part before the colon: a newer version of a file is still the same file.
  const there = new Set(files.map((file) => file.id.split(":")[0]));
  const expected = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => tx.query.documents.findMany({ where: (row, { eq }) => eq(row.storageProvider, "box"), columns: { id: true, title: true, storageId: true } }));
  const missing = expected.filter((row) => !there.has(row.storageId!.split(":")[0]!)).map(({ id, title }) => ({ id, title }));
  return { found: expected.length - missing.length, expected: expected.length, missing: missing.slice(0, 10) };
}

const AT_ONCE = 10;

/** Copies files kept elsewhere into the current store, a few at a time. The old copies are left where they are. */
export async function moveFiles(ctx: Ctx): Promise<{ moved: number; left: number; problems: string[] }> {
  const store = currentStore();
  const scope = { businessId: ctx.business.id, userId: ctx.userId };
  const waiting = await withTenant(scope, (tx) => filesOutside({ ...ctx, tx }, store.name, 1_000));
  const problems: string[] = [];
  let moved = 0;
  for (const file of waiting.slice(0, AT_ONCE)) {
    try {
      const bytes = await openFile(ctx, { ...file, provider: file.provider!, storageId: file.storageId!, title: file.fileName });
      const { provider, storageId } = await storeFile(ctx, { businessId: ctx.business.id, documentId: file.id, fileName: file.fileName, kind: file.kind as CategoryKey, bytes, mimeType: file.mimeType });
      await submitCommand(ctx, relocateDocument, { documentId: file.id, from: file.provider!, storageProvider: provider, storageId }, randomUUID());
      moved += 1;
    } catch (error) {
      if (!(error instanceof AppError)) log("error", "moving a file failed", { document: file.id, error });
      problems.push(`${file.fileName}: ${error instanceof AppError ? error.message : "it could not be moved"}`);
      // The service being down fails every file alike, so there is no use in trying them all.
      if (error instanceof AppError && error.code === "unavailable") break;
    }
  }
  return { moved, left: waiting.length - moved, problems };
}
