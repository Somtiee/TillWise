/** Taking in one file: check the bytes, note it, store it, note where. Each step can fail without leaving a broken document behind. */
import { log } from "@/core/log";
import { createHash } from "node:crypto";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { runQuery, submitCommand } from "@/core/operations";
import { beginUpload, failUpload, findCopies, finishUpload } from "@/modules/documents";
import { currentStore } from "@/storage";
import type { CategoryKey, LinkType } from "./categories";
import { storeFile } from "./files";
import { inspectFile } from "./inspect";

export interface UploadRequest {
  fileName: string;
  claimedType: string;
  bytes: Buffer;
  /** One per file chosen, repeated when the same upload is retried. */
  key: string;
  /** Someone has seen that the same file is already here and wants it again. */
  allowDuplicate?: boolean;
  title?: string;
  kind?: string;
  categoryId?: string;
  customerId?: string;
  supplierId?: string;
  documentDate?: string;
  reference?: string;
  link?: { type: LinkType; id: string };
  origin?: "uploaded" | "generated";
  /** Where the file this one replaces is kept. A store that keeps versions then files them together. */
  newerThan?: { provider: string; storageId: string };
}

export type UploadResult =
  | { status: "stored"; documentId: string; queued: boolean }
  | { status: "duplicate"; existing: { id: string; title: string } };

const resultOf = (outcome: Awaited<ReturnType<typeof submitCommand>>) => {
  if (outcome.status !== "executed") throw new AppError("conflict", "The upload could not be recorded");
  return outcome.result;
};

export async function uploadDocument(ctx: Ctx, request: UploadRequest): Promise<UploadResult> {
  currentStore(); // Refuses at once when nowhere has been chosen for files.
  const { fileName, claimedType, bytes, key, allowDuplicate, title, newerThan, origin = "uploaded", ...about } = request;
  const file = inspectFile(fileName, claimedType, bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (!allowDuplicate && origin === "uploaded") {
    const [existing] = (await runQuery(ctx, findCopies, { sha256 })) as { id: string; title: string }[];
    if (existing) return { status: "duplicate", existing };
  }
  const queued = origin === "uploaded";
  const begun = resultOf(
    await submitCommand(ctx, beginUpload, { ...about, title: title || file.fileName.replace(/\.[^.]+$/, "").slice(0, 120) || file.fileName.slice(0, 120), fileName: file.fileName, mimeType: file.mimeType, sizeBytes: bytes.length, sha256, origin }, `${key}:begin`),
  );
  const documentId = begun.documentId as string;
  let stored: { provider: string; storageId: string };
  try {
    stored = await storeFile(ctx, { businessId: ctx.business.id, documentId, fileName: file.fileName, kind: about.categoryId ? "custom" : ((about.kind ?? "general") as CategoryKey), bytes, mimeType: file.mimeType }, newerThan);
  } catch (error) {
    log("error", "storing failed", { document: documentId, error });
    const reason = error instanceof AppError ? error.message : "The file could not be stored. Try again";
    await submitCommand(ctx, failUpload, { documentId, reason }, `${key}:fail`);
    throw new AppError("unavailable", reason);
  }
  resultOf(await submitCommand(ctx, finishUpload, { documentId, storageProvider: stored.provider, storageId: stored.storageId, queue: queued }, `${key}:finish`));
  return { status: "stored", documentId, queued };
}
