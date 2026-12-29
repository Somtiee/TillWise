import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { openDocument } from "@/documents/files";
import { attachment } from "@/documents/inspect";
import { respond } from "../../../respond";

/**
 * The only way to a file's bytes. The document is found under the signed-in business first, and only then is its
 * whereabouts used. Always sent as a download that may run nothing; previews are drawn from the bytes by the page.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/documents/[id]/file">) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Document not found");
    const { bytes, ...file } = await openDocument(ctx, id.data);
    answer = new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": file.mimeType,
        "content-length": String(bytes.length),
        "content-disposition": attachment(file.fileName),
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, no-store",
      },
    });
  });
  return answer ?? failed;
}
