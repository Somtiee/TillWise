import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { processDocument } from "@/documents/process";
import { readJson, respond } from "../../../respond";

/** Reads a waiting or failed document again. */
export async function POST(request: Request, { params }: RouteContext<"/api/documents/[id]/read">) {
  return respond(async () => {
    const ctx = await getCtx();
    await readJson(request, z.object({}));
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Document not found");
    await processDocument(ctx, id.data);
    return { read: true };
  });
}
