import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { originalOf } from "@/documents/files";
import { respond } from "../../../respond";

/** Whether the original file is still where it was put, as its store says now. */
export async function GET(_request: Request, { params }: RouteContext<"/api/documents/[id]/original">) {
  return respond(async () => {
    const ctx = await getCtx();
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Document not found");
    const { store, file } = await originalOf(ctx, id.data);
    // The store's own ids stay on the server.
    return { store, file: file && { name: file.name, sizeBytes: file.sizeBytes, modifiedAt: file.modifiedAt, folder: file.folder } };
  });
}
