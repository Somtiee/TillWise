import { log } from "@/core/log";
import { after } from "next/server";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { CATEGORY_KEYS, LINK_TYPES } from "@/documents/categories";
import { maxUploadBytes } from "@/documents/inspect";
import { processDocument } from "@/documents/process";
import { uploadDocument } from "@/documents/upload";
import { respond } from "../respond";

const about = z.object({
  name: z.string().min(1).max(400),
  type: z.string().max(200).default(""),
  size: z.number().int().nonnegative(),
  allowDuplicate: z.boolean().default(false),
  category: z.union([z.enum(CATEGORY_KEYS), z.uuid()]).default("general"),
  supplierId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  link: z.object({ type: z.enum(LINK_TYPES), id: z.uuid() }).optional(),
});

/** Reads the body no further than the limit, whatever size the request claims. */
async function readBody(request: Request, limit: number): Promise<Buffer> {
  const tooBig = () => new AppError("invalid", `The file is bigger than ${Math.floor(limit / 1024 / 1024)} MB`);
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw tooBig();
  if (!request.body) throw new AppError("invalid", "The file is empty");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > limit) throw tooBig();
      parts.push(part);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("invalid", "The upload was cut short. Try again");
  }
  return Buffer.concat(parts);
}

/**
 * One file per request, as its raw bytes, with what is known about it in the X-File header. Several files are several
 * requests, so one bad file never spoils the rest. The custom headers make browsers ask first, which blocks cross-site posts.
 */
export async function POST(request: Request) {
  return respond(async () => {
    const ctx = await getCtx();
    const key = z.uuid().safeParse(request.headers.get("idempotency-key"));
    if (!key.success) throw new AppError("invalid", "Send an Idempotency-Key header containing a UUID");
    let described: unknown;
    try {
      described = JSON.parse(decodeURIComponent(request.headers.get("x-file") ?? ""));
    } catch {
      throw new AppError("invalid", "Send an X-File header describing the file");
    }
    const parsed = about.safeParse(described);
    if (!parsed.success) throw new AppError("invalid", z.prettifyError(parsed.error));
    const { name, type, size, category, ...rest } = parsed.data;
    const bytes = await readBody(request, maxUploadBytes());
    if (bytes.length !== size) throw new AppError("invalid", "The upload was cut short. Try again");
    const own = !(CATEGORY_KEYS as readonly string[]).includes(category);
    const result = await uploadDocument(ctx, { ...rest, fileName: name, claimedType: type, bytes, key: key.data, ...(own ? { categoryId: category } : { kind: category }) });
    if (result.status === "stored" && result.queued) {
      // Read after answering, so nobody waits for it. What it finds, or that it failed, is kept on the document.
      after(() => processDocument(ctx, result.documentId).catch((error) => log("error", "document was not read", { document: result.documentId, error })));
    }
    return result;
  });
}
